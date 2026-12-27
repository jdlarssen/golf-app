import { Fragment, type CSSProperties } from 'react';
import Link from 'next/link';
import { useLocale, useTranslations } from 'next-intl';
import type { AppLocale } from '@/i18n/routing';
import { formatNumber } from '@/lib/i18n/format';
import {
  FIT_ROUNDS,
  formatRoundCell,
  formatSeasonValue,
  roundCellValue,
  splitStandings,
  type FormatDecimal,
} from '@/lib/league/standingsFormat';
import type { LeagueStandingRow, LeagueStandingCell } from '@/lib/league/types';
import type { LeagueRoundView, LeagueParticipant } from '@/lib/league/getLigaSnapshot';
import { UnconfirmedBadge } from '@/components/ui/UnconfirmedBadge';
import { playerName } from '@/lib/names/playerName';

/** The locale's decimal for the shared formatters (`lib/league/standingsFormat`). */
export function localeDecimal(locale: AppLocale): FormatDecimal {
  return (value, decimals) =>
    formatNumber(value, locale, { minimumFractionDigits: decimals, maximumFractionDigits: decimals });
}

/**
 * #3042: from four opened rounds (`FIT_ROUNDS`), only the rounds scroll. The place, the name and the sum are locked:
 * 28 + 110 + 60 = 198 px at the narrowest, and each round is 34 px. When the
 * table is wider than that, the name takes the rest.
 */
const LOCKED_LEFT = { rank: 0, name: 28, value: 138 } as const;
const LOCKED_WIDTH = 198;
const ROUND_WIDTH = 34;
const LOCKED_CLASS = 'sticky z-10';
/** The first place. One even colour: the locked cells stand still while the row moves behind them. */
const FIRST_PLACE = 'rgba(201,169,97,0.08)';

/**
 * The rounds pass behind a locked cell, so its background is opaque. It stops at
 * the padding box: with collapsed borders it would otherwise cover the row line.
 */
function lockedCell(column: keyof typeof LOCKED_LEFT, isFirst = false): CSSProperties {
  const surface = 'var(--surface) padding-box';
  return {
    left: LOCKED_LEFT[column],
    background: isFirst
      ? `linear-gradient(${FIRST_PLACE}, ${FIRST_PLACE}) padding-box, ${surface}`
      : surface,
  };
}

function RoundCell({
  cell,
  model,
  pointsBased,
  t,
  locale,
  card,
}: {
  cell: LeagueStandingCell | undefined;
  model: string;
  pointsBased: boolean;
  t: ReturnType<typeof useTranslations<'liga.standings'>>;
  locale: AppLocale;
  /** #2815: where the cell's card is and how to name the link; null = no link. */
  card: { href: string; label: string } | null;
}) {
  const raw = roundCellValue(cell, model);
  if (!cell || raw === null) {
    return (
      <td
        className="px-0 py-2 text-center font-serif tabular-nums text-xs text-score-unset-fg"
      >
        —
      </td>
    );
  }

  // Stableford-runde-verdier (og plasserings-poeng) er rene poeng, ikke mot-par.
  const label = formatRoundCell(raw, model, pointsBased, localeDecimal(locale));
  const isPenalty = cell.penalised;
  const isFlagged = cell.deliveredOutsideWindow;

  const content = (
    <>
      <span>{label}</span>
      {isFlagged && (
        <span
          role="img"
          className="ml-0.5 inline-block h-1 w-1 rounded-full align-middle"
          style={{ background: 'var(--accent)' }}
          aria-label={t('flaggedAriaLabel')}
        />
      )}
    </>
  );
  // #2815: a played cell opens the card behind it. The whole cell is the
  // target, at least 44 px high. A penalty has no card, so `card` is null.
  // No prefetch: a table holds a link per player and round.
  const linked = card !== null && !isPenalty;

  return (
    <td
      className={[
        linked ? 'p-0' : 'px-0 py-2',
        'text-center font-serif tabular-nums text-xs',
        isPenalty ? 'text-muted' : 'text-text',
      ].join(' ')}
      title={
        isFlagged
          ? t('flaggedTitle')
          : isPenalty
            ? t('penalisedTitle')
            : undefined
      }
    >
      {linked ? (
        <Link
          href={card.href}
          prefetch={false}
          aria-label={card.label}
          data-testid="liga-standings-card-link"
          className="flex min-h-[44px] items-center justify-center rounded-md transition-colors hover:bg-primary-soft/50"
        >
          {content}
        </Link>
      ) : (
        content
      )}
    </td>
  );
}

