'use client';

// Innholdet i score-lista på hull-flaten (#1716 — ren flytting ut av
// `HoleClient`): ett kort per spiller/lag i Bingo Bango Bongo, én rad per
// spiller/lag i alle andre formater (#2251, skinna taster), og fot-linja
// under dem (synk-status + green-pin-chip).

import type { JSX } from 'react';
import { ScoreCard } from '@/components/hole/ScoreCard';
import { FlightRow } from '@/components/hole/FlightRow';
import { SyncStatusLine } from '@/components/hole/SyncStatusLine';
import { GreenPinChip } from '@/components/hole/GreenPinChip';
import { PIN_GATE_MAX_PINS } from '@/lib/geo/pinRules';
import type { StrokeEntry } from '@/lib/scorecard/strokeEntry';
import type { HoleCard, PendingSync } from './holeLiveQueries';
import { isCardLocked } from './holeCards';

export function HoleScoreCardList({
  cards,
  par,
  disabled,
  withdrawn,
  myUserId,
  onSetScore,
  onLongPress,
  onClear,
}: {
  cards: HoleCard[];
  par: number;
  disabled: boolean;
  withdrawn: boolean;
  myUserId: string;
  onSetScore: (playerId: string, value: StrokeEntry) => void;
  onLongPress: (playerId: string) => void;
  onClear: (playerId: string) => void;
}): JSX.Element {
  return (
    <>
      {cards.map((c) => {
        // WD-spilleren kan ikke taste sin egen ball, men flight-kameratene
        // kan fortsatt taste sine scorer (#386). Et levert kort er låst (#2211).
        const cardDisabled = isCardLocked(c, {
          pageDisabled: disabled,
          withdrawn,
          myUserId,
        });
        return (
          <ScoreCard
            key={c.userId}
            playerId={c.userId}
            name={c.name}
            initial={c.initial}
            extraStrokes={c.extraStrokes}
            score={c.score}
            par={par}
            disabled={cardDisabled}
            submitted={c.submitted}
            onSetScore={onSetScore}
            onLongPress={onLongPress}
            onClear={onClear}
          />
        );
      })}
    </>
  );
}

/**
 * #2251: the flight as compact rows above the score rail. A row is read-only
 * here — tapping it hands the rail to that player (`onSelect`); the rail does
 * the writing. The rows show only gross, no points (#2735).
 */
export function HoleFlightList({
  cards,
  par,
  disabled,
  withdrawn,
  myUserId,
  activeSeatId,
  onSelect,
}: {
  cards: HoleCard[];
  par: number;
  disabled: boolean;
  withdrawn: boolean;
  myUserId: string;
  activeSeatId: string | null;
  onSelect: (playerId: string) => void;
}): JSX.Element {
  return (
    <div data-testid="flight-list" style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
      {cards.map((c) => (
        <FlightRow
          key={c.userId}
          playerId={c.userId}
          name={c.name}
          initial={c.initial}
          extraStrokes={c.extraStrokes}
          score={c.score}
          par={par}
          active={!disabled && c.userId === activeSeatId}
          locked={isCardLocked(c, { pageDisabled: disabled, withdrawn, myUserId })}
          submitted={c.submitted}
          matchLine={c.matchLine}
          onSelect={onSelect}
        />
      ))}
    </div>
  );
}

export function HoleSyncFooter({
  syncing,
  savedAt,
  pending,
  courseId,
  currentHole,
  scoredThisSession,
  freshPinCount,
  gameInactive,
}: {
  syncing: boolean;
  savedAt: string;
  pending: PendingSync;
  courseId: string | null;
  currentHole: number;
  scoredThisSession: boolean;
  freshPinCount: number;
  gameInactive: boolean;
}): JSX.Element {
  const showPinChip =
    courseId != null &&
    scoredThisSession &&
    freshPinCount < PIN_GATE_MAX_PINS &&
    !gameInactive;
  // The server said no to all that is left: neither «sent when the network is back» nor «saved».
  const onlyRefused = pending.waiting === 0 && pending.refused > 0;
  return (
    <>
      {!onlyRefused && (syncing || savedAt.length > 0 || pending.waiting > 0) && (
        <SyncStatusLine
          syncing={syncing}
          savedAt={savedAt}
          pendingCount={pending.waiting}
        />
      )}
      {/* #1210: green-pin-chip ved SyncStatusLine-plassen. Gates: tastings-
          økten (se scoredThisSession), fresh pin-gate (server-talt) og
          aktivt spill; online-sjekken eier chippen selv. */}
      {showPinChip && (
        <div style={{ marginTop: 8 }}>
          <GreenPinChip courseId={courseId} holeNumber={currentHole} />
        </div>
      )}
    </>
  );
}
