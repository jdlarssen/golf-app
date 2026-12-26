/**
 * Load test: 25, 50, 100 and 150 phones open Tørny at the same time, against the
 * STAGING database and a local production build (`load-test-rules.ts` refuses the
 * rest). Four of five are the app, one of five is the website. Each opens Home, the
 * round and hole 1, and then listens to the strokes. No start without a clear.
 *
 * Every byte from the database goes through two counters in this process, so the
 * local server and the script need the proxy settings:
 *
 *   NODE_USE_ENV_PROXY=1 HTTPS_PROXY=http://127.0.0.1:3130 npx next start -H 127.0.0.1 -p 3000
 *   NODE_USE_ENV_PROXY=1 HTTPS_PROXY=http://127.0.0.1:3129 npx --offline tsx \
 *     --env-file=.env.staging.local --tsconfig scripts/tsconfig.json scripts/load-test.ts --one
 *
 * `--one` is one app visit and one web visit, and a forecast. `--steps 25,150` is the test.
 * The round is set to active while it runs, and everything it changed is set back at
 * the end, also after Ctrl-C. It stops when the database is slow, silent or gives errors.
 * Response times for /api and pages are the Mac's, not Vercel's.
 */
import { readFileSync } from 'node:fs';
import { monitorEventLoopDelay } from 'node:perf_hooks';
import { setTimeout as sleep } from 'node:timers/promises';
import { parseArgs } from 'node:util';
import { createChunks, stringToBase64URL } from '@supabase/ssr';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '../lib/database.types';
import { GAME_SELECT, PLAYER_SELECT } from '../lib/games/gameBundleRows';
import { getRoundScoresForGames } from '../lib/games/getRoundScoresForGames';
import { selectAllRows } from '../lib/supabase/selectAllRows';
import { SERVER_SCORE_COLUMNS } from '../lib/sync/conflict';
import { diskOf, enduranceMinutes, percentile, startMeter, stopReason, targetOf, type Call } from './load-test-rules';

const GAME = '00d5239c-87f0-447e-b198-e38dbb1d4dc2'; // «Kapasitet 2 ny 150», finished
const MAX_BYTES = 300_000_000;
const { values: args } = parseArgs({
  options: { one: { type: 'boolean' }, steps: { type: 'string' }, web: { type: 'string', default: 'http://127.0.0.1:3000' } },
});
const steps = args.one ? [1] : (args.steps ?? '').split(',').map(Number);
const url = process.env.NEXT_PUBLIC_SUPABASE_URL ?? '';
if (steps.some((n) => !(n >= 1 && n <= 150))) throw new Error('Velg --one eller --steps 25,50,100,150 (høyst 150)');
if (targetOf(url) !== 'base' || targetOf(args.web) !== 'local') throw new Error('Bare testbasen og en server på denne Macen');
if (!process.env.NODE_USE_ENV_PROXY || process.env.HTTPS_PROXY !== 'http://127.0.0.1:3129') throw new Error('Mangler proxy-innstillingene øverst i fila');

/** The app's own query text, read from its file, so the test asks for what the app asks for. */
function appSelect(file: string, name: string): string {
  const found = readFileSync(`native/app/src/data/${file}`, 'utf8').match(new RegExp(`const ${name} =\\s*'([^']+)'`));
  if (!found) throw new Error(`Fant ikke ${name} i ${file}`);
  return found[1];
}
const HOME = appSelect('homeList.ts', 'HOME_SELECT');
const PROFILE = appSelect('profile.ts', 'PROFILE_SELECT');

const stop = new AbortController();
function halt(why: string) {
  if (!stop.signal.aborted) console.log(`STOPP: ${why}`);
  stop.abort();
}
process.on('SIGINT', () => halt('avbrutt'));
process.on('SIGTERM', () => halt('avbrutt'));

