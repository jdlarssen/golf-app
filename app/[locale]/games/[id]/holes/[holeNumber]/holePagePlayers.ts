// Hvem vises som kort på hull-siden, og med hvilke prikker (#1716 — ren
// flytting ut av `page.tsx`): først hvilken gruppe spillere som er synlig,
// deretter kortene selv (ett per spiller, eller ett per lag i de
// lag-kollapsede modusene).

import { strokesForHole } from '@/lib/scoring/strokeAllocation';
import { scrambleHandicapConfig, scrambleTeamHandicapFor } from '@/lib/scoring/teamHandicap';
import { patsomeTeamHandicaps } from '@/lib/scoring/modes/patsome';
import { cardModeOf, modeCollapsesToTeamCard } from '@/lib/scoring/modes/types';
import {
  alternateShotSideExtras,
  matchStrokeField,
  matchStrokeHandicap,
} from '@/lib/scoring/allocatedStrokes';
import type { ScoringHole } from '@/lib/scoring/modes/types';
import { nameInitials } from '@/lib/names/initials';
import { resolveFlight as resolveFlightFor } from '@/lib/games/flightScope';
import { isGroupScorecard } from '@/lib/games/groupScorecard';
import { teamScoreOwnerId } from '@/lib/games/teamCaptain';
import { teamDeliveredAt } from '@/lib/games/teamDelivered';
import type { RoundRobinConstellationPlayer } from '@/lib/scoring/modes/roundRobin';
import type { GameForHole, PlayerForHole } from '@/lib/games/getGameWithPlayers';
import type { ClientPlayer } from './holeClientProps';
import type { ScoreRow } from './holePageData';
import { readMinTeeShots } from '@/lib/games/teeShots';
import { sortByTeeShotName, teeShotNames } from '@/components/games/teeShotCopy';
import type { TeeShotPickerTeam } from './TeeShotPicker';
import { playerFirstName, playerName } from '@/lib/names/playerName';

/**
 * Hvem som vises som kort på hull-siden. Regelen (#543: én flight ved ≤4
 * aktive eller wolf, ellers min flight, trukne aldri med) bor i
 * `resolveFlight` i `lib/games/flightScope.ts`, delt med appen (#2228).
 */
export function resolveFlight(args: {
  game: GameForHole;
  allPlayers: PlayerForHole[];
  me: PlayerForHole;
}): PlayerForHole[] {
  return resolveFlightFor(args.game.game_mode, args.allPlayers, args.me);
}

/**
 * Round Robin: bygg spillerliste med teamNumber + visningsnavn for badge.
 * Speiler wolfPlayersForClient-mønstret — samme datakilde (allPlayers),
 * ingen ekstra fetch nødvendig.
 */
export function buildRoundRobinPlayers(args: {
  isRoundRobin: boolean;
  allPlayers: PlayerForHole[];
  unknownPlayer: string;
}): RoundRobinConstellationPlayer[] | undefined {
  const { isRoundRobin, allPlayers, unknownPlayer } = args;
  if (!isRoundRobin) return undefined;
  return allPlayers
    .filter((p) => p.team_number != null)
    .map((p) => ({
      userId: p.user_id,
      teamNumber: p.team_number as number,
      name: playerName(p.users) ?? unknownPlayer,
    }));
}

/** A roster row as the engine's team handicaps read it (#2997: with the unrounded value). */
function sidePlayer(p: PlayerForHole): { courseHandicap: number; rawCourseHandicap: number | null } {
  return { courseHandicap: p.course_handicap ?? 0, rawCourseHandicap: p.raw_course_handicap ?? null };
}

/** A roster row as `matchStrokeField` reads it (#2941: with the tee). */
function matchRosterRow(p: PlayerForHole) {
  return {
    teamNumber: p.team_number,
    courseHandicap: p.course_handicap,
    rawCourseHandicap: p.raw_course_handicap ?? null,
    withdrawnAt: p.withdrawn_at,
    teeGender: p.tee_gender,
  };
}

