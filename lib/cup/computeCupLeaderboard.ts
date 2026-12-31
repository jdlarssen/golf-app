// Aggregator for Ryder Cup-stil multi-match-turnering (#47, fase 1).
//
// Tar tournament-raden + en liste av match-summary-er (allerede med pre-
// beregnet matchplay-result) og produserer master-leaderboard-en: team 1-
// point, team 2-point, vinner-deklarering, og bevart match-rekkefølge.
//
// Renheten her er bevisst: zero IO, zero scoring-pipeline-kobling. Caller-
// stien gjør game-fetch + per-match singlesMatchplay.compute(), og passerer
// inn en oppsummert match-rad. Det gir oss enkel unit-test-dekning (alle
// kombinasjoner: vunnet, halvert, in-progress, blanding, vinner-deklarert)
// uten å mocke games/game_players/scores.
//
import type { HoleRange } from '@/lib/scoring/holeSegment';
import type { CupMatchWithdrawal } from './cupWithdrawalOutcome';
import { DEFAULT_TIE_POINTS, DEFAULT_WIN_POINTS, resolveMatchPoints } from './pointsToWin';

// Point-tildelings-regel (matcher PGA/European Tour-ryder-cup-tradisjon):
//   - winnerSide === 1 → 1 point til team 1
//   - winnerSide === 2 → 1 point til team 2
//   - winnerSide === 'tied' (AS) → 0,5 til hvert lag
//   - result === null (matchen ikke ferdig) → 0 til begge
// 1 og 0,5 er standarden: cupen kan ha egne vekter (#1441), og en kamp kan ha
// egne poeng (#3174).

