import type { JSX } from 'react';
import type { MiniCupHoleLine } from '@/lib/leaderboard/miniCupText';

/**
 * The line under the hole number in a minicup (#3199, the drawing «Hullsiden»):
 * who the player meets and how the match stands on the left, and on the right what
 * waits on hole 10, the other match, or the holes the match is played over. Long names on the right wrap there, so the
 * title keeps its words whole. Sizes in px, like the rest of the hole page: in
 * rem only this line would grow, and push the players out of view.
 */
export function MiniCupLine({ line }: { line: MiniCupHoleLine }): JSX.Element {
  return (
    <div
      data-testid="mini-cup-line"
      className="flex min-h-[62px] items-center gap-3 border-b border-border px-6 pb-2.5 pt-[9px]"
    >
      <div className="min-w-0 flex-1">
        <p className="break-words font-serif text-[20px]/[25px] font-medium text-text">{line.title}</p>
        {line.sub && <p className="whitespace-pre-line text-[13px]/[18px] tabular-nums text-muted">{line.sub}</p>}
      </div>
      {line.side && (
        <p data-testid="mini-cup-line-side" className="max-w-[45%] text-right text-[12px]/[16px] tabular-nums text-muted">
          {/* «Hull 10–18» alone stays on one line, never cut at the dash. */}
          <span className={line.side.length === 1 ? 'whitespace-nowrap' : undefined}>{line.side[0]}</span>
          {line.side.length === 2 && <> <span className="block break-words">{line.side[1]}</span></>}
        </p>
      )}
    </div>
  );
}
