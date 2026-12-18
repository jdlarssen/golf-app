/**
 * The geometry of the line-up dot figure on the wizard's format cards (#2260):
 * who plays with or against whom, drawn from `formatLineup`. Pure data: the web
 * draws it as SVG (`components/FormatLineupFigure.tsx`), the native app with
 * views (#3097). Moved here unchanged from the web component.
 *
 * The artboard («Forslag: formatkortene») draws four figures for four
 * players; the rest are derived from them. Side A against side B means two
 * sides meeting, the team colour is a team, the solo colour is a player on
 * their own, and the gold pill is the Skins pot. The dots are moved apart from
 * the artboard so the whole «mot» shows.
 */

import type { FormatLineup as Lineup } from '@/lib/wizard/formatLineup';

/**
 * The colour role of a dot. The web maps it to `--lineup-solo`, `--primary`,
 * `--player-a` and `--player-b`; the native app to the same roles in its theme.
 */
export type LineupColor = 'solo' | 'team' | 'sideA' | 'sideB';

export type LineupDot<C = LineupColor> = { cx: number; cy: number; r: number; color: C };
type Dot = LineupDot;
export type LineupLabel = { x: number; y: number; size: number; anchor: 'start' | 'middle' };

export type LineupFigure<C = LineupColor> = {
  width: number;
  height: number;
  viewBox: string;
  dots: LineupDot<C>[];
  label?: LineupLabel;
  pill?: { width: number };
  /** Drawn inside a group with this transform (the helper's scaled row figure). */
  transform?: string;
};

const ROW_W = 44;
const ROW_H = 24;
const ROW_R = 4.5;
const ROW_CY = 12;
/** The row figure's four places, left to right. */
const ROW_X = [5, 16, 27, 38];
/** A pair on each side of a row figure: two dots, a gap, two dots. */
const PAIR_X = [5, 14, 30, 39];

const SOLO: LineupColor = 'solo';
const TEAM: LineupColor = 'team';
const SIDE_A: LineupColor = 'sideA';
const SIDE_B: LineupColor = 'sideB';

function row(dots: Dot[], extra: Partial<LineupFigure> = {}): LineupFigure {
  return { width: ROW_W, height: ROW_H, viewBox: `0 0 ${ROW_W} ${ROW_H}`, dots, ...extra };
}

function rowDots(xs: readonly number[], color: LineupColor): Dot[] {
  return xs.map((cx) => ({ cx, cy: ROW_CY, r: ROW_R, color }));
}

/** The 44×24 figure a list row draws. */
export function rowFigure(lineup: Lineup): LineupFigure {
  switch (lineup.kind) {
    case 'solo':
      return row(rowDots(ROW_X.slice(0, Math.min(lineup.players, 4)), SOLO));
    case 'pot': {
      const k = Math.min(lineup.players, 4);
      return row(rowDots(ROW_X.slice(0, k), SOLO), { pill: { width: 11 * k - 2 } });
    }
    case 'wolf': {
      const wolf: Dot = { cx: 6, cy: ROW_CY, r: 5.5, color: TEAM };
      const label: LineupLabel = { x: 14, y: 16, size: 9, anchor: 'start' };
      if (lineup.opponents >= 4) {
        return row(
          [
            wolf,
            { cx: 34.5, cy: 6.5, r: 3, color: SOLO },
            { cx: 34.5, cy: 17.5, r: 3, color: SOLO },
            { cx: 41.5, cy: 6.5, r: 2.5, color: SOLO },
            { cx: 41.5, cy: 17.5, r: 2.5, color: SOLO },
          ],
          { label },
        );
      }
      const pair: Dot[] = [
        { cx: 35.5, cy: 6.5, r: 4, color: SOLO },
        { cx: 35.5, cy: 17.5, r: 4, color: SOLO },
      ];
      const back: Dot[] = lineup.opponents === 3 ? [{ cx: 41, cy: ROW_CY, r: 3, color: SOLO }] : [];
      return row([wolf, ...pair, ...back], { label });
    }
    case 'sides':
      if (lineup.perSide === 1) {
        return row(
          [
            { cx: 5, cy: ROW_CY, r: ROW_R, color: SIDE_A },
            { cx: 39, cy: ROW_CY, r: ROW_R, color: SIDE_B },
          ],
          { label: { x: 22, y: 16, size: 9, anchor: 'middle' } },
        );
      }
      return row([...rowDots(PAIR_X.slice(0, 2), SIDE_A), ...rowDots(PAIR_X.slice(2), SIDE_B)]);
    case 'teams':
      // One team of three or four is the format helper's figure for a count
      // range (#2328): the team at its size, evenly spaced. One pair stays
      // the pair from the format cards.
      if (lineup.teams === 1 && lineup.size > 2) {
        return row(rowDots(ROW_X.slice(0, Math.min(lineup.size, 4)), TEAM));
      }
      return row(rowDots(lineup.teams === 1 ? PAIR_X.slice(0, 2) : PAIR_X, TEAM));
    case 'unevenTeams':
    case 'teamSizes':
      return row(rowDots(PAIR_X, TEAM));
  }
}