export type CupMatchInput = {
  gameId: string;
  matchLabel: string | null;
  /** #3174: the holes the match counts, for its name on the web (`withMatchNames`). */
  holes?: HoleRange;
  team1PlayerName: string;
  team2PlayerName: string;
  /** #3174: `matchSides`, for the lists that name a match to whoever finishes it. */
  sides?: [string, string] | null;
  /**
   * Game-mode for matchen. Brukes av cup-UI for å velge mellom spiller-fokusert
   * («3&2 til Per») og lag-fokusert («3&2 til Lag Skog») result-tekst. Singles
   * bruker spiller-navn; fourball (#217), foursomes (#218), greensome/chapman/
   * gruesome og best_ball (#1441, back9-hosten i splittet cup-dag) bruker
   * lag-navn — se `TEAM_MATCH_GAME_MODES`/`isTeamMatchGameMode` under.
   * Optional for backward-compat med pre-#217-call-sites; UI defaulter til
   * singles-stil rendering når feltet er undefined.
   */
  gameMode?:
    | 'singles_matchplay'
    | 'fourball_matchplay'
    | 'foursomes_matchplay'
    | 'greensome_matchplay'
    | 'chapman_matchplay'
    | 'gruesome_matchplay'
    | 'best_ball';
  status: 'draft' | 'scheduled' | 'active' | 'finished';
  result: { winnerSide: 1 | 2 | 'tied'; formatted: string } | null;
  /**
   * #3174: the holes that keep a started match without a result (`undecidedHoles`),
   * hidden matches too. `null` = decided or not started. For the organiser only:
   * the views the players read leave it out.
   */
  undecidedHoles?: number[] | null;
  /**
   * Host-kamp (`source_game_id IS NULL`) vs. avledet kamp (#1441, splittet
   * cup-dag). Optional for pre-#1501 call-sites/tester; `getCupSnapshot` setter
   * den alltid. `finishTournament` bruker den til å ende KUN host-kamper (de
   * avledede følger via `finishDerivedGames` i pipelinen).
   */
  sourceGameId?: string | null;
  /**
   * «Scorekort levert» (#1502): true når alle ikke-trukne spillere i kampen har
   * levert (withdrawn ekskludert). Driver mellomtilstanden på matchkortet
   * (`cupMatchStatusKey`) OG leverings-gaten i `finishTournament`. Optional for
   * pre-#1502 call-sites/tester; `getCupSnapshot` setter den alltid.
   */
  allScorecardsSubmitted?: boolean;
  /**
   * Helt trukket kamp (#1488, K5): true når kampen HAR spillere men alle er
   * trukket. Sammen med `allScorecardsSubmitted` driver den
   * `matchBlocksOneTapFinish` — en helt trukket aktiv host-kamp blokkerer IKKE
   * ett-trykks-avslutningen (endGameCore avslutter den via WD-skip). Optional
   * for pre-#1488 call-sites/tester; `getCupSnapshot` setter den alltid.
   */
  allPlayersWithdrawn?: boolean;
  /**
   * Spiller-ID-ene per side (#1497): brukes av per-spiller-poengregnskapet
   * (`computeCupPlayerPoints`) til å kreditere hver spiller på siden hele
   * sidens kamppoeng (Ryder Cup-full-kreditt). Optional for pre-#1497
   * call-sites/tester; `getCupSnapshot` setter dem fra side1Players/side2Players.
   * Mangler feltet → aggregatoren gir ingen kamp-kreditt til matchens spillere
   * (defensiv fallback), regnskapet krasjer aldri på en gammel input-form.
   */
  team1UserIds?: string[];
  team2UserIds?: string[];
  /**
   * #2202: the match's `games.created_by`. Optional for call sites that do not
   * read it; `getCupSnapshot` always sets it.
   */
  createdBy?: string | null;
  /**
   * Avgjort ved trekk (#1814): kampen ble aldri spilt fordi noen trakk seg, og
   * konvoluttregelen har fordelt poengene — halvert (`tie_points` til begge)
   * eller walkover (`win_points` til motstanderlaget). Utledet av
   * `resolveCupMatchWithdrawal`, aldri lagret; `status` forblir `scheduled`.
   * `null`/`undefined` = kampen skal fortsatt spilles.
   */
  withdrawal?: CupMatchWithdrawal | null;
  /**
   * #1814: fourball der noen har trukket seg OG arrangøren valgte at makkeren
   * spiller videre alene. Kampen skal spilles (`withdrawal` er `null`), men
   * kortet må si hvorfor det står én mot to. `null` i alle andre tilfeller.
   */
  soloPlayOn?: { partnerName: string } | null;
  /**
   * #1814 (E4): fourball-kampen er avgjort ved trekk, men makkeren KUNNE spilt
   * alene — og arrangøren har ikke tatt stilling ennå (`withdrawal_play_on`
   * mangler helt i `mode_config`). Driver venter-banneret på `CupManagement`.
   * En eksplisitt `false` er et valg og gir `false` her.
   */
  playOnChoicePending?: boolean;
  /**
   * #3174: kampens egne poeng (`games.cup_win_points`/`cup_tie_points`).
   * `null`/`undefined` = cupens verdi, hver for seg.
   */
  winPoints?: number | null;
  tiePoints?: number | null;
  /**
   * #3174: rundekortet (`games.is_round_card`), scorekortet gruppa fører og
   * kampene leser slagene fra. Det er ingen kamp: `computeCupLeaderboard`
   * holder det utenfor radene, tellingene og poengene.
   */
  isRoundCard?: boolean;
  /** #3174: it has not started and never will (`neverPlayedMatches`). */
  neverPlayed?: boolean;
};

/**
 * Kampens avgjørelse, uansett hvordan den kom: spilt ferdig eller avgjort ved
 * trekk. Ett hjem for presedensen — trekket vinner, og regelmodulen har
 * allerede sagt `null` for `active`/`finished`, så de to kan aldri kollidere.
 *
 * Eksportert fordi per-spiller-regnskapet (`computeCupPlayerPoints`) må
 * klassifisere «vunnet» vs. «delt» etter nøyaktig samme regel.
 */
