/**
 * © 2026 Mahesh Sunkula
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 */

import { useRef } from 'react';
import { History, FolderOpen, Trash2, FileText } from 'lucide-react';
import type { SessionMeta } from '../lib/session.ts';

export interface RecentSessionsProps {
  sessions: SessionMeta[];
  onOpen: (id: string) => void;
  onDelete: (id: string) => void;
  /** Called with the chosen `.inkaccess.json` file. */
  onOpenProjectFile: (file: File) => void;
  disabled?: boolean;
}

const formatDate = (ms: number): string => {
  try {
    return new Date(ms).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });
  } catch {
    return new Date(ms).toISOString();
  }
};

/** Upload-step panel: autosaved sessions (open / delete) and "Open project" for `.inkaccess.json` files. */
export function RecentSessions({ sessions, onOpen, onDelete, onOpenProjectFile, disabled }: RecentSessionsProps) {
  const fileInputRef = useRef<HTMLInputElement>(null);

  return (
    <section aria-labelledby="recent-sessions-heading" className="bg-white/5 rounded-[32px] p-8 border border-white/10 space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <History className="w-5 h-5 text-emerald-400" aria-hidden="true" />
          <h2 id="recent-sessions-heading" className="text-xs font-black uppercase tracking-[0.2em] text-stone-400">
            Recent Sessions
          </h2>
        </div>
        <div>
          <input
            ref={fileInputRef}
            id="open-project-input"
            type="file"
            accept=".inkaccess.json,.json,application/json"
            className="sr-only"
            tabIndex={-1}
            aria-hidden="true"
            onChange={(e) => {
              const file = e.target.files?.[0];
              // Reset so choosing the same file again still fires onChange
              e.target.value = '';
              if (file) onOpenProjectFile(file);
            }}
          />
          <button
            type="button"
            disabled={disabled}
            onClick={() => fileInputRef.current?.click()}
            className="flex items-center gap-2 bg-white/5 hover:bg-white/10 disabled:opacity-50 text-white px-5 py-2.5 rounded-full font-bold text-xs uppercase tracking-wider transition-all border border-white/10"
          >
            <FolderOpen className="w-4 h-4" aria-hidden="true" />
            Open project…
          </button>
        </div>
      </div>

      {sessions.length === 0 ? (
        <p className="text-sm text-stone-500">
          No saved sessions yet. Your work is saved automatically in this browser as you convert.
        </p>
      ) : (
        <ul className="divide-y divide-white/5">
          {sessions.map((s) => (
            <li key={s.id} className="flex items-center gap-4 py-3">
              <div className="w-12 h-16 shrink-0 rounded-lg overflow-hidden border border-white/10 bg-black/40 flex items-center justify-center">
                {s.thumbnail ? (
                  <img src={s.thumbnail} alt="" className="w-full h-full object-cover" />
                ) : (
                  <FileText className="w-5 h-5 text-stone-600" aria-hidden="true" />
                )}
              </div>
              <div className="flex-1 min-w-0">
                <p className="text-sm font-bold text-stone-100 truncate">{s.name}</p>
                <p className="text-[11px] text-stone-500">
                  {formatDate(s.updatedAt)} • {s.pageCount} page{s.pageCount === 1 ? '' : 's'}
                </p>
              </div>
              <button
                type="button"
                disabled={disabled}
                onClick={() => onOpen(s.id)}
                aria-label={`Open session ${s.name}`}
                className="px-4 py-2 bg-emerald-500/10 hover:bg-emerald-500/20 disabled:opacity-50 text-emerald-300 text-[10px] font-black uppercase tracking-widest rounded-full border border-emerald-500/30 transition-all"
              >
                Open
              </button>
              <button
                type="button"
                disabled={disabled}
                onClick={() => {
                  if (window.confirm(`Delete the saved session "${s.name}"? This cannot be undone.`)) onDelete(s.id);
                }}
                aria-label={`Delete session ${s.name}`}
                className="p-2 bg-white/5 hover:bg-red-500/20 disabled:opacity-50 text-stone-400 hover:text-red-400 rounded-full border border-white/10 transition-all"
              >
                <Trash2 className="w-4 h-4" aria-hidden="true" />
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