const bytes = { phones: 0, server: 0 };
const total = () => bytes.phones + bytes.server;
const count = (from: keyof typeof bytes) => (n: number) => {
  bytes[from] += n;
  if (total() > MAX_BYTES) halt('300 MB mottatt');
};
const mb = (n: number) => `${(n / 1e6).toFixed(1)} MB`;

let calls: Call[] = [];
/** `fetch` for a phone: refuses other targets, gives up after 15 seconds, and is timed to the last byte. */
async function timedFetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
  const address = new URL(input instanceof Request ? input.url : input);
  const side = targetOf(address.href);
  if (!side) throw new Error('Adressen er ikke tillatt');
  const start = performance.now();
  let ok = false;
  try {
    const signal = AbortSignal.any([stop.signal, AbortSignal.timeout(15_000), ...(init?.signal ? [init.signal] : [])]);
    const response = await fetch(input, { ...init, signal, redirect: 'manual' });
    const body = await response.arrayBuffer();
    ok = response.status < 300;
    return new Response(body.byteLength ? body : null, response);
  } finally {
    const at = performance.now();
    const path = address.pathname.replace('/rest/v1/', '').replace(/[0-9a-f]{8}-[0-9a-f-]{27}/g, '[id]');
    if (!stop.signal.aborted) calls.push({ at, ms: at - start, ok, side, path });
  }
}

type Db = SupabaseClient<Database>;
type Phone = { userId: string; db: Db; headers: { app: HeadersInit; web: HeadersInit } };
const auth = { persistSession: false, autoRefreshToken: false };
const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY!;
const adminFetch: typeof fetch = (input, init) => fetch(input, { ...init, signal: init?.signal ?? AbortSignal.timeout(20_000) });
const admin: Db = createClient<Database>(url, serviceKey, { auth, global: { fetch: adminFetch } });
const must = <T,>({ data, error }: { data: T; error: { message: string } | null }): NonNullable<T> => {
  if (error || data == null) throw new Error(error?.message ?? 'Tomt svar');
  return data;
};

async function login(userId: string, email: string): Promise<Phone> {
  const db = createClient<Database>(url, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!, { auth, global: { fetch: timedFetch } });
  const link = await admin.auth.admin.generateLink({ type: 'magiclink', email });
  if (link.error) throw new Error(link.error.message);
  const { session } = must(await db.auth.verifyOtp({ type: 'magiclink', token_hash: link.data.properties.hashed_token }));
  const name = `sb-${new URL(url).hostname.split('.')[0]}-auth-token`;
  const cookie = createChunks(name, `base64-${stringToBase64URL(JSON.stringify(session))}`).map((c) => `${c.name}=${c.value}`).join('; ');
  return { userId, db, headers: { app: { Authorization: `Bearer ${session!.access_token}` }, web: { cookie } } };
}

const get = (phone: Phone, kind: 'app' | 'web', path: string) => timedFetch(args.web + path, { headers: phone.headers[kind] });

/** The round as the app reads it: `fetchGameBundle` and `seedGameScores`. */
async function round({ db, userId }: Phone, id: string) {
  const bundle = async () => {
    await Promise.all([
      db.from('games').select(`${GAME_SELECT}, started_at, timezone, is_round_card`).eq('id', id).maybeSingle(),
      db.from('game_players').select(PLAYER_SELECT).eq('game_id', id),
    ]);
    await db.from('game_players').select('paid_at').eq('game_id', id).eq('user_id', userId).maybeSingle();
  };
  const scores = (from: number, to: number) => db.from('scores').select(SERVER_SCORE_COLUMNS).eq('game_id', id).order('id').range(from, to);
  await Promise.all([bundle(), selectAllRows(scores, 'load-test')]);
}

