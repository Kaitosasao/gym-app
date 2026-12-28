/**
 * Unsaved edits. They're written on every change to a small store that answers
 * at once, so closing the app a moment later loses nothing. They are not part
 * of the data: a backup holds only what was saved.
 */

const PREFIX = 'draft:';

export interface Draft<T> {
  value: T;
  /** What to call it on Today: "Edits to Upper A". */
  title: string;
  /** Where to carry on. */
  path: string;
  at: number;
}

function parse<T>(text: string | null): Draft<T> | null {
  if (text === null) return null;
  try {
    const d = JSON.parse(text) as Draft<T> | null;
    return d && typeof d.path === 'string' && typeof d.title === 'string' && d.value ? d : null;
  } catch {
    return null;
  }
}

export function readDraft<T>(key: string): Draft<T> | null {
  try {
    return parse<T>(localStorage.getItem(PREFIX + key));
  } catch {
    return null;
  }
}

export function writeDraft<T>(key: string, draft: Omit<Draft<T>, 'at'>): void {
  try {
    localStorage.setItem(PREFIX + key, JSON.stringify({ ...draft, at: Date.now() }));
  } catch {
    // No room or no storage. Saving still works, only the safety net is gone.
  }
}

export function clearDraft(key: string): void {
  try {
    localStorage.removeItem(PREFIX + key);
  } catch {
    // Nothing was kept then either.
  }
}

/** Every unsaved edit, newest first. */
export function allDrafts(): (Draft<unknown> & { key: string })[] {
  try {
    return Object.keys(localStorage)
      .filter((k) => k.startsWith(PREFIX))
      .flatMap((k) => {
        const d = parse<unknown>(localStorage.getItem(k));
        return d ? [{ ...d, key: k.slice(PREFIX.length) }] : [];
      })
      .sort((a, b) => b.at - a.at);
  } catch {
    return [];
  }
}

export function clearAllDrafts(): void {
  for (const d of allDrafts()) clearDraft(d.key);
}
