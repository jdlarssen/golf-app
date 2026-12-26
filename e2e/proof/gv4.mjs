// «Gamle verdier» PR 3 on the web: two organisers of one cup. The second one to save the setup does not write over the
// first, and the second one to make the matches does not make them twice. Makes its own cups, finishes them, deletes nothing.
import { cast, check as say, chromium, db, end, login, must, out, tee } from './lib.mjs';
const BASE = process.env.BASE; const who = await cast(); const t = await tee(); const stamp = Date.now(); const cups = [];
const browser = await chromium.launch();
const makeCup = async (name) => { const id = must(await db.from('tournaments').insert({ name: `TEST-${name}-${stamp}`, team_1_name: 'Furu', team_2_name: 'Gran', points_to_win: 2.5, status: 'draft', created_by: who.kari.id }).select('id').single()).id; cups.push(id); console.log('cup', id); return id; };
const plan = { preset_id: 'splittet-cup-dag', strategy: 'handicap', course_id: t.course_id, tee_box_id: t.id };
const stored = async (cup) => must(await db.from('tournament_plans').select('strategy').eq('tournament_id', cup)).map((p) => p.strategy).join(', ');
const matches = async (cup) => must(await db.from('games').select('id').eq('tournament_id', cup)).length;
const open = async (page, path, id) => { await page.goto(path, { waitUntil: 'domcontentloaded', timeout: 60000 }); await page.getByTestId(id).first().waitFor({ timeout: 45000 }); await page.waitForTimeout(1500); };
/** The hidden pages are in the document too, so only what is shown counts. */
const seen = (page, id) => page.locator(`[data-testid="${id}"]:visible`);
const leaves = (page, part) => page.waitForURL((u) => !u.pathname.endsWith(part), { timeout: 40000 }).then(() => true, () => false);
const chosen = (page) => page.locator('input[name="strategy"]:checked').first().inputValue();
const shot = (page, name) => page.screenshot({ path: `${out}/${name}.png`, fullPage: true });
const REFUSED = 'Oppsettet er endret etter at du åpnet siden';
async function walk(title, run) {
  console.log(`\n${title}`);
  try { await run(); } catch (e) { say(`${title}: kjørte ferdig`, `stoppet: ${String(e?.message ?? e).split('\n')[0].slice(0, 200)}`, 'ja'); }
}
try {
  const kari = await login(browser, BASE, who.kari.email, '/profile'); kari.on('dialog', (d) => void d.accept());
  const anne = await login(browser, BASE, who.anne.email, '/profile'); anne.on('dialog', (d) => void d.accept());

  await walk('1. Oppsettet er endret av en annen', async () => {
    const cup = await makeCup('Oppsett'); must(await db.from('tournament_plans').insert({ ...plan, tournament_id: cup }).select('id').single());
    const path = `/admin/cup/${cup}/oppsett`;
    await open(kari, path, 'cup-plan-save'); await open(anne, path, 'cup-plan-save');
    await anne.getByTestId('cup-plan-strategy-random').check(); await anne.getByTestId('cup-plan-save').click();
    say('Anne lagrer først', await leaves(anne, '/oppsett'), true); say('oppsettet i basen', await stored(cup), 'random');
    await kari.getByTestId('cup-plan-save').click(); await kari.getByTestId('cup-plan-error').waitFor({ timeout: 40000 }); await kari.waitForTimeout(2000);
    say('Kari får beskjed', (await kari.getByTestId('cup-plan-error').innerText()).includes(REFUSED), true);
    say('oppsettet til Anne står i basen', await stored(cup), 'random'); say('siden viser oppsettet til Anne', await chosen(kari), 'random'); await shot(kari, '1-oppsett-avslag');
    await kari.getByTestId('cup-plan-strategy-handicap').check(); await kari.getByTestId('cup-plan-save').click();
    say('Kari velger på nytt og får lagret', await leaves(kari, '/oppsett'), true); say('oppsettet i basen etterpå', await stored(cup), 'handicap');
    // Saved again without a change: another version, the same choices.
    await open(kari, path, 'cup-plan-save'); await open(anne, path, 'cup-plan-save');
    await anne.getByTestId('cup-plan-save').click(); say('Anne lagrer uten å endre noe', await leaves(anne, '/oppsett'), true);
    await kari.getByTestId('cup-plan-strategy-random').check(); await kari.getByTestId('cup-plan-save').click(); await kari.getByTestId('cup-plan-error').waitFor({ timeout: 40000 }); await kari.waitForTimeout(2000);
    say('feltene viser det som er lagret, ikke valget til Kari', await chosen(kari), 'handicap'); say('oppsettet i basen er det samme', await stored(cup), 'handicap');
  });

  await walk('2. Cupen har ikke noe oppsett, og en annen lager det først', async () => {
    const cup = await makeCup('Oppsett-nytt'); await open(kari, `/admin/cup/${cup}/oppsett`, 'cup-plan-course');
    await kari.getByTestId('cup-plan-course').selectOption(t.course_id); await kari.getByTestId('cup-plan-tee').selectOption(t.id);
    const tint = () => kari.getByTestId('cup-plan-preset-klassisk').evaluate((e) => getComputedStyle(e.closest('label')).backgroundColor); const picked = await tint();
    await kari.getByTestId('cup-plan-preset-singler').check(); await kari.waitForTimeout(800);
    say('«Klassisk cup» har ikke lenger fargen når et annet format er valgt', `${picked !== await tint()} ${await tint()}`, 'true rgb(255, 255, 255)');
    must(await db.from('tournament_plans').insert({ ...plan, strategy: 'random', tournament_id: cup }).select('id').single());
    await kari.getByTestId('cup-plan-save').click(); await kari.getByTestId('cup-plan-error').waitFor({ timeout: 40000 });
    say('Kari får beskjed', (await kari.getByTestId('cup-plan-error').innerText()).includes(REFUSED), true); say('det første oppsettet står', await stored(cup), 'random');
  });

  await walk('3. Matchene lages av to', async () => {
    const cup = await makeCup('Matcher'); must(await db.from('tournament_plans').insert({ ...plan, tournament_id: cup }).select('id').single());
    must(await db.from('tournament_participants').insert([['kari', 1], ['ola', 1], ['per', 2], ['selma', 2]].map(([k, team_number]) => ({ tournament_id: cup, user_id: who[k].id, team_number }))).select('user_id'));
    const path = `/admin/cup/${cup}/generer`;
    const ready = async (page) => { await page.getByTestId('cup-wizard-next').click(); await page.getByTestId('cup-wizard-step2-bundle').waitFor({ timeout: 20000 }); };
    for (const page of [kari, anne]) { await open(page, path, 'cup-wizard-step1'); await ready(page); }
    say('ingen linje om matcher fra før', await anne.getByTestId('cup-has-matches').count(), 0);
    await kari.getByTestId('cup-wizard-generate').click(); say('Kari lager matchene', await leaves(kari, '/generer'), true); const made = await matches(cup); say('matcher i cupen', made, 4);
    // By Next's own navigation, which can keep the page she left. The one she sent the matches from is not in the history (#2746).
    await kari.evaluate((p) => window.next.router.push(p), path); await kari.waitForURL((u) => u.pathname === path, { timeout: 40000 }); await seen(kari, 'cup-has-matches').waitFor({ timeout: 40000 }); await kari.waitForTimeout(1500);
    say('Kari åpner siden igjen: hun står på steg 1, ikke på matchene hun har laget', `${await seen(kari, 'cup-wizard-next').count()} ${await seen(kari, 'cup-wizard-generate').count()}`, '1 0'); await shot(kari, '2-igjen-etter-matchene');
    await anne.getByTestId('cup-wizard-generate').click(); say('Anne blir sendt til cupsiden', await leaves(anne, '/generer'), true); await anne.getByText('så ingen nye ble laget').first().waitFor({ timeout: 40000 }); await anne.waitForTimeout(1500);
    say('ingen matcher er laget to ganger', await matches(cup), made); await shot(anne, '3-matcher-avslag');
    // Back in the wizard she starts over, sees the line, and more matches are her own choice.
    await open(anne, path, 'cup-wizard-step1'); say('siden sier hvor mange cupen har', (await anne.getByTestId('cup-has-matches').innerText()).includes(`${made} matcher`), true);
    await ready(anne); await anne.getByTestId('cup-wizard-generate').click(); say('Anne velger å lage flere', await leaves(anne, '/generer'), true); await anne.getByText('Matchene er opprettet').first().waitFor({ timeout: 40000 }); say('matcher i cupen etterpå', await matches(cup), made * 2);
  });
} catch (e) {
  say('skriptet kom i mål', String(e?.message ?? e).split('\n')[0].slice(0, 300), 'ja');
} finally {
  await browser.close();
  for (const id of cups) {
    const { error } = await db.from('games').update({ status: 'finished', ended_at: new Date().toISOString() }).eq('tournament_id', id).select('id'); if (error) console.log('  matchene er ikke avsluttet:', error.message);
    console.log('cup', id, must(await db.from('tournaments').update({ status: 'finished' }).eq('id', id).select('status').single()).status);
  }
}
end();
