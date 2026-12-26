import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, it, expect, vi } from 'vitest';

/**
 * Type A (#1350) — the service worker's routing decisions are pure logic:
 * "which document do we hand back for which route, online and offline?".
 *
 * `public/sw.js` is a classic (non-bundled) worker script, so the logic cannot
 * be imported as a module — and duplicating it into one would give the rule two
 * homes (AGENTS.md trap 4). The only honest test is to execute the real source
 * inside a stubbed ServiceWorkerGlobalScope and assert what comes back.
 *
 * The security invariant at the top of sw.js (#819) is what most of these
 * assertions guard: no authenticated/personal HTML may ever be written to the
 * cache, and the offline fallback must never be another user's page.
 */

const ORIGIN = 'https://tornygolf.no';

interface FakeResponse {
  tag: string;
  status: number;
  clone(): FakeResponse;
}

function makeResponse(tag: string, status = 200): FakeResponse {
  return { tag, status, clone: () => makeResponse(tag, status) };
}

/** The real Cache API keys on absolute URLs; normalize so '/' === ORIGIN + '/'. */
function absolute(key: string | { url: string }): string {
  return new URL(typeof key === 'string' ? key : key.url, ORIGIN).href;
}

function bootSw() {
  const src = readFileSync(
    path.resolve(__dirname, '../../public/sw.js'),
    'utf8',
  );

  const listeners: Record<string, (event: unknown) => unknown> = {};
  const store = new Map<string, FakeResponse>();

  // Like the Cache API: a put removes a matching entry and appends the new
  // one, so the key moves to the end of the insertion order.
  const put = vi.fn(async (req: { url: string }, res: FakeResponse) => {
    store.delete(absolute(req));
    store.set(absolute(req), res);
  });
  const addAll = vi.fn(async (urls: string[]) => {
    for (const url of urls) store.set(absolute(url), makeResponse(url));
  });
  const cache = {
    match: async (key: string | { url: string }) => store.get(absolute(key)),
    put,
    addAll,
    // The Cache API lists requests in insertion order.
    keys: async () => [...store.keys()].map((url) => ({ url })),
    delete: vi.fn(async (key: string | { url: string }) => store.delete(absolute(key))),
  };
  // The caches on the phone, by name. The worker uses its own; what another
  // name holds is there until `activate` deletes it.
  const runtimeName = `golf-app-runtime-${/CACHE_VERSION = '([^']+)'/.exec(src)![1]}`;
  const named = new Map([[runtimeName, store]]);
  const caches = {
    open: vi.fn(async () => cache),
    keys: vi.fn(async () => [...named.keys()]),
    delete: vi.fn(async (name: string) => {
      named.get(name)?.clear();
      return named.delete(name);
    }),
  };

  // Default: offline. Tests that need a live network swap this in.
  const noNetwork = async (): Promise<FakeResponse> => {
    throw new TypeError('Failed to fetch');
  };
  let fetchImpl = noNetwork;

  const self = {
    addEventListener: (type: string, fn: (event: unknown) => unknown) => {
      listeners[type] = fn;
    },
    location: { origin: ORIGIN },
    skipWaiting: vi.fn(async () => {}),
    clients: { claim: vi.fn(async () => {}), matchAll: vi.fn(async () => []) },
    registration: { showNotification: vi.fn(async () => {}) },
  };

  const factory = new Function(
    'self',
    'caches',
    'fetch',
    'Response',
    'URL',
    'console',
    src,
  );
  factory(
    self,
    caches,
    () => fetchImpl(),
    { error: () => makeResponse('network-error') },
    URL,
    console,
  );

  return {
    listeners,
    store,
    put,
    addAll,
    self,
    /** Pre-populate the runtime cache, as an earlier online visit would have. */
    seed(pathname: string, tag = pathname) {
      store.set(absolute(pathname), makeResponse(tag));
    },
    /** What the worker before this one stored, under the cache name IT used. */
    storedBefore(cacheName: string, pathname: string, tag = pathname) {
      if (!named.has(cacheName)) named.set(cacheName, new Map());
      named.get(cacheName)!.set(absolute(pathname), makeResponse(tag));
    },
    online(tag = 'fresh', status = 200) {
      fetchImpl = async () => makeResponse(tag, status);
    },
    offline() {
      fetchImpl = noNetwork;
    },
    cacheNames: () => [...named.keys()],
    async navigate(pathname: string): Promise<FakeResponse> {
      const request = {
        url: absolute(pathname),
        method: 'GET',
        mode: 'navigate',
        headers: {
          get: (name: string) =>
            name.toLowerCase() === 'accept' ? 'text/html' : null,
        },
      };
      let responded: Promise<FakeResponse> | undefined;
      listeners.fetch({
        request,
        respondWith: (value: Promise<FakeResponse>) => {
          responded = value;
        },
      });
      if (!responded) throw new Error('fetch handler did not respond');
      return responded;
    },
    /** A non-navigation GET for a hashed static asset; resolves after waitUntil work. */
    async asset(pathname: string): Promise<FakeResponse> {
      const request = {
        url: absolute(pathname),
        method: 'GET',
        mode: 'no-cors',
        headers: { get: () => null },
      };
      let responded: Promise<FakeResponse> | undefined;
      const pending: Promise<unknown>[] = [];
      listeners.fetch({
        request,
        respondWith: (value: Promise<FakeResponse>) => {
          responded = value;
        },
        waitUntil: (value: Promise<unknown>) => pending.push(value),
      });
      if (!responded) throw new Error('fetch handler did not respond');
      const res = await responded;
      await Promise.all(pending);
      return res;
    },
    /** A new worker takes over: install, then activate. */
    async update(): Promise<void> {
      for (const type of ['install', 'activate']) {
        const pending: Promise<unknown>[] = [];
        listeners[type]!({ waitUntil: (value: Promise<unknown>) => pending.push(value) });
        await Promise.all(pending);
      }
    },
    async install(): Promise<void> {
      const pending: Promise<unknown>[] = [];
      listeners.install({
        waitUntil: (value: Promise<unknown>) => pending.push(value),
      });
      await Promise.all(pending);
    },
  };
}

