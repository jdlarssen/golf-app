// #3042 K17: slag for alle i gruppa.
//
// Én regel, ett hjem: tallet for et sete er summen av slagene setet får på
// hullene i runden, fra samme funksjon som gir hullets slag på hullsiden
// (`playerExtraForHole`, `teamExtraForHole`). Billetten, arket, radene og
// skinna leser herfra, så summen kan aldri si noe annet enn hullene.
//
// Ren fil: ingen React, ingen nett. Bundelen er nok, så arket virker uten nett.
import { revealState, shouldHideNetto, type ScoreVisibility } from '../../../../lib/games/visibility';
import type { GameStatus } from '../../../../lib/games/status';
import { deliveryCoversWholeTeam } from '../../../../lib/games/teamDelivery';
import { usesMatchDifference } from '../../../../lib/scoring/matchStrokes';
import {
  isAlternateShotMatchplay,
  modeCollapsesToTeamCard,
  type GameMode,
} from '../../../../lib/scoring/modes/types';
import type { BundleGame, GameBundle } from '../data/gameBundle';
import type { LocalScore } from '../data/db';
import { displayName } from './display';
import { gateReason } from './formatGate';
import { findInRoster, resolveFlight, toRoster } from './roster';
import { asModeConfig, matchCourseHandicaps, playerExtraForHole } from './scoringContext';
import { gameHoleNumbers } from './segmentRound';
import { teamNameOf } from './teamDisplay';
import { teeShotLabelOrder, teeShotMinimum, teeShotTeams } from './teeShotTeams';
import {
  buildTeamCards,
  findMyTeamCard,
  myTeamCaptainId,
  teamExtraForHole,
  teamExtraOutcome,
} from './teamPlay';
import { nameLookup } from './leaderboardModel';
import { isGroupCard } from './groupCard';

/** Slagene på ett hull, med hullets indeks: det arkets linje leses av. */
export interface HoleExtra {
  strokeIndex: number;
  extra: number;
}

export interface GroupSeat {
  id: string;
  name: string;
  isMe: boolean;
  isGuest: boolean;
  /** Matchspill med forskjell: setet slagene regnes fra. */
  lowest: boolean;
  /** Summen over rundens hull. Negativ: setet gir slag tilbake (plusshandicap). */
  total: number;
  perHole: HoleExtra[];
}

export interface GroupStrokes {
  seats: GroupSeat[];
  /** Lagball: ett sete er ett lag. */
  teamBall: boolean;
  /** Matchspill med forskjell: den laveste får ingen. */
  difference: boolean;
}

/**
 * Om runden viser summen: startet, ikke blind mens den pågår, og et format der
 * et sete er det samme på alle hull. Patsome bytter fra spiller til lag på hull
 * 7, og rundekortet (#3174) har matcher med hver sine slag. Ingen av dem har ett
 * tall per sete.
 */
export function showsRoundStrokes(
  game: Pick<BundleGame, 'status' | 'scoreVisibility' | 'gameMode' | 'isRoundCard' | 'modeConfig'>,
): boolean {
  if (game.status !== 'active' && game.status !== 'finished') return false;
  if (gateReason(game) !== null) return false;
  if (game.gameMode === 'patsome' || isGroupCard(game)) return false;
  return !shouldHideNetto(
    revealState(game.scoreVisibility as ScoreVisibility, game.status as GameStatus),
  );
}

/**
 * Summen av `extraFor` over rundens hull, med hullene den ble regnet av.
 * `null` når motoren ikke kan svare på ett av dem, eller hullet mangler.
 */
export function seatRoundStrokes(
  bundle: Pick<GameBundle, 'game' | 'holes'>,
  extraFor: (holeNumber: number, strokeIndex: number) => number | null,
): { total: number; perHole: HoleExtra[] } | null {
  const perHole: HoleExtra[] = [];
  for (const holeNumber of gameHoleNumbers(bundle.game)) {
    const strokeIndex = bundle.holes.find((hole) => hole.holeNumber === holeNumber)?.strokeIndex;
    if (strokeIndex == null) return null;
    const extra = extraFor(holeNumber, strokeIndex);
    if (extra === null) return null;
    perHole.push({ strokeIndex, extra });
  }
  if (perHole.length === 0) return null;
  return { total: perHole.reduce((sum, hole) => sum + hole.extra, 0), perHole };
}

/** Om matchen fordeler slagene av forskjellen til den laveste. */
function isDifferenceGame(game: Pick<BundleGame, 'gameMode' | 'modeConfig'>): boolean {
  const mode = game.gameMode as GameMode;
  if (isAlternateShotMatchplay(mode)) return true;
  const config = asModeConfig(mode, game.modeConfig);
  return config !== null && usesMatchDifference(config);
}

