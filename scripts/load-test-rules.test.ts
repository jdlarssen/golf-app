import { once } from 'node:events';
import { request, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterEach, describe, expect, it } from 'vitest';
import { PROD_SUPABASE_REF, STAGING_SUPABASE_REF } from '../lib/supabaseTarget';
import { diskOf, enduranceMinutes, pageIsWhole, startMeter, stopReason, targetOf, type Call } from './load-test-rules';

const STAGING = `${STAGING_SUPABASE_REF}.supabase.co`;
const REFUSED = [
  `${PROD_SUPABASE_REF}.supabase.co`,
  'golf-app-git-main.vercel.app',
  'tornygolf.no',
  'www.tornygolf.no',
  'tørny.no',
  'example.com',
  `${STAGING}.example.com`,
  `${STAGING_SUPABASE_REF}.example.com`,
];

describe('targetOf', () => {
  it.each([...REFUSED.map((host) => `https://${host}/rest/v1/games`), '', 'not a url', `http://${STAGING}/`])(
    'refuses «%s»',
    (url) => expect(targetOf(url)).toBeNull(),
  );
  it('knows the staging database and a server on this Mac', () => {
    expect(targetOf(`https://${STAGING}/rest/v1/games`)).toBe('base');
    expect(targetOf('http://127.0.0.1:3000/api/cup')).toBe('local');
    expect(targetOf('http://localhost:3000/')).toBe('local');
  });
});

describe('startMeter', () => {
  let meter: Server;
  afterEach(() => meter.close());

  // The refusal happens before any connection is made, so no test reaches the net.
  it.each([...REFUSED.slice(0, 4), 'xn--trny-gra.no', `${STAGING}.example.com`])('opens no way to %s', async (host) => {
    meter = await startMeter(0, () => {});
    const { port } = meter.address() as AddressInfo;
    const call = request({ port, host: '127.0.0.1', method: 'CONNECT', path: `${host}:443` }).end();
    const [answer] = await once(call, 'connect');
    expect(answer.statusCode).toBe(403);
  });
});

describe('stopReason', () => {
  const calls = (n: number, at: number, ms: number, ok = true): Call[] =>
    Array.from({ length: n }, () => ({ at, ms, ok, side: 'base', path: 'games' }));

  it('stops when the median is over 500 ms in two 20-second windows in a row', () => {
    expect(stopReason([...calls(9, 5_000, 600), ...calls(9, 25_000, 600)], 40_000)).toMatch(/median/);
    expect(stopReason([...calls(9, 5_000, 100), ...calls(9, 25_000, 600)], 40_000)).toBeNull();
    expect(stopReason([...calls(9, 5_000, 600), ...calls(9, 25_000, 500)], 40_000)).toBeNull();
  });
  it('does not judge the database by the answers from the Mac', () => {
    const local = [...calls(9, 5_000, 900), ...calls(9, 25_000, 900)].map((c) => ({ ...c, side: 'local' as const }));
    expect(stopReason(local, 40_000)).toBeNull();
  });
  it('stops at 1 % errors', () => {
    expect(stopReason([...calls(99, 39_000, 100), ...calls(1, 39_000, 100, false)], 40_000)).toMatch(/feil/);
    expect(stopReason([...calls(199, 39_000, 100), ...calls(1, 39_000, 100, false)], 40_000)).toBeNull();
  });
});

describe('the disk', () => {
  it('adds the disks, and leaves out partitions and the memory disks', () => {
    const line = (name: string, device: string, value: number) => `node_disk_${name}_total{device="${device}",x="1"} ${value}`;
    const text = ['# HELP', ...['nvme0n1', 'nvme1n1', 'nvme0n1p1', 'zram0', 'loop3'].flatMap((device) => [
      line('read_bytes', device, 3e6), line('written_bytes', device, 1e6), line('reads_completed', device, 40), line('writes_completed', device, 10),
    ])].join('\n');
    expect(diskOf(text)).toEqual({ mb: 8, ops: 100 });
    expect(diskOf('node_load1 0.5')).toBeNull();
  });
  it('lasts for ever under the steady limits, and 30 minutes at the top', () => {
    expect(enduranceMinutes({ ops: 250, mb: 5 })).toEqual({ ops: Infinity, mb: Infinity });
    expect(enduranceMinutes({ ops: 11_800, mb: 133 })).toEqual({ ops: 30, mb: 60 });
  });
});

it('a page that failed or redirected after it answered 200 is not whole', () => {
  expect(pageIsWhole('<main>Runden</main><template data-dgst="BAILOUT_TO_CLIENT_SIDE_RENDERING"></template>')).toBe(true);
  expect(pageIsWhole('<template data-dgst="123456"></template>')).toBe(false);
  expect(pageIsWhole('<template data-dgst="NEXT_REDIRECT;replace;/login;307;"></template>')).toBe(false);
  expect(pageIsWhole('<meta id="__next-page-redirect" http-equiv="refresh">')).toBe(false);
});
