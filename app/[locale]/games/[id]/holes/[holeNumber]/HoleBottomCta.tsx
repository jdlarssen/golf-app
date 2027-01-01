'use client';

// Bunn-CTA-en på hull-flaten (#1716 — ren flytting ut av `HoleClient`):
// primærknappen («Neste hull» / «Lever scorekort» / broen) og den sekundære
// søsken-lenka under den.

import type { CSSProperties, JSX } from 'react';
import { useTranslations } from 'next-intl';
import { LinkButton } from '@/components/ui/Button';
import { SmartLink } from '@/components/ui/SmartLink';
import { BottomActionBar } from '@/components/hole/BottomActionBar';
import { halfForRange, type HoleRange } from '@/lib/scoring/holeSegment';
import type { SegmentSiblingLink } from './holeClientProps';

// #1441 (owner-QA finding B): subtle secondary link below the primary CTA —
// never competing with the submit flow's primary-colored button above it.
const segmentBridgeLinkStyle: CSSProperties = {
  display: 'block',
  textAlign: 'center',
  marginTop: -6,
  marginBottom: 'calc(10px + env(safe-area-inset-bottom, 0px))',
  fontFamily: 'var(--font-sans)',
  fontSize: 12.5,
  fontWeight: 600,
  color: 'var(--primary)',
  textDecoration: 'none',
  // Draws ~19px tall, hits ~45px (#2240). Up it stops at the 10px gap to the
  // primary CTA (16px margin minus this link's -6px); the rest goes below,
  // into this link's own bottom margin.
  ['--tap-extend' as string]: '-10px 0 -16px',
};

export function HoleBottomCta({
  gameId,
  holeRange,
  isStableford,
  isTexas,
  roundComplete,
  myScoreEntered,
  isLastHole,
  nextHole,
  nextHoleGameId,
  disabled,
  broBridge,
  segmentSibling,
}: {
  gameId: string;
  holeRange: HoleRange;
  isStableford: boolean;
  isTexas: boolean;
  roundComplete: boolean;
  myScoreEntered: boolean;
  isLastHole: boolean;
  /** Hull-nummeret «Neste hull · N» peker på. 1 etter hull 18, når gruppa har hull igjen fra hull 1 (#3174). */
  nextHole: number;
  /** The game `nextHole` is in: the other one when holes 1–9 of a split cup day are left (#3174). */
  nextHoleGameId: string;
  /** Spillet er ikke aktivt, eller mitt eget kort er allerede levert. */
  disabled: boolean;
  broBridge: SegmentSiblingLink | null;
  segmentSibling: SegmentSiblingLink | null;
}): JSX.Element {
  const t = useTranslations('holes');
  const tModes = useTranslations('modes');

  // Stableford = solo-modus, så det er kun «ditt» scorekort, ikke et lag-kort.
  // Texas = ett delt lag-scorekort — «lagets». Best-ball-kopien
  // («Lever scorekort») holder vi som default for å unngå unødvendig
  // copy-endring der.
  const submitLabel = isStableford
    ? t('entry.submitScorecardSolo')
    : isTexas
      ? t('entry.submitScorecardTeam')
      : t('entry.submitScorecard');

  // #1466 §2 (broModus): on a front9 host whose back9 sibling is undelivered,
  // the whole round is delivered once — on the back9 host. So every «Lever
  // scorekort» here (roundComplete on any hole + isLastHole on hole 9) becomes
  // the bridge to hole 10 instead. Without covering both branches, «Lever
  // scorekort» would still show on holes 1–8 (roundComplete surfaces the CTA
  // everywhere) and contradict the one-delivery model. The secondary bridge
  // link below is suppressed in broModus to avoid a duplicate on hole 9.
  // #3174: a group that went out on hole 10 has nothing left there, and gets the
  // delivery itself, on that game's own page.
  const deliverGameId = broBridge?.deliver ? broBridge.gameId : gameId;
  const bridge = broBridge?.deliver ? null : broBridge;
  const submitOrBridgeLabel = bridge
    ? t('entry.continueToSibling', {
        hole: bridge.holeNumber,
        format: tModes(bridge.gameMode as Parameters<typeof tModes>[0]),
      })
    : broBridge
      ? t('entry.submitScorecard')
      : submitLabel;
  const submitOrBridgeHref = bridge
    ? `/games/${bridge.gameId}/holes/${bridge.holeNumber}`
    : `/games/${deliverGameId}/submit`;

  function resolveBottomAction(): { label: string; href: string | undefined } {
    const label = roundComplete
      ? submitOrBridgeLabel
      : !myScoreEntered
        ? t('entry.enterYourScore')
        : isLastHole
          ? submitOrBridgeLabel
          : t('entry.nextHole', { next: nextHole });

    const href = roundComplete
      ? submitOrBridgeHref
      : !myScoreEntered
        ? undefined
        : isLastHole
          ? submitOrBridgeHref
          : `/games/${nextHoleGameId}/holes/${nextHole}`;

    return { label, href };
  }

  const bottom = resolveBottomAction();

  return (
    <>
      <BottomActionBar
        label={bottom.label}
        href={bottom.href}
        disabled={(!roundComplete && !myScoreEntered) || disabled}
      />

      {/* #3174: one who stops after nine holes delivers from hole 18. The place is
          kept from the start, so the number buttons above never move. */}
      {nextHole === 1 && (
        <div
          className="-mt-[calc(4px+env(safe-area-inset-bottom,0px))] px-4 pb-[calc(16px+env(safe-area-inset-bottom,0px))]"
          style={{ visibility: myScoreEntered && !disabled ? undefined : 'hidden' }}
        >
          <LinkButton href={submitOrBridgeHref} variant="secondary" size="medium" full>
            {submitLabel}
          </LinkButton>
        </div>
      )}

      {/* #1441 (owner-QA finding B): seamless bridge to the OTHER half of a
          split-day cup round. Only ever set at the segment's boundary hole
          (server-resolved — see `findSegmentSibling`). #1466 §2: suppressed in
          broModus (broBridge set) — the bridge is the primary CTA there, so a
          secondary copy would duplicate it on hole 9. The back9 «Tilbake til
          hull 9» link keeps rendering (broBridge is null on that side). */}
      {segmentSibling && !broBridge && (
        <SmartLink
          href={`/games/${segmentSibling.gameId}/holes/${segmentSibling.holeNumber}`}
          className="tap-extend"
          style={segmentBridgeLinkStyle}
        >
          {halfForRange(holeRange) === 'front9'
            ? t('entry.continueToSibling', {
                hole: segmentSibling.holeNumber,
                format: tModes(
                  segmentSibling.gameMode as Parameters<typeof tModes>[0],
                ),
              })
            : t('entry.backToSibling', {
                hole: segmentSibling.holeNumber,
                format: tModes(
                  segmentSibling.gameMode as Parameters<typeof tModes>[0],
                ),
              })}
        </SmartLink>
      )}
    </>
  );
}
