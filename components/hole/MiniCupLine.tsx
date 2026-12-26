import type { JSX } from 'react';
import type { MiniCupHoleLine } from '@/lib/leaderboard/miniCupText';

/**
 * The line under the hole number in a minicup (#3199, the drawing «Hullsiden»):
 * who the player meets and how the match stands on the left, what waits on hole
 * 10 or the other match on the right.
 */
export function MiniCupLine({ line }: { line: MiniCupHoleLine }): JSX.Element {
  return (
    <div
      data-testid="mini-cup-line"
      className="flex min-h-[62px] items-center gap-3 border-b border-border px-5 pb-2.5 pt-[9px]"
    >
      <div className="min-w-0 flex-1">
        <p className="break-words font-serif text-xl font-medium leading-[25px] text-text">{line.title}</p>
        <p className="text-[13px] leading-[18px] tabular-nums text-muted">{line.sub}</p>
      </div>
      {line.side && (
        <p data-testid="mini-cup-line-side" className="text-right text-xs leading-4 tabular-nums text-muted">
          {line.side[0]} <span className="block">{line.side[1]}</span>
        </p>
      )}
    </div>
  );
}
