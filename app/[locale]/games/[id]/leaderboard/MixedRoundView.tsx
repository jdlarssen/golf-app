import type { JSX, ReactNode } from 'react';
import { useTranslations } from 'next-intl';
import { PullQuote } from '@/components/ui/PullQuote';
import {
  listOf,
  mixedRoundBoard,
  type MixedRoundBoard,
  type MixedRoundBoardPart,
  type MixedRoundBoardPlayer,
  type MixedRoundT,
} from '@/lib/leaderboard/mixedRoundText';
import { CHAMP } from '@/lib/og/palette';
import type { MixedRoundResult } from '@/lib/scoring/modes/mixedRound';
import { LeaderboardHeader, LeaderboardShell } from './LeaderboardChrome';
import { ResultBand } from './ResultBand';
import { WithdrawnPlayersSection } from './WithdrawnPlayersSection';

/** No place, or no points in a part. */
const NO_PLACE = '–';

type MixedRoundViewProps = {
  result: MixedRoundResult;
  gameName: string;
  courseName: string | null;
  backHref: string;
  /** The first name, or the full name when two share it. */
  nameOf: (userId: string) => string;
  /** Empty for a spectator. */
  viewerUserId: string;
};

type MixedRoundTranslations = ReturnType<typeof useTranslations<'mixedRound'>>;

/** The shared texts pick their key at runtime, so next-intl's typed `t` is widened here. */
const byKey =
  (t: MixedRoundTranslations): MixedRoundT =>
  (key, values) =>
    t(key as Parameters<MixedRoundTranslations>[0], values);

/**
 * The board while the organiser keeps the standings hidden. It takes no result,
 * so no point can end up in the page.
 */
export function MixedRoundHiddenView({ gameName, backHref }: { gameName: string; backHref: string }): JSX.Element {
  const t = useTranslations('leaderboard.common');
  const tMixed = useTranslations('mixedRound');
  return (
    <LeaderboardShell>
      <LeaderboardHeader gameName={gameName} backHref={backHref} />
      <div
        data-testid="mixed-round-reveal-hidden"
        className="mx-4 mt-12 rounded-2xl border border-dashed border-border bg-surface px-5 py-8 text-center"
      >
        <p className="font-serif text-[18px] font-medium text-text">{t('revealHiddenTitle')}</p>
        <p className="mt-2 font-sans text-xs text-muted">{tMixed('hidden')}</p>
      </div>
      <PullQuote className="px-6 pt-4 pb-4">{t('goodLuck')}</PullQuote>
    </LeaderboardShell>
  );
}

/** The places and the points while the round is on (#3209, the drawing «Stillingen»). */
export function MixedRoundLiveView({
  result,
  gameName,
  courseName,
  backHref,
  nameOf,
  viewerUserId,
  anyStrokes,
}: MixedRoundViewProps & { anyStrokes: boolean }): JSX.Element {
  const t = useTranslations('mixedRound');
  const tModes = useTranslations('modes');
  const board = mixedRoundBoard(result, { t: byKey(t), nameOf, anyStrokes, finished: false });
  return (
    <LeaderboardShell>
      <LeaderboardHeader gameName={gameName} backHref={backHref} />
      <h1 className="font-serif text-[1.625rem]/[1.2] font-medium text-text">{tModes('mixed_round')}</h1>
      <p data-testid="mixed-round-after" className="mt-1 text-sm text-muted">
        {[board.after, courseName].filter(Boolean).join(' · ')}
      </p>
      {board.players.length > 0 && (
        <ol data-testid="mixed-round-places" className="mt-3 divide-y divide-border rounded-[14px] border border-border bg-surface">
          {board.players.map((player) => (
            <li
              key={player.userId}
              data-testid={`mixed-round-place-${player.userId}`}
              className="flex min-h-[60px] items-center gap-[18px] px-3 py-2.5 text-text"
            >
              <span className="sr-only">
                {player.userId === viewerUserId ? `${player.label}. ${t('you')}` : player.label}
              </span>
              <span
                aria-hidden="true"
                className={`grid min-h-8 min-w-8 shrink-0 place-items-center rounded-full border font-serif text-lg font-medium tabular-nums ${player.rank === null ? 'border-border/50 text-muted' : 'border-border'}`}
              >
                {player.rank ?? NO_PLACE}
              </span>
              <span aria-hidden="true" className="min-w-0 flex-1 break-words text-[0.9375rem]/[1.33] font-semibold">
                {player.name}
                {player.userId === viewerUserId && (
                  <span className="text-[0.8125rem] font-normal text-muted">{` ${t('you')}`}</span>
                )}
              </span>
              <span aria-hidden="true" className="shrink-0 font-serif text-[1.625rem]/[1.23] font-medium tabular-nums">
                {player.points}
              </span>
            </li>
          ))}
        </ol>
      )}
      <BoardDetails board={board} />
    </LeaderboardShell>
  );
}

