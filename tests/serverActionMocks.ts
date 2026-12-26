import { vi } from 'vitest';

/**
 * Shared mock helpers for server-action unit tests.
 *
 * Each test file calls `vi.mock(...)` for the modules it needs to fake;
 * those mocks delegate to the spies / factories exported here so tests
 * can read call history per-test via `vi.clearAllMocks()` between cases.
 *
 * Why not a vitest setupFile? Server actions are imported via dynamic
 * `await import('./actions')` inside each test so the `vi.mock` hoist
 * applies — keeping the mocks colocated with their use lets each file
 * stay self-contained without relying on global setup ordering.
 */

// Marker error thrown in place of Next.js's internal NEXT_REDIRECT signal.
// Real Next.js throws this from `redirect()` so callers never run code past
// the redirect call — mirroring the behaviour here keeps the test honest.
export class RedirectError extends Error {
  constructor(public readonly url: string) {
    super(`NEXT_REDIRECT ${url}`);
    this.name = 'RedirectError';
  }
}

/** Build a `redirect` spy that throws RedirectError on every call. */
export function makeRedirectMock() {
  return vi.fn((url: string) => {
    throw new RedirectError(url);
  });
}

/**
 * Build a locale-aware `redirect` spy for actions that use next-intl's
 * `redirect({ href, locale })` form. Throws RedirectError(href) so
 * tests can inspect the destination URL via `err.url`.
 */
export function makeLocaleRedirectMock() {
  return vi.fn((arg: { href: string; locale?: string } | string) => {
    const url = typeof arg === 'string' ? arg : arg.href;
    throw new RedirectError(url);
  });
}

/**
 * Build an `unstable_cache` spy for a `next/cache` mock. It passes the callback
 * through uncached and keeps `(fn, keyParts, options)` in `mock.calls`, so a
 * test can assert what a cache entry is keyed and tagged on (#2224).
 */
export function makeUnstableCacheSpy() {
  return vi.fn(
    <Fn extends (...args: never[]) => unknown>(
      fn: Fn,
      _keyParts?: string[],
      _options?: { tags?: string[]; revalidate?: number | false },
    ) => fn,
  );
}

export type QueryResult = {
  data?: unknown;
  error?: unknown;
  /**
   * PostgREST returns a row count alongside `data` for `{ head: true, count:
   * 'exact' }` selects — the shape `startTournament` reads to gate on the
   * match count (#1902). Queued like any other result.
   */
  count?: number | null;
};

/**
 * What `readCupMatchPoints` reads for the points target: one row per match,
 * without points of its own (#3174).
 */
export function cupMatchRows(count: number): QueryResult {
  return {
    data: Array.from({ length: count }, () => ({ cup_win_points: null, cup_tie_points: null })),
    error: null,
  };
}

/**
 * Build a fake Supabase server-client that resolves queries from a FIFO
 * `queue` of pre-canned results.
 *
 * Each terminal call (`single`, `maybeSingle`, `returns`, an awaited
 * `update`/`insert`/`upsert` chain) pops the next entry off `queue`.
 *
 * Chainable filter methods (`select`, `eq`, `is`, `not`, `in`) return
 * the same builder so any chain length works without per-test config.
 *
 * `rpcResults` keys an RPC name to the `data` it should resolve with —
 * `rpc(name, params)` resolves to `{ data: rpcResults[name] ?? null, error:
 * null }`. Keyed (not FIFO) so `Promise.all([rpc('a'), rpc('b')])` is
 * order-independent. Inspect via `client.__rpcCalls` ({name, params}).
 * `opts.rpcErrors` keys an RPC name to the `error` it resolves with instead
 * (data null) — the shape PostgREST gives a failed function call.
 *
 * Inspect query calls via `client.__fromCalls` (FIFO list of
 * `{table, method, args}`).
 *
 * `opts.strictSingle` mirrors PostgREST's load-bearing difference between the
 * terminators (#1693): a queue entry of `{ data: null, error: null }` resolves
 * as-is from `.maybeSingle()` but becomes a PGRST116 error from `.single()` —
 * PostgREST never resolves 0 rows as success there. Turn it on in tests that
 * lock a `.maybeSingle()` call site, so a rollback to `.single()` goes red.
 *
 * `opts.byTable` gives a table its own FIFO list: a builder whose table has a
 * list there resolves from that list, every other builder from `queue`. Use it
 * when the order in which queries claim their result is not stable — a paged
 * read (`selectAllRows`) asks for page 2 only after page 1 came back full, so
 * its second request lands behind every other query in a `Promise.all` (#2227).
 */
