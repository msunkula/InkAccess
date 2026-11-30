/**
 * © 2026 Mahesh Sunkula
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 */

import { useState, useRef, useEffect } from 'react';
import {
  Eye,
  X,
  BookOpen,
  ScrollText,
} from 'lucide-react';
import { cn } from '../lib/cn.ts';
import { getTemplateCss } from '../lib/templateCss.ts';
import { renderPageHtml } from '../lib/export.ts';
import type { StylingOptions, PageResult } from '../lib/types.ts';

export const FullDocumentPreview = ({
  results,
  stylingOptions,
  conversionMode,
  noteLayoutFormat: initialLayout = 'continuous',
  onClose
}: {
  results: PageResult[];
  stylingOptions: StylingOptions;
  conversionMode: string;
  noteLayoutFormat?: 'continuous' | 'paginated';
  onClose: () => void;
}) => {
  const previewRef = useRef<HTMLDivElement>(null);
  const [layoutMode, setLayoutMode] = useState<'continuous' | 'paginated'>(initialLayout);

  useEffect(() => {
    if (!window.MathJax) {
      const script = document.createElement('script');
      script.src = "https://cdn.jsdelivr.net/npm/mathjax@3/es5/tex-chtml-full.js";
      script.async = true;
      script.id = "mathjax-script";
      window.MathJax = {
        tex: {
          inlineMath: [['\\(', '\\)']],
          displayMath: [['\\[', '\\]']]
        },
        options: {
          enableAssistiveMml: true
        }
      };
      document.head.appendChild(script);
    }

    // @ts-ignore
    if (window.MathJax && window.MathJax.typesetPromise) {
      setTimeout(() => {
        // @ts-ignore
        window.MathJax.typesetPromise().catch((err) => console.error('MathJax error:', err));
      }, 100);
    }
  }, [results, layoutMode]);

  // Construct continuous html content (diagram text is escaped, model HTML is sanitized)
  const processedPages = results.map(res => renderPageHtml(res, conversionMode));

  return (
    <div className="fixed inset-0 z-[100] bg-stone-900/95 backdrop-blur-xl flex flex-col">
      <div className="flex items-center justify-between p-6 border-b border-white/10 bg-black/40">
        <div className="flex items-center gap-4">
          <div className="w-10 h-10 bg-indigo-500/10 rounded-xl flex items-center justify-center border border-indigo-500/20">
            <Eye className="w-5 h-5 text-indigo-500" />
          </div>
          <div>
            <h2 className="text-lg font-bold text-white">Full Document Preview</h2>
            <p className="text-xs text-stone-500">
              {layoutMode === 'continuous' ? 'Continuous document view' : `Viewing all ${results.length} pages paginated`}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-4">
          <div className="flex bg-white/10 p-1 rounded-2xl border border-white/10">
            <button
              onClick={() => setLayoutMode('continuous')}
              className={cn(
                "flex items-center gap-2 px-4 py-1.5 rounded-xl text-xs font-bold uppercase tracking-widest transition-all",
                layoutMode === 'continuous' ? "bg-emerald-400 text-black shadow-md" : "text-stone-300 hover:text-white"
              )}
            >
              <ScrollText className="w-3.5 h-3.5" />
              Continuous
            </button>
            <button
              onClick={() => setLayoutMode('paginated')}
              className={cn(
                "flex items-center gap-2 px-4 py-1.5 rounded-xl text-xs font-bold uppercase tracking-widest transition-all",
                layoutMode === 'paginated' ? "bg-white text-black shadow-md" : "text-stone-300 hover:text-white"
              )}
            >
              <BookOpen className="w-3.5 h-3.5" />
              Paginated
            </button>
          </div>

          <button
            onClick={onClose}
            className="p-3 hover:bg-white/10 rounded-full transition-colors text-stone-400 hover:text-white"
          >
            <X className="w-6 h-6" />
          </button>
        </div>
      </div>

      <div className="flex-1 overflow-y-auto p-12 bg-stone-100" ref={previewRef}>
        <div className="max-w-[900px] mx-auto space-y-12">
          <style>{getTemplateCss(stylingOptions)}</style>
          <style>{`
            .visual-desc {
              background-color: #f8f9fa !important;
              border-left: 4px solid #6c757d !important;
              padding: 1rem !important;
              margin: 1.5rem 0 !important;
              font-style: italic !important;
              color: #4a5568 !important;
            }
            .page-separator {
              border: 0;
              border-top: 1px dashed #cbd5e0;
              margin: 4rem 0;
              position: relative;
            }
            .page-separator::after {
              content: 'Page Break';
              position: absolute;
              top: -10px;
              left: 50%;
              transform: translateX(-50%);
              background: #f1f5f9;
              padding: 0 1rem;
              font-size: 10px;
              font-weight: 900;
              text-transform: uppercase;
              letter-spacing: 0.2em;
              color: #94a3b8;
            }
          `}</style>

          {layoutMode === 'continuous' ? (
            <div className="bg-white p-12 rounded-2xl shadow-xl border border-stone-200">
              <div
                className="page-content continuous-flow prose prose-stone max-w-none space-y-6"
                dangerouslySetInnerHTML={{ __html: processedPages.join('') }}
              />
            </div>
          ) : (
            results.map((res, idx) => (
              <div key={res.pageNumber} className="relative">
                <div className="bg-white p-12 rounded-2xl shadow-xl border border-stone-200">
                  <div className="mb-8 pb-4 border-b border-stone-100 flex justify-between items-center">
                    <span className="text-xs font-black uppercase tracking-widest text-stone-400">Page {res.pageNumber}</span>
                  </div>
                  <div className="page-content" dangerouslySetInnerHTML={{ __html: processedPages[idx] }} />
                </div>
                {idx < results.length - 1 && <hr className="page-separator" />}
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
};
