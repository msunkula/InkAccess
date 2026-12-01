/**
 * © 2026 Mahesh Sunkula
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 */

import * as pdfjsLib from 'pdfjs-dist';
// Bundled worker (served by Vite from node_modules), so no CDN is ever needed
import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import { useState, useRef, useEffect } from 'react';
import {
  Upload,
  FileText,
  Download,
  Loader2,
  CheckCircle2,
  AlertCircle,
  ExternalLink,
  Eye,
  Code,
  Maximize2,
  Trash2,
  Send,
  Wand2,
  RefreshCw,
  Edit3,
  BookOpen,
  ScrollText,
  HelpCircle,
  AlertTriangle,
  Cpu,
  Clock,
  Square,
  Save,
  RotateCw,
  Sun,
  FileDown,
  ClipboardCopy,
} from 'lucide-react';
import { cn } from './lib/cn.ts';
import { abortableDelay, generateContentWithRetry, isAbortError, setDefaultModel, type RequestOptions } from './lib/gemini.ts';
import { isLooping, trimRepetition } from './lib/repetition.ts';
import { formatErrorMessage, safeJsonParse } from './lib/htmlCleanup.ts';
import { compressImage, imageFileToPage, rotatePageImage, cleanupPageImage } from './lib/images.ts';
import { installMathJax, typesetMath } from './lib/mathjaxBrowser.ts';
import { mathErrorMessages, sameCounts } from './lib/mathErrors.ts';
import { planUpload, uploadDisplayName } from './lib/inputFiles.ts';
import {
  applySnapshot,
  canRedo,
  canUndo,
  pushHistory,
  redoHistory,
  snapshotOf,
  undoHistory,
  type PageHistory,
} from './lib/history.ts';
import { buildMarkdownExport, type ExportFile } from './lib/exportMarkdown.ts';
import { buildLatexExport } from './lib/exportLatex.ts';
import { buildLmsSnippet } from './lib/exportLms.ts';
import { buildZip, dataUrlToBytes, utf8, type ZipEntry } from './lib/zip.ts';
import { buildApplyChangesPrompt } from './lib/prompts.ts';
import { buildPageHtml, cleanModelMarkdown, restoreMissingFigures } from './lib/markdown.ts';
import { parseDiagramIndex } from './lib/diagrams.ts';
import { checkAccessibility } from './lib/accessibility.ts';
import { detectPageDiagrams } from './lib/detection.ts';
import { insertNoteAfterFigure, shortenedAlt } from './lib/review.ts';
import { extractDocTitle, deriveBaseFileName, buildExportHtml, type ExportMathMode } from './lib/export.ts';
import { convertPage } from './lib/pipeline.ts';
import type { StylingOptions, ManualSelection, PagePreview, PageResult, DetectionEngine } from './lib/types.ts';
import {
  SessionFormatError,
  createSessionId,
  parseProjectJson,
  projectFileName,
  restoredStatus,
  serializeSession,
  sessionName,
  toProjectJson,
  type SessionMeta,
  type SessionRecord,
} from './lib/session.ts';
import { deleteSession, isStorageAvailable, listSessions, loadSession, pruneOldSessions, saveSession } from './lib/storage.ts';
import { RecentSessions } from './components/RecentSessions';
import { Skeleton } from './components/Skeleton';
import { Documentation } from './components/Documentation';
import { StylingPanel } from './components/StylingPanel';
import { FullDocumentPreview } from './components/FullDocumentPreview';
import { ManualDiagramSelector } from './components/ManualDiagramSelector';
import { RequestChangesSection } from './components/RequestChangesSection';
import { UploadStep } from './components/UploadStep';
import { ProcessingStudio } from './components/ProcessingStudio';
import { ResultPageCard } from './components/ResultPageCard';
import { EditHtmlModal } from './components/EditHtmlModal';
import { ReviewQueue } from './components/ReviewQueue';

declare global {
  interface Window {
    MathJax: any;
  }
}

// Initialize PDF.js worker from the bundled asset (works offline, no CDN fallback)
if (typeof window !== 'undefined') {
  pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;
  // Bundled MathJax (no CDN); also provides window.MathJax.typesetPromise for components
  installMathJax();
}

// Abortable pause; resolves normally when no signal is given.
const delay = (ms: number, signal?: AbortSignal) => abortableDelay(ms, signal);

// Retry/stream helpers live in ./lib/gemini.ts (status-code aware, abortable, unit tested).
export const setActiveSelectedModel = (model: string) => {
  setDefaultModel(model);
};

