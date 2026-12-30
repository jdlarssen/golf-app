import type { JSX } from 'react';
import { useTranslations } from 'next-intl';
import type { KnockoutListBall, KnockoutListRow } from '@/lib/knockout/listText';
import { spokenText } from '@/lib/leaderboard/miniCupText';

/** «Ball 2 · plass 5–8» and «kl. 09:30», and the card with the matches in the ball (#3199). */
export function BallCard({ ball }: { ball: KnockoutListBall }): JSX.Element {
  const spoken = spokenText([ball.title, ball.time].filter(Boolean).join(' · '));
  return (
    <section data-testid={`knockout-ball-${ball.key}`}>
      <h3 className="mb-1.5 mt-[18px] text-xs font-semibold tabular-nums text-muted">
        <span className="sr-only">{spoken}</span>
        <span aria-hidden="true" className="flex flex-wrap justify-between gap-x-3">
          <span>{ball.title}</span>
          <span>{ball.time}</span>
        </span>
      </h3>
      <div className="divide-y divide-border rounded-2xl border border-border bg-surface shadow-[0_1px_2px_rgba(26,46,31,0.04),0_2px_8px_rgba(26,46,31,0.04)] dark:shadow-[0_1px_2px_rgba(0,0,0,0.3)]">
        {ball.note ? (
          <p className="flex min-h-14 items-center px-3 py-2 text-[0.8125rem]/[1.385] text-muted">{ball.note}</p>
        ) : null}
        {ball.rows.map((row) => (
          <MatchRow key={row.key} row={row} />
        ))}
      </div>
    </section>
  );
}

/** «Finale: Anna mot Eva», with the result to the right and the line about the holes under it. */
function MatchRow({ row }: { row: KnockoutListRow }): JSX.Element {
  const t = useTranslations('miniCup');
  const side = ({ name, won }: NonNullable<typeof row.sides>[number]) => (
    <span className={won ? 'font-semibold' : undefined}>{name}</span>
  );
  return (
    <div data-testid={`knockout-match-${row.key}`} className="flex min-h-14 flex-col justify-center gap-0.5 px-3 py-2">
      <span className="sr-only">{row.label}</span>
      {/* With large text the result goes below the names, so no name is cut in two. */}
      <div aria-hidden="true" className="flex flex-wrap items-center gap-x-2.5">
        <span className="min-w-0 flex-[1_1_9rem] break-words text-[0.9375rem]/[1.33] text-text">
          <span className="text-muted">{row.name} </span>
          {row.sides ? (
            <>
              {side(row.sides[0])} <span className="text-xs text-muted">{t('versusWord')}</span> {side(row.sides[1])}
            </>
          ) : (
            <span className="text-muted">{row.unknown}</span>
          )}
        </span>
        {row.result ? (
          <span className="whitespace-nowrap font-serif text-[1.0625rem]/[1.41] font-medium tabular-nums text-primary">
            {row.result}
          </span>
        ) : null}
      </div>
      <span aria-hidden="true" className="text-[0.8125rem]/[1.385] text-muted">
        {row.why}
      </span>
    </div>
  );
}