/** A side player as `alternateShotSideExtras` reads it: the handicaps, and the id and tee that give the captain's par (#2941). */
function alternateShotPlayer(p: PlayerForHole) {
  return { ...sidePlayer(p), userId: p.user_id, teeGender: p.tee_gender };
}

/**
 * For Texas scramble collapses vi lag-medlemmer til ett kort per lag.
 * Lag-kapteinen (lex-min userId) eier scores-radene; alle medlemmer kan
 * taste, alle tap skriver til kapteinens userId. Kortets `name` viser
 * «Lag N · Navn1, Navn2» og `initial`-avataren viser lag-nummeret slik at
 * det visuelt skiller seg fra per-spiller-kort i andre moduser.
 *
 * #543: når singleFlight er true og rosteret spenner over flere lag (f.eks.
 * foursomes med 4 spillere totalt), bygger vi ETT kort PER LAG slik at alle
 * kan taste på begge kortene. Handicap-formlene er identiske med eksisterende
 * logikk: begge lags tall produserer det den andre siden ser i dag.
 *
 * Lag-handicapet i scramble kommer fra motorens hjem,
 * `scrambleTeamHandicapFor`: NGFs vekting per spiller for et spill med
 * `team_handicap_rule: 'ngf_weighted'` (#3002), ellers
 *   teamHCP = round(combinedCourseHandicap × team_handicap_pct / 100),
 * der et lag med færre enn `team_size` får samme prosent av snittet (#2569).
 * Slagene fordeles per hull via vanlig SI-allokering (strokesForHole), som tavla.
 */