const HOLE_PATH = '/games/11111111-1111-1111-1111-111111111111/holes/6';

describe('sw.js — navigation routing', () => {
  it('serves the neutral offline document — never the cached home page — for an offline hole navigation', async () => {
    const sw = bootSw();
    // The home page is personalized since #1265, so its presence in the cache
    // is exactly what must NOT leak onto another route.
    sw.seed('/', 'home-document');
    sw.seed('/offline.html');
    sw.seed('/offline-en.html');

    const res = await sw.navigate(HOLE_PATH);

    expect(res.tag).toBe('/offline.html');
  });

  it('serves the English offline document under /en', async () => {
    const sw = bootSw();
    sw.seed('/');
    sw.seed('/offline.html');
    sw.seed('/offline-en.html');

    const res = await sw.navigate(`/en${HOLE_PATH}`);

    expect(res.tag).toBe('/offline-en.html');
  });

  it('never caches authenticated HTML (#819)', async () => {
    const sw = bootSw();
    sw.online('game-html');

    const res = await sw.navigate(HOLE_PATH);

    expect(res.tag).toBe('game-html');
    expect(sw.put).not.toHaveBeenCalled();
  });

  it('caches allowlisted public shell routes', async () => {
    const sw = bootSw();
    sw.online('privacy-html');

    await sw.navigate('/legal/privacy');

    expect(sw.put).toHaveBeenCalledTimes(1);
  });

  // #3174: a group without accounts keeps its card here, also where there is no
  // network. The page is the same shell for everyone.
  it('keeps the scoring link’s page without the key after #', async () => {
    const sw = bootSw();
    sw.online('foring-html');
    await sw.navigate('/foring#secret-key');
    expect([...sw.store.keys()]).toEqual([`${ORIGIN}/foring`]);
    sw.offline();
    expect((await sw.navigate('/foring#secret-key')).tag).toBe('foring-html');
  });

  it.each(['/foring', '/en/foring'])('serves %s from the cache without network', async (path) => {
    const sw = bootSw();
    sw.online('foring-html');
    await sw.navigate(path);
    sw.offline();

    expect((await sw.navigate(path)).tag).toBe('foring-html');
  });

  it('an error page does not replace the copy that works offline (#3174)', async () => {
    const sw = bootSw();
    sw.online('foring-html');
    await sw.navigate('/foring');
    sw.online('server-error', 500);
    await sw.navigate('/foring');
    sw.offline();

    expect((await sw.navigate('/foring')).tag).toBe('foring-html');
  });

  it('does not cache the root route — it renders the personalized home page (#1265)', async () => {
    const sw = bootSw();
    sw.online('home-html');

    await sw.navigate('/');

    expect(sw.put).not.toHaveBeenCalled();
  });

  it.each(['/finn-turneringer', '/spillformater', '/en/finn-turneringer'])(
    'does not cache %s — auth-optional routes render signed-in chrome (#1265 class)',
    async (path) => {
      const sw = bootSw();
      sw.online('auth-optional-html');

      await sw.navigate(path);

      expect(sw.put).not.toHaveBeenCalled();
    },
  );

  it('precaches both offline documents on install', async () => {
    const sw = bootSw();

    await sw.install();

    expect(sw.addAll).toHaveBeenCalledWith(['/offline.html', '/offline-en.html']);
  });
});

