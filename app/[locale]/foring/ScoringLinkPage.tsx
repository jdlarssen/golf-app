'use client';

import { useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { AppVersionFooter } from '@/components/ui/AppVersionFooter';
import { BrandMark } from '@/components/ui/BrandMark';
import { Button } from '@/components/ui/Button';
import { createLinkClient, type LinkClient } from '@/lib/scoringLink/linkClient';
import { linkKeyFromHash } from '@/lib/scoringLink/linkKey';
import { roundGroupNumber } from '@/lib/cup/roundPlan';
import { missingHoles, nextOpenHole } from '@/lib/scoringLink/cardProgress';
import { keepOfflineCopy } from '@/lib/scoringLink/offlineCopy';
import type { NamedStroke, StoredLink } from '@/lib/scoringLink/storedLink';
import { startsAt } from '@/lib/scoringLink/startsAt';
import type { LinkCard } from '@/lib/scoringLink/types';
import { DeliveryView } from './DeliveryView';
import { HoleView } from './HoleView';
import { StrokeList } from './SyncStatus';

function subscribeHash(onChange: () => void) {
  window.addEventListener('hashchange', onChange);
  return () => window.removeEventListener('hashchange', onChange);
}

/** The key in the address. Undefined until the browser has read it. */
function useLinkKey(): string | null | undefined {
  return useSyncExternalStore(
    subscribeHash,
    () => linkKeyFromHash(window.location.hash),
    () => undefined,
  );
}

export function ScoringLinkPage() {
  const t = useTranslations('scoringLink');
  const key = useLinkKey();

  useEffect(() => keepOfflineCopy(), []);

  if (key === undefined) return <Loading />;
  if (key === null) {
    return <Message title={t('linkOffTitle')} lines={[t('linkOffBody'), t('linkOffAsk')]} />;
  }
  // Another link in the same tab starts over with its own card.
  return <LinkedCard key={key} linkKey={key} />;
}

function LinkedCard({ linkKey }: { linkKey: string }) {
  const t = useTranslations('scoringLink');
  const locale = useLocale();
  const client = useMemo(() => createLinkClient(linkKey), [linkKey]);
  const { stored, contact, open } = useSyncExternalStore(
    client.subscribe,
    client.getSnapshot,
    client.getSnapshot,
  );

  useEffect(() => client.start(), [client]);

  if (!stored) {
    if (contact !== 'lost') return <Loading />;
    return (
      <Message title={t('noContactTitle')} lines={[t('noContactBody')]}>
        <Button size="large" className="mt-6 w-full" onClick={() => void client.sync()}>
          {t('retry')}
        </Button>
      </Message>
    );
  }

  const { link, waiting } = stored;
  const unsent: NamedStroke[] = [
    ...(stored.refused ?? []),
    ...waiting.map((entry) => ({
      ...entry,
      name: stored.entered?.find((other) => other.playerId === entry.playerId && other.hole === entry.hole)?.name ?? '',
    })),
  ];
  const giveAway = unsent.length > 0 && (
    <div className="mt-2.5 text-base leading-6 text-text">
      <p>{t('unsent', { count: unsent.length })}</p>
      <StrokeList strokes={unsent} />
    </div>
  );

  if (link.state === 'link_off') {
    return (
      <Message title={t('linkOffTitle')} lines={[t('linkOffBody'), t('linkOffAsk')]}>
        {giveAway}
      </Message>
    );
  }
  if (link.state === 'finished') {
    return (
      <Message title={t('finishedTitle')} lines={[t('finishedBody')]}>
        {giveAway}
      </Message>
    );
  }
  if (!open) {
    const start = startsAt(link.card.teeOffAt, link.card.timezone, locale);
    return (
      <Message
        title={t('notStartedTitle')}
        lines={[
          ...(start ? [t('notStartedWhen', { cup: link.card.cupName, ...start })] : []),
          t('notStartedReady'),
          ...(waiting.length > 0 ? [t('unsentUntilStart', { count: waiting.length })] : []),
        ]}
      />
    );
  }
  return <OpenCard client={client} stored={stored} card={link.card} contact={contact} />;
}

function OpenCard({
  client,
  stored,
  card,
  contact,
}: {
  client: LinkClient;
  stored: StoredLink;
  card: LinkCard;
  contact: 'unknown' | 'ok' | 'lost';
}) {
  const t = useTranslations('scoringLink');
  // The server sends the stored name, which is Norwegian.
  const groupNumber = roundGroupNumber(card.group);
  const group = groupNumber === null ? card.group : t('group', { n: groupNumber });
  const missing = missingHoles(stored);
  const [delivering, setDelivering] = useState(missing.length === 0);
  // Fixed when the card opens: worked out again at every number, it would move
  // on to the next hole in the middle of the taps that fill this one.
  const [firstHole] = useState(() => nextOpenHole(stored));
  const hole = stored.hole ?? firstHole;
  const lost = contact === 'lost';

  return (
    <Frame
      heading={
        <p className="min-w-0 text-right text-[0.8125rem] leading-[1.125rem] text-muted">
          {[card.cupName, group].filter(Boolean).join(' · ')}
        </p>
      }
    >
      {delivering ? (
        <DeliveryView
          client={client}
          stored={stored}
          card={card}
          missing={missing}
          lost={lost}
          onBack={() => {
            client.showHole(nextOpenHole(stored));
            setDelivering(false);
          }}
        />
      ) : (
        <HoleView
          client={client}
          stored={stored}
          card={card}
          hole={hole}
          complete={missing.length === 0}
          lost={lost}
          onDeliver={() => setDelivering(true)}
        />
      )}
    </Frame>
  );
}

/** The page's own column. The footer has the privacy link, below the fold. */
function Frame({ heading, children }: { heading?: React.ReactNode; children?: React.ReactNode }) {
  return (
    <>
      <main className="mx-auto flex min-h-dvh w-full max-w-md flex-col px-5 pt-[calc(0.875rem+env(safe-area-inset-top))] pb-[calc(1.5rem+env(safe-area-inset-bottom))]">
        <div className="flex min-h-8 shrink-0 items-center justify-between gap-3">
          <BrandMark size="link" tone="forest" />
          {heading}
        </div>
        {children}
      </main>
      <div className="px-5 pb-10">
        <AppVersionFooter />
      </div>
    </>
  );
}

function Loading() {
  const t = useTranslations('scoringLink');
  return (
    <Frame>
      <p role="status" className="sr-only">
        {t('loading')}
      </p>
    </Frame>
  );
}

function Message({
  title,
  lines,
  children,
}: {
  title: string;
  lines: string[];
  children?: React.ReactNode;
}) {
  return (
    <Frame>
      <div className="my-auto py-[30px]">
        <h1 className="font-serif text-[1.625rem] font-medium leading-[1.9375rem] text-text">{title}</h1>
        {lines.map((line) => (
          <p key={line} className="mt-2.5 text-base leading-6 text-muted">
            {line}
          </p>
        ))}
        {children}
      </div>
    </Frame>
  );
}
