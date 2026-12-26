// The profile opened again after a save, and after a change made elsewhere. Kari's own values are put back.
// A form that was sent is not in the browser's history (#2746), so the way back to it is the menu.
import { cast, check as say, chromium, db, end, login, must, out } from './lib.mjs';
const who = await cast(); const browser = await chromium.launch();
const kari = who.kari; const setHcp = async (n) => must(await db.from('users').update({ hcp_index: n }).eq('id', kari.id).select('hcp_index').single()).hcp_index;
const before = must(await db.from('users').select('hcp_index, product_updates_unsubscribed_at').eq('id', kari.id).single());
try {
  await setHcp(18);
  const page = await login(browser, process.env.BASE, kari.email, '/');
  // The pages that were left are in the document too, hidden.
  const field = page.locator('#hcp_index:visible'); const value = async () => (await field.inputValue()).replace(',', '.').replace(/\.0$/, '');
  const link = async (href) => { await page.locator(`[data-testid="bottom-nav"] a[href="${href}"]:visible`).first().click(); await page.waitForURL((u) => u.pathname === href); await page.waitForTimeout(2500); };
  // 1. Save, one step back, then the profile again.
  await link('/profile'); say('åpner på', await value(), 18);
  await field.fill('12'); await page.locator('form:visible').filter({ has: field }).locator('button[type="submit"]:visible').first().click();
  await page.waitForURL(/profile=updated/); await page.waitForTimeout(2000);
  await page.goBack(); await page.waitForTimeout(2500); say('ett steg tilbake etter lagringen er Hjem, ikke skjemaet', new URL(page.url()).pathname, '/');
  await link('/profile'); say('18 til 12, lagre, så Profil igjen', await value(), 12); await page.screenshot({ path: `${out}/1-profil.png` });
  // 2. H2: typed on another phone while this page is hidden behind Home.
  await setHcp(18); await page.goto('/profile', { timeout: 60000 }); await field.waitFor(); await page.waitForTimeout(2000); say('lastet på nytt', await value(), 18);
  await link('/'); await setHcp(12); await link('/profile');
  say('endret på en annen telefon, Hjem, så Profil', await value(), 12); await page.screenshot({ path: `${out}/2-profil.png` });
  // 3. The mail switch: turned here, then away and «back».
  const sw = page.locator('[data-testid="monthly-digest-toggle"]:visible').getByRole('switch'); const on = await sw.getAttribute('aria-checked');
  await sw.click(); await page.waitForTimeout(3000); const now = await sw.getAttribute('aria-checked');
  say('bryteren etter trykket', now, on === 'true' ? 'false' : 'true');
  await link('/'); await page.goBack(); await page.waitForTimeout(2500);
  say('bryteren, Hjem, så tilbake i nettleseren', await sw.getAttribute('aria-checked'), now);
} catch (e) {
  say('skriptet kom i mål', String(e?.message ?? e).split('\n')[0].slice(0, 300), 'ja');
} finally {
  await browser.close();
  must(await db.from('users').update(before).eq('id', kari.id).select('id'));
  console.log('Kari er satt tilbake');
}
end();
