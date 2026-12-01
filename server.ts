/**
 * © 2026 Mahesh Sunkula
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 */

import "dotenv/config";
import express from "express";
import http from "http";
import { createServer as createViteServer } from "vite";
import path from "path";
import { fileURLToPath } from "url";
import Database from "better-sqlite3";
import { GoogleGenAI, Modality } from "@google/genai";
import { WebSocketServer, WebSocket } from "ws";
import { classifyError, extractRetryDelaySeconds, isDailyQuotaText } from "./src/lib/gemini.ts";
import {
  MODEL_INFO,
  DEFAULT_MAX_OUTPUT_TOKENS,
  checkBearer,
  clientIpFrom,
  createRateLimiter,
  envInt,
  isValidContents,
  parseBodyLimit,
  parseTrustProxy,
  rateLimitBody,
  resolveModel,
  sanitizeGenerationConfig,
  validateFeedback,
} from "./src/server/security.ts";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const ai = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY,
  httpOptions: {
    headers: {
      "User-Agent": "aistudio-build",
    },
  },
});

const DEFAULT_MODEL = "gemini-3.1-flash-lite";
const SECONDARY_MODEL = "gemini-3.8-flash";

// Hardening limits (all overridable through the environment, see .env.example)
const MAX_OUTPUT_TOKENS = envInt(process.env.GEMINI_MAX_OUTPUT_TOKENS, DEFAULT_MAX_OUTPUT_TOKENS, 256, 65536);
const MAX_BODY_SIZE = parseBodyLimit(process.env.MAX_BODY_SIZE, "15mb");
const RATE_LIMIT_WINDOW_MS = envInt(process.env.RATE_LIMIT_WINDOW_MS, 60_000, 1000, 3_600_000);
const RATE_LIMIT_MAX = envInt(process.env.RATE_LIMIT_MAX, 120, 1, 100_000);
const LIVE_RATE_LIMIT_MAX = envInt(process.env.LIVE_RATE_LIMIT_MAX, 10, 1, 10_000);
const FEEDBACK_RATE_LIMIT_MAX = envInt(process.env.FEEDBACK_RATE_LIMIT_MAX, 10, 1, 10_000);
const TRUST_PROXY = parseTrustProxy(process.env.TRUST_PROXY);

function toSafeHttpStatus(statusCode?: number): number {
  if (!statusCode || typeof statusCode !== "number") return 500;
  // Nginx proxy_intercept_errors in the AI Studio environment rewrites 502, 503, 504
  // into /warmup.html with HTTP status 200. Returning 500 keeps the JSON body intact.
  if (statusCode === 502 || statusCode === 503 || statusCode === 504) {
    return 500;
  }
  if (statusCode >= 400 && statusCode < 600) {
    return statusCode;
  }
  return 500;
}

interface GeminiErrorInfo {
  message: string;
  status: number;
  retryDelaySeconds?: number;
  dailyQuota: boolean;
}

// Normalize an upstream (@google/genai) error into the fields the client uses for retry decisions.
function describeGeminiError(err: any, fallbackMessage: string): GeminiErrorInfo {
  const message = String(err?.message || fallbackMessage);
  const numericStatus = typeof err?.status === "number" ? err.status : Number(err?.status);
  const status = Number.isFinite(numericStatus) && numericStatus >= 400 && numericStatus < 600
    ? numericStatus
    : /\b429\b|RESOURCE_EXHAUSTED/.test(message) ? 429 : 500;
  return {
    message,
    status,
    retryDelaySeconds: extractRetryDelaySeconds({ message, body: err?.error }),
    dailyQuota: isDailyQuotaText(message),
  };
}

// Send a JSON error that forwards the upstream status (in the body; 502-504 are masked on the wire,
// see toSafeHttpStatus) plus any advertised retry delay as a Retry-After header and JSON field.
function sendGeminiError(res: express.Response, info: GeminiErrorInfo) {
  if (info.retryDelaySeconds !== undefined) {
    res.setHeader("Retry-After", String(Math.ceil(info.retryDelaySeconds)));
  }
  return res.status(toSafeHttpStatus(info.status)).json({
    error: info.message,
    status: info.status,
    retryDelaySeconds: info.retryDelaySeconds,
    dailyQuota: info.dailyQuota,
  });
}

