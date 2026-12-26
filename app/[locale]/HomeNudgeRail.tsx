'use client';

import { useCallback, useState } from 'react';
import {
  resolveVisibleNudge,
  type NudgeSlotId,
  type NudgeSlotStatuses,
} from '@/lib/home/nudgeQueue';
import { InstallBanner } from '@/components/pwa/InstallBanner';
import { PushNudge } from '@/components/pwa/PushNudge';
import { PasskeyEnrollmentPrompt } from '@/components/passkey/PasskeyEnrollmentPrompt';
import { ProductUpdateBannerClient } from '@/components/products/ProductUpdateBannerClient';
import { KavalkadeHomeNudge } from '@/components/kavalkade/KavalkadeHomeNudge';
import { AiConsentHomeNudge } from '@/components/aiConsent/AiConsentHomeNudge';
import type { KavalkadeHomeSlot } from '@/lib/kavalkade/release';

/** The slots the browser has to ask about. */
type ProbedSlot = 'install' | 'push' | 'passkey';

export type ProductUpdateNudge = {
  notificationId: string;
  title: string;
  body: string;
  link: string | null;
  ctaLabel: string | null;
};

/**
 * Klient-orkestratoren for nudge-køen på Hjem (#1797, kontrakt #1069 K6).
 * Server-avgjorte fakta (produktnytt, passkey-utrulling, Kavalkaden #2131 og
 * spørsmålet om AI-tekster #2561)
 * kommer som props fra `HomeNudges`; Install/Push/Passkey avklarer seg selv i
 * klienten og melder verdikt via `onVerdict`. `resolveVisibleNudge` peker ut
 * plassen som vises.
 *
 * Låsen: første plass som vises beholder plassen ut sidevisningen. En lavere
 * nudge blir aldri byttet ut av en høyere som kvalifiserer sent (det ville
 * vært banner-byttingen kontrakten forbyr), og en dismiss forfremmer ikke
 * nestemann før neste sidelast — å lukke ett banner skal ikke åpne et nytt.
 */
export function HomeNudgeRail({
  productUpdate,
  passkeyEligible,
  kavalkade,
  kavalkadeYear,
  aiConsentUnanswered,
}: {
  productUpdate: ProductUpdateNudge | null;
  passkeyEligible: boolean;
  /** #2131: teaser, lenke eller ingenting — hele vinduet avgjøres på serveren. */
  kavalkade: KavalkadeHomeSlot | null;
  kavalkadeYear: number;
  /** #2561: spilleren har ikke svart på spørsmålet om AI-tekster. */
  aiConsentUnanswered: boolean;
}) {
  const [probes, setProbes] = useState<Pick<NudgeSlotStatuses, ProbedSlot>>({
    install: 'pending',
    push: 'pending',
    passkey: passkeyEligible ? 'pending' : 'no',
  });
  const [latched, setLatched] = useState<NudgeSlotId | null>(null);

  const report = useCallback((slot: ProbedSlot, qualified: boolean) => {
    setProbes((prev) => {
      const next = qualified ? 'yes' : 'no';
      if (prev[slot] === next) return prev;
      return { ...prev, [slot]: next };
    });
  }, []);

  const reportInstall = useCallback(
    (q: boolean) => report('install', q),
    [report],
  );
  const reportPush = useCallback((q: boolean) => report('push', q), [report]);
  const reportPasskey = useCallback(
    (q: boolean) => report('passkey', q),
    [report],
  );

  const resolved = resolveVisibleNudge({
    ...probes,
    // Decided on the server: read from the props, which follow each visit.
    aiConsent: aiConsentUnanswered ? 'yes' : 'no',
    kavalkade: kavalkade ? 'yes' : 'no',
    productUpdate: productUpdate ? 'yes' : 'no',
  });
  // Render-adjust (React's «adjusting state during render» pattern) so the
  // latch lands in the same render that first resolves a winner — no
  // one-frame window where a later report could swap the visible slot.
  if (latched === null && resolved !== null) {
    setLatched(resolved);
  }
  const visible = latched ?? resolved;

  return (
    <>
      {aiConsentUnanswered && visible === 'aiConsent' && <AiConsentHomeNudge />}
      <InstallBanner
        visible={visible === 'install'}
        onVerdict={reportInstall}
      />
      <PushNudge visible={visible === 'push'} onVerdict={reportPush} />
      {kavalkade && visible === 'kavalkade' && (
        <KavalkadeHomeNudge slot={kavalkade} year={kavalkadeYear} />
      )}
      {productUpdate && visible === 'productUpdate' && (
        <ProductUpdateBannerClient
          key={productUpdate.notificationId}
          notificationId={productUpdate.notificationId}
          title={productUpdate.title}
          body={productUpdate.body}
          link={productUpdate.link}
          ctaLabel={productUpdate.ctaLabel}
        />
      )}
      {passkeyEligible && (
        <PasskeyEnrollmentPrompt
          visible={visible === 'passkey'}
          onVerdict={reportPasskey}
        />
      )}
    </>
  );
}
