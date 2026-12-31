import type { JSX, ReactNode } from 'react';
import { useTranslations } from 'next-intl';
import { LeaderboardBackLink } from '@/components/ui/LeaderboardBackLink';
import { CHAMP } from '@/lib/og/palette';
import {
  miniCupBoard,
  miniCupHero,
  miniCupPlaces,
  miniCupResultSections,
  spokenText,
  type MiniCupMatchRow,
  type MiniCupPlaces,
  type MiniCupSection,
  type MiniCupT,
} from '@/lib/leaderboard/miniCupText';
import type { MiniCupResult } from '@/lib/scoring/modes/miniCup';
import { LeaderboardHeader, LeaderboardShell } from './LeaderboardChrome';
import { ShareResultButton } from './ShareResultButton';

/** No place yet: the match that gives it was never finished. */
const NO_PLACE = '–';

type MiniCupViewProps = {
  result: MiniCupResult;
  gameName: string;
  backHref: string;
  /** The first name, or the full name when two share it. */
  nameOf: (userId: string) => string;
  /** The way to the whole knockout, from a ball in one. */
  knockoutLink?: ReactNode;
};

type MiniCupTranslations = ReturnType<typeof useTranslations<'miniCup'>>;

/** The shared texts pick their key at runtime, so next-intl's typed `t` is widened here. */
const byKey =
  (t: MiniCupTranslations): MiniCupT =>
  (key, values) =>
    t(key as Parameters<MiniCupTranslations>[0], values);

/** The matches while the round is on (#3199, the drawing «Stillingen»). */
export function MiniCupLiveView({
  result,
  gameName,
  backHref,
  nameOf,
  anyStrokes,
  knockoutLink,
}: MiniCupViewProps & { anyStrokes: boolean }): JSX.Element {
  const t = useTranslations('miniCup');
  const board = miniCupBoard(result, { t: byKey(t), nameOf, anyStrokes });
  return (
    <LeaderboardShell>
      <LeaderboardHeader gameName={gameName} backHref={backHref} />
      <h1 className="font-serif text-[1.625rem]/[1.2] font-medium text-text">{t('boardTitle')}</h1>
      {board.after && (
        <p data-testid="mini-cup-after" className="mt-1 text-sm text-muted">
          {board.after}
        </p>
      )}
      <Sections sections={board.sections} />
      {knockoutLink && <div className="mt-[18px]">{knockoutLink}</div>}
    </LeaderboardShell>
  );
}

/**
 * The finished minicup (the drawing «Resultatet»): the winner on green, the
 * places on the dark board, and the matches. Only the one who won it all is gold,
 * so a ball in round 1 of a knockout has no gold.
 */
export function MiniCupResultView({
  result,
  gameName,
  backHref,
  nameOf,
  courseName,
  holeCount,
  viewerUserId,
  sharedPlace,
  inTabs = false,
  footerSlot,
  knockoutLink,
}: MiniCupViewProps & {
  courseName: string | null;
  holeCount: number;
  viewerUserId: string;
  /** The reader's place in the knockout, when this ball in round 1 was their last. */
  sharedPlace: number | null;
  /** Inside the side tournament's tabs, which own the page and the way back. */
  inTabs?: boolean;
  footerSlot?: ReactNode;
}): JSX.Element {
  const t = useTranslations('miniCup');
  const tShare = useTranslations('leaderboard.shareCard');
  const tCommon = useTranslations('leaderboard.common');
  const text = { t: byKey(t), nameOf };
  const hero = miniCupHero(result, text);
  const heroSub = sharedPlace === null ? hero?.sub : t('hero.done', { place: sharedPlace });
  const places = miniCupPlaces(result, text.t);

  return (
    <LeaderboardShell chromeless={inTabs} flush footerSlot={footerSlot} shareAtFoot={false}>
      <div
        data-testid="mini-cup-hero"
        className={`bg-surface-strong px-5 pb-7 text-on-strong ${inTabs ? 'rounded-t-2xl pt-4' : 'pt-2'}`}
      >
        <div className="flex min-h-[52px] items-center justify-between gap-3">
          {inTabs ? <span /> : (
            <LeaderboardBackLink href={backHref} label={tCommon('backAriaLabel')} tone="onStrong" />
          )}
          <span className="inline-flex min-h-[26px] items-center rounded-full border border-on-strong/35 px-2.5 py-1 text-xs font-semibold tabular-nums">
            {result.bracket?.round === 1
              ? t('roundOneOfTwo')
              : `${tShare('finalResult')} · ${tShare('holes', { n: holeCount })}`}
          </span>
        </div>
        <p className="truncate text-xs font-semibold text-accent-on-strong">
          {[gameName, courseName].filter(Boolean).join(' · ')}
        </p>
        <h1 className="mt-1.5 break-words font-serif text-[min(2.25rem,14vw)]/[1.11] font-medium">
          {hero ? (
            <>
              {hero.lines[0]}{' '}
              <span className={`block ${hero.wonAll ? 'text-accent-on-strong' : ''}`}>{hero.lines[1]}</span>
            </>
          ) : (
            tShare('gameFinished')
          )}
        </h1>
        {heroSub && (
          <p data-testid="mini-cup-final-line" className="mt-1 text-[0.8125rem]/[1.385] opacity-85">
            {heroSub}
          </p>
        )}
        <ShareResultButton onStrong />
      </div>

      <div className="relative mx-2.5 -mt-2.5 rounded-[18px] bg-board-slab p-2.5 text-[#F0EDE5] dark:border dark:border-border">
        <table className="w-full border-separate border-spacing-0">
          <thead>
            <tr className="text-xs font-semibold">
              <th scope="col" className="w-[2.875rem] pr-1.5 text-center font-semibold">{places.place}</th>
              <th scope="col" className="pl-1 text-left font-semibold">{places.player}</th>
            </tr>
          </thead>
          <tbody>
            {places.rows.map((row) => (
              <PlaceRow
                key={row.userId}
                row={row}
                name={nameOf(row.userId)}
                you={row.userId === viewerUserId ? t('you') : null}
                openLabel={t('notDecided')}
              />
            ))}
          </tbody>
        </table>
      </div>

      <div className="px-4 pt-1">
        <Sections sections={miniCupResultSections(result, text)} />
        {knockoutLink && <div className="mt-[18px]">{knockoutLink}</div>}
      </div>
    </LeaderboardShell>
  );
}