/**
 * The finished round (the drawing «Resultatet»): the winner on green, the places
 * on the dark board, and where the points came from. Only the winner is gold.
 */
export function MixedRoundResultView({
  result,
  gameName,
  courseName,
  backHref,
  nameOf,
  viewerUserId,
  holeCount,
  anyStrokes,
  inTabs = false,
  footerSlot,
}: MixedRoundViewProps & {
  holeCount: number;
  anyStrokes: boolean;
  /** Inside the side tournament's tabs, which own the page and the way back. */
  inTabs?: boolean;
  footerSlot?: ReactNode;
}): JSX.Element {
  const t = useTranslations('mixedRound');
  const tMini = useTranslations('miniCup');
  const tModes = useTranslations('modes');
  const tShare = useTranslations('leaderboard.shareCard');
  const tCommon = useTranslations('leaderboard.common');
  const tBoard = useTranslations('leaderboard.board');
  const board = mixedRoundBoard(result, { t: byKey(t), nameOf, anyStrokes, finished: true });
  const winners = board.players.filter((p) => p.rank === 1);
  const points = result.players.find((p) => p.userId === winners[0]?.userId)?.points ?? 0;
  return (
    <LeaderboardShell chromeless={inTabs} flush footerSlot={footerSlot} shareAtFoot={false}>
      <ResultBand
        testId="mixed-round-hero"
        {...{ gameName, courseName, holeCount, backHref, inTabs }}
        headline={
          winners.length === 0
            ? tCommon('noWinner')
            : tShare.rich(winners.length === 1 ? 'headlineWon' : 'headlineShared', {
                names: listOf(winners.map((p) => p.name), byKey(t)),
                result: tShare('points', { n: points }),
                gold: (chunks) => <span className="whitespace-nowrap text-accent-on-strong">{chunks}</span>,
              })
        }
      >
        <p className="mt-1 text-[0.8125rem]/[1.385] opacity-85">
          {`${tModes('mixed_round')} · ${tShare('players', { n: board.players.length })}`}
        </p>
      </ResultBand>

      {board.players.length > 0 && (
        <div data-testid="mixed-round-places" className="relative mx-2.5 -mt-2.5 rounded-[18px] bg-board-slab p-2.5 text-[#F0EDE5] dark:border dark:border-border">
          {/* The widths and the figures have a ceiling, so the points stay in the frame with large text. */}
          <table className="w-full table-fixed border-separate border-spacing-0">
            <thead>
              <tr className="text-[min(0.75rem,3.75vw)]/[1.333] font-semibold">
                <th scope="col" className="w-[min(2.875rem,15vw)] pr-1.5 text-center font-semibold">{tMini('place')}</th>
                <th scope="col" className="pl-1 text-left font-semibold">{tMini('player')}</th>
                <th scope="col" className="w-[min(3.75rem,18vw)] pl-1.5 text-center font-semibold">{tBoard('colPoints')}</th>
              </tr>
            </thead>
            <tbody>
              {board.players.map((player) => (
                <PlaceRow
                  key={player.userId}
                  player={player}
                  you={player.userId === viewerUserId ? t('you') : null}
                />
              ))}
            </tbody>
          </table>
        </div>
      )}

      <div className="px-4 pt-1">
        <BoardDetails board={board} />
      </div>
    </LeaderboardShell>
  );
}