export function cupMatchDecision(
  input: Pick<CupMatchInput, 'status' | 'result' | 'withdrawal'>,
): { winnerSide: 1 | 2 | 'tied' } | null {
  if (input.withdrawal) return { winnerSide: input.withdrawal.winnerSide };
  if (input.status !== 'finished' || input.result === null) return null;
  return { winnerSide: input.result.winnerSide };
}

/**
 * True når kampen er ferdig i regnskapets forstand: den har et resultat ELLER
 * er avgjort ved trekk — samme regel som poengene (`cupMatchDecision`). Driver
 * «X av N matcher spilt» og `remainingMatches`.
 *
 * #3042 K7-12: en kamp som «Avslutt likevel» stoppet midt i runden står som
 * `finished` uten resultat og gir ingen poeng. Den er ikke spilt, så den
 * teller ikke her heller.
 */
export function isCupMatchSettled(input: CupMatchInput): boolean {
  return cupMatchDecision(input) !== null;
}

/**
 * Lag-formaterte game-modes: result-teksten viser lagnavn (`tournament.team_N_name`)
 * i stedet for spillernavn (#1441). Ett hjem for sjekken — konsumeres av
 * `CupManagement.tsx` og den offentlige `/cup/[id]`-siden, som tidligere
 * dupliserte listen (og manglet `best_ball`, trap #4).
 */
export const TEAM_MATCH_GAME_MODES = new Set<NonNullable<CupMatchInput['gameMode']>>([
  'fourball_matchplay',
  'foursomes_matchplay',
  'greensome_matchplay',
  'chapman_matchplay',
  'gruesome_matchplay',
  'best_ball',
]);

export function isTeamMatchGameMode(gameMode: CupMatchInput['gameMode']): boolean {
  return gameMode != null && TEAM_MATCH_GAME_MODES.has(gameMode);
}

export type TournamentInput = {
  team_1_name: string;
  team_2_name: string;
  // NULL fram til cupen starter — målet utledes av match-antallet (#1142).
  points_to_win: number | null;
  status: 'draft' | 'active' | 'finished';
  winner_team: 1 | 2 | null;
  /**
   * Vektbare cup-poeng (#1441, D8 — `tournaments.win_points`/`tie_points`,
   * migrasjon 0153). Optional med default 1/0,5 (dagens hardkodede oppførsel)
   * når feltet mangler — eksisterende callers (getCupSnapshot.ts) og tester
   * som ikke sender disse feltene forblir uendret.
   */
  win_points?: number;
  tie_points?: number;
};

/**
 * Manuelt sidepoeng-innslag (#1441, D9 — `tournament_side_awards`, migrasjon
 * 0154): closest-to-pin eller longest-drive på et gitt hull. `winnerTeam` er
 * `null` inntil arrangøren taster vinneren etter runden — inntil da bidrar
 * innslaget med 0 poeng til begge lag. Mapping fra `winner_user_id` til
 * hvilket LAG spilleren tilhører (via roster) skjer i F3b (getCupSnapshot) —
 * denne rene laget tar `winnerTeam` direkte som input.
 *
 * `gir` (#1489): GIR-tellerne foldes ut til ett innslag per klarte GIR i
 * getCupSnapshot — motoren her er kind-agnostisk og summerer bare poeng.
 */
export type CupSideAwardInput = {
  kind: 'ctp' | 'ld' | 'gir';
  holeNumber: number;
  points: number;
  winnerTeam: 1 | 2 | null;
};

export type CupMatchSummary = CupMatchInput & {
  pointsTeam1: number;
  pointsTeam2: number;
};

export type CupLeaderboardResult = {
  team1Name: string;
  team2Name: string;
  team1Points: number;
  team2Points: number;
  pointsToWin: number | null;
  winner: 1 | 2 | null;
  matches: CupMatchSummary[];
  finishedMatches: number;
  remainingMatches: number;
  /**
   * Sidepoeng-bidraget som ligger inne i `team1Points`/`team2Points` over
   * (#1441, D9) — brutt ut separat slik at UI kan vise «+7 sidepoeng» uten å
   * regne det ut selv fra rå `sideAwards`-input på nytt.
   */
  sideAwardPoints: { team1: number; team2: number };
};

