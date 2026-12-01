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

async function startServer() {
  const app = express();
  const server = http.createServer(app);
  const PORT = process.env.PORT ? parseInt(process.env.PORT, 10) : 3000;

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

  // Allow larger payloads for high-resolution scanned note images
  app.use(express.json({ limit: "50mb" }));
  app.use(express.urlencoded({ extended: true, limit: "50mb" }));

  // API routes
  app.get("/api/gemini/status", (_req, res) => {
    res.json({
      live: Boolean(process.env.GEMINI_API_KEY),
      model: DEFAULT_MODEL,
      availableModels: [
        { id: "gemini-3.1-flash-lite", name: "Gemini 3.1 Flash Lite", tag: "Fastest" },
        { id: "gemini-3.8-flash", name: "Gemini 3.8 Flash", tag: "Balanced" },
        { id: "gemini-3.8-pro", name: "Gemini 3.8 Pro", tag: "In-Depth" },
      ]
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

      const { model, contents, config } = req.body;
      if (!contents) {
        return res.status(400).json({ error: "Missing 'contents' in request body." });
      }

      const requestedModel = model || DEFAULT_MODEL;
      const fallbackModel = requestedModel === DEFAULT_MODEL ? SECONDARY_MODEL : DEFAULT_MODEL;

      let attempt = 0;
      // Keep server-side retries short: the client retries with visible "Waiting N s" feedback
      // and honors the forwarded Retry-After delay.
      const maxRetries = 2;
      let lastError: any = null;

      while (attempt < maxRetries) {
        try {
          // First attempt uses the requested model; a transient retry tries the fallback model
          const currentModel = attempt === 0 ? requestedModel : fallbackModel;
          const response = await ai.models.generateContent({
            model: currentModel,
            contents,
            config,
          });

          return res.json({
            text: response.text || "",
          });
        } catch (err: any) {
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
          await new Promise((resolve) => setTimeout(resolve, delayMs));
        }
      }

      return sendGeminiError(res, describeGeminiError(lastError, "Failed to generate content from Gemini API."));
    } catch (outerErr: any) {
      console.error("[Server Gemini API] Unhandled error:", outerErr);
      return res.status(500).json({
        error: outerErr?.message || "Internal server error during generation.",
      });
    }
  });

  // Server-side streaming generate content route (Server-Sent Events)
  app.post("/api/gemini/stream", async (req, res) => {
    try {
      if (!process.env.GEMINI_API_KEY) {
        return res.status(500).json({
          error: "Gemini API key is not configured on the server.",
          status: 500,
        });
      }

      const { model = DEFAULT_MODEL, contents, config } = req.body;
      if (!contents) {
        return res.status(400).json({ error: "Missing 'contents' in request body." });
      }

      const responseStream = await ai.models.generateContentStream({
        model: model || DEFAULT_MODEL,
        contents,
        config,
      });

      res.setHeader("Content-Type", "text/event-stream; charset=utf-8");
      res.setHeader("Cache-Control", "no-cache, no-transform");
      res.setHeader("Connection", "keep-alive");
      res.setHeader("X-Accel-Buffering", "no");

      for await (const chunk of responseStream) {
        if (chunk.text) {
          res.write(`data: ${JSON.stringify({ text: chunk.text })}\n\n`);
        }
      }

      res.write("data: [DONE]\n\n");
      res.end();
    } catch (streamErr: any) {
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
    const { rating, comment, timestamp } = req.body;
    try {
      const stmt = db.prepare("INSERT INTO feedback (rating, comment, timestamp) VALUES (?, ?, ?)");
      stmt.run(rating, comment, timestamp);
      res.json({ status: "ok" });
    } catch (error) {
      console.error("Database error:", error);
      res.status(500).json({ error: "Failed to save feedback" });
    }
  });

  app.get("/api/feedback", (_req, res) => {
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

  // WebSocket server for Gemini Live API
  const wss = new WebSocketServer({ server, path: "/live" });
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
