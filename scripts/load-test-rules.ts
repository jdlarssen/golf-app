// The rules of `load-test.ts`: where it may call, what it counts, when it stops.
// Vercel allows no load tests on this plan, and the account also holds production,
// so there are two targets only: the staging database and a server on this Mac.
import { createServer, type Server } from 'node:http';
import { connect } from 'node:net';
import { STAGING_SUPABASE_REF, supabaseTargetOf } from '../lib/supabaseTarget';

export type Side = 'base' | 'local';
export type Call = { at: number; ms: number; ok: boolean; side: Side; path: string };

/** Where a call goes, or null: then it must not be made. */
export function targetOf(url: string): Side | null {
  if (!URL.canParse(url)) return null;
  const { protocol, hostname } = new URL(url);
  if (protocol === 'https:' && supabaseTargetOf(url) === 'staging') return 'base';
  return protocol === 'http:' && (hostname === '127.0.0.1' || hostname === 'localhost') ? 'local' : null;
}

/**
 * The only way out, for the script and for the local server: a proxy that opens a
 * tunnel to the staging database and nothing else, and counts what comes back.
 */
export function startMeter(port: number, onBytes: (count: number) => void): Promise<Server> {
  const base = `${STAGING_SUPABASE_REF}.supabase.co`;
  const server = createServer((_request, response) => response.writeHead(403).end());
  server.on('connect', (request, phone, head) => {
    phone.on('error', () => phone.destroy());
    if (request.url !== `${base}:443`) return void phone.end('HTTP/1.1 403 Forbidden\r\n\r\n');
    const out = connect(443, base, () => {
      phone.write('HTTP/1.1 200 Connection Established\r\n\r\n');
      out.write(head);
      phone.pipe(out).pipe(phone);
    });
    out.on('data', (chunk) => onBytes(chunk.length));
    out.on('error', () => phone.destroy());
    out.on('close', () => phone.destroy());
    phone.on('close', () => out.destroy());
  });
  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, '127.0.0.1', () => resolve(server));
  });
}

export function percentile(values: number[], share: number): number {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.max(0, Math.ceil(sorted.length * share) - 1)] ?? 0;
}

const WINDOW_MS = 20_000;

/** Why the test must stop now, or null. Only the database is timed: `local` is the Mac. */
export function stopReason(calls: Call[], now: number): string | null {
  const errors = calls.filter((call) => !call.ok).length;
  if (calls.length >= 100 && errors / calls.length >= 0.01) return `${errors} feil av ${calls.length} kall`;
  const medians = [1, 2].map((back) => {
    const inWindow = (call: Call) => call.at > now - back * WINDOW_MS && call.at <= now - (back - 1) * WINDOW_MS;
    return percentile(calls.filter((call) => call.side === 'base' && inWindow(call)).map((call) => call.ms), 0.5);
  });
  return medians.every((ms) => ms > 500) ? `median over 500 ms i to målinger på rad (${medians.map(Math.round)})` : null;
}

type Disk = { mb: number; ops: number };

/** Read and written since the machine started, from the database's own metrics page. Null when it has no disk numbers. */
export function diskOf(metrics: string): Disk | null {
  const sum = (names: string) => {
    const lines = metrics.matchAll(new RegExp(`^node_disk_(?:${names})_total\\{[^}]*device="(?:nvme\\d+n\\d+|[sv]d[a-z])"[^}]*\\} (\\S+)`, 'gm'));
    return [...lines].reduce<number | null>((all, [, value]) => (all ?? 0) + Number(value), null);
  };
  const [moved, ops] = [sum('read_bytes|written_bytes'), sum('reads_completed|writes_completed')];
  return moved === null || ops === null ? null : { mb: moved / 1e6, ops };
}

/**
 * An estimate: how many minutes the disk keeps this up from a full budget. The plan
 * holds 250 operations and 5 MB a second for ever, and 11 800 and 261 for 30 minutes a day.
 */
export function enduranceMinutes(use: Disk): Disk {
  const last = (rate: number, steady: number, top: number) => (rate <= steady ? Infinity : (30 * (top - steady)) / (rate - steady));
  return { ops: last(use.ops, 250, 11_800), mb: last(use.mb, 5, 261) };
}

/**
 * Whether a page came through. Next answers 200 before the page is read, so a failed
 * read or a redirect shows only as a mark in the HTML.
 */
export function pageIsWhole(html: string): boolean {
  return !/data-dgst="(?!BAILOUT_TO_CLIENT_SIDE_RENDERING)|id="__next-page-redirect"/.test(html);
}