export function buildPlayersForClient(args: {
  game: GameForHole;
  holeNumber: number;
  flight: PlayerForHole[];
  allPlayers: PlayerForHole[];
  strokeIndex: number;
  scoresByUser: Record<string, ScoreRow>;
  unknownPlayer: string;
  /** «Lag 2 · Ola, Kari» in the viewer's language; defaults to Norwegian. */
  teamName?: (number: number, names: string) => string;
  /**
   * #2941: the holes in scope (`holesForRange`), with par per tee. A new
   * match gives the higher par extra strokes over them, as the engine does.
   * Empty (the default) gives no par strokes.
   */
  scopeHoles?: readonly ScoringHole[];
}): ClientPlayer[] {
  const {
    game,
    holeNumber,
    flight,
    allPlayers,
    strokeIndex,
    scoresByUser,
    unknownPlayer,
    teamName = (number, names) => `Lag ${number} · ${names}`,
    scopeHoles = [],
  } = args;
  const isFoursomes = game.game_mode === 'foursomes_matchplay';
  const isGreensome = game.game_mode === 'greensome_matchplay';
  const isChapman = game.game_mode === 'chapman_matchplay';
  const isGruesome = game.game_mode === 'gruesome_matchplay';
  const isPatsome = game.game_mode === 'patsome';

  const cardMode = cardModeOf(game.game_mode, game.mode_config);
  if (!modeCollapsesToTeamCard(cardMode, holeNumber)) {
    // #2218: the strokes the engine counts — fourball/round robin allowance,
    // 0 for the gross options (patsome holes 1–6 included). The raw frozen
    // CH made the card give strokes the leaderboard never did. A new singles,
    // four-ball or Round Robin match gives the difference to the lowest
    // (audit 2026-11-20, #2997), so the whole roster goes in (not the
    // flight), as the engine reads it, with the unrounded course handicap.
    // #2941: with each tee and the holes in scope, for the par strokes.
    // #3174: a cup group's scorecard has no strokes of its own. Each match on it
    // gives them by its own allowance.
    const groupCard = isGroupScorecard(game);
    const matchField = matchStrokeField(game.game_mode, allPlayers.map(matchRosterRow), scopeHoles);
    return flight.map((p) => {
      const name = playerName(p.users) ?? unknownPlayer;
      const ch = matchStrokeHandicap(
        game.game_mode,
        game.mode_config,
        {
          courseHandicap: p.course_handicap,
          rawCourseHandicap: p.raw_course_handicap,
          teeGender: p.tee_gender,
        },
        matchField,
      );
      const scoreRow = scoresByUser[p.user_id];
      return {
        userId: p.user_id,
        name,
        initial: nameInitials(name),
        // #3199: no number (a minicup) gives no dots, never the full handicap.
        extraStrokes: groupCard || ch === null ? 0 : strokesForHole(ch, strokeIndex),
        initialStrokes: scoreRow?.strokes ?? null,
        initialPutts: scoreRow?.putts ?? null,
        initialClientUpdatedAt: scoreRow?.client_updated_at ?? null,
        initialServerUpdatedAt: scoreRow?.updated_at ?? null,
        submitted: p.submitted_at != null,
      };
    });
  }

  // Grupper roster på team_number. Vanligvis ett lag (når flight-filteret kun
  // returnerer mitt lag), men ved singleFlight får vi alle lag.
  const teamNumbers = [
    ...new Set(
      flight.map((p) => p.team_number).filter((t): t is number => t != null),
    ),
  ].sort((a, b) => a - b);

  // WHS-diff-formel (foursomes/greensome/chapman/gruesome) beregnes globalt
  // mot motstander-sidens combined CH. Vi trenger alle aktive lag-spillere
  // for begge sider — bruk allPlayers (ikke flight) for å få motstander-tallene.
  const isDiffFormat = isFoursomes || isGreensome || isChapman || isGruesome;

  // #2067: et medlem som slettet kontoen midt i runden, er trukket og ute av
  // flighten, men teller fortsatt i lag-handicapet så lenge noen på laget
  // spiller — samme regel som scoring-motoren (`buildUniformContext`), så
  // kortets slag stemmer med tavla og appen.
  const withdrawnOnTeamInPlay = (active: PlayerForHole[]): PlayerForHole[] => {
    const teams = new Set(active.map((p) => p.team_number));
    return allPlayers.filter(
      (p) => p.withdrawn_at != null && p.team_number != null && teams.has(p.team_number),
    );
  };

  function teamHandicapFor(teamNum: number): number {
    // #3174: on a round card the strokes belong to the match, not to the card.
    if (typeof cardMode === 'object') return 0;
    const activeTeamPlayers = flight.filter((p) => p.team_number === teamNum);
    const teamPlayers = [
      ...activeTeamPlayers,
      ...withdrawnOnTeamInPlay(activeTeamPlayers),
    ];
    if (isDiffFormat) {
      // Alle lag-spillere på motstandersiden — bruk allPlayers for diff-beregning.
      const activeOppPlayers = allPlayers.filter(
        (p) =>
          p.team_number !== teamNum &&
          p.team_number !== null &&
          p.withdrawn_at == null,
      );
      const oppPlayers = [
        ...activeOppPlayers,
        ...withdrawnOnTeamInPlay(activeOppPlayers),
      ];
      // #1447/#2218: side handicap, the organiser's own team strokes
      // (D10 override) and allowance come from the one home the scorecard
      // and the engine test share — not a third copy of the rule here.
      // #2941: the side's par is its captain's tee, over the holes in scope.
      const [side1, side2] =
        teamNum === 1
          ? [teamPlayers.map(alternateShotPlayer), oppPlayers.map(alternateShotPlayer)]
          : [oppPlayers.map(alternateShotPlayer), teamPlayers.map(alternateShotPlayer)];
      const { side1Extra, side2Extra } = alternateShotSideExtras(
        game.game_mode,
        game.mode_config,
        side1,
        side2,
        scopeHoles,
      );
      return teamNum === 1 ? side1Extra : side2Extra;
    } else if (isPatsome) {
      const patsomeScoring =
        game.mode_config.kind === 'patsome'
          ? game.mode_config.patsome_scoring
          : 'net';
      // #2997: the engine's own team handicaps (`patsomeTeamHandicaps`), so
      // the card cannot drift from the board.
      const handicaps = patsomeTeamHandicaps(teamPlayers.map(sidePlayer), patsomeScoring);
      return holeNumber <= 12 ? handicaps.greensome : handicaps.foursomes;
    } else {
      // Texas/ambrose/florida: the engine's home, NGF's weighting or the
      // share of the sum by the game's rule (#3002).
      return scrambleTeamHandicapFor(
        scrambleHandicapConfig(game.mode_config),
        teamPlayers.map(sidePlayer),
      );
    }
  }

  return teamNumbers.map((teamNum) => {
    const teamPlayers = flight.filter((p) => p.team_number === teamNum);
    // `flight` is already withdrawal-free, so this is the same lex-min
    // captain as before — now read from the one home the Home card shares.
    const captainId = teamScoreOwnerId(teamPlayers) ?? teamPlayers[0].user_id;
    const teamHCP = teamHandicapFor(teamNum);
    const captainScoreRow = scoresByUser[captainId];
    // #2580: with «Hvem sitt utslag» on, the names stand in the picker's
    // order (`sortByTeeShotName`), so this line and the buttons under it agree.
    const namedPlayers =
      readMinTeeShots(game.game_mode, game.mode_config) !== null
        ? sortByTeeShotName(teamPlayers, unknownPlayer)
        : teamPlayers;
    const memberNames = namedPlayers
      .map((p) => playerFirstName(p.users))
      .filter((n): n is string => n !== null)
      .join(', ');
    return {
      userId: captainId,
      name: teamName(teamNum, memberNames),
      initial: String(teamNum),
      extraStrokes: strokesForHole(teamHCP, strokeIndex),
      initialStrokes: captainScoreRow?.strokes ?? null,
      initialPutts: captainScoreRow?.putts ?? null,
      initialClientUpdatedAt: captainScoreRow?.client_updated_at ?? null,
      initialServerUpdatedAt: captainScoreRow?.updated_at ?? null,
      submitted: teamDeliveredAt(teamPlayers) != null,
      // #1058: lar HoleClient finne "mitt kort" via me.team_number når jeg
      // ikke er lag-kapteinen (userId over er captain.user_id, ikke meg).
      teamNumber: teamNum,
    };
  });
}

