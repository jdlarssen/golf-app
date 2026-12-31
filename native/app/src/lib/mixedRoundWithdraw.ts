// #3209: det dialogene sier når noen trekker seg fra Byttelag, og når trekket
// angres. Poengene står til og med spillerens siste hull med score, så de andre
// formatenes «teller ikke med i resultatene» er feil her. Dialogen nevner også
// hullene spilleren mangler score på: appen vet ikke hvilket hull trekket kom på.
import { readMixedRoundConfig } from '../../../../lib/games/mixedRound';
import {
  holesMissingFor,
  lastScoredHole,
  missingScoresText,
  openHoleNotes,
  pointsAfterWithdrawal,
  withdrawalText,
  type RoundToLeave,
} from '../../../../lib/leaderboard/mixedRoundText';
import type { LocalScore } from '../data/db';
import type { GameBundle } from '../data/gameBundle';
import { shortNameLookup } from './leaderboardModel';
import { mixedRoundT } from './mixedRoundCopy';
import { computeGameLeaderboard } from './scoringContext';

export interface MixedRoundWithdrawText {
  /** «Trekk meg». */
  self: (userId: string) => string;
  /** Arrangøren trekker en annen. */
  organiser: (userId: string) => string;
  /** Avslutningen: det som gjelder alle, og en linje for hver som mister noe eller mangler score. */
  ending: (userIds: readonly string[]) => { text: string; notes: string[] };
  /** Hullene leseren selv mangler score på. */
  ownMissing: (userId: string) => string | null;
  /** Angre: `null` er deg selv. */
  undo: (userId: string | null) => string;
}

const WITHDRAWN_NOW = new Date(0).toISOString();

/** Runden slik motoren regner den når disse er trukket. */
function scoreWith(bundle: GameBundle, scores: readonly LocalScore[], withdrawn: readonly string[]) {
  const players = bundle.players.map((p) => ({
    ...p,
    withdrawnAt: withdrawn.includes(p.userId) ? (p.withdrawnAt ?? WITHDRAWN_NOW) : null,
  }));
  const board = computeGameLeaderboard({ ...bundle, players }, scores);
  return board.ok && board.result.kind === 'mixed_round' ? board.result : null;
}

function roundToLeave(bundle: GameBundle, scores: readonly LocalScore[] | null): RoundToLeave {
  return {
    scores: scores?.map(({ userId, holeNumber, strokes }) => ({ userId, holeNumber, gross: strokes })) ?? null,
    config: readMixedRoundConfig(bundle.game.modeConfig),
    players: bundle.players.map((p) => ({
      userId: p.userId,
      seat: p.teamNumber,
      withdrawn: p.withdrawnAt !== null,
      delivered: p.submittedAt !== null,
    })),
    score:
      scores !== null && scoreWith(bundle, scores, []) !== null
        ? (withdrawn) => scoreWith(bundle, scores, withdrawn)!
        : null,
  };
}

/** Det hullene uten nok score koster når runden avsluttes og `withdrawing` trekkes. */
export function mixedRoundOpenHoles(
  bundle: GameBundle,
  scores: readonly LocalScore[] | null,
  withdrawing: readonly string[] = [],
): string[] {
  if (bundle.game.gameMode !== 'mixed_round') return [];
  return openHoleNotes(roundToLeave(bundle, scores), shortNameLookup(bundle.players), mixedRoundT, { withdrawing });
}

/** `null` i alle andre formater: de beholder sine egne tekster. `scores` er `null` før slagene er hentet. */
export function mixedRoundWithdrawText(
  bundle: GameBundle,
  scores: readonly LocalScore[] | null,
): MixedRoundWithdrawText | null {
  if (bundle.game.gameMode !== 'mixed_round') return null;
  const nameOf = shortNameLookup(bundle.players);
  const round = roundToLeave(bundle, scores);
  const rows = round.scores;
  const delivered = new Set(round.players.filter((p) => p.delivered).map((p) => p.userId));
  const missing = (userId: string, name: string | null) =>
    rows && missingScoresText(holesMissingFor(rows, userId), name, mixedRoundT, delivered.has(userId));
  const dialog = (userId: string, name: string | null) =>
    [withdrawalText(round, { userId, name }, mixedRoundT), missing(userId, name)].filter(Boolean).join('\n\n');

  /** Trekkes flere, slutter runden der den første sluttet: da sier bare den det. */
  const endingNotes = (userIds: readonly string[]) => {
    if (rows === null) return [];
    const byLastHole = [...userIds].sort((a, b) => lastScoredHole(rows, a) - lastScoredHole(rows, b));
    return byLastHole.flatMap((userId, i) => {
      const first = byLastHole.slice(0, i);
      const before = {
        ...round,
        players: round.players.map((p) => (first.includes(p.userId) ? { ...p, withdrawn: true } : p)),
      };
      const name = nameOf(userId);
      const lines = [missing(userId, name), pointsAfterWithdrawal(before, { userId, name }, mixedRoundT, { ending: true })];
      return lines.filter(Boolean).join(' ') || [];
    });
  };

  return {
    self: (userId) => dialog(userId, null),
    organiser: (userId) => dialog(userId, nameOf(userId)),
    ending: (userIds) => {
      const loses = (userId: string) =>
        pointsAfterWithdrawal(round, { userId, name: nameOf(userId) }, mixedRoundT, { ending: true }) !== null;
      return {
        text: mixedRoundT('withdraw.ending', { lost: userIds.some(loses) ? 'yes' : 'no' }),
        notes: endingNotes(userIds),
      };
    },
    ownMissing: (userId) => missing(userId, null) || null,
    undo: (userId) =>
      mixedRoundT('withdraw.undo', {
        who: userId === null ? 'you' : 'other',
        name: userId === null ? '' : nameOf(userId),
      }),
  };
}
