'use client';

import { useState } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { Button } from '@/components/ui/Button';
import { GuestBadge } from '@/components/ui/GuestBadge';
import { redoHoles, totalStrokes } from '@/lib/scoringLink/cardProgress';
import type { DeliverOutcome, LinkClient } from '@/lib/scoringLink/linkClient';
import { replacedStrokes, type StoredLink } from '@/lib/scoringLink/storedLink';
import type { LinkCard, LinkPlayer } from '@/lib/scoringLink/types';
import { Note, SyncStatus } from './SyncStatus';

/**
 * The totals before the guests' cards are delivered (artboard 09). Players with
 * an account deliver in the app, so the button is for the guests only.
 */
export function DeliveryView({
  client,
  stored,
  card,
  missing,
  lost,
  onBack,
}: {
  client: LinkClient;
  stored: StoredLink;
  card: LinkCard;
  missing: number[];
  lost: boolean;
  onBack: () => void;
}) {
  const t = useTranslations('scoringLink');
  const locale = useLocale();
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<Exclude<DeliverOutcome, 'delivered'> | null>(null);

  const guests = card.players.filter((player) => player.isGuest);
  const toDeliver = guests.filter((player) => !player.delivered);
  const players = [...guests, ...card.players.filter((player) => !player.isGuest)];

  const intro = () => {
    if (toDeliver.length > 0) return t('checkBody');
    return guests.length > 0 ? t('deliveredBody') : t('ownDeliveryBody');
  };
  const whoDelivers = (player: LinkPlayer) => {
    if (player.delivered) return t('delivered');
    return player.isGuest ? t('deliveredHere') : t('deliversInApp');
  };

  async function deliver() {
    setBusy(true);
    setProblem(null);
    const outcome = await client.deliver(toDeliver.map((player) => player.id));
    setBusy(false);
    setProblem(outcome === 'delivered' ? null : outcome);
  }

  return (
    <>
      <h1 className="mt-4 mb-1 font-serif text-[1.625rem] font-medium leading-[1.9375rem] text-text">
        {missing.length === 0 ? t('allHolesTitle') : t('missingTitle', { count: missing.length })}
      </h1>
      {missing.length > 0 && (
        <p className="mb-1 text-sm text-text">
          {/* Without a card to deliver here, only which holes. */}
          {t(toDeliver.length > 0 ? 'missingBody' : 'missingHoles', {
            count: missing.length,
            holes: new Intl.ListFormat(locale === 'en' ? 'en' : 'nb', { type: 'conjunction' }).format(
              missing.map(String),
            ),
          })}{' '}
          {t('emptyHoleInMatch')}
        </p>
      )}
      <p className="mb-3 text-sm text-muted">{intro()}</p>

      <ul>
        {players.map((player) => (
          <li
            key={player.id}
            className="flex min-h-15 items-center gap-2.5 border-t border-t-(--row-divider-warm) py-2.5"
          >
            <div className="min-w-0 flex-1 [overflow-wrap:anywhere]">
              <p className="text-base font-medium text-text">
                {player.name}
                {player.isGuest && <GuestBadge size="row" className="ml-1.5 align-[1px]" />}
              </p>
              <p className="text-[0.8125rem] leading-[1.125rem] text-muted">{whoDelivers(player)}</p>
            </div>
            <span className="font-serif text-[1.375rem] font-semibold leading-7 tabular-nums text-text">
              {totalStrokes(stored, player.id)}
            </span>
          </li>
        ))}
      </ul>

      {(stored.waiting.length > 0 || stored.notSaved > 0 || redoHoles(stored).length > 0 || replacedStrokes(stored).length > 0) && (
        <div className="pt-3.5">
          <SyncStatus client={client} stored={stored} lost={lost} />
        </div>
      )}

      <div className="mt-auto pt-[18px]">
        <div role="alert">{problem && toDeliver.length > 0 && <Note body={t(problem === 'refused' ? 'deliverRefused' : 'deliverFailed')} />}</div>
        {toDeliver.length > 0 && (
          <Button
            size="large"
            pending={busy}
            pendingLabel={t('delivering')}
            className="h-auto! min-h-[52px] w-full py-2"
            onClick={() => void deliver()}
          >
            {toDeliver.length === 1
              ? t('deliverOne', { name: toDeliver[0]!.name })
              : t('deliverMany')}
          </Button>
        )}
        <button
          type="button"
          disabled={busy}
          onClick={onBack}
          className="mt-1.5 flex min-h-11 w-full items-center justify-center text-sm font-medium text-primary underline underline-offset-[3px]"
        >
          {t('backToHoles')}
        </button>
      </div>
    </>
  );
}