function PlaceRow({ player, you }: { player: MixedRoundBoardPlayer; you: string | null }): JSX.Element {
  const winner = player.rank === 1;
  const cell = `flex items-center rounded-[7px] bg-surface text-text ${winner ? 'min-h-[3.125rem] border-[1.5px]' : 'min-h-[2.75rem]'}`;
  const figure = `${cell} justify-center font-serif text-[min(1.375rem,7vw)]/[1.27] font-medium tabular-nums`;
  const ring = winner ? { borderColor: CHAMP } : undefined;
  return (
    <tr data-testid={`mixed-round-place-${player.userId}`} data-winner={winner}>
      <td className="pr-1.5 pt-1.5">
        <span className={figure} style={ring}>{player.rank ?? NO_PLACE}</span>
      </td>
      <th scope="row" className="pt-1.5 text-left font-normal">
        <span className={`${cell} flex-wrap gap-x-2 px-[min(0.75rem,3.75vw)]`} style={ring}>
          <span
            className={`min-w-0 [overflow-wrap:anywhere] ${winner ? 'font-serif text-lg/[1.33] font-medium' : 'text-[0.9375rem]/[1.33] font-semibold'}`}
          >
            {player.name}
          </span>
          {you && <span className="text-[0.8125rem]/[1.385] text-primary">{you}</span>}
        </span>
      </th>
      <td className="pl-1.5 pt-1.5">
        <span className={figure} style={ring}>{player.points}</span>
      </td>
    </tr>
  );
}

/** Under the places: who withdrew, and «Slik kom poengene». */
function BoardDetails({ board }: { board: MixedRoundBoard }): JSX.Element {
  const t = useTranslations('mixedRound');
  const head = 'px-0.5 py-2.5 text-xs font-semibold text-muted';
  return (
    <>
      <WithdrawnPlayersSection
        players={board.withdrawn.map((p) => ({ user_id: p.userId, display_name: p.name, points: p.points }))}
      />
      {board.parts.length > 0 && (
        <section data-testid="mixed-round-parts">
          <h2 className="mb-1.5 mt-[18px] text-xs font-semibold text-muted">{t('howPoints')}</h2>
          {/* Large text makes the four columns wider than the card. */}
          <div className="overflow-x-auto rounded-[14px] border border-border bg-surface px-3">
            <table className="w-full border-collapse text-text">
              <thead>
                <tr>
                  <th scope="col" className={`${head} w-[3.125rem] text-left`}>{t('column.holes')}</th>
                  <th scope="col" className={`${head} text-left`}>{t('column.game')}</th>
                  {board.columns.map((column) => (
                    // As wide as its longest word: «Kristian Berg» stands on two lines.
                    <th key={column.userId} scope="col" className={`${head} min-w-10 text-center align-bottom`}>
                      {column.name}
                    </th>
                  ))}
                </tr>
              </thead>
              {board.parts.map((part) => (
                <PartRows key={part.holes} part={part} />
              ))}
            </table>
          </div>
        </section>
      )}
      {board.missing && (
        <p data-testid="mixed-round-missing" className="mt-2 text-[0.8125rem]/[1.385] text-muted">
          {board.missing}
        </p>
      )}
    </>
  );
}

function PartRows({ part }: { part: MixedRoundBoardPart }): JSX.Element {
  return (
    <tbody data-testid={`mixed-round-part-${part.holes}`} className="border-t border-border">
      <tr>
        <th scope="row" className="whitespace-nowrap py-2.5 pr-1 text-left font-serif text-[0.9375rem]/[1.33] font-medium tabular-nums">
          {part.holes}
        </th>
        <td className="py-2.5 text-[0.8125rem]/[1.385]">{part.game}</td>
        {part.cells.map((cell) => (
          <td
            key={cell.userId}
            className={`py-2.5 text-center text-[0.9375rem]/[1.33] tabular-nums ${cell.points === NO_PLACE ? 'text-muted' : 'font-semibold'}`}
          >
            {cell.points}
          </td>
        ))}
      </tr>
      {part.notes.map((note) => (
        <tr key={note}>
          <td />
          <td colSpan={5} className="pb-2.5 text-[0.8125rem]/[1.385] text-muted">{note}</td>
        </tr>
      ))}
    </tbody>
  );
}
