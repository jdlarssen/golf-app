import type { FormatLineup as Lineup } from '@/lib/wizard/formatLineup';
import {
  cardFigure as cardGeometry,
  helperFigure as helperGeometry,
  rowFigure as rowGeometry,
  type LineupColor,
  type LineupFigure as Geometry,
} from '@/lib/wizard/lineupFigure';

/**
 * FormatLineupFigure — the dot figure on the wizard's format cards (#2260):
 * who plays with or against whom, drawn from `formatLineup`. Decoration only
 * (`aria-hidden`); the same information is in the card's text line.
 *
 * No messages of its own: the caller passes «mot» (`versusLabel`). The format
 * helper on /spillformater (#2328) draws it without the wizard's messages in
 * the browser; the wizard uses the `FormatLineup` wrapper.
 *
 * The geometry lives in `lib/wizard/lineupFigure.ts` (#3097), so the native
 * app draws the same figure. Here the colour roles become CSS variables.
 */

const CSS_COLOR: Record<LineupColor, string> = {
  solo: 'var(--lineup-solo)',
  team: 'var(--primary)',
  sideA: 'var(--player-a)',
  sideB: 'var(--player-b)',
};

export type LineupFigure = Geometry<string>;

function withCss(figure: Geometry): LineupFigure {
  return { ...figure, dots: figure.dots.map((d) => ({ ...d, color: CSS_COLOR[d.color] })) };
}

/** The 44×24 figure a list row draws. */
export const rowFigure = (lineup: Lineup): LineupFigure => withCss(rowGeometry(lineup));
/** The 40 px high figure on the recommended card. */
export const cardFigure = (lineup: Lineup): LineupFigure => withCss(cardGeometry(lineup));
/** The 64 × 30 figure on the format helper's result card (#2328). */
export const helperFigure = (lineup: Lineup): LineupFigure => withCss(helperGeometry(lineup));

export function FormatLineupFigure({
  lineup,
  variant,
  versusLabel,
}: {
  lineup: Lineup;
  variant: 'card' | 'row' | 'helper';
  versusLabel: string;
}) {
  const figure =
    variant === 'card'
      ? cardFigure(lineup)
      : variant === 'helper'
        ? helperFigure(lineup)
        : rowFigure(lineup);
  return (
    <svg
      aria-hidden="true"
      width={figure.width}
      height={figure.height}
      viewBox={figure.viewBox}
      className="shrink-0"
      data-testid="format-lineup"
    >
      <g transform={figure.transform}>
        {figure.dots.map((d, i) => (
          <circle key={i} cx={d.cx} cy={d.cy} r={d.r} style={{ fill: d.color }} />
        ))}
        {figure.label && (
          <text
            x={figure.label.x}
            y={figure.label.y}
            textAnchor={figure.label.anchor}
            fontSize={figure.label.size}
            fontWeight={600}
            className="font-sans"
            style={{ fill: 'var(--text-muted)' }}
          >
            {versusLabel}
          </text>
        )}
        {figure.pill && (
          <rect
            x={1}
            y={1}
            width={figure.pill.width}
            height={22}
            rx={11}
            fill="none"
            strokeWidth={1.5}
            style={{ stroke: 'var(--accent)' }}
          />
        )}
      </g>
    </svg>
  );
}