function PlaceRow({
  row,
  name,
  you,
  openLabel,
}: {
  row: MiniCupPlaces['rows'][number];
  name: string;
  you: string | null;
  openLabel: string;
}): JSX.Element {
  const winner = row.isChampion;
  const cell = `flex items-center rounded-[7px] bg-surface text-text ${winner ? 'min-h-[3.125rem] border-[1.5px]' : 'min-h-[2.75rem]'}`;
  const ring = winner ? { borderColor: CHAMP } : undefined;
  return (
    <tr data-testid={`mini-cup-place-${row.userId}`} data-winner={winner}>
      <td className="pr-1.5 pt-1.5">
        <span className={`${cell} justify-center font-serif text-[1.375rem]/[1.27] font-medium tabular-nums`} style={ring}>
          {row.place ?? (
            <>
              <span aria-hidden="true">{NO_PLACE}</span>
              <span className="sr-only">{openLabel}</span>
            </>
          )}
        </span>
      </td>
      <th scope="row" className="pt-1.5 text-left font-normal">
        <span className={`${cell} gap-2 px-3`} style={ring}>
          <span
            className={`min-w-0 break-words ${winner ? 'font-serif text-lg/[1.33] font-medium' : 'text-[0.9375rem]/[1.33] font-semibold'}`}
          >
            {name}
          </span>
          {you && (
            <span className={`text-[0.8125rem]/[1.385] text-primary ${winner ? '' : 'font-semibold'}`}>{you}</span>
          )}
        </span>
      </th>
    </tr>
  );
}

function Sections({ sections }: { sections: MiniCupSection[] }): JSX.Element {
  return (
    <>
      {sections.map((section) => (
        <section key={section.id} data-testid={`mini-cup-section-${section.id}`}>
          <h2 aria-label={spokenText(section.title)} className="mb-1.5 mt-[18px] text-xs font-semibold tabular-nums text-muted">{section.title}</h2>
          <div className="divide-y divide-border rounded-[14px] border border-border bg-surface">
            {section.note && (
              <p className="flex min-h-14 items-center px-3 py-2 text-[0.8125rem]/[1.385] text-muted">{section.note}</p>
            )}
            {section.rows.map((row) => (
              <MatchRow key={row.id} row={row} />
            ))}
          </div>
        </section>
      ))}
    </>
  );
}

function MatchRow({ row }: { row: MiniCupMatchRow }): JSX.Element {
  const t = useTranslations('miniCup');
  const [a, b] = row.sides;
  const name = (side: typeof a) => <span className={side.won ? 'font-semibold' : undefined}>{side.name}</span>;
  return (
    <div data-testid={`mini-cup-match-${row.id}`} className="flex min-h-14 flex-col justify-center px-3 py-2">
      <span className="sr-only">{row.label}</span>
      {/* With large text the result goes below the names, so no name is cut in two. */}
      <div aria-hidden="true" className="flex flex-wrap items-center gap-x-2.5">
        <span className="min-w-0 flex-[1_1_9rem] break-words text-[0.9375rem]/[1.33] text-text">
          {name(a)} <span className="text-xs text-muted">{t('versusWord')}</span> {name(b)}
        </span>
        {row.result && (
          <span className="whitespace-nowrap font-serif text-[1.0625rem]/[1.41] font-medium tabular-nums text-primary">
            {row.result}
          </span>
        )}
      </div>
      {row.why && (
        <span aria-hidden="true" className="mt-0.5 text-[0.8125rem]/[1.385] text-muted">
          {row.why}
        </span>
      )}
    </div>
  );
}
