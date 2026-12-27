// #3199: trekningen av runde 1 før sluttspillet er publisert. Reglene for hvem som
// møter hvem er delt med serveren (`lib/knockout/bracket.ts`).
import { drawByHandicap, drawRandomly, swapPlayers, type BallSeats } from '../../../../lib/knockout/bracket';
import type { KnockoutDraw } from '../../../../lib/knockout/setup';

export type DrawWay = Exclude<KnockoutDraw, 'manual'>;

/** `null`: handicapet er ukjent. */
export type DrawPlayer = { userId: string; hcpIndex: number | null };

export type Draw = {
  way: DrawWay;
  /** Arrangøren har byttet to navn etter trekningen. */
  isSwapped: boolean;
  balls: BallSeats[];
};

/** Alle må ha et kjent handicap, ellers ville noen stått på en plass ingen har regnet ut. */
export function canDrawByHandicap(players: readonly DrawPlayer[]): players is { userId: string; hcpIndex: number }[] {
  return players.every((p) => p.hcpIndex !== null);
}

/** Mangler et handicap, trekkes det tilfeldig. */
export function drawKnockout(way: DrawWay, players: readonly DrawPlayer[], random?: () => number): Draw {
  return way === 'handicap' && canDrawByHandicap(players)
    ? { way, isSwapped: false, balls: drawByHandicap(players) }
    : { way: 'random', isSwapped: false, balls: drawRandomly(players.map((p) => p.userId), random) };
}

export function swapInDraw(draw: Draw, one: string, other: string): Draw {
  return one === other ? draw : { ...draw, isSwapped: true, balls: swapPlayers(draw.balls, one, other) };
}

export const kindOfDraw = ({ way, isSwapped }: Draw): KnockoutDraw => (isSwapped ? 'manual' : way);
