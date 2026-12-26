import { NextResponse, type NextRequest } from 'next/server';
import { getAdminClient } from '@/lib/supabase/admin';
import { requireCronAuth } from '@/lib/cron/auth';
import { eveningSweepWindow, playerReminderSweepWindow } from '@/lib/games/eveningBeforeRules';
import {
  runEveningNoticeForGame,
  type EveningSweepGame,
} from '@/lib/notifications/eveningStatusNotice';
import {
  runPlayerReminderForGame,
  type PlayerReminderSweepGame,
} from '@/lib/notifications/playerEveningReminder';

// Kvelden før — #2483 og #2450.
//
// Kvelden før en planlagt runde, fra kl. 18 norsk tid, får arrangøren ett
// varsel: «I morgen: Lørdagsrunden. 7 av 8 har bekreftet. Kari har ikke
// svart.» Regelen bor i `lib/games/eveningBeforeRules.ts`
// (`isEveningNoticeDue`), kravet og sendingen per runde i
// `runEveningNoticeForGame`.
//
// Fra kl. 20 (#2450) får hver spiller på lista sin påminnelse: «I morgen:
// Lørdagsrunden. 09:00 på Byneset North. Gul tee, og du går ut i flight 1 med
// Marte, Jonas og Anders.» Et eget pass etter arrangørens, med egen
// kandidatspørring: regelen er `isPlayerReminderDue`, kravet og sendingen
// `runPlayerReminderForGame`. Ruta er bare orkestreringen.
//
// Kalt av pg_cron + pg_net (migrasjon 0242, porten utvidet i 0272) hvert
// kvarter, men bare når en runde er kandidat (jobbens EXISTS-port). Ikke en
// Vercel-cron: Hobby gir én kjøring i døgnet (samme grunn som
// start-scheduled-games, #502). POST fordi pg_net bare kan POST-e.
//
// Idempotens er IKKE rutas jobb: kravet per runde
// (`organizer_evening_notice_sent_at is null`,
// `player_evening_reminder_sent_at is null`) gjør at hvert varsel går én gang
// per runde, også når to kjøringer møtes.

export const maxDuration = 300;

const LOG_PREFIX = 'eveningBefore';

// Taket er per kjøring. Tidsvinduet under er videre enn i morgen (se
// `eveningSweepWindow`), og en runde som aldri blir «due» (en solorunde),
// blir stående som kandidat. Tidligst tee-off først, så morgendagens runder
// kommer før overmorgens. 50 × (spillerliste + krav) holder seg godt innenfor
// 300 s.
const SWEEP_BATCH_LIMIT = 50;

// #2450: spillernes pass sender ett varsel per spiller, ikke per runde, så
// taket er lavere. Det som ikke rekkes, tas i neste kjøring et kvarter senere.
const PLAYERS_BATCH_LIMIT = 20;

// #2450: ingen ny runde startes når kjøringen har gått så lenge. En klubbrunde
// med 150 spillere og e-post til de fleste tar sin tid, og funksjonen stoppes
// etter 300 s (`maxDuration`) med stempelet alt satt. Resten tas i neste kjøring.
const PLAYERS_TIME_BUDGET_MS = 30_000;