export function buildSupabaseMock(
  queue: QueryResult[],
  rpcResults: Record<string, unknown> = {},
  opts: {
    strictSingle?: boolean;
    rpcErrors?: Record<string, unknown>;
    byTable?: Record<string, QueryResult[]>;
  } = {},
) {
  const fromCalls: Array<{
    table: string;
    method: string;
    args: unknown[];
  }> = [];
  const rpcCalls: Array<{ name: string; params: unknown }> = [];

  let currentTable = '';

  const nextFromQueue = (): QueryResult => queue.shift() ?? { data: null, error: null };

  function rec(method: string, args: unknown[]) {
    fromCalls.push({ table: currentTable, method, args });
  }

  /**
   * Build a builder proxy where every chained method returns `proxy` AND
   * `proxy` itself is thenable. This means a chain can terminate at ANY
   * link via `await` (which is how Supabase's query-builder behaves):
   *
   *   await supabase.from('x').select('y').eq('id', 1)
   *   await supabase.from('x').update({y: 1}).eq('id', 1)
   *   await supabase.from('x').select(...).eq(...).single()
   *
   * Resolution is lazy: the next queue entry is only popped when `.then`
   * is invoked or a terminal (`single`/`maybeSingle`/`returns`) is called.
   */
  function makeBuilder(table: string) {
    let resolved: QueryResult | null = null;
    const proxy: Record<string, unknown> = {};
    // The table is captured here, at from() time: resolution is lazy, and by
    // the time the result is claimed `currentTable` may belong to another chain.
    const tableList = opts.byTable?.[table];
    const next = (): QueryResult =>
      tableList ? (tableList.shift() ?? { data: null, error: null }) : nextFromQueue();

    // Chainable + lazily-resolvable filters. `order` + `limit` brukes av
    // helpers som henter sortert/begrenset data — de er rene pass-through-er
    // i mock-en (vi sjekker ikke sortering i unit-tests, kun resultatet).
    for (const m of ['select', 'eq', 'neq', 'gt', 'gte', 'lte', 'is', 'not', 'in', 'or', 'order', 'limit', 'range', 'ilike', 'filter', 'contains', 'overrideTypes']) {
      proxy[m] = (...args: unknown[]) => {
        rec(m, args);
        return proxy;
      };
    }

    // Explicit terminal resolvers — these forcibly pop the next result.
    proxy.single = (...args: unknown[]) => {
      rec('single', args);
      const result = next();
      if (opts.strictSingle && result.data == null && result.error == null) {
        return Promise.resolve({
          data: null,
          error: {
            code: 'PGRST116',
            message: 'JSON object requested, multiple (or no) rows returned',
            details: 'The result contains 0 rows',
            hint: null,
          },
        });
      }
      return Promise.resolve(result);
    };
    proxy.maybeSingle = (...args: unknown[]) => {
      rec('maybeSingle', args);
      return Promise.resolve(next());
    };
    proxy.returns = (...args: unknown[]) => {
      rec('returns', args);
      return Promise.resolve(next());
    };

    // Mutations always return the same thenable builder so a chain like
    // .update({...}).eq(...).is(...) resolves whenever it's awaited.
    proxy.update = (...args: unknown[]) => {
      rec('update', args);
      return proxy;
    };
    proxy.insert = (...args: unknown[]) => {
      rec('insert', args);
      return proxy;
    };
    proxy.upsert = (...args: unknown[]) => {
      rec('upsert', args);
      return proxy;
    };
    proxy.delete = (...args: unknown[]) => {
      rec('delete', args);
      return proxy;
    };

    // Thenable so the builder itself can be `await`ed. Real Supabase does
    // the same — its query-builder is a PromiseLike that triggers the
    // request when awaited.
    proxy.then = (
      onFulfilled?: (v: QueryResult) => unknown,
      onRejected?: (e: unknown) => unknown,
    ) => {
      if (resolved === null) resolved = next();
      return Promise.resolve(resolved).then(onFulfilled, onRejected);
    };

    return proxy;
  }

  return {
    auth: { getUser: vi.fn() },
    from: vi.fn((table: string) => {
      currentTable = table;
      // Fresh builder per `from()` so each chain has its own thenable cache
      // (avoids one query's resolution accidentally satisfying the next).
      return makeBuilder(table);
    }),
    rpc: vi.fn((name: string, params?: unknown) => {
      rpcCalls.push({ name, params });
      if (opts.rpcErrors && name in opts.rpcErrors) {
        return Promise.resolve({ data: null, error: opts.rpcErrors[name] });
      }
      return Promise.resolve({
        data: name in rpcResults ? rpcResults[name] : null,
        error: null,
      });
    }),
    __fromCalls: fromCalls,
    __rpcCalls: rpcCalls,
  };
}