/** Home.tsx `refresh` on a phone with nothing stored, then GameHome and Hole. The app's «mark as read» is left out. */
async function appVisit(phone: Phone) {
  const { db, userId } = phone;
  const cards = async () => {
    const rows = must(
      await db.from('game_players').select(HOME).eq('user_id', userId)
        .in('games.status', ['scheduled', 'active', 'finished']).is('games.source_game_id', null)
        .overrideTypes<{ games: { id: string; status: string; ended_at: string; game_mode: string } }[], { merge: false }>(),
    );
    const last = rows.map((row) => row.games).filter((game) => game.status === 'finished').sort((a, b) => b.ended_at.localeCompare(a.ended_at))[0];
    if (last) await getRoundScoresForGames(db, userId, [last.id]);
    await Promise.all([round(phone, GAME), last?.game_mode === 'stableford' ? round(phone, last.id) : null]);
  };
  const routes = ['inbox', 'liga', 'cup', 'terminliste', 'aeresliste', 'kavalkade/status'];
  await Promise.all([db.from('users').select(PROFILE).eq('id', userId).single(), cards(), ...routes.map((path) => get(phone, 'app', `/api/${path}`))]);
  await round(phone, GAME);
  await listen(phone);
  await round(phone, GAME);
}

async function webVisit(phone: Phone) {
  await get(phone, 'web', '/');
  await get(phone, 'web', `/games/${GAME}`);
  await listen(phone);
  await get(phone, 'web', `/games/${GAME}/leaderboard`);
}

const listening = new Set<Phone>();
let closing = false;
let topic = 0;
let target: { user_id: string; hole_number: number; putts: number | null };
let change = { putts: null as number | null, sentAt: 0, heard: new Map<Phone, number>() };

/** The app's channel for the round. A phone that is refused or falls out stops the test. */
async function listen(phone: Phone) {
  await phone.db.realtime.setAuth(); // No argument, as in the app (#1366).
  phone.db.channel(`load-test#${++topic}`)
    .on('postgres_changes', { event: '*', schema: 'public', table: 'scores', filter: `game_id=eq.${GAME}` }, ({ new: row }) => {
      const hit = 'putts' in row && row.user_id === target.user_id && row.hole_number === target.hole_number && row.putts === change.putts;
      if (hit && !change.heard.has(phone)) change.heard.set(phone, performance.now() - change.sentAt);
    })
    .subscribe((status, error) => {
      if (status === 'SUBSCRIBED') listening.add(phone);
      else if (!closing) halt(`direktekanalen svarte ${status} ${error?.message.match(/too_many_\w+/)?.[0] ?? ''}`);
    });
}

/** The database must answer a light question within 5 seconds, or the test stops. */
async function pulse() {
  const { error } = await admin.from('games').select('id').eq('id', GAME).abortSignal(AbortSignal.timeout(5_000));
  if (error) halt('testbasen svarte ikke på en lett spørring innen 5 sekunder');
}

/** The disk counters (same source as `basemaal.mjs`), or null when the page did not answer. */
async function readDisk() {
  const headers = { authorization: `Basic ${Buffer.from(`service_role:${serviceKey}`).toString('base64')}` };
  const page = await adminFetch(`${url}/customer/v1/privileged/metrics`, { headers, redirect: 'error' }).catch(() => null);
  const disk = page?.ok ? diskOf(await page.text().catch(() => '')) : null;
  return disk && { ...disk, at: performance.now() };
}

function diskReport(label: string, from: Awaited<ReturnType<typeof readDisk>>, to: Awaited<ReturnType<typeof readDisk>>) {
  if (!from || !to) return console.log(`${label}: ingen disktall`);
  const seconds = (to.at - from.at) / 1000;
  const [mbs, ops] = [(to.mb - from.mb) / seconds, (to.ops - from.ops) / seconds];
  const minutes = enduranceMinutes(mbs, ops);
  console.log(`${label}: ${mbs.toFixed(1)} MB/s, ${Math.round(ops)} operasjoner/s. Anslag med fullt budsjett: ${minutes === Infinity ? 'under den varige grensen' : `holder i ${Math.round(minutes)} minutter`}`);
}