/**
 * #2580 «Hvem sitt utslag»: the teams the picker shows on this hole — every
 * team in the flight (scramble: one block per team card; shamble: the
 * flight's team) with all its members, withdrawn ones included so a pick on
 * them still fills the hole. Null when the game does not have the setting.
 * Names are short like the artboards (the first name, the nickname only
 * without a name, #2813), and the full name when two on the team share a first
 * name (#2286); the team is ordered by them (`sortByTeeShotName`).
 */
export function buildTeeShotTeams(args: {
  game: GameForHole;
  allPlayers: PlayerForHole[];
  flight: PlayerForHole[];
  unknownPlayer: string;
}): { minimum: number; teams: TeeShotPickerTeam[] } | null {
  const { game, allPlayers, flight, unknownPlayer } = args;
  const minimum = readMinTeeShots(game.game_mode, game.mode_config);
  if (minimum === null) return null;
  const teamNumbers = [...new Set(flight.map((p) => p.team_number).filter((n) => n != null))].sort(
    (a, b) => a - b,
  );
  const teams = teamNumbers.map((teamNumber) => {
    const members = sortByTeeShotName(
      allPlayers.filter((p) => p.team_number === teamNumber),
      unknownPlayer,
    );
    const names = teeShotNames(members, unknownPlayer);
    return {
      teamNumber,
      members: members.map((p) => ({
        userId: p.user_id,
        name: names.get(p.user_id) ?? unknownPlayer,
        submittedAt: p.submitted_at,
        withdrawnAt: p.withdrawn_at,
      })),
    };
  });
  return { minimum, teams };
}
