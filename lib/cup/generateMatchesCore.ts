import type { SupabaseClient } from '@supabase/supabase-js';
import { isTeeOffInPast } from '@/lib/games/gamePayload';
import { revalidatePath } from '@/lib/i18n/revalidateLocalePath';
import type { Database } from '@/lib/database.types';
import { getAdminClient } from '@/lib/supabase/admin';
import { signedUpGuests } from './cupGuests';
import { ALLOWANCE_DEFAULTS } from './allowance';
import type { CupAllowancePcts } from './cupMatchAllowance';
import {
  deleteCupGames,
  hasValidSourceMatches,
  insertCupMatches,
  teeRatingsFrom,
  type CupBatchError,
  type CupBatchMatch,
} from './insertCupMatches';
import { validateRoundSetup, type RoundSetup } from './roundBuild';
import { roundGameId } from './roundGameId';
import { buildRoundInserts, roundCardPlanId, type CupInsertMatch } from './roundPlan';
import { carryScoringLinks, REMOVED_CARD_COLUMNS } from '@/lib/scoringLink/carryLinks';
import { chunks } from '@/lib/stats/chunks';
import { exceedsPersonalMatchCap, exceedsPersonalPlayerCap } from './limits';
import { countPendingLineupSlots } from './lineupData';

function isNonNegativeInteger(n: unknown): n is number {
  return typeof n === 'number' && Number.isInteger(n) && n >= 0;
}

/**
 * How many matches the cup has, without the scorecards of a built round. The admin
 * client: games-RLS shows a match only to the one who made it (#2214). Throws when
 * the count did not come, so it never reads as an empty cup.
 */
export async function countCupMatches(tournamentId: string): Promise<number> {
  const { count, error } = await getAdminClient()
    .from('games')
    .select('id', { head: true, count: 'exact' })
    .eq('tournament_id', tournamentId)
    .eq('is_round_card', false);
  if (error) throw error;
  if (count === null) throw new Error('countCupMatches: no count');
  return count;
}

/**
 * Selve genereringen, under veiviserens regler (#2752): tak-vakter, lesingen av den
 * lagrede planen og skrivingen. Nettets `createCupMatchesFromPlan` og appens rute
 * `POST /api/cup/{id}/matches` kaller denne etter sin egen gate. `caller` er
 * arrangørens egen klient, se kommentaren ved skrivingen.
 *
 * `expectedExisting` is how many matches the organiser's screen showed. The new ones
 * come on top, so with another number in the cup nothing is written: a co-organiser
 * or a lost answer got there first. Two requests at the same time both pass the count.
 */
export async function generateCupMatchesCore(
  caller: SupabaseClient<Database>,
  input: {
    tournamentId: string;
    userId: string;
    isAdmin: boolean;
    matches: CupBatchMatch[];
    expectedExisting: number;
  },
): Promise<{ ok: true; groupId: string | null } | CupBatchError> {
  const { tournamentId, userId, isAdmin, matches, expectedExisting } = input;

  if (!matches || matches.length === 0) return { error: 'no_matches' };

  // #1441 (D10): valider manuelle lag-slag FØR noe skrives — malformed input
  // skal aldri kunne stå igjen halvveis i en batch. «Begge felt satt eller
  // ingen» håndheves implisitt: mangler ett, feiler tallsjekken på det.
  for (const m of matches) {
    if (m.teamStrokesOverride === undefined) continue;
    const { team1, team2 } = m.teamStrokesOverride;
    if (!isNonNegativeInteger(team1) || !isNonNegativeInteger(team2)) {
      return { error: 'invalid_team_strokes_override' };
    }
  }

  try {
    if ((await countCupMatches(tournamentId)) !== expectedExisting) return { error: 'matches_changed' };
  } catch (err) {
    console.error('[cup] generateMatches count failed', { tournamentId, err });
    return { error: 'insert_failed' };
  }

  // The wizard can be drawn from an older list than the cup has now.
  const { data: signedUp, error: signedUpError } = await getAdminClient()
    .from('tournament_participants')
    .select('user_id')
    .eq('tournament_id', tournamentId);
  if (signedUpError) {
    console.error('[cup] generateMatches players read failed', { tournamentId, error: signedUpError });
    return { error: 'insert_failed' };
  }
  const onList = new Set(signedUp.map((p) => p.user_id));
  if (matches.some((m) => [...m.side1, ...m.side2].some((id) => !onList.has(id)))) {
    return { error: 'not_members' };
  }

  const outcome = await writeCupGames(caller, { tournamentId, userId, isAdmin, matches });
  return 'error' in outcome ? outcome : { ok: true, groupId: outcome.groupId };
}

