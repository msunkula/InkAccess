/**
 * © 2026 Mahesh Sunkula
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 */

/**
 * Thin IndexedDB wrapper for autosaved sessions (database "inkaccess", store "sessions").
 * All shaping/validation lives in session.ts; this file only moves records in and out.
 * Every function is a no-op (or returns empty) when IndexedDB is unavailable.
 */

import {
  MAX_SESSIONS,
  deserializeSession,
  pruneList,
  sessionMeta,
  withoutOriginalFile,
  type SessionMeta,
  type SessionRecord,
} from './session.ts';

const DB_NAME = 'inkaccess';
const DB_VERSION = 1;
const STORE = 'sessions';

export const isStorageAvailable = (): boolean => typeof indexedDB !== 'undefined';

let dbPromise: Promise<IDBDatabase> | null = null;

function openDb(): Promise<IDBDatabase> {
  if (!isStorageAvailable()) return Promise.reject(new Error('IndexedDB is not available in this browser.'));
  if (!dbPromise) {
    dbPromise = new Promise<IDBDatabase>((resolve, reject) => {
      const req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(STORE)) {
          db.createObjectStore(STORE, { keyPath: 'id' });
        }
      };
      req.onsuccess = () => {
        const db = req.result;
        // Another tab upgrading the schema: let it, and reopen next time
        db.onversionchange = () => {
          db.close();
          dbPromise = null;
        };
        resolve(db);
      };
      req.onerror = () => {
        dbPromise = null;
        reject(req.error ?? new Error('Could not open the session database.'));
      };
      req.onblocked = () => {
        dbPromise = null;
        reject(new Error('The session database is blocked by another tab.'));
      };
    });
  }
  return dbPromise;
}

/** Run one request in its own transaction and resolve with its result once committed. */
async function run<T>(mode: IDBTransactionMode, makeRequest: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await openDb();
  return new Promise<T>((resolve, reject) => {
    const tx = db.transaction(STORE, mode);
    const req = makeRequest(tx.objectStore(STORE));
    tx.oncomplete = () => resolve(req.result);
    tx.onerror = () => reject(tx.error ?? req.error ?? new Error('Session storage failed.'));
    tx.onabort = () => reject(tx.error ?? req.error ?? new Error('Session storage was aborted.'));
  });
}

export const isQuotaError = (err: unknown): boolean => {
  const name = (err as { name?: string } | null)?.name;
  return name === 'QuotaExceededError' || name === 'NS_ERROR_DOM_QUOTA_REACHED';
};

export interface SaveOutcome {
  /** True when the record could not be stored even without the original PDF. */
  failed: boolean;
  /** True when it was stored only after dropping `originalFileBase64` (storage is short on space). */
  droppedOriginal: boolean;
}

/**
 * Store (insert or replace) a session. On a quota error the record is retried without the
 * original PDF; the caller shows a one-time warning when `droppedOriginal` is set.
 */
export async function saveSession(record: SessionRecord): Promise<SaveOutcome> {
  if (!isStorageAvailable()) return { failed: true, droppedOriginal: false };
  try {
    await run('readwrite', (store) => store.put(record));
    return { failed: false, droppedOriginal: false };
  } catch (err) {
    if (!isQuotaError(err) || !record.originalFileBase64) {
      console.warn('Autosave failed:', err);
      return { failed: true, droppedOriginal: false };
    }
  }
  try {
    await run('readwrite', (store) => store.put(withoutOriginalFile(record)));
    return { failed: false, droppedOriginal: true };
  } catch (err) {
    console.warn('Autosave failed even without the original PDF:', err);
    return { failed: true, droppedOriginal: true };
  }
}

/** Load and validate one session; null when it does not exist. Throws SessionFormatError for unreadable records. */
export async function loadSession(id: string): Promise<SessionRecord | null> {
  if (!isStorageAvailable()) return null;
  const raw = await run<unknown>('readonly', (store) => store.get(id));
  return raw === undefined ? null : deserializeSession(raw);
}

/** Metadata of every stored session, most recently updated first. Unreadable records are skipped. */
export async function listSessions(): Promise<SessionMeta[]> {
  if (!isStorageAvailable()) return [];
  const all = await run<unknown[]>('readonly', (store) => store.getAll());
  const metas: SessionMeta[] = [];
  for (const raw of all) {
    try {
      metas.push(sessionMeta(deserializeSession(raw)));
    } catch {
      // A damaged or newer-format record: leave it out of the list
    }
  }
  return metas.sort((a, b) => b.updatedAt - a.updatedAt);
}

export async function deleteSession(id: string): Promise<void> {
  if (!isStorageAvailable()) return;
  await run('readwrite', (store) => store.delete(id));
}

/** Delete all but the `keep` most recent sessions (the current one is always kept). Returns the deleted ids. */
export async function pruneOldSessions(keep = MAX_SESSIONS, protectId?: string): Promise<string[]> {
  if (!isStorageAvailable()) return [];
  const metas = await listSessions();
  const ids = pruneList(metas, keep, protectId);
  for (const id of ids) {
    await deleteSession(id);
  }
  return ids;
}