async function setPutts(putts: number | null) {
  change = { putts, sentAt: performance.now(), heard: new Map() };
  const key = { game_id: GAME, user_id: target.user_id, hole_number: target.hole_number };
  if (must(await admin.from('scores').update({ putts }).match(key).select('putts')).length !== 1) throw new Error('Slaget ble ikke endret');
}

function report(phones: number, minutes: number, received: number, lagMs: number) {
  console.log(`\n${phones} telefoner · ${Math.round(calls.length / minutes)} kall i minuttet · ${mb(received / phones)} per telefon · ${mb(total())} til nå · Macen selv sen ${Math.round(lagMs)} ms (p95)`);
  for (const side of ['base', 'local'] as const) {
    const own = calls.filter((call) => call.side === side);
    const ms = (list: Call[], share: number) => Math.round(percentile(list.map((call) => call.ms), share));
    console.log(`${side === 'base' ? 'Testbasen' : '/api og sider (Macen, ikke Vercel)'}: ${own.length} kall, median ${ms(own, 0.5)} ms, p95 ${ms(own, 0.95)} ms, ${own.filter((call) => !call.ok).length} feil`);
    const paths = [...Map.groupBy(own, (call) => call.path)].sort((a, b) => ms(b[1], 0.95) - ms(a[1], 0.95));
    for (const [path, list] of paths.slice(0, 5)) console.log(`  ${path}: ${list.length} kall, median ${ms(list, 0.5)} ms, p95 ${ms(list, 0.95)} ms`);
  }
}

/** One step: the phones open Tørny, then two strokes change (there and back) while they listen. */
async function step(phones: Phone[], spreadMs: number, visit: (phone: Phone, index: number) => Promise<void>) {
  calls = [];
  closing = false;
  const judge = () => {
    const why = stopReason(calls, performance.now());
    if (why) halt(why);
  };
  const diskBefore = await readDisk();
  if (!diskBefore) return halt('fikk ikke lest disktellerne');
  let diskLast: typeof diskBefore | null = diskBefore;
  const [start, before, lag] = [performance.now(), total(), monitorEventLoopDelay()];
  lag.enable();
  const watch = setInterval(() => void (judge(), pulse()), 5_000);
  const watchDisk = setInterval(async () => {
    const now = await readDisk();
    diskReport('Disken siste minutt', diskLast, now);
    diskLast = now ?? diskLast;
  }, 60_000);
  const visits = await Promise.allSettled(phones.map(async (phone, index) => {
    await sleep(Math.random() * spreadMs, undefined, { signal: stop.signal });
    await visit(phone, index);
  }));
  judge();
  report(phones.length, (performance.now() - start) / 60_000, total() - before, lag.percentile(95) / 1e6);
  const broken = visits.filter((result) => result.status === 'rejected').length;
  if (broken > calls.filter((call) => !call.ok).length) halt(`${broken} telefoner stoppet uten at et kall feilet`);
  for (const putts of [target.putts === 1 ? 2 : 1, target.putts]) {
    if (stop.signal.aborted) break;
    await sleep(8_000);
    await setPutts(putts);
    await sleep(5_000);
    const ms = [...change.heard.values()];
    console.log(`Direktekanalen: ${listening.size} tilkoblet, ${ms.length} fikk endringen, median ${Math.round(percentile(ms, 0.5))} ms, lengst ${Math.round(Math.max(0, ...ms))} ms`);
  }
  clearInterval(watch);
  clearInterval(watchDisk);
  diskReport('Disken, hele trinnet', diskBefore, await readDisk());
  closing = true;
  await Promise.all(phones.map((phone) => phone.db.removeAllChannels()));
  listening.clear();
}

