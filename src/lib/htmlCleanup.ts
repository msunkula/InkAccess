/**
 * © 2026 Mahesh Sunkula
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 */

/**
 * Text and HTML helpers shared by the pipeline and the UI:
 * user-facing error messages, tolerant JSON parsing of model output and
 * structural normalization of model HTML (DOM-dependent, no-op without a DOM).
 */

import { classifyError, extractRetryDelaySeconds } from './gemini.ts';

// Human-friendly duration for retry hints, e.g. 42 -> "42s", 3725 -> "1h 2m 5s".
export const formatDurationSeconds = (seconds: number): string => {
  const total = Math.max(0, Math.ceil(seconds));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  if (h > 0) return `${h}h ${m}m ${s}s`;
  if (m > 0) return `${m}m ${s}s`;
  return `${s}s`;
};

export const formatErrorMessage = (err: any, defaultMsg: string): string => {
  const errStr = String(err?.message || err?.status || err || '');
  const kind = classifyError(err);
  if (kind === 'aborted') {
    return 'Cancelled by user.';
  }
  const status: number | undefined = typeof err?.status === 'number' ? err.status : undefined;
  if (kind === 'daily-quota' || status === 429 || errStr.includes('RESOURCE_EXHAUSTED')) {
    const isDailyLimit = kind === 'daily-quota';

    // Prefer the structured retry delay; fall back to text like "retry in 10h26m19.805562484s"
    const retrySeconds: number | undefined =
      typeof err?.retryDelaySeconds === 'number' ? err.retryDelaySeconds : extractRetryDelaySeconds({ message: errStr });
    const retryTime = retrySeconds !== undefined ? ` Please retry in ${formatDurationSeconds(retrySeconds)}.` : '';

    let modelName = 'selected AI model';
    if (errStr.includes('gemini-3.8-flash')) modelName = 'Gemini 3.8 Flash';
    else if (errStr.includes('gemini-3.8-pro')) modelName = 'Gemini 3.8 Pro';
    else if (errStr.includes('gemini-3.1-flash-lite')) modelName = 'Gemini 3.1 Flash Lite';

    if (isDailyLimit) {
      return `Daily Quota Exceeded for ${modelName} (Free Tier limit reached).${retryTime} Please wait for the daily quota reset or switch to Gemini 3.1 Flash Lite.`;
    }
    return `Gemini API Rate Limit reached (429).${retryTime} Please wait a moment before retrying, or switch to Gemini 3.1 Flash Lite.`;
  }
  if ((status !== undefined && status >= 500) || /Overloaded|warming up|high demand|UNAVAILABLE/i.test(errStr)) {
    return 'Gemini AI service is currently experiencing high demand or warming up. Please wait a moment and try again.';
  }
  if (errStr.includes('API key is not configured')) {
    return 'Gemini API key is not configured on the server.';
  }
  if (err?.message && !err.message.includes('<!doctype') && !err.message.includes('<html')) {
    return err.message;
  }
  return defaultMsg;
};

export const safeJsonParse = <T,>(text: string | undefined | null, fallback: T): T => {
  if (!text || typeof text !== 'string') return fallback;
  const cleaned = text.replace(/```json/gi, '').replace(/```/g, '').trim();
  try {
    return JSON.parse(cleaned);
  } catch {
    const objMatch = cleaned.match(/\{[\s\S]*\}/);
    if (objMatch) {
      try {
        return JSON.parse(objMatch[0]);
      } catch { }
    }
    const arrMatch = cleaned.match(/\[[\s\S]*\]/);
    if (arrMatch) {
      try {
        return JSON.parse(arrMatch[0]);
      } catch { }
    }
    return fallback;
  }
};