// A changed sw.js installs a new worker on every phone. A new cache NAME also
// throws away what the phone has stored, and the scoring link's page only comes
// back if /foring is opened with network again. Change the name here only when
// something in the old cache must go.
describe('sw.js — a new worker takes over', () => {
  const CACHE_ON_PHONES = 'golf-app-runtime-v6';

  it('keeps the scoring link page that was stored before the update', async () => {
    const sw = bootSw();
    sw.storedBefore(CACHE_ON_PHONES, '/foring', 'scoring-page');

    await sw.update();

    expect((await sw.navigate('/foring')).tag).toBe('scoring-page');
  });

  it('keeps the old offline document when the new one can not be fetched', async () => {
    const sw = bootSw();
    sw.storedBefore(CACHE_ON_PHONES, '/offline.html', 'old-offline-page');
    sw.addAll.mockRejectedValueOnce(new TypeError('Failed to fetch'));

    await sw.update();

    expect((await sw.navigate(HOLE_PATH)).tag).toBe('old-offline-page');
  });

  it('deletes a cache with another name', async () => {
    const sw = bootSw();
    sw.storedBefore('golf-app-runtime-v1', '/games', 'personal-page');

    await sw.update();

    expect(sw.cacheNames()).not.toContain('golf-app-runtime-v1');
  });
});