/** `message` is the rule's own sentence, for the screen. */
export type CupRoundError = CupBatchError & { message?: string };

/**
 * The cup's round becomes this setup (#3174): one scorecard per group and the
 * matches that read it, under the same gates as the wizard's own batch.
 *
 * `replaces` is the scorecards the organiser had in front of them. The new round
 * is written before those are deleted, so a failure leaves the old round
 * standing. A cup has one built round, so if the scorecards are others than
 * the organiser saw, nothing is written: a second tap, a lost answer or a
 * co-organiser got there first. Two requests at the same time both pass that
 * check, and the ids stop the second one (`roundGameId`).
 *
 * `linksOff` is how many shared scoring links the new round has turned off
 * (`carryScoringLinks`), left out when there are none.
 */
export async function generateCupRoundCore(
  caller: SupabaseClient<Database>,
  input: {
    tournamentId: string;
    userId: string;
    isAdmin: boolean;
    setup: RoundSetup;
    replaces: readonly string[];
  },
): Promise<{ ok: true; groupId: string | null; linksOff?: number } | CupRoundError> {
  const { setup, replaces, ...who } = input;
  const { tournamentId } = who;
  if (setup.groups.length === 0) return { error: 'no_matches' };
  const [broken] = validateRoundSetup(setup);
  if (broken) return { error: 'invalid_round_setup', message: broken.message };

  const admin = getAdminClient();
  // The teams in the setup are the ones the screen read. «Spillere» owns them,
  // and a co-organiser can have changed it since.
  const { data: signedUp, error: signedUpError } = await admin
    .from('tournament_participants')
    .select('user_id, team_number')
    .eq('tournament_id', tournamentId);
  if (signedUpError) {
    console.error('[cup] generateCupRound players read failed', { tournamentId, error: signedUpError });
    return { error: 'insert_failed' };
  }
  const teamOf = new Map(signedUp.map((p) => [p.user_id, p.team_number]));
  if (setup.groups.some((g) => g.players.some((p) => teamOf.get(p.userId) !== p.team))) {
    return { error: 'not_members' };
  }

  const { data: cards, error: cardsError } = await admin
    .from('games')
    .select('id, status')
    .eq('tournament_id', tournamentId)
    .eq('is_round_card', true);
  if (cardsError) {
    console.error('[cup] generateCupRound scorecards read failed', { tournamentId, error: cardsError });
    return { error: 'insert_failed' };
  }
  if (cards.length !== replaces.length || cards.some((c) => !replaces.includes(c.id))) {
    return { error: 'round_changed' };
  }
  if (cards.some((c) => c.status !== 'scheduled')) return { error: 'round_started' };

  // «Spillere» shows these numbers, and the setup starts from them next time.
  // Before the games: the numbers say what the organiser wants, and stay right
  // if the write below fails. The other way round, a failure here would leave
  // the old numbers to split up the new groups.
  const seats = setup.groups.flatMap((g, i) => g.players.map((p) => ({ userId: p.userId, group: i + 1 })));
  const { data: placed, error: groupsError } = await admin.rpc('save_cup_groups', {
    p_tournament_id: tournamentId,
    p_user_ids: seats.map((s) => s.userId),
    p_group_numbers: seats.map((s) => s.group),
  });
  if (groupsError || placed !== seats.length) {
    console.error('[cup] generateCupRound groups not saved', { tournamentId, placed, error: groupsError });
    return { error: 'insert_failed' };
  }

  const gameIdOf = (planId: string) => roundGameId(tournamentId, replaces, planId);
  const outcome = await writeCupGames(caller, {
    ...who,
    matches: buildRoundInserts(setup),
    replaces,
    gameIdOf,
  });
  if ('error' in outcome) {
    return outcome.error === 'already_written' ? { error: 'round_changed' } : outcome;
  }
  if (replaces.length === 0) return { ok: true, groupId: outcome.groupId };

  // The admin client: a co-organiser cannot delete games another one made. The
  // route has checked that the caller runs the cup, and the filters keep the
  // delete to this cup's own scorecards that have not started. A scorecard
  // takes its matches with it (0151), and its scoring links (0275). The links
  // come back as they were when the delete began, so a short window is left: one
  // turned off right then can go on to the new card as if it still worked.
  const { data: removed, error: removeError } = await admin
    .from('games')
    .delete()
    .in('id', [...replaces])
    .eq('tournament_id', tournamentId)
    .eq('is_round_card', true)
    .eq('status', 'scheduled')
    .select(REMOVED_CARD_COLUMNS);
  if (removeError || removed.length === 0) {
    console.error('[cup] generateCupRound old round not deleted', { tournamentId, error: removeError });
    return (await deleteCupGames(caller, tournamentId, outcome.gameIds))
      ? { error: 'insert_failed' }
      : { error: 'rollback_failed' };
  }
  const linksOff = await carryScoringLinks(
    admin,
    removed,
    setup.groups.map((g, i) => ({ id: gameIdOf(roundCardPlanId(i)), userIds: g.players.map((p) => p.userId) })),
  );
  if (removed.length !== replaces.length) {
    // A group started between the check and the delete. The rest of the old
    // round is gone, so the new one stays, and the cup needs cleaning by hand.
    console.error('[cup] generateCupRound old round partly deleted', { tournamentId });
    return { error: 'rollback_failed' };
  }
  return { ok: true, groupId: outcome.groupId, ...(linksOff > 0 && { linksOff }) };
}

