/**
 * © 2026 Mahesh Sunkula
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 */

import React from 'react';
import {
  Loader2,
  CheckCircle2,
  Wand2,
  RefreshCw,
  Edit3,
  X,
  Sigma,
  Split,
} from 'lucide-react';
import { cn } from '../lib/cn.ts';
import { generateContentWithRetry } from '../lib/gemini.ts';
import { sanitizeHtml } from '../lib/sanitize.ts';
import { buildMarkdownRefinePrompt } from '../lib/prompts.ts';
import { buildPageHtml, cleanModelMarkdown, markdownToHtml } from '../lib/markdown.ts';
import { checkAccessibility } from '../lib/accessibility.ts';
import { getTemplateCss } from '../lib/templateCss.ts';
import type { StylingOptions, PageResult, ModalViewMode } from '../lib/types.ts';

type SetState<T> = React.Dispatch<React.SetStateAction<T>>;

export interface EditHtmlModalProps {
  editingPage: number | null;
  /** The page Markdown being edited (raw HTML for legacy pages that have no Markdown). */
  editingHtml: string;
  setEditingHtml: SetState<string>;
  /** False only for legacy pages without Markdown; those are edited as HTML. */
  isMarkdown: boolean;
  conversionMode: string;
  setIsEditingModalOpen: SetState<boolean>;
  modalViewMode: ModalViewMode;
  setModalViewMode: SetState<ModalViewMode>;
  modalPreviewRef: React.RefObject<HTMLDivElement | null>;
  renderMathInModal: () => void;
  isTypesetting: boolean;
  stylingOptions: StylingOptions;
  isProcessing: boolean;
  setIsProcessing: SetState<boolean>;
  setResults: SetState<PageResult[]>;
}

