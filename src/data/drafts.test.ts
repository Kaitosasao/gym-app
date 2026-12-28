import { beforeEach, describe, expect, it, vi } from 'vitest';
import { allDrafts, clearAllDrafts, clearDraft, readDraft, writeDraft } from './drafts';

beforeEach(() => {
  const kept = new Map<string, string>();
  const storage = {
    getItem: (k: string) => kept.get(k) ?? null,
    setItem: (k: string, v: string) => void kept.set(k, v),
    removeItem: (k: string) => void kept.delete(k),
  };
  // Object.keys() on the real thing lists what's stored.
  vi.stubGlobal('localStorage', new Proxy(storage, { ownKeys: () => [...kept.keys()], getOwnPropertyDescriptor: () => ({ enumerable: true, configurable: true }) }));
});

describe('unsaved edits', () => {
  it('come back after the app was closed', () => {
    writeDraft('routine:1', { title: 'Edits', path: '/routines/1/edit', value: { name: 'Upper' } });
    expect(readDraft('routine:1')?.value).toEqual({ name: 'Upper' });
    expect(allDrafts().map((d) => d.key)).toEqual(['routine:1']);
    clearDraft('routine:1');
    expect(readDraft('routine:1')).toBeNull();
  });
  it('ignore anything unreadable, and leave other things alone', () => {
    localStorage.setItem('draft:x', '{broken');
    localStorage.setItem('other', 'keep');
    writeDraft('a', { title: 'A', path: '/', value: {} });
    expect(readDraft('x')).toBeNull();
    clearAllDrafts();
    expect(allDrafts()).toEqual([]);
    expect(localStorage.getItem('other')).toBe('keep');
  });
});