// Fallback-vektene når en cup mangler win_points/tie_points (#1441, D8) er
// DEFAULT_WIN_POINTS/DEFAULT_TIE_POINTS fra pointsToWin.ts — ett hjem for
// 1/½-defaulten (#1915). pointsToWin.ts importerer ingenting, så importen gir
// ingen sirkel og modulen her forblir ren.

function pointsForMatch(
  input: CupMatchInput,
  cup: { winPoints: number; tiePoints: number },
): { team1: number; team2: number } {
  const decision = cupMatchDecision(input);
  if (!decision) return { team1: 0, team2: 0 };
  const points = resolveMatchPoints(input, cup);
  if (decision.winnerSide === 1) return { team1: points.winPoints, team2: 0 };
  if (decision.winnerSide === 2) return { team1: 0, team2: points.winPoints };
  return { team1: points.tiePoints, team2: points.tiePoints };
}

export function computeCupLeaderboard(
  tournament: TournamentInput,
  cupGames: CupMatchInput[],
  sideAwards: CupSideAwardInput[] = [],
): CupLeaderboardResult {
  const cupPoints = {
    winPoints: tournament.win_points ?? DEFAULT_WIN_POINTS,
    tiePoints: tournament.tie_points ?? DEFAULT_TIE_POINTS,
  };
  const matches = cupGames.filter((game) => !game.isRoundCard);

  let team1Points = 0;
  let team2Points = 0;
  let finished = 0;

  const summarized: CupMatchSummary[] = matches.map((m) => {
    const pts = pointsForMatch(m, cupPoints);
    team1Points += pts.team1;
    team2Points += pts.team2;
    // #1814: en kamp avgjort ved trekk teller som ferdig — den skal aldri
    // spilles, så «X av N matcher spilt» og `remainingMatches` ville ellers
    // stått og ventet på noe som aldri kommer.
    if (isCupMatchSettled(m)) finished += 1;
    return { ...m, pointsTeam1: pts.team1, pointsTeam2: pts.team2 };
  });

  // Sidepoeng (#1441, D9): legges OVENPÅ match-poengene i totalen. Et innslag
  // uten registrert vinner (winnerTeam null) bidrar med 0 til begge lag.
  let sideAwardTeam1 = 0;
  let sideAwardTeam2 = 0;
  for (const award of sideAwards) {
    if (award.winnerTeam === 1) sideAwardTeam1 += award.points;
    else if (award.winnerTeam === 2) sideAwardTeam2 += award.points;
  }
  team1Points += sideAwardTeam1;
  team2Points += sideAwardTeam2;

  // Avrunde til nærmeste 0,1 for å unngå flyt-presisjons-rusk (0,5 + 0,5
  // kan teoretisk gi 0,9999...). Halv-poenger er den minste granulariteten
  // i cup-formatet.
  team1Points = Math.round(team1Points * 10) / 10;
  team2Points = Math.round(team2Points * 10) / 10;

  // Et poengmål på null betyr «ikke bestemt ennå» (cupen har ikke startet), og
  // kan aldri kåre en vinner — uansett stilling (#1142).
  let winner: 1 | 2 | null = null;
  if (tournament.status === 'finished') {
    winner = tournament.winner_team;
  } else if (tournament.points_to_win === null) {
    winner = null;
  } else if (team1Points >= tournament.points_to_win) {
    winner = 1;
  } else if (team2Points >= tournament.points_to_win) {
    winner = 2;
  }

  return {
    team1Name: tournament.team_1_name,
    team2Name: tournament.team_2_name,
    team1Points,
    team2Points,
    pointsToWin: tournament.points_to_win,
    winner,
    matches: summarized,
    finishedMatches: finished,
    remainingMatches: matches.length - finished,
    sideAwardPoints: { team1: sideAwardTeam1, team2: sideAwardTeam2 },
  };
}