// Validate model + contents and build the sanitized upstream request, or answer 400 and return null.
function prepareGeminiRequest(req: express.Request, res: express.Response) {
  const { model, contents, config } = req.body || {};
  if (!contents || !isValidContents(contents)) {
    res.status(400).json({ error: "Missing or invalid 'contents' in request body.", status: 400 });
    return null;
  }
  const resolvedModel = resolveModel(model, DEFAULT_MODEL);
  if (!resolvedModel) {
    res.status(400).json({ error: `Model '${String(model)}' is not available on this server.`, status: 400 });
    return null;
  }
  return {
    model: resolvedModel,
    contents,
    config: sanitizeGenerationConfig(config, { maxOutputTokens: MAX_OUTPUT_TOKENS }),
  };
}

// Abort the upstream Gemini call when the client goes away before we finished responding.
function abortOnDisconnect(res: express.Response): AbortController {
  const controller = new AbortController();
  res.on("close", () => {
    if (!res.writableFinished) controller.abort();
  });
  return controller;
}

function abortableDelay(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve) => {
    if (signal.aborted) return resolve();
    const timer = setTimeout(() => {
      signal.removeEventListener("abort", onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      clearTimeout(timer);
      resolve();
    };
    signal.addEventListener("abort", onAbort, { once: true });
  });
}

