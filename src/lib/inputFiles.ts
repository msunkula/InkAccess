/**
 * © 2026 Mahesh Sunkula
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 */

/**
 * Upload classification: one PDF, or one or more images (one page per image).
 * Pure (works on name/type pairs) so it can be tested without a browser.
 */

export type InputKind = 'pdf' | 'image';

export interface FileLike {
  name: string;
  type: string;
}

export const IMAGE_EXTENSIONS = ['png', 'jpg', 'jpeg', 'webp', 'gif', 'bmp'];

/** `accept` attribute for the upload input. */
export const UPLOAD_ACCEPT = '.pdf,application/pdf,.png,.jpg,.jpeg,.webp,.gif,.bmp,image/png,image/jpeg,image/webp,image/gif,image/bmp';

const extensionOf = (name: string): string => {
  const m = /\.([a-z0-9]+)$/i.exec(name || '');
  return m ? m[1].toLowerCase() : '';
};

/** 'pdf', 'image' or null for unsupported files (MIME type first, then extension). */
export const classifyFile = (file: FileLike): InputKind | null => {
  const type = (file.type || '').toLowerCase();
  const ext = extensionOf(file.name);
  if (type === 'application/pdf' || ext === 'pdf') return 'pdf';
  if (/^image\/(png|jpeg|jpg|pjpeg|webp|gif|bmp|x-ms-bmp)$/.test(type)) return 'image';
  if (!type || type === 'application/octet-stream') {
    if (IMAGE_EXTENSIONS.includes(ext)) return 'image';
  }
  if (IMAGE_EXTENSIONS.includes(ext) && type.startsWith('image/')) return 'image';
  return null;
};

export interface UploadPlan<F extends FileLike> {
  kind: InputKind | null;
  /** Files to process, in page order. */
  files: F[];
  /** Files that were skipped, with a reason. */
  rejected: { file: F; reason: string }[];
  /** Fatal problem (nothing usable); show this to the user. */
  error?: string;
}

/** Natural ordering so "page2.png" comes before "page10.png". */
export const naturalCompare = (a: string, b: string): number =>
  a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' });

/**
 * Decides what to do with a set of selected / dropped files:
 * - a PDF (the first one) is processed alone; other files are ignored;
 * - otherwise all supported images become pages, sorted by name;
 * - unsupported files are rejected.
 */
export const planUpload = <F extends FileLike>(input: F[]): UploadPlan<F> => {
  const rejected: { file: F; reason: string }[] = [];
  const pdfs: F[] = [];
  const images: F[] = [];
  for (const f of input) {
    const kind = classifyFile(f);
    if (kind === 'pdf') pdfs.push(f);
    else if (kind === 'image') images.push(f);
    else rejected.push({ file: f, reason: 'Unsupported file type' });
  }

  if (pdfs.length > 0) {
    const [first, ...rest] = pdfs;
    for (const f of rest) rejected.push({ file: f, reason: 'Only one PDF can be converted at a time' });
    for (const f of images) rejected.push({ file: f, reason: 'Images cannot be mixed with a PDF' });
    return { kind: 'pdf', files: [first], rejected };
  }
  if (images.length > 0) {
    const files = [...images].sort((a, b) => naturalCompare(a.name, b.name));
    return { kind: 'image', files, rejected };
  }
  return {
    kind: null,
    files: [],
    rejected,
    error: input.length === 0
      ? 'No file selected.'
      : 'Please upload a PDF or images (PNG, JPEG, WebP, GIF or BMP).',
  };
};

/** Display / base name for a set of uploaded files ("notes.pdf", "scan1.png" or "scan1 + 2 more"). */
export const uploadDisplayName = (files: FileLike[]): string => {
  if (files.length === 0) return '';
  if (files.length === 1) return files[0].name;
  const base = files[0].name.replace(/\.[a-z0-9]+$/i, '');
  return `${base} + ${files.length - 1} more`;
};
