// The course page and a saved draft. Uses its own course and its own draft.
import { cast, check as say, chromium, db, end, login, must, out } from './lib.mjs';
const who = await cast(); const browser = await chromium.launch(); const n = Date.now();
const A = `TEST-Bane-${n}`; const B = `${A}-ny`;
const course = must(await db.from('courses').insert({ name: A, created_by: who.anne.id }).select('id').single()).id;
must(await db.from('course_holes').insert(Array.from({ length: 18 }, (_, i) => ({ course_id: course, hole_number: i + 1, par_mens: 4, par_ladies: 4, par_juniors: 4, stroke_index: i + 1 }))).select('hole_number'));
const tee = must(await db.from('tee_boxes').insert({ course_id: course, name: 'Gul', slope_mens: 113, course_rating_mens: 72, par_total_mens: 72 }).select('id').single()).id;
console.log('bane', course, 'tee', tee);
const page = await login(browser, process.env.BASE, who.anne.email, '/profile');
try {
  // Next's own navigation: the page that is left stays alive, hidden. A form that was sent is not in the history (#2746).
  const push = async (path) => { await page.evaluate((p) => window.next.router.push(p), path); await page.waitForURL((u) => u.pathname === path, { timeout: 60000 }); await page.waitForTimeout(3000); };
  const name = page.locator('input[name="name"]:not([type="hidden"]):visible').first(); const form = `/admin/courses/${course}/edit`;
  await push('/admin/courses'); await push(form); await name.waitFor();
  say('banen åpner på', await name.inputValue(), A);
  await name.fill(B); await page.locator('form button[type="submit"]:visible').last().click();
  await page.waitForURL(/status=updated/, { timeout: 60000 }); await page.waitForTimeout(2000);
  await push(form); await name.waitFor();
  say('banen: nytt navn, lagre, så skjemaet igjen', await name.inputValue(), B); await page.screenshot({ path: `${out}/1-bane.png` });
  // arr-1: a saved draft, opened again after a save.
  const D = `TEST-Utkast-${n}`; const E = `${D}-ny`;
  const draft = must(await db.from('games').insert({ name: D, course_id: course, tee_box_id: tee, game_mode: 'stableford', mode_config: { kind: 'stableford', team_size: 1, points_table: 'standard' }, registration_mode: 'invite_only', registration_type: 'solo', status: 'draft', created_by: who.anne.id }).select('id').single()).id;
  console.log('utkast', draft);
  const edit = `/admin/games/${draft}/edit`; const gameName = async () => page.evaluate(() => [...document.querySelectorAll('input[name="name"]')].map((e) => e.value).filter(Boolean).at(-1));
  await page.goto(`/admin/games/${draft}`, { timeout: 60000 }); await page.waitForTimeout(2500);
  const go = async () => { await page.locator(`a[href^="${edit}"]`).first().click(); await page.waitForURL((u) => u.pathname === edit); await page.waitForTimeout(3000); };
  await go(); say('utkastet åpner på', await gameName(), D);
  await page.goBack(); await page.waitForTimeout(1500);
  must(await db.from('games').update({ name: E }).eq('id', draft).select('id').single());
  await go(); say('utkastet endret et annet sted, åpnet igjen', await gameName(), E); await page.screenshot({ path: `${out}/2-utkast.png` });
} catch (e) {
  say('skriptet kom i mål', String(e?.message ?? e).split('\n')[0].slice(0, 300), 'ja');
} finally { await browser.close(); }
end();