async function startServer() {
  const app = express();
  const server = http.createServer(app);
  const PORT = process.env.PORT ? parseInt(process.env.PORT, 10) : 3000;

  // Behind a reverse proxy, TRUST_PROXY lets req.ip reflect the real client for rate limiting
  if (TRUST_PROXY !== false) {
    app.set("trust proxy", TRUST_PROXY);
  }

  // Initialize database
  const db = new Database("feedback.db");
  db.exec(`
    CREATE TABLE IF NOT EXISTS feedback (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      rating INTEGER,
      comment TEXT,
      timestamp TEXT
    )
  `);

  // Per-IP sliding-window rate limits (in-memory, per process)
  const geminiLimiter = createRateLimiter({ windowMs: RATE_LIMIT_WINDOW_MS, max: RATE_LIMIT_MAX });
  const liveLimiter = createRateLimiter({ windowMs: RATE_LIMIT_WINDOW_MS, max: LIVE_RATE_LIMIT_MAX });
  const feedbackLimiter = createRateLimiter({ windowMs: RATE_LIMIT_WINDOW_MS, max: FEEDBACK_RATE_LIMIT_MAX });
  const pruneTimer = setInterval(() => {
    geminiLimiter.prune();
    liveLimiter.prune();
    feedbackLimiter.prune();
  }, Math.max(RATE_LIMIT_WINDOW_MS, 60_000));
  pruneTimer.unref();

  const rateLimit = (limiter: ReturnType<typeof createRateLimiter>): express.RequestHandler => (req, res, next) => {
    const key = req.ip || req.socket.remoteAddress || "unknown";
    const result = limiter.check(key);
    if (!result.allowed) {
      res.setHeader("Retry-After", String(result.retryAfterSeconds));
      return res.status(429).json(rateLimitBody(result.retryAfterSeconds));
    }
    next();
  };

  // Rate limits run before body parsing so rejected requests never buffer a large payload.
  // The cheap GET /api/gemini/status probe is not counted.
  const geminiRateLimit = rateLimit(geminiLimiter);
  app.use("/api/gemini", (req, res, next) => (req.method === "GET" ? next() : geminiRateLimit(req, res, next)));
  const feedbackRateLimit = rateLimit(feedbackLimiter);
  app.use("/api/feedback", (req, res, next) => (req.method === "POST" ? feedbackRateLimit(req, res, next) : next()));

  // Allow larger payloads for high-resolution scanned note images
  app.use(express.json({ limit: MAX_BODY_SIZE }));
  app.use(express.urlencoded({ extended: true, limit: MAX_BODY_SIZE }));

  // API routes
  app.get("/api/gemini/status", (_req, res) => {
    res.json({
      live: Boolean(process.env.GEMINI_API_KEY),
      model: DEFAULT_MODEL,
      availableModels: MODEL_INFO,
    });
  });

  // Server-side unary generate content route with automatic backoff and retry
  app.post("/api/gemini/generate", async (req, res) => {
    try {
      if (!process.env.GEMINI_API_KEY) {
        return res.status(500).json({
          error: "Gemini API key is not configured on the server.",
          status: 500,
        });
      }

      const prepared = prepareGeminiRequest(req, res);
      if (!prepared) return;
      const { model: requestedModel, contents, config } = prepared;
      const fallbackModel = requestedModel === DEFAULT_MODEL ? SECONDARY_MODEL : DEFAULT_MODEL;
      const controller = abortOnDisconnect(res);

      let attempt = 0;
      // Keep server-side retries short: the client retries with visible "Waiting N s" feedback
      // and honors the forwarded Retry-After delay.
      const maxRetries = 2;
      let lastError: any = null;

      while (attempt < maxRetries) {
        if (controller.signal.aborted) return;
        try {
          // First attempt uses the requested model; a transient retry tries the fallback model
          const currentModel = attempt === 0 ? requestedModel : fallbackModel;
          const response = await ai.models.generateContent({
            model: currentModel,
            contents,
            config: { ...config, abortSignal: controller.signal },
          });

          if (controller.signal.aborted) return;
          return res.json({
            text: response.text || "",
          });
        } catch (err: any) {
          // The client disconnected: nobody is waiting for an answer, so stop quietly
          if (controller.signal.aborted) return;
          lastError = err;
          attempt++;
          const info = describeGeminiError(err, "Failed to generate content from Gemini API.");
          const kind = classifyError(info);

          // Daily quota and non-transient errors cannot be fixed by retrying here
          if (kind !== "transient" || attempt >= maxRetries) {
            break;
          }
          // A long advertised delay is better handled (and shown) by the client
          if (info.retryDelaySeconds !== undefined && info.retryDelaySeconds > 5) {
            break;
          }

          const delayMs = 1200 * Math.pow(2, attempt - 1) + Math.random() * 400;
          await abortableDelay(delayMs, controller.signal);
        }
      }

      if (controller.signal.aborted) return;
      return sendGeminiError(res, describeGeminiError(lastError, "Failed to generate content from Gemini API."));
    } catch (outerErr: any) {
      console.error("[Server Gemini API] Unhandled error:", outerErr);
      if (res.headersSent || res.writableEnded) return;
      return res.status(500).json({
        error: outerErr?.message || "Internal server error during generation.",
      });
    }
  });

  // Server-side streaming generate content route (Server-Sent Events)
  app.post("/api/gemini/stream", async (req, res) => {
    let controller: AbortController | null = null;
    try {
      if (!process.env.GEMINI_API_KEY) {
        return res.status(500).json({
          error: "Gemini API key is not configured on the server.",
          status: 500,
        });
      }

      const prepared = prepareGeminiRequest(req, res);
      if (!prepared) return;
      controller = abortOnDisconnect(res);

      const responseStream = await ai.models.generateContentStream({
        model: prepared.model,
        contents: prepared.contents,
        config: { ...prepared.config, abortSignal: controller.signal },
      });

      if (controller.signal.aborted) return;
      res.setHeader("Content-Type", "text/event-stream; charset=utf-8");
      res.setHeader("Cache-Control", "no-cache, no-transform");
      res.setHeader("Connection", "keep-alive");
      res.setHeader("X-Accel-Buffering", "no");

      for await (const chunk of responseStream) {
        // Stop pulling tokens (and paying for them) once the client has gone
        if (controller.signal.aborted) break;
        if (chunk.text) {
          res.write(`data: ${JSON.stringify({ text: chunk.text })}\n\n`);
        }
      }

      if (controller.signal.aborted) return;
      res.write("data: [DONE]\n\n");
      res.end();
    } catch (streamErr: any) {
      // A client disconnect surfaces as an abort error from the SDK; that is not a server fault
      if (controller?.signal.aborted) {
        if (!res.writableEnded) res.end();
        return;
      }
      console.error("[Server Gemini Stream] Error:", streamErr);
      if (!res.headersSent) {
        sendGeminiError(res, describeGeminiError(streamErr, "Stream error"));
      } else {
        const info = describeGeminiError(streamErr, "Stream error");
        res.write(`data: ${JSON.stringify({
          error: info.message,
          status: info.status,
          retryDelaySeconds: info.retryDelaySeconds,
          dailyQuota: info.dailyQuota,
        })}\n\n`);
        res.end();
      }
    }
  });



  // Feedback routes
  app.post("/api/feedback", (req, res) => {
    const result = validateFeedback(req.body);
    if (result.ok === false) {
      return res.status(400).json({ error: result.error, status: 400 });
    }
    try {
      const stmt = db.prepare("INSERT INTO feedback (rating, comment, timestamp) VALUES (?, ?, ?)");
      // The stored timestamp is always the server's clock, never the client's
      stmt.run(result.value.rating, result.value.comment, new Date().toISOString());
      res.json({ status: "ok" });
    } catch (error) {
      console.error("Database error:", error);
      res.status(500).json({ error: "Failed to save feedback" });
    }
  });

  // Reading feedback requires FEEDBACK_ADMIN_TOKEN (Authorization: Bearer <token>); hidden when unset
  app.get("/api/feedback", (req, res) => {
    const auth = checkBearer(req.get("authorization"), process.env.FEEDBACK_ADMIN_TOKEN);
    if (auth === "disabled") {
      return res.status(404).json({ error: "API route not found" });
    }
    if (auth === "unauthorized") {
      res.setHeader("WWW-Authenticate", "Bearer");
      return res.status(401).json({ error: "Unauthorized", status: 401 });
    }
    try {
      const stmt = db.prepare("SELECT * FROM feedback ORDER BY id DESC");
      const feedback = stmt.all();
      res.json(feedback);
    } catch (error) {
      res.status(500).json({ error: "Failed to fetch feedback" });
    }
  });

  // Explicitly return 404 JSON for unmatched /api/* routes so they never return index.html
  app.all("/api/*", (_req, res) => {
    res.status(404).json({ error: "API route not found" });
  });

  // Global Express error handler for API routes (catches body-parser errors, 413, JSON parse errors)
  app.use((err: any, req: express.Request, res: express.Response, next: express.NextFunction) => {
    if (res.headersSent) {
      return next(err);
    }
    console.error("[Express API Error]", err);
    if (req.path.startsWith("/api")) {
      const rawStatus = err.status || err.statusCode || 500;
      const status = toSafeHttpStatus(rawStatus);
      return res.status(status).json({
        error: err.message || "An unexpected server error occurred",
        status: rawStatus,
      });
    }
    next(err);
  });

  // WebSocket server for Gemini Live API (connection attempts are rate limited per IP)
  const wss = new WebSocketServer({
    server,
    path: "/live",
    verifyClient: (info, done) => {
      const key = clientIpFrom(info.req.socket.remoteAddress, info.req.headers["x-forwarded-for"], TRUST_PROXY);
      const result = liveLimiter.check(key);
      if (!result.allowed) {
        done(false, 429, "Too Many Requests", { "Retry-After": String(result.retryAfterSeconds) });
        return;
      }
      done(true);
    },
  });
  wss.on("connection", async (clientWs) => {
    if (!process.env.GEMINI_API_KEY) {
      clientWs.send(JSON.stringify({ error: "GEMINI_API_KEY not configured on server" }));
      clientWs.close();
      return;
    }

    try {
      const session = await ai.live.connect({
        model: "gemini-3.8-live",
        config: {
          responseModalities: [Modality.AUDIO],
          systemInstruction: "You are an assistant for accessible handwritten notes and mathematical formulas.",
        },
        callbacks: {
          onmessage: (message) => {
            if (clientWs.readyState === WebSocket.OPEN) {
              clientWs.send(JSON.stringify(message));
            }
          },
          onclose: () => {
            if (clientWs.readyState === WebSocket.OPEN) {
              clientWs.close();
            }
          },
        },
      });

      clientWs.on("message", (raw) => {
        try {
          const parsed = JSON.parse(raw.toString());
          if (parsed.realtimeInput) {
            session.sendRealtimeInput(parsed.realtimeInput);
          } else if (parsed.audio) {
            session.sendRealtimeInput({
              audio: { data: parsed.audio, mimeType: "audio/pcm;rate=16000" },
            });
          } else if (parsed.text) {
            session.sendRealtimeInput({ text: parsed.text });
          }
        } catch (msgErr) {
          console.error("Error processing client WS message:", msgErr);
        }
      });

      clientWs.on("close", () => {
        try {
          session.close();
        } catch (e) {
          // ignore session close errors
        }
      });
    } catch (connectErr: any) {
      console.error("Failed to establish Gemini Live connection:", connectErr);
      if (clientWs.readyState === WebSocket.OPEN) {
        clientWs.send(JSON.stringify({ error: connectErr?.message || "Live API failed to connect" }));
        clientWs.close();
      }
    }
  });

  // Vite middleware for development
  if (process.env.NODE_ENV !== "production") {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: "spa",
    });
    app.use(vite.middlewares);
  } else {
    // Serve static files in production
    app.use(express.static(path.join(__dirname, "dist")));
    app.get("*", (_req, res) => {
      res.sendFile(path.join(__dirname, "dist", "index.html"));
    });
  }

  server.listen(PORT, "0.0.0.0", () => {
    console.log(`Server running on http://localhost:${PORT}`);
  });
}

startServer();
