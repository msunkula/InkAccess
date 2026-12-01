<div align="center">
<img width="1200" height="475" alt="GHBanner" src="https://github.com/user-attachments/assets/0aa67016-6eaf-458a-adb2-6e31a0763ed6" />
</div>

# InkAccess

Turn handwritten notes (PDF scans or photos) into accessible, screen-reader friendly HTML with real math (MathJax), described figures and a document-wide review queue.

View the app in AI Studio: https://ai.studio/apps/fd88f479-e2fc-4d7b-9822-4b1f68c8b793

## Features

- **Input:** PDF, or one or more images (PNG, JPEG, WebP, GIF, BMP; one page per image). Pages can be rotated and photos cleaned up (lighting flattening, contrast) before conversion.
- **Markdown-first conversion:** each page is transcribed to Markdown + LaTeX, then rendered to clean, sanitized HTML (DOMPurify). Per-page isolation, Stop, Retry failed pages, automatic backoff on rate limits and repetition-loop protection.
- **Figures:** automatic detection (Gemini cross-checked with the page ink, or ink only with no API call), manual boxes or lasso cut-outs, snap-to-ink cropping, short and long descriptions for every figure, and an optional **Redraw as SVG (beta)** with Image / Redrawn / Both views (the original sketch is always kept).
- **Review queue:** figures, alt text, illegible text, math that failed to render and accessibility issues in one list, with quick fixes.
- **Editing:** click any block to edit its Markdown (split, merge, symbols palette), whole-page Markdown editing, AI "request changes", and per-page undo/redo.
- **Sessions:** autosave in the browser (recent sessions list) and Save/Open project files (`.inkaccess.json`).
- **Exports:** standalone HTML (MathJax script or fully offline pre-rendered math), Markdown (single file or zip with images), LaTeX (zip) and an LMS/Canvas HTML snippet.
- **Offline-friendly:** MathJax and the PDF worker are bundled; no CDN needed in the app.

## Run Locally

**Prerequisites:** Node.js 22.6 or newer (the tests and CLI use `--experimental-strip-types`).

1. Install dependencies: `npm install`
2. Set `GEMINI_API_KEY` in `.env` (see [.env.example](.env.example)) to your Gemini API key.
3. Run the app: `npm run dev`

## Batch conversion (CLI)

Convert files without the browser:

```
npm run convert -- notes.pdf --out out --format all
npm run convert -- scans/*.jpg --format md --name Week1
npm run convert -- --help
```

Formats: `html`, `md`, `tex`, `lms` (or `all`). Each PDF becomes its own document; images given together form one document. Exit codes: 0 = all pages converted, 1 = some pages failed, 2 = usage error.

## Development

- `npm run lint` — type check
- `npm test` — unit tests (Node test runner)
- `npm run build` — production build

## License

MIT © 2026 Mahesh Sunkula
