import type { JSX } from 'react';
import type { MiniCupHoleLine } from '@/lib/leaderboard/miniCupText';

/**
 * The line under the hole number in a minicup (#3199, the drawing «Hullsiden»):
 * who the player meets and how the match stands on the left, what waits on hole
 * 10 or the other match on the right. Long names on the right wrap there, so the
 * title keeps its words whole; with large text the right part goes below.
 */
export function MiniCupLine({ line }: { line: MiniCupHoleLine }): JSX.Element {
  return (
    <div
      data-testid="mini-cup-line"
      className="flex min-h-[62px] flex-wrap items-center gap-x-3 border-b border-border px-6 pb-2.5 pt-[9px]"
    >
      <div className="min-w-0 flex-[1_1_8rem]">
        <p className="break-words font-serif text-xl/[1.25] font-medium text-text">{line.title}</p>
        {line.sub && <p className="text-[0.8125rem]/[1.385] tabular-nums text-muted">{line.sub}</p>}
      </div>
      {line.side && (
        <p data-testid="mini-cup-line-side" className="max-w-[45%] text-right text-xs/[1.33] tabular-nums text-muted">
          {line.side[0]} <span className="block break-words">{line.side[1]}</span>
        </p>
      )}
    </div>
  );
}