export function LeagueStandingsTable({
  rows,
  rounds,
  participants,
  standingsModel,
  bestNCount,
  pointsBased = false,
  openRoundId = null,
  leagueId = null,
}: {
  rows: LeagueStandingRow[];
  /** Rounds that have opened, in sequence (`tableRounds`); upcoming rounds get no column. */
  rounds: LeagueRoundView[];
  participants: LeagueParticipant[];
  standingsModel: string;
  bestNCount?: number | null;
  /** #452 Fase 4: stableford-formater viser rå poeng (høyest best) i cellene. */
  pointsBased?: boolean;
  /** #1378: the round whose window is open now; its header carries the dot. */
  openRoundId?: string | null;
  /**
   * #2815: the league page passes its id, and a played cell links to the card
   * behind it. The public embed passes nothing: nobody is signed in there, so
   * the card would be a 404.
   */
  leagueId?: string | null;
}) {
  const t = useTranslations('liga.standings');
  const locale = useLocale();

  if (rows.length === 0) {
    return (
      <p data-testid="liga-standings-empty" className="text-sm text-muted text-center py-4">
        {t('emptyState')}
      </p>
    );
  }

  const participantMap = new Map(participants.map((p) => [p.userId, p]));

  const { ranked, notRanked, notRankedYet } = splitStandings(rows);
  const groups = [
    { key: 'notRanked', label: t('groupNotRanked'), rows: notRanked },
    { key: 'notRankedYet', label: t('groupNotRankedYet'), rows: notRankedYet },
  ].filter((g) => g.rows.length > 0);
  const columnCount = 3 + rounds.length;
  const locked = rounds.length > FIT_ROUNDS;
  const cellStyle = (column: keyof typeof LOCKED_LEFT, isFirst = false): CSSProperties | undefined => {
    const color = isFirst ? { color: 'var(--accent-text)' } : undefined;
    return locked ? { ...lockedCell(column, isFirst), ...color } : color;
  };

  const valueHeader =
    standingsModel === 'points'
      ? t('colPoints')
      : standingsModel === 'average'
        ? t('colAverage')
        : standingsModel === 'best_n'
          ? bestNCount
            ? t('colBestN', { n: bestNCount })
            : t('colBestNFallback')
          : t('colTotal');

  const headClass =
    'font-sans text-xs font-semibold text-muted';

  const renderRow = (row: LeagueStandingRow, { isLast }: { isLast: boolean }) => {
    const participant = participantMap.get(row.userId);
    // Én kilde for hele tabellen (#1527): samme nøkkel enten raden
    // mangler deltaker eller deltakeren mangler navn.
    const name = participant
      ? (playerName(participant) ?? t('unknownPlayer'))
      : t('unknownPlayer');
    const isFirst = row.rank === 1;
    const isUnranked = !row.ranked;
    // The last row of a block has no line under it: the last ranked row sits right
    // above a group heading (which has none), and the last row of the table ends the
    // card.

    return (
      <tr
        key={row.userId}
        data-testid="liga-standings-row"
        className={[
          'transition-colors',
          isLast ? '' : 'border-b border-border',
          isFirst ? 'rounded-lg' : '',
        ].join(' ')}
        style={
          isFirst
            ? {
                background: locked
                  ? FIRST_PLACE
                  : 'linear-gradient(90deg, rgba(201,169,97,0.08), rgba(201,169,97,0.03))',
              }
            : undefined
        }
      >
        {/* Rank: empty for rows that are not ranked */}
        <td
          className={`${locked ? LOCKED_CLASS : 'w-7'} py-2.5 pr-1 font-serif tabular-nums text-sm`}
          style={cellStyle('rank', isFirst)}
        >
          {isUnranked ? '' : (row.rank ?? '')}
        </td>

        {/* Name */}
        <td
          className={`${locked ? `${LOCKED_CLASS} ` : ''}py-2.5 pr-2 font-sans text-sm font-medium`}
          style={cellStyle('name', isFirst)}
        >
          <div className={locked ? 'flex flex-wrap items-center gap-x-1.5 gap-y-1' : 'flex items-center gap-1.5'}>
            <span className={locked ? 'min-w-0 [overflow-wrap:anywhere]' : undefined}>{name}</span>
            {participant?.acceptedAt == null && (
              <UnconfirmedBadge />
            )}
          </div>
        </td>

        {/* Season value */}
        <td
          className={[
            locked ? LOCKED_CLASS : 'w-[52px]',
            'py-2.5 pr-1.5 text-right font-serif tabular-nums text-sm font-semibold',
            isUnranked ? 'text-muted' : '',
          ].join(' ')}
          style={cellStyle('value', isFirst)}
        >
          {formatSeasonValue(row.value, standingsModel, pointsBased, localeDecimal(locale))}
        </td>

        {/* Per-round cells */}
        {rounds.map((r) => {
          const cell = row.perRound.find((c) => c.roundId === r.id);
          const card =
            leagueId && cell?.gameId
              ? {
                  href: `/liga/${leagueId}/kort/${cell.gameId}/${row.userId}`,
                  label: t('openCardAriaLabel', { name, round: r.label }),
                }
              : null;
          return (
            <RoundCell
              key={r.id}
              cell={cell}
              model={standingsModel}
              pointsBased={pointsBased}
              t={t}
              locale={locale}
              card={card}
            />
          );
        })}
      </tr>
    );
  };

  return (
    // The scroll padding keeps a focused card link clear of the locked columns.
    <div className="w-full overflow-x-auto -mx-1" style={locked ? { scrollPaddingLeft: LOCKED_WIDTH } : undefined}>
      <table
        data-testid="liga-standings"
        className={`w-full ${locked ? 'table-fixed ' : ''}border-collapse text-sm`}
        // Room for the name next to the other columns, so many rounds scroll sideways
        // instead of squeezing the name.
        style={{ minWidth: (locked ? LOCKED_WIDTH : 190) + ROUND_WIDTH * rounds.length }}
      >
        <thead>
          <tr className="border-b border-border">
            <th className={`${locked ? `${LOCKED_CLASS} ` : ''}w-7 py-2 pr-1 text-left ${headClass}`} style={cellStyle('rank')}>
              {t('colRank')}
            </th>
            <th className={`${locked ? `${LOCKED_CLASS} ` : ''}py-2 pr-2 text-left ${headClass}`} style={cellStyle('name')}>
              {t('colPlayer')}
            </th>
            <th
              className={`${locked ? `${LOCKED_CLASS} w-[60px]` : 'w-[52px]'} whitespace-nowrap py-2 pr-1.5 text-right ${headClass}`}
              style={cellStyle('value')}
            >
              {valueHeader}
            </th>
            {rounds.map((r) => {
              const open = r.id === openRoundId;
              return (
                <th key={r.id} className={`w-[34px] p-0 text-center ${headClass}`}>
                  <div
                    data-testid={open ? 'liga-standings-open-col' : undefined}
                    className="flex items-center justify-center gap-1 py-2"
                  >
                    {open && (
                      <span
                        aria-hidden="true"
                        className="h-1.5 w-1.5 shrink-0 rounded-full bg-live-dot"
                      />
                    )}
                    <span>R{r.sequence}</span>
                  </div>
                </th>
              );
            })}
          </tr>
        </thead>
        <tbody>
          {ranked.map((row, i) => renderRow(row, { isLast: i === ranked.length - 1 }))}
          {groups.map((g) => (
            <Fragment key={g.key}>
              <tr data-testid={`liga-standings-group-${g.key}`}>
                <th colSpan={columnCount} scope="colgroup" className={`pb-2 pt-4 text-left ${headClass}`}>
                  {/* The heading cell is as wide as the table, so the text is what stands still. */}
                  {locked ? <span className="sticky left-0 inline-block">{g.label}</span> : g.label}
                </th>
              </tr>
              {g.rows.map((row, i) => renderRow(row, { isLast: i === g.rows.length - 1 }))}
            </Fragment>
          ))}
        </tbody>
      </table>
    </div>
  );
}
