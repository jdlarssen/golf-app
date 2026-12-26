// The back button after a logout never shows a signed-in page again. Tried in a browser that freezes pages and shows them
// again as they were (bfcache), and in one that loads them anew. Ola and Kari are no admins. Changes nothing in the database.
import { cast, check, chromium, db, end, login, must, note, out } from './lib.mjs';

const who = await cast(); const { ola, kari } = who; const BASE = process.env.BASE;
const at = (p) => new URL(p.url()).pathname;
const hide = (text) => [ola, kari].reduce((s, u) => s.replaceAll(u.email, '<adresse>').replaceAll(encodeURIComponent(u.email), '<adresse>'), String(text));
const see = async (p, path) => { const r = await p.goto(path, { waitUntil: 'load', timeout: 60000 }); await p.waitForLoadState('networkidle', { timeout: 10000 }).catch(() => {}); return r; };
/** Whether the last page shown again came frozen. Kept in the tab, because the page may leave at once. */
const FROZEN = 'proof-frozen';
const watch = (p) => p.addInitScript((k) => addEventListener('pageshow', (e) => { if (e.persisted) sessionStorage.setItem(k, location.pathname); }), FROZEN);
const back = async (p) => { await p.evaluate((k) => sessionStorage.removeItem(k), FROZEN); await p.goBack({ timeout: 8000 }).catch(() => {}); await p.waitForTimeout(4000); return p.evaluate((k) => sessionStorage.getItem(k), FROZEN); };
const logOut = async (p) => { await see(p, '/profile'); await p.getByRole('button', { name: 'Logg ut', exact: true }).click(); await p.waitForURL((u) => u.pathname === '/login', { timeout: 40000 }); await p.waitForLoadState('networkidle', { timeout: 10000 }).catch(() => {}); };
/** Logs in on a page that is there already: the next player on the same computer. */
const again = async (p, u) => {
  await see(p, `/login?step=verify&email=${encodeURIComponent(u.email)}&next=/profile`); await p.waitForTimeout(1500);
  const code = must(await db.auth.admin.generateLink({ type: 'magiclink', email: u.email })).properties.email_otp;
  await p.getByLabel('Kode').pressSequentially(code, { delay: 40 }); await p.waitForTimeout(1500);
  if (code.length < 8) await p.getByRole('button', { name: 'Logg inn' }).click();
  await p.waitForURL((url) => url.pathname !== '/login', { timeout: 40000 });
};
/** Nothing from the signed-in site is left on the screen. */
const signedOut = async (tag, p, u) => {
  check(`${tag}: siden`, at(p), '/login');
  check(`${tag}: ingen utloggingsknapp`, await p.getByRole('button', { name: /^Logg ut/ }).filter({ visible: true }).count(), 0);
  check(`${tag}: adressen til spilleren vises ikke`, (await p.locator('body').innerText()).includes(u.email), false);
};

let page;
for (const [tag, freezes, options] of [['med lager', true, { channel: 'chromium', ignoreDefaultArgs: ['--disable-back-forward-cache'] }], ['uten lager', false, {}]]) {
  const browser = await chromium.launch(options).catch((e) => { if (!freezes) throw e; return null; });
  if (!browser) { note(`${tag}: nettleseren som lagrer sider, er ikke installert her`); continue; }
  try {
    page = await login(browser, BASE, ola.email, '/profile'); const ctx = page.context(); await watch(page);
    const own = await see(page, '/profile'); const kept = own.headers()['cache-control'] ?? 'ingen';
    check(`${tag}: nettleseren får ikke lagre profilen`, /no-store/.test(kept) ? 'no-store' : kept, 'no-store');
    check(`${tag}: Ola får sin egen profil`, (await page.content()).includes(ola.email), true);

    // Logged in, the back button shows the page as before.
    await see(page, '/klubbhuset'); await see(page, '/spillformater'); if (freezes) await ctx.setOffline(true);
    const frozen = await back(page); const text = await page.locator('body').innerText().catch(() => '');
    if (freezes && !frozen) note(`${tag}: innlogget uten nett. Nettleseren lagret ikke Klubbhuset, så siden kunne ikke vises igjen`);
    else { check(`${tag}: innlogget${freezes ? ' og uten nett' : ''}, tilbake viser Klubbhuset`, at(page), '/klubbhuset'); check(`${tag}: siden er ikke byttet ut`, text.length > 0 && !text.includes('Du er uten nett'), true); }
    await ctx.setOffline(false);

    // One step back is the profile, the next is the clubhouse. Both lead to the login.
    await see(page, '/klubbhuset'); await logOut(page);
    const one = await back(page); await signedOut(`${tag}: ett steg tilbake etter «Logg ut»`, page, ola); await page.screenshot({ path: `${out}/${freezes ? 1 : 3}-ett-steg-tilbake.png` });
    const two = await back(page); await signedOut(`${tag}: to steg tilbake etter «Logg ut»`, page, ola);
    console.log(`  ${tag}: kom fra lageret: ${[one, two].map((path) => path ?? 'nei').join(', ')}`);
    if (freezes && !one && !two) note(`${tag}: ingen av sidene kom fra lageret, så den veien er ikke prøvd`);

    if (freezes) {
      await again(page, kari); await see(page, '/profile'); const html = await page.content();
      check('neste spiller i samme nettleser får sin egen profil', html.includes(kari.email) && !html.includes(ola.email), true); await page.screenshot({ path: `${out}/2-neste-spiller.png` });
      await logOut(page); await back(page); await signedOut('neste spiller, tilbake etter «Logg ut»', page, kari);
    }
  } catch (e) {
    check(`${tag}: skriptet kom i mål`, hide(e?.message ?? e).split('\n').slice(0, 2).join(' ').slice(0, 400), 'ja');
  } finally { await browser.close(); }
}
end();
