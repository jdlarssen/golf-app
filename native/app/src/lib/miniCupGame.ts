// #3199: minicupen i et spill, regnet av bundelen og slagene på telefonen.
// Hjem, hullsiden og tavla spør her, så de tre aldri er uenige om hvem du møter
// eller om oppsettet er kjent.
import { miniCupHoleLine, miniCupSeatLine, type MiniCupHoleLine, type MiniCupTextOptions } from '../../../../lib/leaderboard/miniCupText';
import { miniCupStrokesOnHole, type MiniCupResult } from '../../../../lib/scoring/modes/miniCup';
import { canEnterStrokes } from '../../../../lib/games/miniCup';
import type { LocalScore } from '../data/db';
import type { GameBundle } from '../data/gameBundle';
import { shortNameLookup } from './leaderboardModel';
import { miniCupT } from './miniCupCopy';
import { computeGameLeaderboard, hasUnknownSetup } from './scoringContext';

/** Ordene og navnene matchene skrives med: fornavnet, eller mer når to heter det samme. */
export function miniCupTextOptions(bundle: Pick<GameBundle, 'players'>): MiniCupTextOptions {
  return { t: miniCupT, nameOf: shortNameLookup(bundle.players) };
}

/**
 * Teksten for et oppsett appen ikke kjenner, og hva spilleren skal gjøre. I et sluttspill kan slagene føres
 * som før, men det sies bare til en som fortsatt kan føre dem. I Byttelag (#3209) er føringen stengt.
 */
export function unknownSetupLine(bundle: GameBundle, userId: string | null): MiniCupHoleLine {
  const me = bundle.players.find((p) => p.userId === userId);
  const card = me && { submitted_at: me.submittedAt, withdrawn_at: me.withdrawnAt };
  const canEnter = bundle.game.gameMode === 'mini_cup' && canEnterStrokes(bundle.game.status, card);
  return {
    title: miniCupT('unknownSetup'),
    sub: [miniCupT('unknownSetupUpdate'), canEnter && miniCupT('unknownSetupBody')].filter(Boolean).join(' '),
    side: null,
  };
}

/** Matchene i spillet. `null` når det ikke er en minicup, og når den ikke kan regnes. */
export function miniCupResultFor(
  bundle: GameBundle,
  scores: readonly LocalScore[],
): MiniCupResult | null {
  if (bundle.game.gameMode !== 'mini_cup') return null;
  const outcome = computeGameLeaderboard(bundle, scores);
  return outcome.ok && outcome.result.kind === 'mini_cup' ? outcome.result : null;
}

/** Det hullsiden viser av minicupen på ett hull. */
export interface MiniCupHole {
  /** Linja under hullnummeret. `null` når det ikke er noe å si. */
  line: MiniCupHoleLine | null;
  /** Linja under navnet i raden. */
  seatLine: (userId: string) => string | null;
  /** Slagene spilleren får i matchen sin på hullet. `null` når matchen ikke er satt opp. */
  strokes: (userId: string) => number | null;
}

/** `null` når spillet ikke er en minicup. */
export function miniCupHoleFor(
  bundle: GameBundle,
  scores: readonly LocalScore[],
  userId: string,
  holeNumber: number,
): MiniCupHole | null {
  if (bundle.game.gameMode !== 'mini_cup') return null;
  const result = miniCupResultFor(bundle, scores);
  if (result === null) {
    return {
      line: hasUnknownSetup(bundle.game) ? unknownSetupLine(bundle, userId) : null,
      seatLine: () => null,
      strokes: () => null,
    };
  }
  const text = miniCupTextOptions(bundle);
  return {
    line: miniCupHoleLine(result, {
      ...text,
      userId,
      holeNumber,
      finished: bundle.game.status === 'finished',
    }),
    seatLine: (seatUserId) =>
      miniCupSeatLine(result, { ...text, userId: seatUserId, viewerId: userId, holeNumber }),
    strokes: (seatUserId) => miniCupStrokesOnHole(result, seatUserId, holeNumber),
  };
}