const CARD_H = 40;
const CARD_R = 9;
const CARD_CY = 20;

/** The 40 px high figure on the recommended card. */
export function cardFigure(lineup: Lineup): LineupFigure {
  const label: LineupLabel = { x: 0, y: 25, size: 11, anchor: 'middle' };
  if (lineup.kind === 'sides' && lineup.perSide === 1) {
    return {
      width: 84,
      height: CARD_H,
      viewBox: `0 0 84 ${CARD_H}`,
      dots: [
        { cx: 12, cy: CARD_CY, r: CARD_R, color: SIDE_A },
        { cx: 72, cy: CARD_CY, r: CARD_R, color: SIDE_B },
      ],
      label: { ...label, x: 42 },
    };
  }
  // Three or four a side draw as two against two; the text line has the
  // real number.
  if (lineup.kind === 'sides') {
    return {
      width: 104,
      height: CARD_H,
      viewBox: `0 0 104 ${CARD_H}`,
      dots: [
        { cx: 12, cy: CARD_CY, r: CARD_R, color: SIDE_A },
        { cx: 30, cy: CARD_CY, r: CARD_R, color: SIDE_A },
        { cx: 76, cy: CARD_CY, r: CARD_R, color: SIDE_B },
        { cx: 94, cy: CARD_CY, r: CARD_R, color: SIDE_B },
      ],
      label: { ...label, x: 53 },
    };
  }
  // Every other figure is the row figure scaled up to the card's height.
  const small = rowFigure(lineup);
  return { ...small, width: (ROW_W * CARD_H) / ROW_H, height: CARD_H };
}

const HELPER_W = 64;
const HELPER_H = 30;
const HELPER_CY = 15;
const HELPER_R = 7;
/** The artboard «Forslag: hvilket format passer dere?» draws four dots here. */
const HELPER_X = [8, 24, 40, 56];
/** The artboard's dot pitch (16) over the row figure's (11). */
const HELPER_SCALE = 16 / 11;

/**
 * The 64 × 30 figure on the format helper's result card (#2328). A row of
 * equal dots (one team of three or four, players on their own) is the
 * artboard's figure; every other figure is the row figure scaled to the
 * artboard's dot pitch, its first dot and middle line on the artboard's.
 */
export function helperFigure(lineup: Lineup): LineupFigure {
  const box = { width: HELPER_W, height: HELPER_H, viewBox: `0 0 ${HELPER_W} ${HELPER_H}` };
  const equalRow =
    lineup.kind === 'solo'
      ? { count: lineup.players, color: SOLO }
      : lineup.kind === 'teams' && lineup.teams === 1 && lineup.size > 2
        ? { count: lineup.size, color: TEAM }
        : null;
  if (equalRow) {
    const xs = HELPER_X.slice(0, Math.min(equalRow.count, HELPER_X.length));
    return { ...box, dots: xs.map((cx) => ({ cx, cy: HELPER_CY, r: HELPER_R, color: equalRow.color })) };
  }
  return {
    ...rowFigure(lineup),
    ...box,
    transform: `translate(${HELPER_X[0]} ${HELPER_CY}) scale(${HELPER_SCALE}) translate(${-ROW_X[0]} ${-ROW_CY})`,
  };
}

