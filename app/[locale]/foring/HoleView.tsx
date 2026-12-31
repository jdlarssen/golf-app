'use client';

import { useLocale, useTranslations } from 'next-intl';
import { Button } from '@/components/ui/Button';
import { GuestBadge } from '@/components/ui/GuestBadge';
import type { LinkClient } from '@/lib/scoringLink/linkClient';
import { goesOnToHoleOne } from '@/lib/scoringLink/cardProgress';
import { gamesOn, rowsOn, sharesBallOn } from '@/lib/scoringLink/cardRows';
import { strokeOn, type StoredLink } from '@/lib/scoringLink/storedLink';
import type { LinkCard } from '@/lib/scoringLink/types';
import { firstEntryStrokes, MAX_STROKES, MIN_STROKES, nextStrokes } from '@/lib/scorecard/strokeEntry';
import { SyncStatus } from './SyncStatus';

// 48 px whatever the text size: a bigger button would push the name out.
const ROUND_BUTTON =
  'flex size-[48px] shrink-0 items-center justify-center rounded-full border border-field-border bg-surface text-[1.375rem] leading-none text-primary transition-colors duration-100 hover:bg-primary-soft disabled:cursor-not-allowed disabled:opacity-45 disabled:hover:bg-surface';

/** One hole for the whole group: two big buttons per player (artboard 09). */
export function HoleView({
  client,
  stored,
  card,
  hole,
  complete,
  lost,
  onDeliver,
}: {
  client: LinkClient;
  stored: StoredLink;
  card: LinkCard;
  hole: number;
  complete: boolean;
  lost: boolean;
  onDeliver: () => void;
}) {
  const t = useTranslations('scoringLink');
  const rows = rowsOn(card, hole);
  const pars = [...new Set(rows.map((row) => row.par))].sort();
  const last = hole === 18;
  const toHoleOne = !complete && goesOnToHoleOne(stored, hole);

  return (
    <>
      <div className="mt-3.5 mb-3 flex items-center justify-between gap-2">
        <button
          type="button"
          aria-label={t('previousHole')}
          disabled={hole === 1}
          onClick={() => client.showHole(hole - 1)}
          className={ROUND_BUTTON}
        >
          <Chevron d="M15 18L9 12L15 6" />
        </button>
        <div className="min-w-0 text-center" aria-live="polite">
          <h1 className="font-serif text-3xl font-medium leading-9 text-text">
            {t('holeTitle', { hole })}
          </h1>
          <p className="text-sm text-muted">
            {t('holeInfo', { par: pars.join('/'), index: card.strokeIndexes[hole - 1]! })}
          </p>
        </div>
        <button
          type="button"
          aria-label={t('nextHole')}
          disabled={last}
          onClick={() => client.showHole(hole + 1)}
          className={ROUND_BUTTON}
        >
          <Chevron d="M9 6L15 12L9 18" />
        </button>
      </div>

      <BallNote card={card} hole={hole} />

      <ul>
        {rows.map((row) => {
          const { par } = row;
          const current = strokeOn(stored, row.ownerId, hole)?.strokes ?? null;
          // From an empty hole both buttons put the player's par first.
          const press = (delta: 1 | -1) =>
            client.enter(
              row.ownerId,
              hole,
              current === null ? firstEntryStrokes(par) : nextStrokes({ current, par, delta }),
            );
          return (
            <li
              key={row.ownerId}
              className="flex min-h-17 flex-wrap items-center gap-x-2 gap-y-1 border-t border-t-(--row-divider-warm) py-[9px]"
            >
              {/* With large text the buttons go below the name. */}
              <div className="min-w-24 flex-1 text-base font-medium text-text [overflow-wrap:anywhere]">
                {row.name}
                {row.isGuest && <GuestBadge size="row" className="ml-1.5 align-[1px]" />}
                {row.teamName && (
                  <span className="block text-[0.8125rem] font-normal leading-[1.125rem] text-muted">
                    {row.teamName}
                  </span>
                )}
                {row.delivered && (
                  <span className="block text-[0.8125rem] font-normal leading-[1.125rem] text-muted">
                    {t('delivered')}
                  </span>
                )}
              </div>
              <div className="ml-auto flex shrink-0 items-center gap-2">
                <button
                  type="button"
                  aria-label={t('minus', { name: row.name })}
                  disabled={row.delivered || current === MIN_STROKES}
                  onClick={() => press(-1)}
                  className={ROUND_BUTTON}
                >
                  −
                </button>
                <span
                  aria-live="polite"
                  className={`min-w-10 text-center font-serif text-[1.75rem] font-semibold leading-[2.125rem] tabular-nums ${
                    current === null ? 'text-(--score-unset-fg)' : 'text-text'
                  }`}
                >
                  <span aria-hidden="true">{current ?? '–'}</span>
                  <span className="sr-only">
                    {row.name}: {current === null ? t('noStrokes') : t('strokes', { count: current })}
                  </span>
                </span>
                <button
                  type="button"
                  aria-label={t('plus', { name: row.name })}
                  disabled={row.delivered || (current !== null && current >= MAX_STROKES)}
                  onClick={() => press(1)}
                  className={ROUND_BUTTON}
                >
                  +
                </button>
              </div>
            </li>
          );
        })}
      </ul>

      <div className="border-t border-t-(--row-divider-warm) pt-3.5">
        <SyncStatus client={client} stored={stored} lost={lost} />
      </div>

      <div className="mt-auto pt-[18px]">
        <Button
          size="large"
          className="h-auto! min-h-[52px] w-full py-2"
          onClick={toHoleOne ? () => client.showHole(1) : last || complete ? onDeliver : () => client.showHole(hole + 1)}
        >
          {toHoleOne ? `${t('nextHole')} · 1` : last || complete ? t('toDelivery') : t('nextHole')}
        </Button>
        {toHoleOne && (
          <Button size="medium" variant="secondary" className="mt-2.5 w-full" onClick={onDeliver}>
            {t('toDelivery')}
          </Button>
        )}
      </div>
    </>
  );
}

/** Says it when the team shares a ball, and on the first hole where it no longer does. */
function BallNote({ card, hole }: { card: LinkCard; hole: number }) {
  const t = useTranslations('scoringLink');
  const locale = useLocale();
  const shared = sharesBallOn(card, hole);
  if (!shared && !(hole > 1 && sharesBallOn(card, hole - 1))) return null;
  const games = new Intl.ListFormat(locale === 'en' ? 'en' : 'nb', { type: 'conjunction' }).format(
    gamesOn(card, hole).map((game) => t(`games.${game}`)),
  );
  return (
    <p data-testid="foring-ball-note" className="mb-3 rounded-xl border border-border bg-surface px-3 py-[11px] text-sm text-text">
      {games && <span className="font-semibold">{`${games.charAt(0).toUpperCase()}${games.slice(1)}.`}</span>}{' '}
      {shared ? t('teamBall') : t('ownBall')}
    </p>
  );
}

function Chevron({ d }: { d: string }) {
  return (
    <svg
      width="20"
      height="20"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d={d} />
    </svg>
  );
}
