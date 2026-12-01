/**
 * © 2026 Mahesh Sunkula
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 */

import { useRef, useEffect } from 'react';
import {
  Loader2,
} from 'lucide-react';
import { sanitizeHtml } from '../lib/sanitize.ts';
import { markdownToHtml, stripOuterCodeFence } from '../lib/markdown.ts';

/** Renders the accumulating page Markdown through the same deterministic builder as the final result. */
export const LiveStreamingPreview = ({
  markdown,
  isComplete
}: {
  markdown: string;
  isComplete: boolean;
}) => {
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!containerRef.current) return;
    const timer = setTimeout(() => {
      // @ts-ignore
      if (window.MathJax && window.MathJax.typesetPromise && containerRef.current) {
        // @ts-ignore
        window.MathJax.typesetPromise([containerRef.current]).catch(() => { });
      }
    }, 250);

    return () => clearTimeout(timer);
  }, [markdown]);

  // Figures have no cropped image yet while streaming, so they are shown as their descriptions
  const sanitized = sanitizeHtml(markdownToHtml(stripOuterCodeFence(markdown), { figures: 'describe' }));

  return (
    <div className="relative font-sans text-stone-200 text-sm leading-relaxed space-y-3">
      {sanitized ? (
        <div
          ref={containerRef}
          dangerouslySetInnerHTML={{ __html: sanitized }}
          className="prose prose-invert max-w-none text-stone-200 [&_h4]:text-lg [&_h4]:font-black [&_h4]:text-emerald-400 [&_h4]:mt-4 [&_h4]:mb-2 [&_h5]:text-sm [&_h5]:font-bold [&_h5]:text-stone-300 [&_h5]:mt-3 [&_h5]:mb-1 [&_p]:text-stone-300 [&_p]:mb-2.5 [&_ul]:list-disc [&_ul]:pl-5 [&_ol]:list-decimal [&_ol]:pl-5 [&_li]:text-stone-300 [&_table]:w-full [&_table]:border-collapse [&_th]:border [&_th]:border-white/10 [&_th]:p-2 [&_td]:border [&_td]:border-white/10 [&_td]:p-2"
        />
      ) : (
        <div className="flex items-center gap-3 text-stone-400 italic py-12 justify-center">
          <Loader2 className="w-4 h-4 animate-spin text-emerald-400" />
          <span>Awaiting first stream tokens...</span>
        </div>
      )}
      {!isComplete && sanitized && (
        <span className="inline-block w-2.5 h-4 bg-emerald-400 animate-pulse ml-1 align-middle rounded-sm shadow-[0_0_8px_rgba(52,211,153,0.8)]" />
      )}
    </div>
  );
};