/**
 * Setene på hullsiden for spilleren `userId`, i samme rekkefølge og utvalg, med
 * summen for runden.
 *
 * `undefined`: runden viser ingen sum (se `showsRoundStrokes`), eller spilleren
 * står ikke i spillet. `null`: motoren kunne ikke svare.
 */
export function groupStrokes(
  bundle: GameBundle,
  scores: readonly LocalScore[],
  userId: string,
): GroupStrokes | null | undefined {
  if (!showsRoundStrokes(bundle.game)) return undefined;
  const mode = bundle.game.gameMode as GameMode;
  const roster = toRoster(bundle.players);
  const me = findInRoster(roster, userId);
  if (!me) return undefined;
  const flight = resolveFlight(roster, mode, me);
  const teamBall = deliveryCoversWholeTeam(mode) && modeCollapsesToTeamCard(mode);
  const difference = isDifferenceGame(bundle.game);

  if (teamBall && myTeamCaptainId(roster, userId) != null) {
    // Lagshandicapen finnes først når banehandicapene er frosset.
    if (me.player.courseHandicap == null) return null;
    // Samme navnerekkefølge som hullsidens lagkort, også med utslagsvalg (#2580).
    const labelOrder =
      teeShotMinimum(bundle.game) == null
        ? undefined
        : teeShotLabelOrder(teeShotTeams(bundle.players, flight.map((entry) => entry.player.teamNumber)));
    const cards = buildTeamCards(flight, nameLookup(bundle.players), labelOrder, teamNameOf(bundle.game));
    const myTeam = findMyTeamCard(cards, userId)?.teamNumber;
    const outcome = teamExtraOutcome(bundle, scores);
    const seats: GroupSeat[] = [];
    for (const card of cards) {
      const round = seatRoundStrokes(bundle, (holeNumber, strokeIndex) =>
        teamExtraForHole(outcome, card.teamNumber, holeNumber, strokeIndex),
      );
      if (!round) return null;
      seats.push({
        id: card.captainId,
        name: card.label,
        isMe: card.teamNumber === myTeam,
        isGuest: false,
        lowest: false,
        ...round,
      });
    }
    // To sider: står bare én med 0, er den lavest. Står begge med 0 (kort
    // strekke), vet vi ikke hvem, og sier det ikke.
    const zeros = seats.filter((seat) => seat.total === 0);
    if (difference && zeros.length === 1) zeros[0].lowest = true;
    return { seats, teamBall: true, difference };
  }

  const bases = matchCourseHandicaps(bundle);
  const seats: GroupSeat[] = [];
  for (const entry of flight) {
    const round = seatRoundStrokes(bundle, (_holeNumber, strokeIndex) =>
      playerExtraForHole(bundle.game, entry.player, strokeIndex, bases),
    );
    if (!round) return null;
    seats.push({
      id: entry.user_id,
      name: displayName(entry.player),
      isMe: entry.user_id === userId,
      isGuest: entry.player.isGuest === true,
      // Indeks 1 får slag først. Summen 0 er ikke nok: på 9 hull kan også en
      // annen enn den laveste stå med 0.
      lowest: difference && playerExtraForHole(bundle.game, entry.player, 1, bases) === 0,
      ...round,
    });
  }
  return { seats, teamBall: false, difference };
}

/** «Se alle» vises når gruppa har minst to seter, og minst ett får slag. */
export function hasGroupToShow(group: GroupStrokes | null | undefined): group is GroupStrokes {
  return group != null && group.seats.length >= 2 && group.seats.some((seat) => seat.total !== 0);
}

const HOLES_IN_FULL_ROUND = 18;

/** «1–12», eller bare «1». */
function indexRange(last: number): string {
  return last === 1 ? '1' : `1–${last}`;
}

/**
 * Hvor slagene faller: «1 slag på indeks 1–12». `null` når det ikke kan sies
 * sant: færre enn 18 hull, plusshandicap, eller slag som ikke følger indeksen
 * (tilleggsslag ved ulik par). Mønsteret leses av hullene, aldri av summen alene.
 */
export function strokesPatternLine(perHole: readonly HoleExtra[]): string | null {
  if (perHole.length !== HOLES_IN_FULL_ROUND) return null;
  if (new Set(perHole.map((hole) => hole.strokeIndex)).size !== HOLES_IN_FULL_ROUND) return null;
  const total = perHole.reduce((sum, hole) => sum + hole.extra, 0);
  if (total < 0) return null;
  const every = Math.floor(total / HOLES_IN_FULL_ROUND);
  const rest = total % HOLES_IN_FULL_ROUND;
  const follows = perHole.every(
    (hole) => hole.extra === every + (hole.strokeIndex <= rest ? 1 : 0),
  );
  if (!follows) return null;
  if (total === 0) return 'Ingen slag';
  if (every === 0) return `1 slag på indeks ${indexRange(rest)}`;
  const all = `${every} slag på alle hull`;
  return rest === 0 ? all : `${all}, 1 ekstra på indeks ${indexRange(rest)}`;
}
