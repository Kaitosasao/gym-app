import { createContext, runInContext } from 'node:vm';
import { describe, expect, it } from 'vitest';
import { serviceWorker, storedFiles } from '../tools/installable.ts';

/**
 * Runs the real generated service worker against a pretend browser that keeps
 * to the two rules which once broke the app: a redirected answer may not open
 * a page, and a stored answer with "Vary" only matches the same kind of request.
 */
const HOME = 'https://app.example/';

interface Answer {
  body: string;
  redirected: boolean;
  vary: string | null;
}
interface Asked {
  url: string;
  mode: string;
  method: string;
  origin: string | null;
}

/** A host that sends /index.html on to /, the way Cloudflare does. */
function host(url: string, vary: string | null): Answer {
  const path = new URL(url).pathname;
  if (path === '/index.html') return { body: 'page', redirected: true, vary };
  return { body: path === '/' ? 'page' : path, redirected: false, vary };
}

async function installed(files: string[], vary: string | null = null) {
  const stored = new Map<string, { asked: Asked; answer: Answer }>();
  const full = (input: string | Asked): Asked =>
    typeof input === 'string' ? { url: new URL(input, HOME).href, mode: 'no-cors', method: 'GET', origin: null } : input;
  const cache = {
    addAll: async (requests: Asked[]) => {
      for (const r of requests) stored.set(r.url, { asked: r, answer: host(r.url, vary) });
    },
    match: async (input: string | Asked, options: { ignoreSearch?: boolean; ignoreVary?: boolean } = {}) => {
      const asked = full(input);
      const url = new URL(asked.url);
      if (options.ignoreSearch) url.search = '';
      const hit = stored.get(url.href);
      if (hit?.answer.vary === 'Origin' && !options.ignoreVary && hit.asked.origin !== asked.origin) return undefined;
      return hit?.answer;
    },
  };
  const handlers: Record<string, (event: unknown) => void> = {};
  const self = {
    addEventListener: (name: string, handler: (event: unknown) => void) => (handlers[name] = handler),
    location: { origin: new URL(HOME).origin },
    registration: { scope: HOME },
  };
  const context = createContext({
    self,
    URL,
    caches: { open: async () => cache },
    Request: function request(file: string) {
      return full(file);
    },
    fetch: async () => {
      throw new TypeError('No internet');
    },
  });
  runInContext(serviceWorker(files, 'test'), context);

  let waiting: Promise<unknown> = Promise.resolve();
  handlers.install?.({ waitUntil: (p: Promise<unknown>) => (waiting = p) });
  await waiting;

  /** What the browser would do with the answer, without internet. */
  return async (path: string, asked: Partial<Asked> = {}): Promise<string> => {
    let answer: Promise<Answer> | undefined;
    const request = { ...full(path), ...asked };
    handlers.fetch?.({ request, respondWith: (p: Promise<Answer>) => (answer = p) });
    const got = await answer;
    if (!got) throw new Error('Not answered');
    if (request.mode === 'navigate' && got.redirected) throw new Error('A redirected answer can’t open a page');
    return got.body;
  };
}

const FILES = storedFiles(['index.html', 'assets/app.js', '.nojekyll', 'sw.js']);

describe('opening without internet', () => {
  it('works on a host that sends /index.html on to /', async () => {
    const open = await installed(FILES);
    expect(await open('/', { mode: 'navigate' })).toBe('page');
    expect(await open('/', { mode: 'navigate' })).toBe('page');
    expect(await open('/?code=abc', { mode: 'navigate' })).toBe('page');
    expect(await open('/index.html', { mode: 'navigate' })).toBe('page');
  });

  it('finds its files on a host that answers with "Vary: Origin"', async () => {
    const open = await installed(FILES, 'Origin');
    expect(await open('/assets/app.js', { mode: 'cors', origin: 'https://app.example' })).toBe('/assets/app.js');
    expect(await open('/', { mode: 'navigate' })).toBe('page');
  });

  it('stores the start page once, and not the worker itself', () => {
    expect(FILES).toEqual(['./', 'assets/app.js']);
  });
});