export const normalizeHtmlStructure = (html: string): string => {
  if (!html || typeof html !== 'string') return '';
  // DOM-dependent: without a DOM (e.g. in node tests) the HTML is returned unchanged
  if (typeof DOMParser === 'undefined') return html;
  const parser = new DOMParser();
  const doc = parser.parseFromString(`<body>${html}</body>`, 'text/html');
  const body = doc.body;

  // 1. Convert any h1, h2, h3 inside page content to h4 to keep outer section headings clean and notes hierarchy uniform
  body.querySelectorAll('h1, h2, h3').forEach(h => {
    const h4 = doc.createElement('h4');
    h4.innerHTML = h.innerHTML;
    if (h.id) h4.id = h.id;
    h.parentNode?.replaceChild(h4, h);
  });

  // 2. Remove box containers (.definition, .theorem, .example, .important, .warning, .solution, .steps, .page-content)
  // by cleanly unwrapping their child nodes into the parent!
  const boxClasses = ['definition', 'theorem', 'example', 'important', 'warning', 'solution', 'steps', 'page-content'];
  boxClasses.forEach(cls => {
    body.querySelectorAll(`.${cls}`).forEach(el => {
      const parent = el.parentNode;
      if (!parent) return;
      while (el.firstChild) {
        parent.insertBefore(el.firstChild, el);
      }
      parent.removeChild(el);
    });
  });

  // 3. Promote bold pseudo-headings and numbered paragraph titles into real semantic headings <h4> or <h5>
  // Patterns like:
  // - <p><strong>1. Introduction</strong></p> -> <h4>1. Introduction</h4>
  // - <p><b>Q2: Solve for x</b></p> -> <h4>Q2: Solve for x</h4>
  // - <p><strong>Theorem 2.1: ...</strong></p> -> <h4>Theorem 2.1: ...</h4>
  // - <p><strong>Step 1: ...</strong></p> -> <h5>Step 1: ...</h5>
  // - <p><strong>(a) Algebraic Method</strong></p> -> <h5>(a) Algebraic Method</h5>
  const majorHeadingPattern = /^(\d+[\.\)]|\(?\d+\)?|Q\d+[\.\:]?|Question\s*\d+[\.\:]?|Problem\s*\d+[\.\:]?|Theorem\s*[\d\.]*[\.\:]?|Definition\s*[\d\.]*[\.\:]?|Lemma\s*[\d\.]*[\.\:]?|Proposition\s*[\d\.]*[\.\:]?|Example\s*\d+[\.\:]?|Exercise\s*\d+[\.\:]?|Part\s+[A-Z\d]+[\.\:]?|Section\s*[\d\.]+[\.\:]?|[I|V|X]+\.|\([I|V|X]+\))/i;
  const subHeadingPattern = /^(\([a-z]\)|[a-z]\)|[a-z]\.|\([i|v|x]+\)|Case\s*\d+[\.\:]?|Step\s*\d+[\.\:]?|Method\s*[\d\w]+[\.\:]?|Option\s*[\d\w]+[\.\:]?)/i;

  body.querySelectorAll('p').forEach(p => {
    const trimmedText = p.textContent?.trim() || '';
    if (!trimmedText) return;

    // Check if the <p> consists of a single <strong>/<b> child
    const isSingleStrong = p.children.length === 1 && (p.children[0].tagName === 'STRONG' || p.children[0].tagName === 'B');
    const firstChildText = isSingleStrong ? p.children[0].textContent?.trim() || '' : '';

    if (isSingleStrong && firstChildText.length > 0 && firstChildText.length < 150) {
      if (majorHeadingPattern.test(firstChildText)) {
        const h4 = doc.createElement('h4');
        h4.innerHTML = p.children[0].innerHTML;
        p.parentNode?.replaceChild(h4, p);
        return;
      } else if (subHeadingPattern.test(firstChildText)) {
        const h5 = doc.createElement('h5');
        h5.innerHTML = p.children[0].innerHTML;
        p.parentNode?.replaceChild(h5, p);
        return;
      }
    }

    // Check if whole paragraph is a short standalone numbered heading line (e.g. "24. What is Cauchyness good for?")
    if (trimmedText.length < 120 && !trimmedText.includes('\n')) {
      if (majorHeadingPattern.test(trimmedText) && !trimmedText.endsWith('.') && !trimmedText.includes(' if ') && !trimmedText.includes(' because ')) {
        const h4 = doc.createElement('h4');
        h4.innerHTML = p.innerHTML;
        p.parentNode?.replaceChild(h4, p);
        return;
      } else if (subHeadingPattern.test(trimmedText) && trimmedText.length < 80) {
        const h5 = doc.createElement('h5');
        h5.innerHTML = p.innerHTML;
        p.parentNode?.replaceChild(h5, p);
        return;
      }
    }
  });

  // 4. Fix fragmented numbers where the question/section number is stranded in a <p> immediately before an <h4> or <h5>
  // e.g. <p>24.</p><h4>What is Cauchyness good for?</h4> => <h4>24. What is Cauchyness good for?</h4>
  // e.g. <p>(a)</p><h5>Method 1</h5> => <h5>(a) Method 1</h5>
  // e.g. <p>1.</p><p>First sentence</p> => <p><strong>1.</strong> First sentence</p>
  const children = Array.from(body.children);
  for (let i = 0; i < children.length - 1; i++) {
    const current = children[i];
    const next = children[i + 1];
    if (current && current.parentNode && current.tagName.toLowerCase() === 'p') {
      const pText = current.textContent?.trim() || '';
      const isStandaloneNumber = /^(\d+[\.\)]|\(?\d+\)?|Q\d+[\.\:]?|Question\s*\d+[\.\:]?|Problem\s*\d+[\.\:]?|Theorem\s*\d+[\.\:]?|Part\s+[A-Z\d]+[\.\:]?|\([a-z]\)|[a-z]\)|\([i|v|x]+\)|Case\s*\d+[\.\:]?|Step\s*\d+[\.\:]?)$/i.test(pText);

      if (isStandaloneNumber) {
        if (next && (next.tagName.toLowerCase() === 'h4' || next.tagName.toLowerCase() === 'h5' || next.tagName.toLowerCase() === 'h6')) {
          const nextText = next.textContent?.trim() || '';
          if (!nextText.startsWith(pText)) {
            next.innerHTML = `${pText} ${next.innerHTML}`.replace(/\s+/g, ' ');
          }
          current.remove();
        } else if (next && next.tagName.toLowerCase() === 'p') {
          next.innerHTML = `<strong>${pText}</strong> ${next.innerHTML}`.replace(/\s+/g, ' ');
          current.remove();
        }
      }
    }
  }

  // 5. Wrap any bare text nodes in <p>
  Array.from(body.childNodes).forEach(node => {
    if (node.nodeType === Node.TEXT_NODE && node.textContent?.trim()) {
      const p = doc.createElement('p');
      p.textContent = node.textContent.trim();
      body.replaceChild(p, node);
    }
  });

  return body.innerHTML;
};