/** Manual page editor (Markdown + live HTML preview; editor / preview / split) with "Refine with AI". */
export const EditHtmlModal = ({
  editingPage,
  editingHtml,
  setEditingHtml,
  isMarkdown,
  conversionMode,
  setIsEditingModalOpen,
  modalViewMode,
  setModalViewMode,
  modalPreviewRef,
  renderMathInModal,
  isTypesetting,
  stylingOptions,
  isProcessing,
  setIsProcessing,
  setResults
}: EditHtmlModalProps) => (
        <div className="fixed inset-0 z-[100] flex items-center justify-center p-8 bg-black/90 backdrop-blur-sm">
          <div className="bg-stone-900 w-full max-w-6xl h-full max-h-[90vh] rounded-[48px] border border-white/10 overflow-hidden flex flex-col shadow-2xl">
            <div className="p-8 border-b border-white/10 flex items-center justify-between bg-white/5">
              <div className="flex items-center gap-4">
                <div className="w-10 h-10 bg-emerald-500/10 rounded-xl flex items-center justify-center border border-emerald-500/20">
                  <Edit3 className="w-5 h-5 text-emerald-500" />
                </div>
                <div>
                  <h2 className="text-xl font-bold">Edit Page {editingPage} {isMarkdown ? 'Markdown' : 'HTML'}</h2>
                  <p className="text-xs font-black uppercase tracking-widest text-stone-500 mt-1">{isMarkdown ? 'Manual Markdown Editor' : 'Manual HTML Editor'}</p>
                </div>
              </div>
              <button
                onClick={() => setIsEditingModalOpen(false)}
                className="p-3 hover:bg-white/10 rounded-full transition-all text-stone-400 hover:text-white"
              >
                <X className="w-6 h-6" />
              </button>
            </div>

            <div className="flex-1 p-8 overflow-hidden flex flex-col gap-6">
              <div className="flex items-center gap-2 bg-white/5 p-1 rounded-2xl self-start">
                <button
                  onClick={() => setModalViewMode('editor')}
                  className={cn(
                    "px-4 py-2 rounded-xl text-[10px] font-black uppercase tracking-widest transition-all",
                    modalViewMode === 'editor' ? "bg-white/10 text-white" : "text-stone-500 hover:text-stone-300"
                  )}
                >
                  Editor
                </button>
                <button
                  onClick={() => setModalViewMode('split')}
                  className={cn(
                    "px-4 py-2 rounded-xl text-[10px] font-black uppercase tracking-widest transition-all",
                    modalViewMode === 'split' ? "bg-white/10 text-white" : "text-stone-500 hover:text-stone-300"
                  )}
                >
                  Split
                </button>
                <button
                  onClick={() => setModalViewMode('preview')}
                  className={cn(
                    "px-4 py-2 rounded-xl text-[10px] font-black uppercase tracking-widest transition-all",
                    modalViewMode === 'preview' ? "bg-white/10 text-white" : "text-stone-500 hover:text-stone-300"
                  )}
                >
                  Preview
                </button>
              </div>

              <div className="flex-1 overflow-hidden grid grid-cols-1 lg:grid-cols-2 gap-6">
                {(modalViewMode === 'editor' || modalViewMode === 'split') && (
                  <div className={cn(
                    "bg-black/40 rounded-3xl border border-white/10 overflow-hidden flex flex-col",
                    modalViewMode === 'editor' ? "lg:col-span-2" : ""
                  )}>
                    <textarea
                      value={editingHtml}
                      onChange={(e) => setEditingHtml(e.target.value)}
                      className="w-full h-full p-8 bg-transparent text-white font-mono text-sm focus:outline-none resize-none leading-relaxed"
                      spellCheck={false}
                    />
                  </div>
                )}

                {(modalViewMode === 'preview' || modalViewMode === 'split') && (
                  <div className={cn(
                    "bg-white rounded-3xl overflow-hidden flex flex-col",
                    modalViewMode === 'preview' ? "lg:col-span-2" : ""
                  )}>
                    <div className="p-4 border-b border-stone-100 flex items-center justify-between bg-stone-50">
                      <span className="text-[10px] font-black uppercase tracking-widest text-stone-400">Live Preview</span>
                      <button
                        onClick={renderMathInModal}
                        disabled={isTypesetting}
                        className="flex items-center gap-2 px-3 py-1.5 bg-indigo-500 hover:bg-indigo-600 text-white text-[10px] font-black uppercase tracking-widest rounded-lg transition-all disabled:opacity-50"
                      >
                        {isTypesetting ? <RefreshCw className="w-3 h-3 animate-spin" /> : <Sigma className="w-3 h-3" />}
                        Render MathJax
                      </button>
                    </div>
                    <div className="flex-1 overflow-auto p-8 text-black" ref={modalPreviewRef}>
                      <style>{getTemplateCss(stylingOptions)}</style>
                      <div
                        className="prose prose-stone max-w-none"
                        dangerouslySetInnerHTML={{
                          // Figures show their description here; the saved page keeps the cropped images
                          __html: sanitizeHtml(isMarkdown ? markdownToHtml(editingHtml, { figures: 'describe' }) : editingHtml)
                        }}
                      />
                    </div>
                  </div>
                )}
              </div>

              <div className="flex items-center justify-between gap-4">
                <div className="flex items-center gap-4">
                  <button
                    onClick={async () => {
                      setIsProcessing(true);
                      try {
                        const prompt = buildMarkdownRefinePrompt(editingHtml);
                        const response = await generateContentWithRetry({
                          contents: [{ parts: [{ text: prompt }] }]
                        });
                        if (response.text) {
                          setEditingHtml(cleanModelMarkdown(response.text));
                        }
                      } catch (err) {
                        console.error(err);
                      } finally {
                        setIsProcessing(false);
                      }
                    }}
                    disabled={isProcessing || !isMarkdown}
                    className="flex items-center gap-2 px-6 py-3 bg-white/5 hover:bg-white/10 text-white text-sm font-bold uppercase tracking-widest rounded-2xl border border-white/10 transition-all disabled:opacity-50"
                  >
                    {isProcessing ? <Loader2 className="w-4 h-4 animate-spin" /> : <Wand2 className="w-4 h-4" />}
                    {isProcessing ? 'Refining...' : 'Refine with AI'}
                  </button>
                </div>

                <div className="flex items-center gap-4">
                  <button
                    onClick={() => setIsEditingModalOpen(false)}
                    className="px-8 py-3 text-stone-400 hover:text-white text-sm font-bold uppercase tracking-widest transition-all"
                  >
                    Cancel
                  </button>
                  <button
                    onClick={() => {
                      if (editingPage !== null) {
                        setResults(prev => prev.map(p => {
                          if (p.pageNumber !== editingPage) return p;
                          // Legacy HTML pages are saved as-is; Markdown pages rebuild their HTML
                          if (!isMarkdown) return { ...p, htmlContent: editingHtml };
                          const htmlContent = buildPageHtml(editingHtml, conversionMode);
                          return { ...p, markdown: editingHtml, htmlContent, accessibilityIssues: checkAccessibility(htmlContent) };
                        }));
                      }
                      setIsEditingModalOpen(false);
                    }}
                    className="flex items-center gap-2 px-10 py-3 bg-emerald-600 hover:bg-emerald-500 text-white text-sm font-bold uppercase tracking-widest rounded-2xl transition-all shadow-lg shadow-emerald-500/20"
                  >
                    <CheckCircle2 className="w-4 h-4" />
                    Save Changes
                  </button>
                </div>
              </div>
            </div>
          </div>
        </div>
);