async function main() {
  const meters = [await startMeter(3129, count('phones')), await startMeter(3130, count('server'))];
  await pulse();
  if (stop.signal.aborted) throw new Error('Ingenting er endret');
  const before = must(await admin.from('games').select('*').eq('id', GAME).single());
  if (before.status !== 'finished') throw new Error('Testrunden er ikke avsluttet');
  const players = must(await admin.from('game_players').select('user_id, accepted_at, users!game_players_user_id_fkey!inner(email, is_admin)').eq('game_id', GAME).is('withdrawn_at', null).order('user_id'));
  const unaccepted = players.filter((row) => row.accepted_at === null).map((row) => row.user_id);
  target = must(await admin.from('scores').select('user_id, hole_number, putts').eq('game_id', GAME).gte('strokes', 3).order('id').limit(1).single());
  console.log(`Settes tilbake til: finished, ended_at ${before.ended_at}, putts ${target.putts} på hull ${target.hole_number}, ${unaccepted.length} uten accepted_at`);
  const phones: Phone[] = [];
  try {
    const wanted = players.filter((row) => !row.users.is_admin && row.users.email).slice(0, Math.max(...steps));
    for (const [index, row] of wanted.entries()) {
      if (index >= 30) await sleep(10_000, undefined, { signal: stop.signal }); // 30 at once, then 6 a minute.
      phones.push(await login(row.user_id, row.users.email!));
    }
    const perLogin = total() / phones.length;
    await get(phones[0], 'app', '/api/inbox');
    if (!bytes.server || !calls.at(-1)?.ok) throw new Error('Den lokale serveren svarer ikke, eller den går ikke gjennom telleren');
    must(await admin.from('games').update({ status: 'active' }).eq('id', GAME).eq('status', 'finished').select('id').single());
    if (args.one) {
      const marks = [total()];
      await step(phones, 0, async (phone) => {
        await appVisit(phone);
        console.log(`Ett besøk i appen: ${calls.length} kall`);
        marks.push(total());
        await webVisit(phone);
        marks.push(total());
      });
      const all = 150 * perLogin + 260 * (marks[1] - marks[0]) + 65 * (marks[2] - marks[1]);
      console.log(`Alle fire trinn vil gi ${mb(all)}. Taket er ${mb(MAX_BYTES)}.`);
    } else {
      for (const n of steps) {
        if (!stop.signal.aborted) await step(phones.slice(0, n), 120_000, (phone, index) => (index % 5 === 4 ? webVisit(phone) : appVisit(phone)));
        if (n !== steps.at(-1)) await sleep(60_000, undefined, { signal: stop.signal });
      }
    }
  } finally {
    closing = true;
    stop.abort();
    await restore(before, unaccepted);
    for (const meter of meters) meter.close();
  }
}

/** Sets back what the run changed, until the round reads as it did before. */
async function restore(before: Database['public']['Tables']['games']['Row'], unaccepted: string[]) {
  const { status, ended_at, finish_pipeline_at } = before;
  for (let attempt = 1; attempt <= 20; attempt++) {
    await sleep(5_000); // The pages write `accepted_at` after they have answered.
    try {
      const { putts } = must(await admin.from('scores').select('putts').match({ game_id: GAME, user_id: target.user_id, hole_number: target.hole_number }).single());
      if (putts !== target.putts) await setPutts(target.putts);
      must(await admin.from('game_players').update({ accepted_at: null }).eq('game_id', GAME).in('user_id', unaccepted).select('user_id'));
      const now = must(await admin.from('games').update({ status, ended_at, finish_pipeline_at }).eq('id', GAME).select('*').single());
      const changed = Object.keys(before).filter((key) => JSON.stringify(before[key as keyof typeof before]) !== JSON.stringify(now[key as keyof typeof now]));
      if (changed.length) throw new Error(`disse feltene er endret: ${changed.join(', ')}`);
      return console.log('Runden er satt tilbake, alle felt er som før');
    } catch (error) {
      console.log(`Forsøk ${attempt} på å sette tilbake: ${(error as Error).message}`);
    }
  }
  throw new Error('RUNDEN ER IKKE SATT TILBAKE. Verdiene står øverst.');
}

main().then(
  () => process.exit(0),
  (error: Error) => {
    if (error.name !== 'AbortError') console.log(error.message);
    process.exit(1);
  },
);