describe('sw.js — offline documents', () => {
  // The copy lives in two standalone HTML files instead of messages/*.json
  // (they must render with zero cached /_next chunks), so nothing else stops
  // the English one from being forgotten or drifting. This is that guard.
  it.each([
    ['offline.html', 'Du er uten nett'],
    ['offline-en.html', "You're offline"],
  ])('public/%s carries its heading and retry target', (file, heading) => {
    const html = readFileSync(
      path.resolve(__dirname, '../../public', file),
      'utf8',
    );

    expect(html).toContain(heading);
    expect(html).toContain('data-testid="offline-retry"');
    expect(html).toContain('data-testid="offline-fallback"');
  });

  // The page itself can send nothing: the round's page does, once it is loaded.
  it.each([
    ['offline.html', 'Åpne runden igjen når du har nett, så sendes slagene.'],
    ['offline-en.html', "Open the round again when you're back online, and the strokes will be sent."],
  ])('public/%s loads the round again when the network is back, and says how to do it later', (file, text) => {
    const html = readFileSync(path.resolve(__dirname, '../../public', file), 'utf8');
    expect(html).toContain(text);

    const script = /<script>([\s\S]*?)<\/script>/.exec(html)![1]!;
    const page = new EventTarget();
    const elements: Record<string, EventTarget> = { back: new EventTarget(), retry: new EventTarget() };
    const reload = vi.fn();
    new Function('window', 'document', 'history', 'location', script)(
      page,
      { getElementById: (id: string) => elements[id] },
      { length: 1 },
      { reload },
    );
    expect(reload).not.toHaveBeenCalled();
    page.dispatchEvent(new Event('online'));
    expect(reload).toHaveBeenCalledTimes(1);

    // «Prøv igjen»: following href="" would drop what is after `#`, which is
    // the key of a scoring link. A reload keeps the whole address.
    expect(html).toContain('<a href="" id="retry" data-testid="offline-retry">');
    const click = new Event('click', { cancelable: true });
    elements.retry!.dispatchEvent(click);
    expect(click.defaultPrevented).toBe(true);
    expect(reload).toHaveBeenCalledTimes(2);
  });
});

// Audit 2026-11-20: sw.js is the same file on every deploy, so the worker never
// re-installs and the activate cleanup never runs. Every build's hashed chunks
// piled up in the runtime cache for good. The cache now keeps the newest
// static assets only.
describe('sw.js — static asset pruning', () => {
  it('keeps at most the newest static assets, and never drops the offline documents', async () => {
    const sw = bootSw();
    await sw.install();
    sw.online('chunk');

    for (let i = 0; i < 260; i++) {
      await sw.asset(`/_next/static/chunks/build-${i}.js`);
    }

    const keys = [...sw.store.keys()];
    const chunks = keys.filter((k) => k.includes('/_next/'));
    expect(chunks.length).toBeLessThanOrEqual(200);
    expect(chunks.length).toBeGreaterThan(0);
    // The newest asset stays; the oldest one is gone.
    expect(keys).toContain(`${ORIGIN}/_next/static/chunks/build-259.js`);
    expect(keys).not.toContain(`${ORIGIN}/_next/static/chunks/build-0.js`);
    expect(keys).toContain(`${ORIGIN}/offline.html`);
    expect(keys).toContain(`${ORIGIN}/offline-en.html`);
  });

  it('keeps an asset that is still in use: a hit moves it to the back of the queue', async () => {
    const sw = bootSw();
    sw.online('chunk');
    await sw.asset('/_next/static/chunks/long-lived.js');
    for (let i = 0; i < 199; i++) await sw.asset(`/_next/static/chunks/a-${i}.js`);
    // The page loads the long-lived chunk again (a cache hit)…
    await sw.asset('/_next/static/chunks/long-lived.js');
    // …and a new deploy adds more chunks than the cap allows.
    for (let i = 0; i < 20; i++) await sw.asset(`/_next/static/chunks/b-${i}.js`);

    const keys = [...sw.store.keys()];
    expect(keys).toContain(`${ORIGIN}/_next/static/chunks/long-lived.js`);
    expect(keys).not.toContain(`${ORIGIN}/_next/static/chunks/a-0.js`);
  });

  it('a failed cache write still serves the network response', async () => {
    const sw = bootSw();
    sw.online('fresh-chunk');
    sw.put.mockRejectedValueOnce(new Error('QuotaExceededError'));

    const res = await sw.asset('/_next/static/chunks/big.js');

    expect(res.tag).toBe('fresh-chunk');
  });

  it('still serves a cached asset without touching the network', async () => {
    const sw = bootSw();
    sw.seed('/_next/static/chunks/a.js', 'cached-a');

    const res = await sw.asset('/_next/static/chunks/a.js');

    expect(res.tag).toBe('cached-a');
  });
});
