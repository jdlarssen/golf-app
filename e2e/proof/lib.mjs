// Shared helpers for the browser proofs. A proof is a plain node script: it
// makes its own rounds (names start with TEST-), drives the site in BASE, puts
// its pictures in OUT, and ends with code 1 when a point is wrong.
//
// Only two databases are allowed: one on this machine (127.0.0.1), or the shared
// test database. Never print a key or a code: the log and the pictures are public.
import { mkdirSync, writeFileSync } from 'node:fs';
import { createClient } from '@supabase/supabase-js';
import { chromium as chrome, devices, webkit } from '@playwright/test';

/** BROWSER=webkit runs the same proof in Safari's engine, set up as an iPhone. */
export const engine = process.env.BROWSER || 'chromium';
if (!['chromium', 'webkit'].includes(engine)) throw new Error(`BROWSER must be chromium or webkit, not ${engine}`);
const { userAgent, isMobile, hasTouch } = devices['iPhone 14'];
/**
 * A jump that cuts off the fetch behind the last tap makes Next open the tapped page the hard way, and WebKit lets that
 * one win. Nobody taps that fast by hand, so the jump is made once more when the first page is there.
 */
const patientGoto = (page) => {
  const goto = page.goto.bind(page);
  page.goto = async (...args) => {
    try { return await goto(...args); } catch (e) {
      if (!/interrupted/i.test(String(e?.message))) throw e;
      await page.waitForTimeout(1000);
      await page.waitForLoadState().catch(() => {});
      return goto(...args);
    }
  };
};
/** The proofs ask for `chromium` and get the engine of the run. What they say about Chromium's own options is left out. */
export const chromium = engine === 'chromium' ? chrome : {
  launch: async () => {
    const browser = await webkit.launch(); const open = browser.newContext.bind(browser);
    browser.newContext = async (options) => {
      // WebKit cannot stop a request while the page has a service worker. A proof that stops one runs without (`noWorker`).
      const ctx = await open({ userAgent, isMobile, hasTouch, ...(process.env.NO_WORKER && { serviceWorkers: 'block' }), ...options });
      ctx.on('page', patientGoto);
      return ctx;
    };
    return browser;
  },
};

const dbHost = new URL(process.env.NEXT_PUBLIC_SUPABASE_URL ?? '').hostname;
export const isLocal = dbHost === '127.0.0.1';
if (!isLocal && dbHost !== 'snwmueecmfqqdurxedxv.supabase.co') throw new Error('A proof runs on a local database or the test database only.');
const site = process.env.BASE && new URL(process.env.BASE).hostname;
if (site && !(isLocal ? site === 'localhost' : site.endsWith('.vercel.app'))) throw new Error(`BASE does not belong to this database: ${site}`);

export const db = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY, {
  auth: { autoRefreshToken: false, persistSession: false },
  global: { fetch: (u, o) => fetch(u, { ...o, signal: AbortSignal.timeout(25000) }) },
});
export const must = ({ data, error }) => { if (error) throw new Error(JSON.stringify(error)); return data; };
export const out = process.env.OUT ?? 'test-results/proof';
mkdirSync(out, { recursive: true });

/** The ten players. The same addresses on both databases; seed.mjs makes them on a local one. */
export const CAST = {
  anne: 'torny+dev-admin@example.test',
  kari: 'torny+tapptest1909-arrangor@example.test',
  ola: 'torny+tapptest1909-kompis@example.test',
  per: 'torny+dev-putter@example.test',
  ...Object.fromEntries(['selma', 'aksel', 'tuva', 'nina', 'jon', 'even'].map((k) => [k, `torny+dev-helprove-${k}@example.test`])),
};
export async function cast() {
  const who = {};
  for (const [k, email] of Object.entries(CAST)) who[k] = { email, ...must(await db.from('users').select('id, name').ilike('email', email).single()) };
  return who;
}
export const tee = async () => must(await db.from('tee_boxes').select('id, course_id').not('par_total_mens', 'is', null).limit(1).single());

const results = [];
/** One point, one line. */
export const check = (what, got, want) => {
  const ok = String(got) === String(want);
  results.push(ok);
  console.log(ok ? `OK   ${what}: ${got}` : `FEIL ${what}: ${got} (skal være ${want})`);
  return ok;
};
/** Something the proof could not try. It is not a point, and it must be reported. */
export const note = (line) => console.log(`IKKE PRØVD ${line}`);
/** The last line, and the exit code. A proof without a single point is wrong too. */
export const end = () => {
  const good = results.filter(Boolean).length;
  console.log(`\n${good} av ${results.length} punkter er riktige`);
  process.exitCode = results.length > 0 && good === results.length ? 0 : 1;
};

/** What every open page showed at the end, so a stopped proof can be read afterwards. */
const watched = new WeakSet();
function keepLastPages(browser) {
  if (watched.has(browser)) return;
  watched.add(browser);
  const close = browser.close.bind(browser);
  browser.close = async () => {
    const pages = browser.contexts().flatMap((c) => c.pages());
    for (const [i, page] of pages.entries()) {
      try {
        await page.screenshot({ path: `${out}/siste-${i + 1}.png`, timeout: 5000 });
        const text = await page.locator('body').innerText({ timeout: 5000 });
        writeFileSync(`${out}/siste-${i + 1}.txt`, `${new URL(page.url()).pathname}\n\n${text}`);
      } catch { /* The page is gone: there is nothing to keep. */ }
    }
    return close();
  };
}

export async function login(browser, base, email, path, viewport = { width: 390, height: 844 }) {
  keepLastPages(browser);
  const ctx = await browser.newContext({ viewport, deviceScaleFactor: 2, baseURL: base, locale: 'nb-NO' });
  const page = await ctx.newPage();
  page.on('response', (r) => { if (r.request().method() === 'POST' || r.status() >= 400) console.log('  svar', r.request().method(), r.status(), new URL(r.url()).pathname); });
  page.on('pageerror', (e) => console.log('  feil på siden:', e.message.split('\n')[0]));
  const otp = must(await db.auth.admin.generateLink({ type: 'magiclink', email })).properties.email_otp;
  await page.goto(`/login?step=verify&email=${encodeURIComponent(email)}&next=${encodeURIComponent(path)}`, { timeout: 60000 });
  await page.waitForLoadState('networkidle').catch(() => {});
  await page.waitForTimeout(1500);
  await page.getByLabel('Kode').pressSequentially(otp, { delay: 40 });
  await page.waitForTimeout(1500);
  if (otp.length < 8) await page.getByRole('button', { name: 'Logg inn' }).click();
  try { await page.waitForURL((u) => !/\/login\b/.test(u.pathname), { timeout: 40000, waitUntil: 'commit' }); }
  catch (e) {
    console.log('innlogging stoppet på', new URL(page.url()).pathname, '|', (await page.locator('main').first().innerText()).replaceAll(email, '<adresse>').replaceAll(otp, '<kode>').slice(0, 400));
    throw e;
  }
  return page;
}
export const finish = async (id) => console.log('avsluttet', JSON.stringify(must(await db.from('games').update({ status: 'finished', ended_at: new Date().toISOString() }).eq('id', id).select('id, status').single())));