export default function App() {
  const [isProcessing, setIsProcessing] = useState(false);
  const [isCleaningUp, setIsCleaningUp] = useState(false);
  const [processingPhase, setProcessingPhase] = useState<'reading' | 'detecting' | 'converting' | 'cleaning'>('reading');
  const [isTypesetting, setIsTypesetting] = useState(false);
  const [step, setStep] = useState<'upload' | 'select' | 'processing' | 'results'>('upload');
  const [previews, setPreviews] = useState<PagePreview[]>([]);
  const [manualSelections, setManualSelections] = useState<Record<number, ManualSelection[]>>({});
  const [progress, setProgress] = useState({ current: 0, total: 0 });
  const [results, setResults] = useState<PageResult[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [viewMode, setViewMode] = useState<'preview' | 'code'>('preview');
  const [conversionMode, setConversionMode] = useState<'transcription' | 'inline-diagrams' | 'side-by-side'>('inline-diagrams');
  const [diagramDetectionMode, setDiagramDetectionMode] = useState<'manual' | 'auto'>('auto');
  // Auto-detection engine: model boxes cross-checked with the page ink (default), or ink only (no API call)
  const [detectionEngine, setDetectionEngine] = useState<DetectionEngine>('gemini-ink');
  // Tighten diagram boxes to the ink they contain before cropping
  const [snapToInk, setSnapToInk] = useState(true);
  // Optional "Redraw" pass: ask AI for a clean SVG of each figure (off by default, beta)
  const [redrawFigures, setRedrawFigures] = useState(false);
  const [noteLayoutFormat, setNoteLayoutFormat] = useState<'continuous' | 'paginated'>('continuous');
  const [customizeSubMode, setCustomizeSubMode] = useState<'inline' | 'notes'>('inline');
  const [originalFileBase64, setOriginalFileBase64] = useState<string | null>(null);
  const [originalFile, setOriginalFile] = useState<File | null>(null);
  const [originalFileName, setOriginalFileName] = useState<string>('original_notes.pdf');
  const [customFileName, setCustomFileName] = useState<string>('');
  const [downloadUrl, setDownloadUrl] = useState<string | null>(null);
  const [editingPage, setEditingPage] = useState<number | null>(null);
  const [pageRequestingChanges, setPageRequestingChanges] = useState<number | null>(null);
  const [editingHtml, setEditingHtml] = useState<string>('');
  const [isEditingModalOpen, setIsEditingModalOpen] = useState<boolean>(false);
  const [showFullPreview, setShowFullPreview] = useState<boolean>(false);
  const [showStylingPanel, setShowStylingPanel] = useState<boolean>(false);
  const [showDocumentation, setShowDocumentation] = useState<boolean>(false);
  const [stylingOptions, setStylingOptions] = useState<StylingOptions>({
    primaryColor: '#0c0d0d',
    fontFamily: "'Segoe UI', Tahoma, Geneva, Verdana, sans-serif",
    contentMaxWidth: '1100px',
    lineHeight: '1.6',
    fontSize: '16px',
  });
  const [modalViewMode, setModalViewMode] = useState<'editor' | 'preview' | 'split'>('split');
  const [isGeminiLive, setIsGeminiLive] = useState<boolean>(true);
  const [selectedModel, setSelectedModel] = useState<string>('gemini-3.1-flash-lite');
  const [speedPreset, setSpeedPreset] = useState<'turbo' | 'quality'>('turbo');
  const [streamingTexts, setStreamingTexts] = useState<Record<number, string>>({});
  const [activeStreamingPage, setActiveStreamingPage] = useState<number>(1);
  const [elapsedSeconds, setElapsedSeconds] = useState<number>(0);
  const [processingStreamTab, setProcessingStreamTab] = useState<'rendered' | 'raw'>('rendered');
  const modalPreviewRef = useRef<HTMLDivElement>(null);
  // Per-page diagram detection failures (page still converts, with no diagram selections)
  const [detectionWarnings, setDetectionWarnings] = useState<Record<number, string>>({});
  const detectionWarningsRef = useRef<Record<number, string>>({});
  // Backoff currently in progress ("Waiting 12 s…"), set from the retry helpers' onWait callback
  const [waitInfo, setWaitInfo] = useState<{ until: number; attempt: number } | null>(null);
  const [isStopping, setIsStopping] = useState(false);
  // One AbortController per run (conversion, auto-detect, apply-changes)
  const runControllerRef = useRef<AbortController | null>(null);
  const resultsRef = useRef<PageResult[]>([]);
  // Per-page undo / redo history (not autosaved; reset on a new document)
  const historyRef = useRef<Record<number, PageHistory>>({});
  // Formulas MathJax could not parse, per page (fed to the review queue)
  const [mathErrorCounts, setMathErrorCounts] = useState<Record<number, number>>({});
  // Image uploads: optional lighting / contrast cleanup
  const [cleanupImages, setCleanupImages] = useState(false);
  // Export: 'script' loads MathJax when the file is opened; 'prerendered' embeds SVG math (offline, no script)
  const [exportMath, setExportMath] = useState<ExportMathMode>('script');
  const mathRendererRef = useRef<((html: string) => { html: string; css: string; errors: number }) | null>(null);
  const [exportNotice, setExportNotice] = useState<string | null>(null);

  // Autosaved session (IndexedDB) / project files
  const [sessionId, setSessionId] = useState<string | null>(null);
  const sessionIdRef = useRef<string | null>(null);
  const sessionCreatedAtRef = useRef<number | null>(null);
  const [sessionThumbnail, setSessionThumbnail] = useState<string | null>(null);
  const [recentSessions, setRecentSessions] = useState<SessionMeta[]>([]);
  const [storageWarning, setStorageWarning] = useState<string | null>(null);
  const storageWarnedRef = useRef(false);
  const prunedForSessionRef = useRef<string | null>(null);
  // Another tab announced the same session id (BroadcastChannel)
  const [otherTabWarning, setOtherTabWarning] = useState(false);
  const broadcastRef = useRef<BroadcastChannel | null>(null);

  useEffect(() => {
    resultsRef.current = results;
  }, [results]);

  /** Remembers a finished page's current version so the next change can be undone. */
  const recordHistory = (before: PageResult | undefined) => {
    if (!before || before.status !== 'ok') return;
    historyRef.current = {
      ...historyRef.current,
      [before.pageNumber]: pushHistory(historyRef.current[before.pageNumber], snapshotOf(before)),
    };
  };

  /**
   * setResults for user edits (manual edit, AI change, alt text move): every page whose
   * content changed gets its previous version pushed onto its undo history.
   */
  const commitResults = (update: PageResult[] | ((prev: PageResult[]) => PageResult[])) => {
    const prev = resultsRef.current;
    const next = typeof update === 'function' ? update(prev) : update;
    const prevByPage = new Map<number, PageResult>(prev.map(r => [r.pageNumber, r] as const));
    for (const page of next) {
      const before = prevByPage.get(page.pageNumber);
      if (before && before !== page && (
        before.markdown !== page.markdown || before.htmlContent !== page.htmlContent || before.diagrams !== page.diagrams
      )) {
        recordHistory(before);
      }
    }
    resultsRef.current = next;
    setResults(next);
  };

  const handleUndoPage = (pageNumber: number) => {
    const current = resultsRef.current.find(r => r.pageNumber === pageNumber);
    if (!current) return;
    const move = undoHistory(historyRef.current[pageNumber], snapshotOf(current));
    if (!move) return;
    historyRef.current = { ...historyRef.current, [pageNumber]: move.history };
    const next = resultsRef.current.map(r => (r.pageNumber === pageNumber ? applySnapshot(r, move.snapshot) : r));
    resultsRef.current = next;
    setResults(next);
  };

  const handleRedoPage = (pageNumber: number) => {
    const current = resultsRef.current.find(r => r.pageNumber === pageNumber);
    if (!current) return;
    const move = redoHistory(historyRef.current[pageNumber], snapshotOf(current));
    if (!move) return;
    historyRef.current = { ...historyRef.current, [pageNumber]: move.history };
    const next = resultsRef.current.map(r => (r.pageNumber === pageNumber ? applySnapshot(r, move.snapshot) : r));
    resultsRef.current = next;
    setResults(next);
  };

  // The offline math renderer is large: load it only once the option is switched on
  useEffect(() => {
    if (exportMath !== 'prerendered' || mathRendererRef.current) return;
    import('./lib/mathRender.ts')
      .then((mod) => { mathRendererRef.current = mod.renderMathInFragment; })
      .catch((err) => {
        console.error('Could not load the offline math renderer:', err);
        setExportMath('script');
        setError('Offline math rendering is not available, so exports will load MathJax when opened.');
      });
  }, [exportMath]);

  const refreshRecentSessions = async () => {
    if (!isStorageAvailable()) return;
    try {
      setRecentSessions(await listSessions());
    } catch (err) {
      console.warn('Could not list saved sessions:', err);
    }
  };

  // The recent sessions list is read whenever the upload step is shown
  useEffect(() => {
    if (step === 'upload') void refreshRecentSessions();
  }, [step]);

  // A conversion is running (not reading/detecting): unfinished pages are restored as "interrupted"
  const conversionInProgress = isProcessing && step === 'processing' && processingPhase !== 'reading' && processingPhase !== 'detecting';

  // Debounced autosave. Streaming text is not a dependency, so only finished pages,
  // selections and settings trigger a save (at most one per 1.5 s of quiet).
  useEffect(() => {
    if (!sessionId || previews.length === 0 || !isStorageAvailable()) return;
    const timer = setTimeout(() => {
      const record = serializeSession({
        id: sessionId,
        createdAt: sessionCreatedAtRef.current ?? undefined,
        settings: { conversionMode, diagramDetectionMode, detectionEngine, snapToInk, redrawFigures, noteLayoutFormat, stylingOptions, speedPreset, selectedModel, customFileName },
        originalFileName,
        originalFileBase64,
        thumbnail: sessionThumbnail,
        previews,
        manualSelections,
        results: resultsRef.current,
        detectionWarnings: detectionWarningsRef.current,
        inProgress: conversionInProgress,
      });
      sessionCreatedAtRef.current = record.createdAt;
      void saveSession(record).then(async (outcome) => {
        if ((outcome.failed || outcome.droppedOriginal) && !storageWarnedRef.current) {
          storageWarnedRef.current = true;
          setStorageWarning(outcome.failed
            ? 'Autosave failed: browser storage is unavailable or full. Use "Save Project" to keep a copy of this work.'
            : 'Browser storage is almost full, so this session was autosaved without the original PDF. Use "Save Project" to keep a complete copy.');
        }
        // Keep the 10 most recent sessions; once per session is enough
        if (!outcome.failed && prunedForSessionRef.current !== record.id) {
          prunedForSessionRef.current = record.id;
          try {
            await pruneOldSessions(undefined, record.id);
          } catch (err) {
            console.warn('Could not prune old sessions:', err);
          }
        }
      });
    }, 1500);
    return () => clearTimeout(timer);
  }, [
    sessionId, previews, manualSelections, results, detectionWarnings,
    conversionMode, diagramDetectionMode, detectionEngine, snapToInk, redrawFigures, noteLayoutFormat, stylingOptions, speedPreset, selectedModel, customFileName,
    originalFileName, originalFileBase64, sessionThumbnail, conversionInProgress
  ]);

  // Multi-tab guard: announce the open session; warn (non-blocking) when another tab has the same one
  useEffect(() => {
    if (typeof BroadcastChannel === 'undefined') return;
    const channel = new BroadcastChannel('inkaccess');
    broadcastRef.current = channel;
    channel.onmessage = (event: MessageEvent) => {
      const data = event.data as { type?: string; sessionId?: string } | null;
      const current = sessionIdRef.current;
      if (!data || !current || data.sessionId !== current) return;
      if (data.type === 'open') {
        setOtherTabWarning(true);
        // Let the announcing tab know too (no reply to a reply, so this cannot loop)
        channel.postMessage({ type: 'here', sessionId: current });
      } else if (data.type === 'here') {
        setOtherTabWarning(true);
      }
    };
    return () => {
      broadcastRef.current = null;
      channel.close();
    };
  }, []);

  useEffect(() => {
    sessionIdRef.current = sessionId;
    setOtherTabWarning(false);
    if (sessionId) broadcastRef.current?.postMessage({ type: 'open', sessionId });
  }, [sessionId]);

  /** Put a saved session (autosave or project file) back on screen. */
  const applySessionRecord = (record: SessionRecord) => {
    runControllerRef.current?.abort();
    const s = record.settings;
    setConversionMode(s.conversionMode);
    setDiagramDetectionMode(s.diagramDetectionMode);
    setDetectionEngine(s.detectionEngine);
    setSnapToInk(s.snapToInk);
    setRedrawFigures(s.redrawFigures);
    setNoteLayoutFormat(s.noteLayoutFormat);
    setStylingOptions(s.stylingOptions);
    setSpeedPreset(s.speedPreset);
    setSelectedModel(s.selectedModel);
    setCustomFileName(s.customFileName);
    setOriginalFileName(record.originalFileName);
    setOriginalFileBase64(record.originalFileBase64 ?? null);
    setOriginalFile(null);
    setPreviews(record.previews);
    setManualSelections(record.manualSelections);
    detectionWarningsRef.current = record.detectionWarnings ?? {};
    setDetectionWarnings(record.detectionWarnings ?? {});
    const restored = restoredStatus(record.results, record.previews, Boolean(record.inProgress));
    resultsRef.current = restored;
    setResults(restored);
    historyRef.current = {};
    setMathErrorCounts({});
    setStreamingTexts({});
    setProgress({ current: 0, total: 0 });
    setIsProcessing(false);
    setError(null);
    setSessionThumbnail(record.thumbnail ?? null);
    sessionCreatedAtRef.current = record.createdAt;
    setSessionId(record.id);
    setStep(restored.length > 0 ? 'results' : 'select');
  };

  const handleOpenSession = async (id: string) => {
    try {
      const record = await loadSession(id);
      if (!record) {
        setError('That saved session no longer exists.');
        void refreshRecentSessions();
        return;
      }
      applySessionRecord(record);
    } catch (err) {
      console.error('Could not open the saved session:', err);
      setError(err instanceof SessionFormatError ? err.message : formatErrorMessage(err, 'Could not open the saved session.'));
    }
  };

  const handleDeleteSession = async (id: string) => {
    try {
      await deleteSession(id);
      if (id === sessionIdRef.current) setSessionId(null);
    } catch (err) {
      console.error('Could not delete the saved session:', err);
      setError(formatErrorMessage(err, 'Could not delete the saved session.'));
    }
    void refreshRecentSessions();
  };

  const handleOpenProjectFile = async (file: File) => {
    try {
      const record = parseProjectJson(await file.text());
      applySessionRecord(record);
    } catch (err) {
      console.error('Could not open the project file:', err);
      setError(err instanceof SessionFormatError
        ? `${file.name}: ${err.message}`
        : `${file.name}: ${formatErrorMessage(err, 'Could not read the project file.')}`);
    }
  };

  /** "Save Project": download the current session as `<name>.inkaccess.json`. */
  const handleSaveProject = () => {
    let id = sessionId;
    if (!id) {
      id = createSessionId();
      sessionCreatedAtRef.current = Date.now();
      setSessionId(id);
    }
    const record = serializeSession({
      id,
      createdAt: sessionCreatedAtRef.current ?? undefined,
      settings: { conversionMode, diagramDetectionMode, detectionEngine, snapToInk, redrawFigures, noteLayoutFormat, stylingOptions, speedPreset, selectedModel, customFileName },
      originalFileName,
      originalFileBase64,
      thumbnail: sessionThumbnail,
      previews,
      manualSelections,
      results: resultsRef.current,
      detectionWarnings: detectionWarningsRef.current,
    });
    const blob = new Blob([toProjectJson(record)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = projectFileName(sessionName(customFileName, originalFileName));
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  const beginRun = (): AbortController => {
    runControllerRef.current?.abort();
    const controller = new AbortController();
    runControllerRef.current = controller;
    setIsStopping(false);
    setWaitInfo(null);
    return controller;
  };

  const endRun = (controller: AbortController) => {
    if (runControllerRef.current === controller) {
      runControllerRef.current = null;
    }
    setWaitInfo(null);
    setIsStopping(false);
  };

  const handleStop = () => {
    if (runControllerRef.current && !runControllerRef.current.signal.aborted) {
      setIsStopping(true);
      runControllerRef.current.abort();
    }
  };

  const makeRequestOptions = (signal: AbortSignal): RequestOptions => ({
    signal,
    onWait: (seconds, attempt) => {
      setWaitInfo({ until: Date.now() + seconds * 1000, attempt });
    },
  });

  const waitRemainingSeconds = waitInfo ? Math.max(0, Math.ceil((waitInfo.until - Date.now()) / 1000)) : 0;

  // Visible Stop control for any running conversion / detection / edit
  const renderStopButton = (label = 'Stop') => (
    <button
      type="button"
      onClick={handleStop}
      disabled={isStopping}
      aria-label={isStopping ? 'Stopping the current run' : `${label} the current run`}
      className="flex items-center gap-2 bg-red-500/10 hover:bg-red-500/20 disabled:opacity-60 text-red-300 px-4 py-2 rounded-full text-[10px] font-black uppercase tracking-widest border border-red-500/30 transition-all"
    >
      {isStopping ? <Loader2 className="w-3 h-3 animate-spin" aria-hidden="true" /> : <Square className="w-3 h-3 fill-red-300" aria-hidden="true" />}
      {isStopping ? 'Stopping…' : label}
    </button>
  );

  // "Waiting 12 s…" while a rate-limit / overload backoff is in progress
  const renderWaitNotice = () => (
    waitInfo && waitRemainingSeconds > 0 ? (
      <span role="status" className="flex items-center gap-1.5 text-[10px] font-black uppercase tracking-widest text-amber-300 bg-amber-500/10 border border-amber-500/30 px-3 py-1.5 rounded-full">
        <Clock className="w-3 h-3" aria-hidden="true" />
        Waiting {waitRemainingSeconds} s… (retry {waitInfo.attempt})
      </span>
    ) : null
  );

  useEffect(() => {
    setActiveSelectedModel(selectedModel);
  }, [selectedModel]);

  useEffect(() => {
    let timer: any = null;
    if (isProcessing) {
      timer = setInterval(() => {
        setElapsedSeconds(prev => prev + 1);
      }, 1000);
    } else {
      if (timer) clearInterval(timer);
    }
    return () => {
      if (timer) clearInterval(timer);
    };
  }, [isProcessing]);

  useEffect(() => {
    fetch('/api/gemini/status')
      .then(async (res) => {
        if (!res.ok) return { live: false };
        const text = await res.text();
        return safeJsonParse<{ live?: boolean }>(text, { live: false });
      })
      .then((data) => {
        setIsGeminiLive(Boolean(data?.live));
      })
      .catch(() => {
        setIsGeminiLive(false);
      });
  }, []);

  const renderMathInModal = () => {
    if (modalPreviewRef.current) {
      setIsTypesetting(true);
      typesetMath([modalPreviewRef.current])
        .catch((err) => console.warn('MathJax typesetting failed:', err))
        .finally(() => {
          setIsTypesetting(false);
        });
    }
  };

  // Returns the merged selections, or null when the run was stopped by the user.
  // A page whose detection fails gets no selections plus a warning instead of aborting the run.
  const handleAutoDetectAll = async (targetPreviews?: PagePreview[]): Promise<Record<number, ManualSelection[]> | null> => {
    const activePreviews = targetPreviews || previews;
    if (activePreviews.length === 0) return {};

    const controller = beginRun();
    const { signal } = controller;
    const requestOptions = makeRequestOptions(signal);

    setIsProcessing(true);
    setProcessingPhase('detecting');
    setProgress({ current: 0, total: activePreviews.length });

    // A fresh upload (targetPreviews given) must not inherit selections from a previous document
    const newManualSelections: Record<number, ManualSelection[]> = targetPreviews ? {} : { ...manualSelections };
    const newWarnings: Record<number, string> = targetPreviews ? {} : { ...detectionWarningsRef.current };

    try {
      const CONCURRENCY_LIMIT = 2;
      let completedCount = 0;

      const detectSinglePage = async (preview: PagePreview) => {
        try {
          // Model detection (compressed internally) cross-checked with the page ink, or ink only
          const { selections, warning } = await detectPageDiagrams(preview.imageBase64, detectionEngine, requestOptions);
          newManualSelections[preview.pageNumber] = selections;
          if (warning) newWarnings[preview.pageNumber] = warning;
          else delete newWarnings[preview.pageNumber];
        } catch (err) {
          if (signal.aborted || isAbortError(err)) return; // stopped: leave this page untouched
          console.error(`Auto-detection failed for page ${preview.pageNumber}:`, err);
          newManualSelections[preview.pageNumber] = [];
          newWarnings[preview.pageNumber] = formatErrorMessage(err, 'Diagram detection failed for this page.');
        }
        completedCount++;
        setProgress({ current: completedCount, total: activePreviews.length });
      };

      for (let i = 0; i < activePreviews.length; i += CONCURRENCY_LIMIT) {
        if (signal.aborted) break;
        const batch = activePreviews.slice(i, i + CONCURRENCY_LIMIT);
        await Promise.all(batch.map(preview => detectSinglePage(preview)));
        if (i + CONCURRENCY_LIMIT < activePreviews.length) {
          await delay(350, signal).catch(() => { }); // Pacing delay to avoid rate limit spikes
        }
      }

      // Keep whatever finished, even when stopped part-way
      setManualSelections(newManualSelections);
      detectionWarningsRef.current = newWarnings;
      setDetectionWarnings(newWarnings);

      const failedCount = activePreviews.filter(p => newWarnings[p.pageNumber] && (newManualSelections[p.pageNumber] || []).length === 0).length;
      if (!signal.aborted && failedCount === activePreviews.length) {
        setError(`Auto-detection failed on every page: ${newWarnings[activePreviews[0].pageNumber]} You can select diagrams manually.`);
      }

      return signal.aborted ? null : newManualSelections;
    } finally {
      setIsProcessing(false);
      endRun(controller);
    }
  };

  useEffect(() => {
    const handleError = (event: ErrorEvent) => {
      console.error('Global error caught:', event.error || event.message);
      if (event.message === 'Script error.') {
        console.warn('A cross-origin script error occurred. Check CORS headers on external scripts.');
      }
    };
    window.addEventListener('error', handleError);
    return () => window.removeEventListener('error', handleError);
  }, []);

  // MathJax is bundled (mathjax-full): make sure the shim is installed, no script is loaded
  useEffect(() => {
    installMathJax();
  }, []);

  // Re-typeset MathJax when results or viewMode changes, then count formulas that failed to parse
  useEffect(() => {
    if (results.length === 0 || viewMode !== 'preview') return;
    let cancelled = false;
    setIsTypesetting(true);
    typesetMath()
      .catch((err) => console.warn('MathJax typesetting failed:', err))
      .finally(() => {
        setIsTypesetting(false);
        if (cancelled) return;
        const counts: Record<number, number> = {};
        document.querySelectorAll<HTMLElement>('[id^="page-card-"]').forEach((card) => {
          const page = Number(card.id.slice('page-card-'.length));
          if (!Number.isFinite(page)) return;
          // One count per formula (the assistive MathML copy is inside the same container)
          counts[page] = Array.from(card.querySelectorAll('mjx-container'))
            .filter((c) => c.querySelector('[data-mml-node="merror"], mjx-merror, merror'))
            .length;
        });
        setMathErrorCounts((prev) => (sameCounts(prev, counts) ? prev : counts));
      });
    return () => { cancelled = true; };
  }, [results, viewMode]);

  // One PDF, or one or more images (one page per image, sorted by file name)
  const processFiles = async (files: File[]) => {
    const plan = planUpload(files);
    if (plan.error || !plan.kind || plan.files.length === 0) {
      setError(plan.error ?? 'Please upload a PDF or images.');
      return;
    }
    const isImageUpload = plan.kind === 'image';
    const file = plan.files[0];
    const rejectedNote = plan.rejected.length > 0
      ? `Skipped ${plan.rejected.map(r => `${r.file.name} (${r.reason.toLowerCase()})`).join(', ')}.`
      : null;

    setIsProcessing(true);
    setStep('processing');
    setProcessingPhase('reading');
    setError(rejectedNote);
    setResults([]);
    setManualSelections({});
    historyRef.current = {};
    setMathErrorCounts({});
    detectionWarningsRef.current = {};
    setDetectionWarnings({});
    setOriginalFileName(isImageUpload ? uploadDisplayName(plan.files) : file.name);
    setOriginalFile(isImageUpload ? null : file);
    setOriginalFileBase64(null);
    // Old pages must not be autosaved under the new session id
    setPreviews([]);
    // Every new upload is a new autosaved session
    sessionCreatedAtRef.current = Date.now();
    setSessionThumbnail(null);
    setSessionId(createSessionId());

    try {
      const pagePreviews: PagePreview[] = [];
      if (isImageUpload) {
        // Images: no original PDF to embed; each image becomes one page
        const totalPages = plan.files.length;
        const unreadable: string[] = [];
        setProgress({ current: 0, total: totalPages });
        for (let i = 0; i < totalPages; i++) {
          try {
            let pageImage = await imageFileToPage(plan.files[i]);
            if (cleanupImages) pageImage = await cleanupPageImage(pageImage.imageBase64);
            pagePreviews.push({
              pageNumber: pagePreviews.length + 1,
              imageBase64: pageImage.imageBase64,
              width: pageImage.width,
              height: pageImage.height
            });
          } catch (imgErr) {
            console.error(`Could not read image ${plan.files[i].name}:`, imgErr);
            unreadable.push(plan.files[i].name);
          }
          setProgress({ current: i + 1, total: totalPages });
        }
        if (pagePreviews.length === 0) {
          throw new Error('None of the selected images could be read.');
        }
        if (unreadable.length > 0) {
          setError([rejectedNote, `Could not read ${unreadable.join(', ')}.`].filter(Boolean).join(' '));
        }
      } else {
        // Store original file as base64 for embedding in the final HTML
        const reader = new FileReader();
        reader.onload = (e) => {
          const base64 = e.target?.result as string;
          setOriginalFileBase64(base64);
        };
        reader.readAsDataURL(file);

        const arrayBuffer = await file.arrayBuffer();
        const pdf = await pdfjsLib.getDocument({ data: arrayBuffer }).promise;
        const totalPages = pdf.numPages;
        setProgress({ current: 0, total: totalPages });

        for (let i = 1; i <= totalPages; i++) {
          const page = await pdf.getPage(i);
          const viewport = page.getViewport({ scale: 2.0 });
          const canvas = document.createElement('canvas');
          const context = canvas.getContext('2d');
          canvas.height = viewport.height;
          canvas.width = viewport.width;
          // @ts-ignore - pdfjs-dist types can be tricky between versions
          await page.render({ canvasContext: context!, viewport }).promise;

          pagePreviews.push({
            pageNumber: i,
            imageBase64: canvas.toDataURL('image/png'),
            width: viewport.width,
            height: viewport.height
          });
          setProgress({ current: i, total: totalPages });
        }
      }

      setPreviews(pagePreviews);
      // Small page-1 preview for the recent sessions list
      if (pagePreviews[0]) {
        compressImage(pagePreviews[0].imageBase64, 160, 0.6)
          .then((thumb) => setSessionThumbnail(thumb))
          .catch(() => { /* the list falls back to an icon */ });
      }

      if (isImageUpload) {
        // Photos often need rotating / cleaning first: always review the pages before converting
        setStep('select');
      } else if (conversionMode === 'inline-diagrams') {
        if (diagramDetectionMode === 'auto') {
          try {
            const selections = await handleAutoDetectAll(pagePreviews);
            if (selections) {
              await startConversion(selections, pagePreviews);
            } else {
              // Stopped during detection: let the user review what was found so far
              setStep('select');
            }
          } catch (autoErr) {
            console.warn('Auto-detection error, remaining on select step:', autoErr);
            setStep('select');
          }
        } else {
          setStep('select');
        }
      } else {
        // Text only - skip review and go straight to conversion
        await startConversion({}, pagePreviews);
      }
    } catch (err) {
      console.error(err);
      setError(isImageUpload
        ? formatErrorMessage(err, 'An error occurred while reading the images. Please try again.')
        : 'An error occurred while reading the PDF. Please try again.');
    } finally {
      setIsProcessing(false);
    }
  };

  // Review step: rotate a page 90° clockwise. Its selections are cleared (coordinates no longer match).
  const handleRotatePreview = async (pageNumber: number) => {
    const preview = previews.find(p => p.pageNumber === pageNumber);
    if (!preview) return;
    try {
      const rotated = await rotatePageImage(preview.imageBase64, 90);
      setPreviews(prev => prev.map(p => p.pageNumber === pageNumber
        ? { ...p, imageBase64: rotated.imageBase64, width: rotated.width, height: rotated.height }
        : p));
      setManualSelections(prev => {
        const next = { ...prev };
        delete next[pageNumber];
        return next;
      });
    } catch (err) {
      setError(formatErrorMessage(err, 'This page could not be rotated.'));
    }
  };

  // Review step: flatten uneven lighting and boost contrast (local, no AI)
  const handleCleanupPreview = async (pageNumber: number) => {
    const preview = previews.find(p => p.pageNumber === pageNumber);
    if (!preview) return;
    try {
      const cleaned = await cleanupPageImage(preview.imageBase64);
      setPreviews(prev => prev.map(p => p.pageNumber === pageNumber
        ? { ...p, imageBase64: cleaned.imageBase64, width: cleaned.width, height: cleaned.height }
        : p));
    } catch (err) {
      setError(formatErrorMessage(err, 'This page could not be cleaned up.'));
    }
  };

  // `onlyPages` re-runs just those pages (e.g. "Retry failed pages") and keeps every other result.
  const startConversion = async (
    providedSelections?: Record<number, ManualSelection[]>,
    providedPreviews?: PagePreview[],
    options: { onlyPages?: number[] } = {}
  ) => {
    const allPreviews = providedPreviews || previews;
    const onlyPages = options.onlyPages;
    const activePreviews = onlyPages
      ? allPreviews.filter(p => onlyPages.includes(p.pageNumber))
      : allPreviews;
    if (activePreviews.length === 0) return;

    const controller = beginRun();
    const { signal } = controller;
    const requestOptions = makeRequestOptions(signal);

    // Previous successful results: a page that fails on re-conversion keeps its old result.
    const previousByPage = new Map<number, PageResult>();
    for (const r of resultsRef.current) {
      if (r.status === 'ok') previousByPage.set(r.pageNumber, r);
    }
    const runResults = new Map<number, PageResult>();
    if (onlyPages) {
      for (const r of resultsRef.current) runResults.set(r.pageNumber, r);
    }
    const upsertResult = (result: PageResult) => {
      runResults.set(result.pageNumber, result);
      const sorted = Array.from(runResults.values()).sort((a, b) => a.pageNumber - b.pageNumber);
      resultsRef.current = sorted;
      setResults(sorted);
    };
    const settledPages = new Set<number>();

    setIsProcessing(true);
    setStep('processing');
    setProcessingPhase('converting');
    setError(null);
    if (!onlyPages) {
      setResults([]);
      resultsRef.current = [];
      setStreamingTexts({});
      setElapsedSeconds(0);
    }
    if (activePreviews[0]) {
      setActiveStreamingPage(activePreviews[0].pageNumber);
    }

    try {
      let completedCount = 0;
      const totalPages = activePreviews.length;
      setProgress({ current: 0, total: totalPages });

      const CONCURRENCY_LIMIT = speedPreset === 'turbo'
        ? (selectedModel === 'gemini-3.1-flash-lite' ? 3 : 2)
        : 2;

      const convertSinglePage = async (preview: PagePreview) => {
        const i = preview.pageNumber;
        const selections = (providedSelections || manualSelections)[i] || [];
        const pageWarnings: string[] = [];
        if (detectionWarningsRef.current[i]) {
          pageWarnings.push(`Diagram detection failed: ${detectionWarningsRef.current[i]}`);
        }

        const result = await convertPage(preview, {
          conversionMode,
          speedPreset,
          selections,
          initialWarnings: pageWarnings,
          snapToInk,
          redrawFigures,
          requestOptions,
          onStream: (text) => setStreamingTexts(prev => ({ ...prev, [i]: text })),
          onPhase: setProcessingPhase
        });

        // Re-converting a finished page: keep the previous version for undo
        if (onlyPages && result.status === 'ok') recordHistory(previousByPage.get(i));
        // 2. Streaming Results (Incremental UI)
        upsertResult(result);
        settledPages.add(i);
        completedCount++;
        setProgress({ current: completedCount, total: totalPages });
      };

      // Per-page failure isolation: one bad page never aborts the rest of the run
      const processSinglePage = async (preview: PagePreview) => {
        const i = preview.pageNumber;
        try {
          await convertSinglePage(preview);
        } catch (err) {
          if (signal.aborted || isAbortError(err)) return; // handled after the loop as "cancelled"
          console.error(`Conversion failed for page ${i}:`, err);
          const message = formatErrorMessage(err, 'This page could not be converted.');
          const previous = previousByPage.get(i);
          if (previous) {
            const otherWarnings = (previous.warnings || []).filter(w => !w.startsWith('Re-conversion failed'));
            upsertResult({
              ...previous,
              warnings: [...otherWarnings, `Re-conversion failed, showing the previous result: ${message}`]
            });
          } else {
            upsertResult({
              pageNumber: i,
              imageBase64: preview.imageBase64,
              htmlContent: '',
              accessibilityIssues: [],
              diagrams: [],
              status: 'error',
              error: message
            });
          }
          settledPages.add(i);
          completedCount++;
          setProgress({ current: completedCount, total: totalPages });
        }
      };

      for (let i = 0; i < activePreviews.length; i += CONCURRENCY_LIMIT) {
        if (signal.aborted) break;
        const batch = activePreviews.slice(i, i + CONCURRENCY_LIMIT);
        await Promise.all(batch.map(p => processSinglePage(p)));
        if (i + CONCURRENCY_LIMIT < activePreviews.length) {
          await delay(350, signal).catch(() => { }); // Pacing delay to avoid rate limit spikes
        }
      }

      // Stopped: pages that never finished are "cancelled" (or keep their previous result)
      if (signal.aborted) {
        for (const preview of activePreviews) {
          if (settledPages.has(preview.pageNumber)) continue;
          const previous = previousByPage.get(preview.pageNumber);
          upsertResult(previous ?? {
            pageNumber: preview.pageNumber,
            imageBase64: preview.imageBase64,
            htmlContent: '',
            accessibilityIssues: [],
            diagrams: [],
            status: 'cancelled',
            error: 'Cancelled before this page finished.'
          });
        }
      }

      const finalResults = Array.from(runResults.values());
      const anyOk = finalResults.some(r => r.status === 'ok');
      if (anyOk) {
        setStep('results');
      } else if (signal.aborted) {
        if (conversionMode === 'inline-diagrams') {
          setStep('select');
        } else {
          // Stay in the studio; its error panel offers Retry / Start over
          setError('Conversion cancelled before any page finished.');
        }
      } else {
        // Every page failed: show the error cards so the user can retry them
        const firstError = finalResults.find(r => r.status === 'error')?.error;
        setStep('results');
        setError(`No page could be converted. ${firstError || ''}`.trim());
      }
    } catch (err) {
      console.error(err);
      setError(formatErrorMessage(err, 'An error occurred while processing the PDF. Please try again.'));
    } finally {
      setIsProcessing(false);
      endRun(controller);
    }
  };

  const handleApplyChanges = async (userRequest: string, pageNumber: number | 'all' = 'all') => {
    if (results.length === 0) return;

    const controller = beginRun();
    const { signal } = controller;
    const requestOptions = makeRequestOptions(signal);

    setIsProcessing(true);
    setProcessingPhase('cleaning'); // Re-using cleaning phase for refinement
    setError(null);

    const updatedResults = [...results];
    const failures: Array<{ pageNumber: number; message: string }> = [];

    try {
      // Process each page's HTML content with the user's request
      const processPageEdit = async (index: number) => {
        const currentResult = updatedResults[index];

        // Skip if we are targeting a specific page and this isn't it
        if (pageNumber !== 'all' && currentResult.pageNumber !== pageNumber) {
          return;
        }
        // Failed/cancelled pages have no content to edit
        if (currentResult.status !== 'ok') {
          return;
        }
        if (signal.aborted) return;

        // Markdown is the source of truth; legacy pages without it send their HTML instead
        const prompt = buildApplyChangesPrompt(userRequest, currentResult.markdown ?? currentResult.htmlContent);

        const otherWarnings = (currentResult.warnings || []).filter(
          w => !w.startsWith('Requested change failed') && !w.startsWith('The edited output repeated') && !w.startsWith('The edit removed')
        );
        try {
          const response = await generateContentWithRetry({
            contents: [{ parts: [{ text: prompt }] }]
          }, requestOptions);

          let responseText = response.text || '';
          const editWarnings: string[] = [];
          if (isLooping(responseText)) {
            responseText = trimRepetition(responseText);
            editWarnings.push('The edited output repeated itself and was trimmed. Please check the end of this page.');
          }

          let newMarkdown = cleanModelMarkdown(responseText);
          // An empty answer would wipe the page; treat it as a failure so the previous version is kept
          if (!newMarkdown) throw new Error('The model returned an empty response.');
          // Diagrams whose [[FIGURE n]] marker the edit dropped are put back at the end of the page
          const restored = restoreMissingFigures(
            newMarkdown,
            currentResult.diagrams.map(d => ({ index: parseDiagramIndex(d.id), description: d.alt }))
          );
          newMarkdown = restored.markdown;
          if (restored.restored > 0) {
            editWarnings.push(`The edit removed ${restored.restored} diagram${restored.restored === 1 ? '' : 's'}; ${restored.restored === 1 ? 'it was' : 'they were'} put back at the end of the page. Please check the position.`);
          }
          const newHtml = buildPageHtml(newMarkdown, conversionMode);

          // Update the result in the array
          const warnings = [...otherWarnings, ...editWarnings];
          updatedResults[index] = {
            ...currentResult,
            markdown: newMarkdown,
            htmlContent: newHtml,
            accessibilityIssues: checkAccessibility(newHtml),
            warnings: warnings.length > 0 ? warnings : undefined
          };
        } catch (err) {
          if (signal.aborted || isAbortError(err)) return; // stopped: keep the old HTML silently
          console.error(`Applying changes failed for page ${currentResult.pageNumber}:`, err);
          const message = formatErrorMessage(err, 'The requested change could not be applied.');
          failures.push({ pageNumber: currentResult.pageNumber, message });
          // Keep the old HTML, flag the page
          updatedResults[index] = {
            ...currentResult,
            warnings: [...otherWarnings, `Requested change failed, the previous version was kept: ${message}`]
          };
        }
      };

      // Process pages in small paced batches
      const EDIT_CONCURRENCY = 2;
      for (let i = 0; i < updatedResults.length; i += EDIT_CONCURRENCY) {
        if (signal.aborted) break;
        const batchIndices = [];
        for (let j = i; j < Math.min(i + EDIT_CONCURRENCY, updatedResults.length); j++) {
          batchIndices.push(j);
        }
        await Promise.all(batchIndices.map(idx => processPageEdit(idx)));
        if (i + EDIT_CONCURRENCY < updatedResults.length) {
          await delay(300, signal).catch(() => { });
        }
      }
    } catch (err) {
      console.error(err);
      setError(formatErrorMessage(err, 'An error occurred while applying changes. Please try again.'));
    } finally {
      // Keep every page that finished, even when stopped or partly failed (undoable per page)
      commitResults(updatedResults);
      if (failures.length > 0) {
        const pages = failures.map(f => f.pageNumber).join(', ');
        setError(`The change could not be applied to page${failures.length === 1 ? '' : 's'} ${pages}; the previous version was kept. ${failures[0].message}`);
      }
      setIsProcessing(false);
      endRun(controller);
    }
  };

  // Click-to-edit: a block was saved, split or merged in the preview; rebuild the page HTML (undoable)
  const handleBlockMarkdownChange = (pageNumber: number, markdown: string) => {
    commitResults(prev => prev.map(res => {
      if (res.pageNumber !== pageNumber || res.markdown === markdown) return res;
      const htmlContent = buildPageHtml(markdown, conversionMode);
      return { ...res, markdown, htmlContent, accessibilityIssues: checkAccessibility(htmlContent) };
    }));
  };

  // Review queue fix: move a figure's overlong alt text into the page text after the figure, keep a short alt
  const handleMoveAltToNotes = (pageNumber: number, diagramId: string) => {
    commitResults(prev => prev.map(res => {
      if (res.pageNumber !== pageNumber) return res;
      const diagram = res.diagrams.find(d => d.id === diagramId);
      if (!diagram || !diagram.alt) return res;
      const diagrams = res.diagrams.map(d => d.id === diagramId ? { ...d, alt: shortenedAlt(d) } : d);
      if (res.markdown === undefined) {
        // Legacy HTML-only page: there is no Markdown to put the note in, so only shorten the alt
        return { ...res, diagrams };
      }
      const markdown = insertNoteAfterFigure(res.markdown, parseDiagramIndex(diagramId), diagram.alt);
      const htmlContent = buildPageHtml(markdown, conversionMode);
      return { ...res, diagrams, markdown, htmlContent, accessibilityIssues: checkAccessibility(htmlContent) };
    }));
  };

  const handleDownload = (autoOpen = false, currentResults?: PageResult[]) => {
    // Only successfully converted pages are exported; failed/cancelled pages have no content
    const dataToUse = (currentResults || results).filter(r => r.status === 'ok');
    if (dataToUse.length === 0) return;

    // Extract title from the first line of the first page.
    // Parsed with DOMParser (inert document) so model HTML never executes, then escaped on output.
    const docTitle = extractDocTitle(dataToUse[0].htmlContent);

    // Derive base filename without extension
    const baseFileName = deriveBaseFileName(customFileName, originalFileName);

    const htmlFileName = `${baseFileName}.html`;
    const pdfFileName = `${baseFileName}.pdf`;

    // Offline mode: math is rendered to SVG now, so the file needs no script (renderer preloaded by an effect)
    const renderMath = exportMath === 'prerendered' ? mathRendererRef.current : null;
    if (exportMath === 'prerendered' && !renderMath) {
      setExportNotice('The offline math renderer is still loading. Please try again in a moment.');
      return;
    }

    // Diagram placeholders are replaced with the edited images and model HTML is sanitized inside the builder
    const fullHtml = buildExportHtml({
      pages: dataToUse,
      docTitle,
      conversionMode,
      layout: noteLayoutFormat,
      stylingOptions,
      originalFileBase64,
      pdfFileName,
      math: renderMath ? 'prerendered' : 'script',
      renderMath: renderMath ?? undefined
    });

    const blob = new Blob([fullHtml], { type: 'text/html' });
    const url = URL.createObjectURL(blob);

    if (autoOpen) {
      window.open(url, '_blank');
    } else {
      const link = document.createElement('a');
      link.href = url;
      link.download = htmlFileName;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      URL.revokeObjectURL(url);
    }
  };

  // ---- Other export formats (built from each page's Markdown) ----

  const exportablePages = () => results.filter(r => r.status === 'ok');

  const downloadBlob = (blob: Blob, fileName: string) => {
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = fileName;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  /** ZIP with the main document plus its figure files. */
  const zipWithFigures = (mainName: string, mainText: string, files: ExportFile[]): Blob => {
    const entries: ZipEntry[] = [{ name: mainName, data: utf8(mainText) }];
    for (const f of files) {
      const bytes = dataUrlToBytes(f.dataUrl);
      if (bytes) entries.push({ name: f.path, data: bytes });
    }
    const zip = buildZip(entries);
    return new Blob([zip.buffer as ArrayBuffer], { type: 'application/zip' });
  };

  const handleDownloadMarkdown = (bundle: boolean) => {
    const pages = exportablePages();
    if (pages.length === 0) return;
    const docTitle = extractDocTitle(pages[0].htmlContent);
    const baseName = deriveBaseFileName(customFileName, originalFileName);
    const { markdown, files } = buildMarkdownExport({ pages, docTitle, conversionMode, figures: bundle ? 'files' : 'data-uri' });
    if (bundle && files.length > 0) {
      downloadBlob(zipWithFigures(`${baseName}.md`, markdown, files), `${baseName}.zip`);
    } else {
      downloadBlob(new Blob([markdown], { type: 'text/markdown;charset=utf-8' }), `${baseName}.md`);
    }
    setExportNotice(null);
  };

  const handleDownloadLatex = () => {
    const pages = exportablePages();
    if (pages.length === 0) return;
    const docTitle = extractDocTitle(pages[0].htmlContent);
    const baseName = deriveBaseFileName(customFileName, originalFileName);
    const { tex, files } = buildLatexExport({ pages, docTitle, conversionMode });
    if (files.length > 0) {
      downloadBlob(zipWithFigures(`${baseName}.tex`, tex, files), `${baseName}_latex.zip`);
    } else {
      downloadBlob(new Blob([tex], { type: 'application/x-tex;charset=utf-8' }), `${baseName}.tex`);
    }
    setExportNotice(null);
  };

  /** Body-only HTML with inline styles for Canvas / other LMS editors (null when nothing to export). */
  const buildLmsHtml = (): string | null => {
    const pages = exportablePages();
    if (pages.length === 0) return null;
    const renderMath = exportMath === 'prerendered' ? mathRendererRef.current : null;
    if (exportMath === 'prerendered' && !renderMath) {
      setExportNotice('The offline math renderer is still loading. Please try again in a moment.');
      return null;
    }
    return buildLmsSnippet({
      pages,
      docTitle: extractDocTitle(pages[0].htmlContent),
      conversionMode,
      stylingOptions,
      renderMath: renderMath ?? undefined,
    });
  };

  const handleCopyLms = async () => {
    const html = buildLmsHtml();
    if (!html) return;
    try {
      await navigator.clipboard.writeText(html);
      setExportNotice('LMS HTML copied. Paste it into the HTML editor of your LMS page.');
    } catch (err) {
      setError(formatErrorMessage(err, 'Could not copy to the clipboard. Use "LMS HTML file" instead.'));
    }
  };

  const handleDownloadLms = () => {
    const html = buildLmsHtml();
    if (!html) return;
    const baseName = deriveBaseFileName(customFileName, originalFileName);
    downloadBlob(new Blob([html], { type: 'text/html;charset=utf-8' }), `${baseName}_lms.html`);
    setExportNotice(null);
  };

  return (
    <div className="min-h-screen bg-[#0a0a0a] text-[#f5f5f4] font-sans selection:bg-emerald-500/30">
      {/* Header */}
      <header role="banner" className="border-b border-white/10 bg-black/50 backdrop-blur-xl sticky top-0 z-50">
        <div className="max-w-[1800px] mx-auto px-8 h-20 flex items-center justify-between">
          <div className="flex items-center gap-4">
            <div className="relative group">
              <div className="w-12 h-12 bg-emerald-500 rounded-2xl flex items-center justify-center shadow-2xl shadow-emerald-500/20 rotate-3 group-hover:rotate-0 transition-transform">
                <FileText className="text-black w-7 h-7" />
              </div>
              <div className="absolute -top-1 -right-1 bg-white text-black text-[8px] font-black px-1 rounded border border-black/10 shadow-sm">
                MIT
              </div>
            </div>
            <div>
              <h1 className="font-bold text-2xl tracking-tighter italic">InkAccess 🖋️</h1>
              <div className="flex items-center gap-2">
                <p className="text-[10px] text-stone-400 font-bold uppercase tracking-[0.2em]">Accessible HTML Generator</p>
                <span className="text-[8px] text-emerald-500 font-black px-1.5 py-0.5 bg-emerald-500/10 rounded border border-emerald-500/20 ml-1">v2.5.0</span>
                <div className="flex items-center gap-1.5 ml-2 bg-white/5 px-2 py-0.5 rounded-full border border-white/10">
                  <div className={cn("w-1.5 h-1.5 rounded-full animate-pulse", isGeminiLive ? "bg-emerald-500" : "bg-red-500")} />
                  <span className="text-[8px] text-stone-300 font-black uppercase tracking-tighter">
                    {isGeminiLive ? "Live" : "Offline"}
                  </span>
                </div>
                <div className="hidden sm:flex items-center gap-1.5 ml-1 bg-emerald-500/10 px-2 py-0.5 rounded-full border border-emerald-500/20">
                  <Cpu className="w-2.5 h-2.5 text-emerald-400" />
                  <span className="text-[8px] text-emerald-300 font-bold uppercase tracking-tight">
                    {selectedModel === 'gemini-3.1-flash-lite' ? '3.1 Flash Lite' : selectedModel === 'gemini-3.8-flash' ? '3.8 Flash' : '3.8 Pro'}
                  </span>
                </div>
                <span className="text-[8px] text-stone-500 font-bold uppercase tracking-widest ml-2 border-l border-white/10 pl-2">
                  MIT License • © 2026 Mahesh Sunkula
                </span>
              </div>
            </div>
          </div>

          <div className="flex items-center gap-6">
            <button
              onClick={() => setShowDocumentation(true)}
              className="flex items-center gap-2 text-stone-400 hover:text-white transition-colors text-xs font-black uppercase tracking-widest"
            >
              <HelpCircle className="w-4 h-4" />
              Documentation
            </button>

            {step === 'results' && (
              <div className="flex items-center gap-4">
                <div className="flex flex-col items-end mr-4">
                  <label htmlFor="filename" className="text-[10px] font-bold uppercase tracking-widest text-stone-500 mb-1">File Name</label>
                  <input
                    id="filename"
                    type="text"
                    placeholder="Enter file name..."
                    value={customFileName}
                    onChange={(e) => setCustomFileName(e.target.value)}
                    className="bg-white/5 border border-white/10 rounded-lg px-3 py-1.5 text-sm focus:outline-none focus:border-emerald-500/50 transition-colors w-48"
                  />
                </div>
                <button
                  onClick={() => {
                    runControllerRef.current?.abort();
                    setStep('upload');
                    setResults([]);
                    setPreviews([]);
                    setManualSelections({});
                    detectionWarningsRef.current = {};
                    setDetectionWarnings({});
                    setIsProcessing(false);
                    setProgress({ current: 0, total: 0 });
                    setCustomFileName('');
                    historyRef.current = {};
                    setMathErrorCounts({});
                    // Start fresh: the finished session stays in Recent Sessions
                    setSessionId(null);
                    setSessionThumbnail(null);
                  }}
                  className="flex items-center gap-2 bg-white/5 hover:bg-white/10 text-white px-6 py-2.5 rounded-full font-bold text-sm transition-all border border-white/10"
                >
                  Regenerate
                </button>
                <button
                  onClick={handleSaveProject}
                  aria-label="Save project file (.inkaccess.json) to reopen later"
                  title="Download a .inkaccess.json project file you can reopen later"
                  className="flex items-center gap-2 bg-white/5 hover:bg-white/10 text-white px-6 py-2.5 rounded-full font-bold text-sm transition-all border border-white/10"
                >
                  <Save className="w-4 h-4" aria-hidden="true" />
                  Save Project
                </button>
                <button
                  onClick={() => handleDownload(false)}
                  aria-label="Download converted HTML document"
                  className="flex items-center gap-2 bg-white text-black px-6 py-2.5 rounded-full font-bold text-sm transition-all hover:scale-105 active:scale-95 shadow-xl shadow-white/10"
                >
                  <Download className="w-4 h-4" aria-hidden="true" />
                  Download HTML
                </button>
              </div>
            )}
          </div>
        </div>
      </header>

      <main role="main" aria-busy={isProcessing} className="max-w-[1800px] mx-auto px-8 py-12 space-y-12">
        <div className="flex justify-center -mt-8 mb-4">
          <p className="text-[10px] text-stone-600 font-black uppercase tracking-[0.4em] opacity-40">Licensed under MIT • © 2026 Mahesh Sunkula</p>
        </div>
        {/* Top Section: Info & Upload */}
        <div className="w-full max-w-4xl mx-auto space-y-8">
          {otherTabWarning && (
            <div role="status" className="flex items-start gap-3 bg-amber-500/10 border border-amber-500/30 text-amber-200 rounded-2xl px-5 py-4 text-sm">
              <AlertTriangle className="w-5 h-5 shrink-0 text-amber-400" aria-hidden="true" />
              <span className="flex-1">This session is open in another tab; changes may overwrite each other.</span>
              <button
                type="button"
                onClick={() => setOtherTabWarning(false)}
                className="text-xs font-black text-amber-300 hover:text-white uppercase tracking-widest hover:underline"
              >
                Dismiss
              </button>
            </div>
          )}

          {storageWarning && (
            <div role="status" className="flex items-start gap-3 bg-amber-500/10 border border-amber-500/30 text-amber-200 rounded-2xl px-5 py-4 text-sm">
              <AlertTriangle className="w-5 h-5 shrink-0 text-amber-400" aria-hidden="true" />
              <span className="flex-1">{storageWarning}</span>
              <button
                type="button"
                onClick={() => setStorageWarning(null)}
                className="text-xs font-black text-amber-300 hover:text-white uppercase tracking-widest hover:underline"
              >
                Dismiss
              </button>
            </div>
          )}

          {step === 'upload' && (
            <UploadStep
              conversionMode={conversionMode}
              setConversionMode={setConversionMode}
              customizeSubMode={customizeSubMode}
              setCustomizeSubMode={setCustomizeSubMode}
              diagramDetectionMode={diagramDetectionMode}
              setDiagramDetectionMode={setDiagramDetectionMode}
              noteLayoutFormat={noteLayoutFormat}
              setNoteLayoutFormat={setNoteLayoutFormat}
              selectedModel={selectedModel}
              setSelectedModel={setSelectedModel}
              speedPreset={speedPreset}
              setSpeedPreset={setSpeedPreset}
              setShowDocumentation={setShowDocumentation}
              processFiles={processFiles}
              cleanupImages={cleanupImages}
              setCleanupImages={setCleanupImages}
            />
          )}

          {step === 'upload' && conversionMode === 'inline-diagrams' && diagramDetectionMode === 'auto' && (
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-white/5 border border-white/10 rounded-2xl px-6 py-4">
              <label htmlFor="detection-engine" className="text-[10px] font-black uppercase tracking-[0.2em] text-stone-400">
                Diagram detection
              </label>
              <select
                id="detection-engine"
                value={detectionEngine}
                onChange={(e) => setDetectionEngine(e.target.value as DetectionEngine)}
                className="bg-black/40 border border-white/10 rounded-xl px-4 py-2 text-sm text-white focus:outline-none focus:border-emerald-500/50"
              >
                <option value="gemini-ink">Gemini + ink check (default)</option>
                <option value="ink-only">Ink only (free, no API call)</option>
              </select>
            </div>
          )}

          {step === 'upload' && (
            <RecentSessions
              sessions={recentSessions}
              onOpen={(id) => { void handleOpenSession(id); }}
              onDelete={(id) => { void handleDeleteSession(id); }}
              onOpenProjectFile={(file) => { void handleOpenProjectFile(file); }}
              disabled={isProcessing}
            />
          )}

          {step === 'select' && (
            <div className="space-y-8">
              {isProcessing && diagramDetectionMode === 'auto' && (
                <div className="bg-emerald-500/10 border border-emerald-500/20 rounded-2xl p-4 flex items-center justify-between gap-4">
                  <div className="flex items-center gap-3 animate-pulse">
                    <Loader2 className="w-4 h-4 text-emerald-500 animate-spin" />
                    <span className="text-xs font-bold uppercase tracking-widest text-emerald-400">AI is detecting diagrams...</span>
                  </div>
                  <div className="flex items-center gap-3">
                    {renderWaitNotice()}
                    <span className="text-xs font-black text-emerald-500">{progress.current} / {progress.total}</span>
                    {renderStopButton()}
                  </div>
                </div>
              )}
              <div className="flex items-center justify-between">
                <div>
                  <h2 className="text-3xl font-bold tracking-tight">
                    {conversionMode === 'inline-diagrams' ? 'Identify Diagrams' : 'Review Pages'}
                  </h2>
                  <p className="text-stone-500 mt-2">
                    {conversionMode === 'inline-diagrams'
                      ? (diagramDetectionMode === 'auto'
                        ? 'AI will automatically detect diagrams. You can review and adjust them below.'
                        : 'Use the lasso or rectangle tool to select diagrams on each page.')
                      : 'Review the extracted pages before starting the transcription.'}
                  </p>
                </div>
                <div className="flex items-center gap-4">
                  {conversionMode === 'inline-diagrams' && (
                    <label
                      className="flex items-center gap-2 px-4 py-2.5 bg-white/5 hover:bg-white/10 rounded-full border border-white/10 text-xs font-bold uppercase tracking-widest text-stone-300 cursor-pointer transition-all"
                      title="After conversion, ask AI for a clean SVG drawing of each figure. Low-confidence drawings keep the original image and are listed in the review queue. The original sketch is always kept."
                    >
                      <input
                        type="checkbox"
                        checked={redrawFigures}
                        onChange={(e) => setRedrawFigures(e.target.checked)}
                        className="accent-emerald-500"
                      />
                      Redraw figures as SVG (beta)
                    </label>
                  )}
                  {conversionMode === 'inline-diagrams' && (
                    <button
                      onClick={() => setManualSelections({})}
                      className="p-3 bg-white/5 hover:bg-red-500/20 text-stone-400 hover:text-red-400 rounded-full transition-all border border-white/10"
                      title="Clear All Selections"
                    >
                      <Trash2 className="w-5 h-5" />
                    </button>
                  )}
                  {conversionMode === 'inline-diagrams' && diagramDetectionMode === 'auto' && (
                    <button
                      onClick={async () => {
                        const selections = await handleAutoDetectAll();
                        // null = stopped by the user: stay here to review what was found
                        if (selections) {
                          await startConversion(selections);
                        }
                      }}
                      disabled={isProcessing}
                      className="flex items-center gap-2 bg-white/5 hover:bg-white/10 text-white px-6 py-3 rounded-full font-bold text-sm transition-all border border-white/10"
                    >
                      <Wand2 className={cn("w-4 h-4", isProcessing && "animate-spin")} />
                      Auto-Detect All
                    </button>
                  )}
                  <button
                    onClick={() => startConversion()}
                    disabled={isProcessing}
                    className="flex items-center gap-2 bg-emerald-500 text-black px-8 py-3 rounded-full font-bold text-sm transition-all hover:scale-105 active:scale-95 shadow-xl shadow-emerald-500/20 disabled:opacity-50 disabled:scale-100"
                  >
                    {isProcessing ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}
                    {isProcessing ? 'Processing...' : 'Start Conversion'}
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-1 gap-12">
                {isProcessing && previews.length === 0 ? (
                  Array.from({ length: 3 }).map((_, i) => (
                    <div key={i} className="bg-white/5 rounded-[32px] p-8 border border-white/10 space-y-6">
                      <div className="flex items-center justify-between">
                        <Skeleton className="h-8 w-32" />
                        <Skeleton className="h-6 w-24" />
                      </div>
                      <Skeleton className="aspect-[3/4] w-full" />
                    </div>
                  ))
                ) : (
                  previews.map((preview) => (
                    <div key={preview.pageNumber} className="bg-white/5 rounded-[32px] p-8 border border-white/10 space-y-6">
                      <div className="flex items-center justify-between">
                        <h3 className="text-xl font-bold">Page {preview.pageNumber}</h3>
                        <div className="flex items-center gap-4">
                          <button
                            type="button"
                            onClick={() => { void handleRotatePreview(preview.pageNumber); }}
                            disabled={isProcessing}
                            title="Rotate 90° clockwise (clears this page's selections)"
                            aria-label={`Rotate page ${preview.pageNumber} 90 degrees clockwise`}
                            className="flex items-center gap-2 px-4 py-1.5 bg-white/5 hover:bg-white/10 text-xs font-bold uppercase tracking-widest rounded-lg border border-white/10 transition-all disabled:opacity-50"
                          >
                            <RotateCw className="w-3 h-3" aria-hidden="true" />
                            Rotate
                          </button>
                          <button
                            type="button"
                            onClick={() => { void handleCleanupPreview(preview.pageNumber); }}
                            disabled={isProcessing}
                            title="Even out lighting and boost contrast (local, no AI)"
                            aria-label={`Clean up lighting on page ${preview.pageNumber}`}
                            className="flex items-center gap-2 px-4 py-1.5 bg-white/5 hover:bg-white/10 text-xs font-bold uppercase tracking-widest rounded-lg border border-white/10 transition-all disabled:opacity-50"
                          >
                            <Sun className="w-3 h-3" aria-hidden="true" />
                            Clean up
                          </button>
                          {conversionMode === 'inline-diagrams' && diagramDetectionMode === 'auto' && (
                            <button
                              onClick={async () => {
                                const controller = beginRun();
                                setIsProcessing(true);
                                try {
                                  const { selections, warning } = await detectPageDiagrams(
                                    preview.imageBase64,
                                    detectionEngine,
                                    makeRequestOptions(controller.signal)
                                  );
                                  setManualSelections(prev => ({
                                    ...prev,
                                    [preview.pageNumber]: selections
                                  }));
                                  const remaining = { ...detectionWarningsRef.current };
                                  if (warning) remaining[preview.pageNumber] = warning;
                                  else delete remaining[preview.pageNumber];
                                  detectionWarningsRef.current = remaining;
                                  setDetectionWarnings(remaining);
                                } catch (err) {
                                  if (!isAbortError(err)) {
                                    console.error(err);
                                    setError(formatErrorMessage(err, 'Failed to auto-detect diagrams on this page.'));
                                  }
                                } finally {
                                  setIsProcessing(false);
                                  endRun(controller);
                                }
                              }}
                              disabled={isProcessing}
                              className="flex items-center gap-2 px-4 py-1.5 bg-white/5 hover:bg-white/10 text-xs font-bold uppercase tracking-widest rounded-lg border border-white/10 transition-all"
                            >
                              <Wand2 className={cn("w-3 h-3", isProcessing && "animate-spin")} />
                              Auto-Detect Page
                            </button>
                          )}
                          {conversionMode === 'inline-diagrams' && (
                            <div className="text-xs font-black uppercase tracking-widest text-stone-500">
                              {manualSelections[preview.pageNumber]?.length || 0} Selections
                            </div>
                          )}
                        </div>
                      </div>
                      {detectionWarnings[preview.pageNumber] && (
                        <div role="alert" className="flex items-start gap-2 bg-amber-500/10 border border-amber-500/30 text-amber-200 rounded-xl px-4 py-3 text-xs">
                          <AlertTriangle className="w-4 h-4 shrink-0 text-amber-400" aria-hidden="true" />
                          <span>
                            Automatic diagram detection failed on this page: {detectionWarnings[preview.pageNumber]} Select diagrams manually or try Auto-Detect Page again.
                          </span>
                        </div>
                      )}
                      {conversionMode === 'inline-diagrams' ? (
                        <ManualDiagramSelector
                          pageImage={preview.imageBase64}
                          selections={manualSelections[preview.pageNumber] || []}
                          onUpdate={(newSelections) => {
                            setManualSelections(prev => ({
                              ...prev,
                              [preview.pageNumber]: newSelections
                            }));
                          }}
                          onError={(err) => setError(err)}
                          snapToInk={snapToInk}
                          onSnapToInkChange={setSnapToInk}
                        />
                      ) : (
                        <div className="relative aspect-[3/4] overflow-hidden rounded-2xl border border-white/10">
                          <img src={preview.imageBase64} alt={`Page ${preview.pageNumber}`} className="w-full h-full object-contain" />
                        </div>
                      )}
                    </div>
                  ))
                )}
              </div>

              <div className="flex justify-center pt-8">
                <button
                  onClick={() => startConversion()}
                  disabled={isProcessing}
                  className="flex items-center gap-3 bg-emerald-500 text-black px-12 py-4 rounded-full font-black text-lg transition-all hover:scale-105 active:scale-95 shadow-2xl shadow-emerald-500/40 disabled:opacity-50 disabled:scale-100"
                >
                  {isProcessing ? <Loader2 className="w-6 h-6 animate-spin" /> : <Wand2 className="w-6 h-6" />}
                  {isProcessing ? 'Processing...' : 'Finalize & Convert'}
                </button>
              </div>
            </div>
          )}

          {step === 'processing' && (
            <ProcessingStudio
              isProcessing={isProcessing}
              processingPhase={processingPhase}
              setStep={setStep}
              previews={previews}
              progress={progress}
              results={results}
              error={error}
              setError={setError}
              selectedModel={selectedModel}
              setSelectedModel={setSelectedModel}
              speedPreset={speedPreset}
              streamingTexts={streamingTexts}
              activeStreamingPage={activeStreamingPage}
              setActiveStreamingPage={setActiveStreamingPage}
              elapsedSeconds={elapsedSeconds}
              processingStreamTab={processingStreamTab}
              setProcessingStreamTab={setProcessingStreamTab}
              renderStopButton={renderStopButton}
              renderWaitNotice={renderWaitNotice}
              startConversion={startConversion}
            />
          )}

          {error && (
            <div role="alert" className="bg-red-500/10 border border-red-500/20 rounded-3xl p-8 flex items-start gap-4">
              <AlertCircle className="w-6 h-6 text-red-500 shrink-0" aria-hidden="true" />
              <div className="flex-1">
                <h3 className="font-bold text-red-500 uppercase tracking-wider text-xs mb-2">
                  {error.includes('Quota') ? 'Daily Quota Limit Exceeded' : 'Error'}
                </h3>
                <p className="text-red-200/90 text-sm font-medium leading-relaxed">{error}</p>
                <div className="flex flex-wrap items-center gap-4 mt-5">
                  {error.includes('Quota') && selectedModel !== 'gemini-3.1-flash-lite' && (
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedModel('gemini-3.1-flash-lite');
                        setError(null);
                      }}
                      className="px-4 py-2 bg-emerald-500 hover:bg-emerald-400 text-black text-xs font-black uppercase tracking-wider rounded-xl transition-all shadow-lg shadow-emerald-500/20 flex items-center gap-2"
                    >
                      <Cpu className="w-3.5 h-3.5" />
                      Switch to Gemini 3.1 Flash Lite
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setError(null)}
                    className="text-xs font-black text-stone-400 hover:text-white uppercase tracking-widest hover:underline transition-colors"
                  >
                    Dismiss
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Bottom Section: Results */}
        <div className="w-full">
          {step === 'results' && results.length > 0 ? (
            <div className="space-y-12">
              <div className="flex items-center justify-between sticky top-24 z-40 bg-black/80 backdrop-blur-md py-6 border-b border-white/10">
                <div className="flex items-center gap-4">
                  <div className="w-12 h-12 bg-emerald-500/10 rounded-2xl flex items-center justify-center border border-emerald-500/20">
                    <CheckCircle2 className="w-6 h-6 text-emerald-500" aria-hidden="true" />
                  </div>
                  <h2 className="text-3xl font-bold tracking-tight">Output Preview</h2>
                  <span className="px-4 py-1.5 bg-emerald-500/10 border border-emerald-500/20 rounded-full text-[10px] font-black uppercase tracking-widest text-emerald-400 shadow-[0_0_15px_rgba(52,211,153,0.1)]">
                    {conversionMode === 'transcription'
                      ? 'Page by Page'
                      : diagramDetectionMode === 'auto'
                        ? 'Inline Diagrams (Auto)'
                        : 'Inline Diagrams (Manual)'}
                  </span>
                  <span className="hidden sm:inline-flex items-center gap-1.5 px-3 py-1.5 bg-white/5 border border-white/10 rounded-full text-[10px] font-bold text-stone-300 uppercase tracking-widest">
                    <Cpu className="w-3 h-3 text-emerald-400" />
                    {selectedModel === 'gemini-3.1-flash-lite' ? '3.1 Flash Lite' : selectedModel === 'gemini-3.8-flash' ? '3.8 Flash' : '3.8 Pro'}
                  </span>
                </div>

                <div className="flex items-center gap-4">
                  {/* Continuous vs Paginated Layout Selector */}
                  <div className="flex bg-white/5 p-1 rounded-full border border-white/10" role="group" aria-label="Layout Format">
                    <button
                      onClick={() => setNoteLayoutFormat('continuous')}
                      className={cn(
                        "flex items-center gap-2 px-5 py-2 rounded-full text-xs font-bold uppercase tracking-widest transition-all",
                        noteLayoutFormat === 'continuous' ? "bg-emerald-400 text-black shadow-md font-black" : "text-stone-400 hover:text-stone-200"
                      )}
                      title="Continuous flow notes layout"
                    >
                      <ScrollText className="w-3.5 h-3.5" />
                      Continuous
                    </button>
                    <button
                      onClick={() => setNoteLayoutFormat('paginated')}
                      className={cn(
                        "flex items-center gap-2 px-5 py-2 rounded-full text-xs font-bold uppercase tracking-widest transition-all",
                        noteLayoutFormat === 'paginated' ? "bg-white text-black shadow-md font-black" : "text-stone-400 hover:text-stone-200"
                      )}
                      title="Page by page paginated layout"
                    >
                      <BookOpen className="w-3.5 h-3.5" />
                      Paginated
                    </button>
                  </div>

                  <div className="flex bg-white/5 p-1.5 rounded-full border border-white/10" role="group" aria-label="View mode">
                    <button
                      aria-pressed={viewMode === 'preview'}
                      onClick={() => setViewMode('preview')}
                      className={cn(
                        "flex items-center gap-2 px-8 py-2.5 rounded-full text-sm font-bold uppercase tracking-widest transition-all",
                        viewMode === 'preview' ? "bg-white text-black shadow-lg" : "text-stone-500 hover:text-stone-300"
                      )}
                    >
                      <Eye className="w-4 h-4" aria-hidden="true" />
                      Preview
                    </button>
                    <button
                      aria-pressed={viewMode === 'code'}
                      onClick={() => setViewMode('code')}
                      className={cn(
                        "flex items-center gap-2 px-8 py-2.5 rounded-full text-sm font-bold uppercase tracking-widest transition-all",
                        viewMode === 'code' ? "bg-white text-black shadow-lg" : "text-stone-500 hover:text-stone-300"
                      )}
                    >
                      <Code className="w-4 h-4" aria-hidden="true" />
                      Note HTML
                    </button>
                    <div className="w-px h-8 bg-white/10 mx-2" />
                    <button
                      onClick={() => setShowFullPreview(true)}
                      className="flex items-center gap-2 px-8 py-2.5 rounded-full text-sm font-bold uppercase tracking-widest transition-all text-stone-500 hover:text-stone-300 hover:bg-white/5"
                    >
                      <Maximize2 className="w-4 h-4" aria-hidden="true" />
                      Preview All
                    </button>
                  </div>
                </div>
              </div>

              {/* Failed / cancelled pages summary with a one-click retry */}
              {(() => {
                const notOk = results.filter(r => r.status !== 'ok');
                if (notOk.length === 0 && !isProcessing) return null;
                return (
                  <div className={cn(
                    "flex flex-col sm:flex-row sm:items-center justify-between gap-4 rounded-3xl p-6 border",
                    notOk.length > 0 ? "bg-red-500/10 border-red-500/20" : "bg-white/5 border-white/10"
                  )}>
                    <div className="flex items-center gap-3">
                      {notOk.length > 0 ? (
                        <AlertCircle className="w-5 h-5 text-red-400 shrink-0" aria-hidden="true" />
                      ) : (
                        <Loader2 className="w-5 h-5 text-emerald-400 animate-spin shrink-0" aria-hidden="true" />
                      )}
                      <p className="text-sm font-medium text-stone-200">
                        {notOk.length > 0
                          ? `${notOk.length} page${notOk.length === 1 ? '' : 's'} not converted (${notOk.map(r => r.pageNumber).join(', ')}). They are left out of the download until converted.`
                          : 'Working…'}
                      </p>
                    </div>
                    <div className="flex items-center gap-3">
                      {renderWaitNotice()}
                      {isProcessing ? renderStopButton() : (
                        <button
                          type="button"
                          onClick={() => startConversion(undefined, undefined, { onlyPages: notOk.map(r => r.pageNumber) })}
                          className="flex items-center gap-2 bg-white/10 hover:bg-white/20 text-white px-5 py-2.5 rounded-full font-bold text-xs uppercase tracking-wider transition-all border border-white/10"
                        >
                          <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
                          Retry failed pages
                        </button>
                      )}
                    </div>
                  </div>
                );
              })()}

              {/* Document-wide review queue (figures, alt text, illegible text, accessibility) */}
              <ReviewQueue results={results} onMoveToNotes={handleMoveAltToNotes} mathErrors={mathErrorMessages(mathErrorCounts)} />

              {/* Styling Options Toggle */}
              <div className="flex justify-end">
                <button
                  onClick={() => setShowStylingPanel(!showStylingPanel)}
                  className={cn(
                    "flex items-center gap-2 px-6 py-2 rounded-full text-[10px] font-black uppercase tracking-widest transition-all border",
                    showStylingPanel
                      ? "bg-indigo-500 text-white border-indigo-400 shadow-lg shadow-indigo-500/20"
                      : "bg-white/5 text-stone-500 border-white/10 hover:bg-white/10"
                  )}
                >
                  <Edit3 className="w-3 h-3" />
                  {showStylingPanel ? 'Hide Styling' : 'Customize Styling'}
                </button>
              </div>

              {showStylingPanel && (
                <StylingPanel
                  options={stylingOptions}
                  onUpdate={(updates) => setStylingOptions(prev => ({ ...prev, ...updates }))}
                />
              )}

              {/* Math Rendering Status & Export Section */}
              <div className="flex flex-col md:flex-row gap-8 items-start justify-between bg-white/5 rounded-[32px] p-8 border border-white/10">
                <div className="space-y-4">
                  <h3 className="text-xs font-black uppercase tracking-[0.2em] text-stone-500">Math Rendering Status</h3>
                  <div className="flex items-center gap-4">
                    {isTypesetting ? (
                      <div className="flex items-center gap-3 px-4 py-2 bg-amber-500/10 text-amber-500 text-xs font-black uppercase tracking-widest rounded-full border border-amber-500/20 animate-pulse">
                        <Loader2 className="w-4 h-4 animate-spin" />
                        Typesetting MathJax...
                      </div>
                    ) : (
                      <div className="flex items-center gap-3 px-4 py-2 bg-emerald-500/10 text-emerald-500 text-xs font-black uppercase tracking-widest rounded-full border border-emerald-500/20">
                        <CheckCircle2 className="w-4 h-4" />
                        MathJax Rendered
                      </div>
                    )}
                    <button
                      onClick={() => handleDownload(true)}
                      className="flex items-center gap-2 px-4 py-2 bg-white/5 hover:bg-white/10 text-white text-xs font-black uppercase tracking-widest rounded-full border border-white/10 transition-all"
                    >
                      <ExternalLink className="w-4 h-4" />
                      Open Full View
                    </button>
                  </div>
                </div>

                <div className="w-full md:w-auto space-y-3">
                  <h3 className="text-xs font-black uppercase tracking-[0.2em] text-stone-500">Export Accessible Document</h3>
                  <div className="flex flex-col sm:flex-row gap-4">
                    <input
                      type="text"
                      placeholder="Enter filename..."
                      value={customFileName}
                      onChange={(e) => setCustomFileName(e.target.value)}
                      className="bg-black/40 border border-white/10 rounded-2xl px-6 py-3 text-sm focus:outline-none focus:border-emerald-500/50 transition-all min-w-[240px]"
                    />
                    <button
                      onClick={() => handleDownload(false)}
                      className="flex items-center justify-center gap-2 px-8 py-3 bg-emerald-600 hover:bg-emerald-500 text-white text-sm font-bold uppercase tracking-widest rounded-2xl transition-all shadow-lg shadow-emerald-500/20"
                    >
                      <Download className="w-4 h-4" />
                      Download HTML
                    </button>
                  </div>
                  <p className="text-[10px] text-stone-400 font-medium">
                    Exports <span className="font-mono text-emerald-400">{deriveBaseFileName(customFileName, originalFileName)}.html</span>
                    {originalFileBase64 && (
                      <> with embedded original PDF link <span className="font-mono text-indigo-400">{deriveBaseFileName(customFileName, originalFileName)}.pdf</span></>
                    )}
                  </p>
                  <label className="flex items-start gap-2 text-xs text-stone-300 cursor-pointer select-none max-w-md">
                    <input
                      type="checkbox"
                      checked={exportMath === 'prerendered'}
                      onChange={(e) => setExportMath(e.target.checked ? 'prerendered' : 'script')}
                      className="mt-0.5 w-4 h-4 accent-emerald-500"
                    />
                    <span>
                      <span className="font-bold">Offline (pre-rendered math)</span>
                      <span className="text-stone-500"> : formulas are rendered into the file, so it opens without scripts or internet.</span>
                    </span>
                  </label>
                  <div className="flex flex-wrap gap-2" role="group" aria-label="Other export formats">
                    <button
                      type="button"
                      onClick={() => handleDownloadMarkdown(false)}
                      className="flex items-center gap-2 px-4 py-2 bg-white/5 hover:bg-white/10 text-white text-[11px] font-black uppercase tracking-widest rounded-full border border-white/10 transition-all"
                    >
                      <FileDown className="w-3.5 h-3.5" aria-hidden="true" />
                      Markdown
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDownloadMarkdown(true)}
                      title="Markdown file plus a figures folder, as a ZIP"
                      className="flex items-center gap-2 px-4 py-2 bg-white/5 hover:bg-white/10 text-white text-[11px] font-black uppercase tracking-widest rounded-full border border-white/10 transition-all"
                    >
                      <FileDown className="w-3.5 h-3.5" aria-hidden="true" />
                      Markdown + images (.zip)
                    </button>
                    <button
                      type="button"
                      onClick={handleDownloadLatex}
                      title="LaTeX source (with a figures folder as a ZIP when the document has figures)"
                      className="flex items-center gap-2 px-4 py-2 bg-white/5 hover:bg-white/10 text-white text-[11px] font-black uppercase tracking-widest rounded-full border border-white/10 transition-all"
                    >
                      <FileDown className="w-3.5 h-3.5" aria-hidden="true" />
                      LaTeX
                    </button>
                    <button
                      type="button"
                      onClick={() => { void handleCopyLms(); }}
                      title="Body-only HTML with inline styles, for the HTML editor of Canvas or another LMS"
                      className="flex items-center gap-2 px-4 py-2 bg-white/5 hover:bg-white/10 text-white text-[11px] font-black uppercase tracking-widest rounded-full border border-white/10 transition-all"
                    >
                      <ClipboardCopy className="w-3.5 h-3.5" aria-hidden="true" />
                      Copy LMS HTML
                    </button>
                    <button
                      type="button"
                      onClick={handleDownloadLms}
                      className="flex items-center gap-2 px-4 py-2 bg-white/5 hover:bg-white/10 text-white text-[11px] font-black uppercase tracking-widest rounded-full border border-white/10 transition-all"
                    >
                      <FileDown className="w-3.5 h-3.5" aria-hidden="true" />
                      LMS HTML file
                    </button>
                  </div>
                  <p role="status" aria-live="polite" className="text-[11px] text-emerald-300 min-h-[1em]">
                    {exportNotice}
                  </p>
                </div>
              </div>

              <div className="space-y-24">
                {isProcessing && results.length === 0 ? (
                  Array.from({ length: 2 }).map((_, i) => (
                    <div key={i} className="space-y-12 bg-white/5 rounded-[48px] p-16 border border-white/10">
                      <div className="grid grid-cols-1 lg:grid-cols-12 gap-16">
                        <div className="lg:col-span-4 space-y-6">
                          <Skeleton className="aspect-[3/4] w-full rounded-[32px]" />
                          <Skeleton className="h-24 w-full rounded-3xl" />
                        </div>
                        <div className="lg:col-span-8 space-y-8">
                          <div className="flex justify-between">
                            <Skeleton className="h-8 w-48" />
                            <div className="flex gap-2">
                              <Skeleton className="h-10 w-32 rounded-full" />
                              <Skeleton className="h-10 w-32 rounded-full" />
                            </div>
                          </div>
                          <Skeleton className="h-[800px] w-full rounded-[40px]" />
                        </div>
                      </div>
                    </div>
                  ))
                ) : (
                  results.map((res) => (
                    <ResultPageCard
                      key={res.pageNumber}
                      res={res}
                      results={results}
                      setResults={setResults}
                      isProcessing={isProcessing}
                      viewMode={viewMode}
                      conversionMode={conversionMode}
                      stylingOptions={stylingOptions}
                      pageRequestingChanges={pageRequestingChanges}
                      setPageRequestingChanges={setPageRequestingChanges}
                      setEditingPage={setEditingPage}
                      setEditingHtml={setEditingHtml}
                      setIsEditingModalOpen={setIsEditingModalOpen}
                      renderStopButton={renderStopButton}
                      renderWaitNotice={renderWaitNotice}
                      startConversion={startConversion}
                      handleApplyChanges={handleApplyChanges}
                      canUndo={canUndo(historyRef.current[res.pageNumber])}
                      canRedo={canRedo(historyRef.current[res.pageNumber])}
                      onUndo={() => handleUndoPage(res.pageNumber)}
                      onRedo={() => handleRedoPage(res.pageNumber)}
                      onMarkdownChange={handleBlockMarkdownChange}
                    />
                  ))
                )}
              </div>

              <RequestChangesSection
                isProcessing={isProcessing}
                totalPages={results.length}
                onApplyChanges={(request, pageNumber) => handleApplyChanges(request, pageNumber)}
              />
            </div>
          ) : (
            <div className="h-[400px] flex items-center justify-center border-2 border-dashed border-white/5 rounded-[48px] text-center">
              <div className="space-y-4 opacity-20">
                <FileText className="w-20 h-20 mx-auto" />
                <p className="text-2xl font-bold uppercase tracking-widest">Awaiting Input</p>
              </div>
            </div>
          )}
        </div>
      </main>

      {showFullPreview && (
        <FullDocumentPreview
          results={results.filter(r => r.status === 'ok')}
          stylingOptions={stylingOptions}
          conversionMode={conversionMode}
          noteLayoutFormat={noteLayoutFormat}
          onClose={() => setShowFullPreview(false)}
        />
      )}

      {showDocumentation && (
        <Documentation onClose={() => setShowDocumentation(false)} />
      )}

      {/* HTML Editing Modal */}
      {isEditingModalOpen && (
        <EditHtmlModal
          editingPage={editingPage}
          editingHtml={editingHtml}
          setEditingHtml={setEditingHtml}
          isMarkdown={results.find(r => r.pageNumber === editingPage)?.markdown !== undefined}
          conversionMode={conversionMode}
          setIsEditingModalOpen={setIsEditingModalOpen}
          modalViewMode={modalViewMode}
          setModalViewMode={setModalViewMode}
          modalPreviewRef={modalPreviewRef}
          renderMathInModal={renderMathInModal}
          isTypesetting={isTypesetting}
          stylingOptions={stylingOptions}
          isProcessing={isProcessing}
          setIsProcessing={setIsProcessing}
          setResults={commitResults}
        />
      )}
    </div>
  );
}
