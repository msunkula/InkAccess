/**
 * © 2026 Mahesh Sunkula
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 */

import {
  FileText,
  CheckCircle2,
  Code,
  Wand2,
  Edit3,
  X,
  Sigma,
  BookOpen,
  Accessibility,
  Image as ImageIcon,
} from 'lucide-react';

export const Documentation = ({ onClose }: { onClose: () => void }) => {
  return (
    <div className="fixed inset-0 z-[100] bg-stone-900/95 backdrop-blur-xl flex flex-col">
      <div className="flex items-center justify-between p-6 border-b border-white/10 bg-black/40">
        <div className="flex items-center gap-4">
          <div className="w-10 h-10 bg-emerald-500/10 rounded-xl flex items-center justify-center border border-emerald-500/20">
            <BookOpen className="w-5 h-5 text-emerald-500" />
          </div>
          <div>
            <h2 className="text-lg font-bold text-white">InkAccess Documentation</h2>
            <p className="text-xs text-stone-500">v2.5.0 • Learn how to create accessible lecture notes</p>
          </div>
        </div>
        <button
          onClick={onClose}
          className="p-3 hover:bg-white/10 rounded-full transition-colors text-stone-400 hover:text-white"
        >
          <X className="w-6 h-6" />
        </button>
      </div>

      <div className="flex-1 overflow-y-auto p-12">
        <div className="max-w-4xl mx-auto space-y-16">
          {/* Introduction */}
          <section className="space-y-6">
            <h3 className="text-3xl font-bold text-white tracking-tight">Welcome to InkAccess v2.5.0</h3>
            <p className="text-stone-400 text-lg leading-relaxed">
              InkAccess is a specialized tool designed for students and educators to transform handwritten lecture notes into semantic, WCAG 2.2 Level AA compliant HTML documents. It uses advanced high-precision AI to recognize handwriting, complex mathematical formulas (MathJax), and diagrams without messy boxes.
            </p>
            <div className="p-4 bg-indigo-500/10 border border-indigo-500/20 rounded-2xl">
              <p className="text-indigo-400 text-sm font-bold flex items-center gap-2">
                <CheckCircle2 className="w-4 h-4" />
                High-Accuracy Engine & Clean Unboxed Template
              </p>
              <p className="text-indigo-300/80 text-xs mt-1">
                The transcription engine enforces consistent <code>&lt;h4&gt;</code> topic structures throughout all pages, ensuring natural text flow without cluttered colored boxes or card containers.
              </p>
            </div>
          </section>

          {/* Core Features */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-8">
            <div className="bg-white/5 border border-white/10 p-8 rounded-[32px] space-y-4">
              <div className="w-12 h-12 bg-indigo-500/10 rounded-2xl flex items-center justify-center border border-indigo-500/20">
                <Wand2 className="w-6 h-6 text-indigo-500" />
              </div>
              <h4 className="text-xl font-bold">AI Transcription</h4>
              <p className="text-stone-400 text-sm leading-relaxed">
                Automatically converts handwriting into clean text while preserving academic structure like definitions, theorems, and examples.
              </p>
            </div>
            <div className="bg-white/5 border border-white/10 p-8 rounded-[32px] space-y-4">
              <div className="w-12 h-12 bg-emerald-500/10 rounded-2xl flex items-center justify-center border border-emerald-500/20">
                <Sigma className="w-6 h-6 text-emerald-500" />
              </div>
              <h4 className="text-xl font-bold">MathJax Support</h4>
              <p className="text-stone-400 text-sm leading-relaxed">
                Recognizes complex LaTeX-style math formulas and renders them using MathJax for perfect accessibility and visual quality.
              </p>
            </div>
            <div className="bg-white/5 border border-white/10 p-8 rounded-[32px] space-y-4">
              <div className="w-12 h-12 bg-amber-500/10 rounded-2xl flex items-center justify-center border border-amber-500/20">
                <ImageIcon className="w-6 h-6 text-amber-500" />
              </div>
              <h4 className="text-xl font-bold">Diagram Extraction</h4>
              <p className="text-stone-400 text-sm leading-relaxed">
                Extracts diagrams from your notes and generates detailed AI-powered visual descriptions for screen readers.
              </p>
            </div>
            <div className="bg-white/5 border border-white/10 p-8 rounded-[32px] space-y-4">
              <div className="w-12 h-12 bg-purple-500/10 rounded-2xl flex items-center justify-center border border-purple-500/20">
                <Accessibility className="w-6 h-6 text-purple-500" />
              </div>
              <h4 className="text-xl font-bold">WCAG Compliance</h4>
              <p className="text-stone-400 text-sm leading-relaxed">
                Every document undergoes an automated accessibility audit to ensure it meets modern web standards.
              </p>
            </div>
          </div>

          {/* Detailed Mode Breakdown */}
          <section className="space-y-12">
            <h3 className="text-2xl font-bold text-white">Conversion Modes & Formats</h3>

            <div className="grid grid-cols-1 gap-12">
              <div className="space-y-6">
                <p className="text-stone-400 text-sm leading-relaxed">
                  InkAccess uses advanced AI multimodal reasoning with full WCAG 2.2 Level AA accessibility auditing to transcribe handwritten notes, mathematical expressions, and visual diagrams with highest fidelity.
                </p>

                <div className="space-y-8 mt-6">
                  {/* Category 1: In-line Diagrams */}
                  <div className="space-y-4">
                    <h5 className="text-xs font-black uppercase tracking-widest text-stone-500 border-b border-white/5 pb-2">Category: In-line Diagrams</h5>
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                      <div className="p-6 bg-white/5 rounded-2xl border border-white/10 space-y-3">
                        <div className="flex items-center gap-2">
                          <Wand2 className="w-4 h-4 text-emerald-400" />
                          <h6 className="font-bold text-white">Auto Detection</h6>
                        </div>
                        <p className="text-xs text-stone-400 leading-relaxed">
                          Uses AI vision to identify standalone graphs, geometry, and plots. Strictly filters out margin notes, callout arrows, underlines, and teacher marks so only true visual figures are extracted, while annotations and remarks flow naturally as clean inline transcribed text.
                          <br /><br />
                          <span className="text-emerald-400/80">Best for:</span> Standard diagrams and clean lecture notes.
                        </p>
                      </div>
                      <div className="p-6 bg-white/5 rounded-2xl border border-white/10 space-y-3">
                        <div className="flex items-center gap-2">
                          <Edit3 className="w-4 h-4 text-indigo-400" />
                          <h6 className="font-bold text-white">Manual Selection</h6>
                        </div>
                        <p className="text-xs text-stone-400 leading-relaxed">
                          Gives you full control. You draw boxes around the diagrams you want to extract. This ensures that only the relevant parts are captured and prevents AI from misidentifying text as diagrams.
                          <br /><br />
                          <span className="text-indigo-400/80">Best for:</span> Complex, dense, or overlapping notes where AI might struggle.
                        </p>
                      </div>
                    </div>
                  </div>

                  {/* Category 2: Notes-Html */}
                  <div className="space-y-4">
                    <h5 className="text-xs font-black uppercase tracking-widest text-stone-500 border-b border-white/5 pb-2">Category: Notes-Html</h5>
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                      <div className="p-6 bg-white/5 rounded-2xl border border-white/10 space-y-3">
                        <div className="flex items-center gap-2">
                          <FileText className="w-4 h-4 text-amber-400" />
                          <h6 className="font-bold text-white">Page by Page</h6>
                        </div>
                        <p className="text-xs text-stone-400 leading-relaxed">
                          A linear, accessible flow. Each page of your original notes is displayed, followed immediately by its full HTML conversion.
                          <br /><br />
                          <span className="text-amber-400/80">Best for:</span> Screen readers and mobile reading where a single column is preferred.
                        </p>
                      </div>
                      <div className="p-6 bg-white/5 rounded-2xl border border-white/10 space-y-3">
                        <div className="flex items-center gap-2">
                          <Code className="w-4 h-4 text-purple-400" />
                          <h6 className="font-bold text-white">Side by Side</h6>
                        </div>
                        <p className="text-xs text-stone-400 leading-relaxed">
                          A professional verification layout. Displays the original notes and the converted HTML in a split-view.
                          <br /><br />
                          <span className="text-purple-400/80">Best for:</span> Cross-referencing formulas and ensuring that the AI captured every detail correctly.
                        </p>
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </section>

          {/* Tips for Best Results */}
          <section className="bg-emerald-500/5 border border-emerald-500/10 p-12 rounded-[48px] space-y-8">
            <h3 className="text-2xl font-bold text-emerald-400">Tips for Best Results</h3>
            <ul className="grid grid-cols-1 md:grid-cols-2 gap-6">
              <li className="flex gap-3 text-stone-300 text-sm">
                <CheckCircle2 className="w-5 h-5 text-emerald-500 shrink-0" />
                Use high-contrast ink (black or dark blue) on white paper.
              </li>
              <li className="flex gap-3 text-stone-300 text-sm">
                <CheckCircle2 className="w-5 h-5 text-emerald-500 shrink-0" />
                Ensure the scan or photo is well-lit and not blurry.
              </li>
              <li className="flex gap-3 text-stone-300 text-sm">
                <CheckCircle2 className="w-5 h-5 text-emerald-500 shrink-0" />
                Keep formulas on their own lines for better recognition.
              </li>
              <li className="flex gap-3 text-stone-300 text-sm">
                <CheckCircle2 className="w-5 h-5 text-emerald-500 shrink-0" />
                For complex diagrams, use "Manual Selection" in Customize mode.
              </li>
              <li className="flex gap-3 text-stone-300 text-sm">
                <CheckCircle2 className="w-5 h-5 text-emerald-500 shrink-0" />
                Avoid overlapping text and diagrams if possible.
              </li>
            </ul>
          </section>

          <footer className="py-12 text-center border-t border-white/10">
            <p className="text-stone-500 text-xs font-black uppercase tracking-[0.3em]">InkAccess v2.5.0 • Built for Accessibility</p>
          </footer>
        </div>
      </div>
    </div>
  );
};