export async function POST(request: NextRequest) {
  const denied = requireCronAuth(request, LOG_PREFIX);
  if (denied) return denied;

  const now = Date.now();
  const window = eveningSweepWindow(now);
  if (!window.open) {
    return NextResponse.json({ ok: true, checked: 0, notified: 0, playersChecked: 0, reminded: 0, failed: [] });
  }

  // Service-role: sveipen leser spillerlistene og stempler
  // `organizer_evening_notice_sent_at` på runder den ikke eier.
  const admin = getAdminClient();

  // ÉN REGEL, TRE HJEM (AGENTS.md trap 4). `isEveningNoticeDue` avgjør; denne
  // spørringen og 0242s EXISTS-port velger rundene den kan si ja til. Endres
  // ett predikat, endres alle tre i samme commit:
  //   status = 'scheduled'                         runden er satt opp, ikke i gang
  //   tournament_id is null                        ikke en cupkamp
  //   source_game_id is null                       ikke et avledet spill
  //   league_round_id is null                      ikke en ligaflight
  //   created_by is not null                       noen å si fra til
  //   organizer_evening_notice_sent_at is null     én gang per runde
  //   tee-off i morgen (Oslo)                      her et videre vindu; regelen
  //                                                avgjør dagen
  //   klokka i Oslo er 18 eller mer                `window.open`
  //   created_at før kl. 18 i dag                  en runde satt opp senere
  //                                                samme kveld får ingenting
  //   en annen spiller enn arrangøren på lista     regelen, etter at lista er lest
  const { data: candidates, error: candidatesError } = await admin
    .from('games')
    .select(
      'id, name, status, scheduled_tee_off_at, created_at, created_by, tournament_id, source_game_id, league_round_id, organizer_evening_notice_sent_at',
    )
    .eq('status', 'scheduled')
    .is('tournament_id', null)
    .is('source_game_id', null)
    .is('league_round_id', null)
    .not('created_by', 'is', null)
    .is('organizer_evening_notice_sent_at', null)
    .gt('scheduled_tee_off_at', window.teeOffAfter)
    .lt('scheduled_tee_off_at', window.teeOffBefore)
    .lt('created_at', window.createdBefore)
    .order('scheduled_tee_off_at', { ascending: true })
    .range(0, SWEEP_BATCH_LIMIT - 1)
    .returns<EveningSweepGame[]>();

  if (candidatesError) {
    console.error(`[${LOG_PREFIX}] candidate query failed`, candidatesError);
    return NextResponse.json({ ok: false, error: 'candidate query failed' }, { status: 500 });
  }

  let notified = 0;
  const failed: Array<{ id: string; error: string }> = [];

  // Én runde om gangen, med egen try/catch: en feil i én runde skal ikke
  // koste de andre varselet.
  for (const game of candidates ?? []) {
    try {
      const result = await runEveningNoticeForGame(admin, game, now);
      if (result.notified) notified += 1;
    } catch (err) {
      console.error(`[${LOG_PREFIX}] game ${game.id} failed`, err);
      failed.push({ id: game.id, error: err instanceof Error ? err.message : 'unknown' });
    }
  }

  // ── Spillernes pass (#2450) ─────────────────────────────────────────────
  // Stengt før kl. 20. Arrangørens pass over har alt kjørt, så en feil her
  // koster ikke arrangøren varselet.
  const players = playerReminderSweepWindow(now);
  let playersChecked = 0;
  let reminded = 0;
  if (players.open) {
    // ÉN REGEL, TRE HJEM (AGENTS.md trap 4). `isPlayerReminderDue` avgjør;
    // denne spørringen og 0272s EXISTS-port velger rundene den kan si ja til.
    // Endres ett predikat, endres alle tre i samme commit:
    //   status = 'scheduled'                         runden er satt opp, ikke i gang
    //   evening_reminder = true                      arrangørens bryter er på
    //   tournament_id is null                        ikke en cupkamp
    //   source_game_id is null                       ikke et avledet spill
    //   league_round_id is null                      ikke en ligaflight
    //   player_evening_reminder_sent_at is null      én gang per runde
    //   tee-off i morgen (Oslo)                      her et videre vindu; regelen
    //                                                avgjør dagen
    //   klokka i Oslo er 20 eller mer                `players.open`
    //   created_at minst 24 timer før tee-off        regelen, etter at raden er
    //                                                lest (to kolonner)
    const { data: games, error: gamesError } = await admin
      .from('games')
      .select(
        'id, name, status, scheduled_tee_off_at, created_at, created_by, evening_reminder, tournament_id, source_game_id, league_round_id, player_evening_reminder_sent_at, tee_box_id, game_mode, mode_config, tee_interval_minutes, timezone, courses(name)',
      )
      .eq('status', 'scheduled')
      .eq('evening_reminder', true)
      .is('tournament_id', null)
      .is('source_game_id', null)
      .is('league_round_id', null)
      .is('player_evening_reminder_sent_at', null)
      .gt('scheduled_tee_off_at', players.teeOffAfter)
      .lt('scheduled_tee_off_at', players.teeOffBefore)
      .order('scheduled_tee_off_at', { ascending: true })
      .range(0, PLAYERS_BATCH_LIMIT - 1)
      .returns<PlayerReminderSweepGame[]>();

    if (gamesError) {
      console.error(`[${LOG_PREFIX}] players candidate query failed`, gamesError);
      return NextResponse.json(
        { ok: false, error: 'players candidate query failed', checked: candidates?.length ?? 0, notified, failed },
        { status: 500 },
      );
    }

    for (const game of games ?? []) {
      if (Date.now() - now > PLAYERS_TIME_BUDGET_MS) {
        console.warn(`[${LOG_PREFIX}] players time budget spent, the rest waits for the next run`, {
          left: (games?.length ?? 0) - playersChecked,
        });
        break;
      }
      playersChecked += 1;
      try {
        const result = await runPlayerReminderForGame(admin, game, now);
        reminded += result.notified;
      } catch (err) {
        console.error(`[${LOG_PREFIX}] players game ${game.id} failed`, err);
        failed.push({ id: game.id, error: err instanceof Error ? err.message : 'unknown' });
      }
    }
  }

  // `checked` teller arrangørens runder i batchen, `notified` varslene som
  // gikk; `playersChecked` rundene spillernes pass rakk, og `reminded`
  // spillerne som fikk påminnelsen.
  return NextResponse.json({
    ok: true,
    checked: candidates?.length ?? 0,
    notified,
    playersChecked,
    reminded,
    failed,
  });
}