/** The gates every batch passes, and the write. */
async function writeCupGames(
  caller: SupabaseClient<Database>,
  input: {
    tournamentId: string;
    userId: string;
    isAdmin: boolean;
    matches: CupInsertMatch[];
    /** Scorecards this batch takes the place of: they do not count against the cap. */
    replaces?: readonly string[];
    gameIdOf?: (planId: string) => string;
  },
): Promise<{ ok: true; groupId: string | null; gameIds: string[] } | CupBatchError> {
  const { tournamentId, userId, isAdmin, matches } = input;

  // #1441 (D3): en `sourceId` som ikke peker på en host-match i DENNE planen er
  // en manipulert payload. Avvises her, FØR cupen, planen og teen leses — en
  // tuklet payload skal ikke komme forbi det første steget. `insertCupMatches`
  // gjentar sjekken for egen del.
  if (!hasValidSourceMatches(matches)) {
    return { error: 'invalid_source_match' };
  }

  const { data: cup, error: cupErr } = await caller
    .from('tournaments')
    .select('name, status, group_id, fourball_allowance_pct, foursomes_allowance_pct, greensome_allowance_pct, chapman_allowance_pct, gruesome_allowance_pct')
    .eq('id', tournamentId)
    .maybeSingle();
  if (cupErr || !cup) return { error: 'not_found' };
  if (cup.status !== 'draft') return { error: 'not_draft' };

  // #1472: bane/tee/tee-off/best-ball leses fra den LAGREDE planen (Oppsett-
  // rommet), ikke lenger fra klient-payloaden. Fasit ved submit — planen kan
  // ha blitt endret siden veiviseren ble lastet (annen fane/enhet). SELECT-
  // policyen (0155) dekker authenticated, så request-klienten holder.
  const { data: plan } = await caller
    .from('tournament_plans')
    .select('course_id, tee_box_id, scheduled_tee_off_at, best_ball_allowance_pct')
    .eq('tournament_id', tournamentId)
    .maybeSingle();
  if (!plan || !plan.course_id || !plan.tee_box_id) {
    return { error: 'missing_plan' };
  }
  const courseId = plan.course_id;
  const teeBoxId = plan.tee_box_id;

  // Re-valider teen server-side: den kan ha blitt arkivert eller flyttet til en
  // annen bane etter at planen ble lagret (planen ble ikke oppdatert). En
  // utdatert plan sender arrangøren tilbake til Oppsett, ikke inn i genereringen.
  // Rating-settene (#1628) hentes i samme runde-tur: greensomens auto-forslag
  // regnes ut server-side fra spillehandicapet på nettopp denne teen.
  const { data: teeRow } = await caller
    .from('tee_boxes')
    .select(
      'course_id, archived_at, slope_mens, course_rating_mens, par_total_mens, slope_ladies, course_rating_ladies, par_total_ladies, slope_juniors, course_rating_juniors, par_total_juniors',
    )
    .eq('id', teeBoxId)
    .maybeSingle();
  if (!teeRow || teeRow.course_id !== courseId || teeRow.archived_at !== null) {
    return { error: 'plan_tee' };
  }
  const teeRatings = teeRatingsFrom(teeRow);

  // #1441 (owner-QA, F3d) → #1472: cup-start-tee-off leses nå fra planen. En
  // stale tee-off i fortiden skal sende arrangøren tilbake til Oppsett for å
  // sette et nytt tidspunkt, ikke stille generere med et forbigått start-tid.
  const scheduledTeeOffAt =
    plan.scheduled_tee_off_at ?? undefined;
  if (scheduledTeeOffAt !== undefined && isTeeOffInPast(scheduledTeeOffAt)) {
    return { error: 'tee_off_in_past' };
  }

  // Klubb-cup: matchene skal binde cupen til klubben (group_id på games) og kun
  // inneholde klubbmedlemmer. Pickeren tilbyr bare medlemmer, så en ikke-medlem
  // her betyr manipulert payload → avvis (guardrail, RLS på games er creator-
  // basert og fanger ikke dette).
  const groupId = cup.group_id ?? null;
  if (groupId) {
    const { data: memberRows, error: membersError } = await getAdminClient()
      .from('group_members')
      .select('user_id')
      .eq('group_id', groupId);
    if (membersError) {
      console.error('[cup] club members read failed', { tournamentId, error: membersError });
      return { error: 'insert_failed' };
    }
    const memberIds = new Set(memberRows.map((m) => m.user_id));
    const outsiders = [...new Set(matches.flatMap((m) => [...m.side1, ...m.side2]))].filter(
      (uid) => !memberIds.has(uid),
    );
    if (outsiders.length > 0) {
      const guests = new Set((await signedUpGuests(getAdminClient(), tournamentId)).map((g) => g.id));
      if (!outsiders.every((uid) => guests.has(uid))) return { error: 'not_members' };
    }
  } else if (!isAdmin) {
    // Personlig cup, ikke-admin: håndhev taket (#526, hevet til Ryder
    // Cup-skala i #1883 — se lib/cup/limits.ts for verdiene og historikken).
    // Teller eksisterende + nye (`matches.length` inkluderer BÅDE host- og
    // avledede matcher — en splittet-cup-dag-bunt på 4 matcher per flight
    // teller alle 4, ikke bare host-ene), så semantikken «≤ match-taket /
    // ≤ deltaker-taket i cupen» holder selv ved re-generering. Hvilket av de
    // to som binder først avhenger av formatet: 2v2-bunter bruker fire
    // distinkte spillere per flight og treffer deltaker-taket først, mens
    // singel-tunge oppsett treffer match-taket. Admin hopper over (uncapped)
    // — derfor `!isAdmin`-grenen.
    // Tellingene bruker admin-client: game_players-SELECT-RLS krever at man er
    // spiller i kampen (is_in_game), så en skaper som ikke selv spiller ville
    // lest 0 eksisterende deltakere og undertelt taket. Skaperen er allerede
    // gatet (requireAdminOrTournamentCreator), så admin-client er trygt her.
    // #1810: begge tellingene ignorerte error-kanalen og falt tilbake til `[]`
    // — en feilet `games`-lesing undertelte match-taket OG hoppet over
    // deltaker-lesingen helt (betingelsen under), så begge takene slapp
    // batchen gjennom. Vakta feiler nå LUKKET: kan vi ikke telle, generer vi
    // ikke. Ingenting er skrevet på dette punktet, så `insert_failed` er
    // riktig svar til veiviseren (0 matcher opprettet). En vellykket lesing
    // med 0 rader er derimot en gyldig, tom cup — den passerer som før.
    const admin = getAdminClient();
    const { data: existingGames, error: existingGamesError } = await admin
      .from('games')
      .select('id, source_game_id')
      .eq('tournament_id', tournamentId)
      .eq('is_round_card', false);
    if (existingGamesError) {
      console.error('[cup] generateMatches cap read failed (games)', {
        tournamentId,
        error: existingGamesError,
      });
      return { error: 'insert_failed' };
    }
    const existingGameIds = (existingGames ?? [])
      .filter((g) => g.source_game_id === null || !input.replaces?.includes(g.source_game_id))
      .map((g) => g.id);

    const existingPlayerIds: string[] = [];
    for (const ids of chunks(existingGameIds)) {
      const { data: existingPlayers, error: existingPlayersError } = await admin
        .from('game_players')
        .select('user_id')
        .in('game_id', ids);
      if (existingPlayersError) {
        console.error('[cup] generateMatches cap read failed (game_players)', {
          tournamentId,
          error: existingPlayersError,
        });
        return { error: 'insert_failed' };
      }
      for (const p of existingPlayers ?? []) existingPlayerIds.push(p.user_id);
    }

    // #1884: åpnede, ikke-avdekkede uttaks-økter er kamper som ER lovet — de
    // opprettes så snart begge kapteiner har levert, og avdekkingen sjekker
    // ikke taket selv. Uten dem i regnestykket kunne veiviseren og uttaket hver
    // for seg holde seg under taket og til sammen sprenge det (én regel, to
    // hjem — AGENTS.md-felle 4). Feiler tellingen, generer vi ikke: samme
    // fail-closed-linje som de to tellingene over.
    const pendingLineupSlots = await countPendingLineupSlots(tournamentId);
    if (pendingLineupSlots === null) return { error: 'insert_failed' };

    // The scorecards are not matches (#3174).
    const newMatchCount = matches.filter((m) => m.kind !== 'roundCard').length;
    const totalMatches =
      existingGameIds.length + pendingLineupSlots + newMatchCount;
    if (exceedsPersonalMatchCap(totalMatches, isAdmin)) {
      return { error: 'too_many_matches' };
    }

    const newPlayerIds = matches.flatMap((m) => [...m.side1, ...m.side2]);
    const distinctPlayers = new Set([...existingPlayerIds, ...newPlayerIds])
      .size;
    if (exceedsPersonalPlayerCap(distinctPlayers, isAdmin)) {
      return { error: 'too_many_players' };
    }
  }

  const fourballPct =
    (cup.fourball_allowance_pct as number | null) ?? ALLOWANCE_DEFAULTS.fourball;
  const foursomesPct =
    (cup.foursomes_allowance_pct as number | null) ?? ALLOWANCE_DEFAULTS.foursomes;
  const greensomePct =
    (cup.greensome_allowance_pct as number | null) ?? ALLOWANCE_DEFAULTS.greensome;
  const chapmanPct =
    (cup.chapman_allowance_pct as number | null) ?? ALLOWANCE_DEFAULTS.chapman;
  const gruesomePct =
    (cup.gruesome_allowance_pct as number | null) ?? ALLOWANCE_DEFAULTS.gruesome;
  const allowances: CupAllowancePcts = {
    singles: ALLOWANCE_DEFAULTS.singles,
    fourball: fourballPct,
    foursomes: foursomesPct,
    greensome: greensomePct,
    chapman: chapmanPct,
    gruesome: gruesomePct,
    // #1441 (D4/D11, F3c) → #1472: planens lagrede «Handicap best ball (%)»
    // vinner når satt; ellers gjenbrukes cupens fourball-override (se
    // `CupAllowancePcts.bestBall`s JSDoc — bunten bruker aldri
    // `fourball_matchplay` som eget sesjonsformat, så ingen kollisjon).
    bestBall: plan.best_ball_allowance_pct ?? fourballPct,
  };

  // #1884: selve skrivingen (profil-oppslag, to-pass, rollback) bor nå i
  // `lib/cup/insertCupMatches` — kaptein-uttakets avdekking setter inn
  // nøyaktig samme slags matcher og deler kjernen. Gating, tak-vakter,
  // plan-lesing og redirect blir værende her, hos veiviserens egne regler.
  // #2567: the writes go through the organiser's own client on purpose, so RLS
  // and the triggers check every row. The trigger's cup branch (0208) lets the
  // cup's own participants in for whoever manages the cup. Do not switch this
  // to the admin client.
  const outcome = await insertCupMatches(
    {
      client: caller,
      tournamentId,
      cupName: cup.name,
      groupId,
      courseId,
      teeBoxId,
      teeRatings,
      allowances,
      scheduledTeeOffAt,
      createdBy: userId,
      gameIdOf: input.gameIdOf,
    },
    matches,
  );
  if ('error' in outcome) return outcome;

  return { ok: true, groupId, gameIds: outcome.gameIds };
}

/** Det samme begge veier etter en generering: cup-sidene skal vise de nye kampene. */
export function revalidateCupGenerated(tournamentId: string, groupId: string | null): void {
  revalidatePath(`/admin/cup/${tournamentId}`);
  if (groupId) revalidatePath(`/klubber/${groupId}/cup/${tournamentId}`);
  revalidatePath(`/cup/${tournamentId}`);
}
