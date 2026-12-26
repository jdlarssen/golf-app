'use client';

// Scoreskinna på hullsiden (#2251): hvem skinna taster nå, og hva et trykk
// gjør. Egen hook så `HoleClient` ikke vokser (#1716-mønsteret).
//
// Aktiv spiller lagres ikke direkte. Hooken husker bare hvor skinna sist ble
// satt (`sel`) og hvordan: `auto` betyr «første spiller uten score fra og med
// dette setet», mens `pinned` (brukeren trykket på raden) og `awaitingPutts`
// (putter er på og mangler) holder setet fast. Aktiv spiller regnes ut av
// kortene ved hver render. Da flytter en score som kommer inn via realtime
// skinna videre av seg selv i `auto`, og en rad brukeren valgte blir stående.
//
// Skinna flytter seg ikke i samme øyeblikk som noe utenfra endrer seg: den står
// stille i ett sekund (`standing`), så et trykk som alt er på vei, treffer den
// spilleren brukeren så. Brukerens egne trykk flytter den med en gang.

import { useEffect, useState } from 'react';
import {
  nextRailSeat,
  RAIL_HOLD_MS,
  railSeatHeld,
  type RailSeat,
} from '@/lib/scorecard/scoreRail';
import { stepFrom, type StrokeEntry } from '@/lib/scorecard/strokeEntry';
import { findMySeat, type MySeatLookup } from './holeCards';
import type { HoleCard } from './holeLiveQueries';

type RailMode = 'auto' | 'pinned' | 'awaitingPutts';
type RailSelection = { seatId: string; mode: RailMode } | null;

// Putte-chipene 0–4 flytter skinna videre. «5+» åpner en stepper der hvert
// trykk også er et valg, så der blir skinna stående til «Neste: X →».
const MAX_CHIP_PUTTS = 4;

export type ScoreRailState = {
  /** Kortet skinna taster nå, eller null når alle har score. */
  activeSeatId: string | null;
  /** Neste spiller uten score etter den aktive, for «Neste: X →». */
  skipToSeatId: string | null;
  /** Score på aktivt sete, med vår egen skriving talt med før Dexie svarer. */
  activeScore: number | null;
  pick: (strokes: number) => void;
  /** Et valg i «Annet»-arket for et bestemt sete. */
  pickFor: (seatId: string, strokes: number) => void;
  step: (delta: 1 | -1) => void;
  undo: () => void;
  skip: () => void;
  selectRow: (seatId: string) => void;
  pickPutts: (putts: number) => void;
};

export function useScoreRail({
  cards,
  lookup,
  par,
  isLocked,
  puttsTracking,
  onSetScore,
  onSetPutts,
  clearScoreFor,
}: {
  cards: HoleCard[];
  lookup: MySeatLookup;
  par: number;
  isLocked: (seatId: string) => boolean;
  /** Formatet fanger putter og brukeren har slått dem på. */
  puttsTracking: boolean;
  /** Skrivingene svarer `false` når nettleseren ikke fikk lagret, se {@link rollBack}. */
  onSetScore: (seatId: string, strokes: StrokeEntry) => Promise<boolean>;
  onSetPutts: (seatId: string, putts: number | null) => Promise<boolean>;
  clearScoreFor: (seatId: string) => Promise<boolean>;
}): ScoreRailState {
  const [sel, setSel] = useState<RailSelection>(null);
  // Våre egne skrivinger regnes som ført med en gang, så skinna ikke hopper
  // tilbake til et sete før Dexie har svart. En oppføring faller bort så
  // snart kortet selv viser en score: fra da er kortet sannheten, også når en
  // flightkamerat seinere nullstiller det.
  const [written, setWritten] = useState<Record<string, number>>({});
  const settled = Object.keys(written).filter(
    (id) => cards.find((c) => c.userId === id)?.score != null,
  );
  if (settled.length > 0) {
    const rest = { ...written };
    for (const id of settled) delete rest[id];
    setWritten(rest);
  }

  const scoreOf = (card: HoleCard): number | null =>
    card.score ?? written[card.userId] ?? null;
  const seats: RailSeat[] = cards.map((c) => ({
    score: scoreOf(c),
    locked: isLocked(c.userId),
  }));
  const indexOf = (seatId: string | null | undefined): number =>
    seatId == null ? -1 : cards.findIndex((c) => c.userId === seatId);
  const seatAt = (i: number | null): string | null =>
    i == null ? null : (cards[i]?.userId ?? null);

  const myIndex = indexOf(findMySeat(cards, lookup)?.userId);
  const selIndex = indexOf(sel?.seatId);

  let nextActive: number | null;
  if (sel != null && sel.mode !== 'auto' && selIndex >= 0 && !seats[selIndex].locked) {
    nextActive = selIndex;
  } else {
    const start = selIndex >= 0 ? selIndex : Math.max(myIndex, 0);
    nextActive = nextRailSeat({ seats, startIndex: start });
  }

  const nextIndex =
    nextActive == null ? null : nextRailSeat({ seats, startIndex: nextActive + 1 });
  const nextSkip = nextIndex == null || nextIndex === nextActive ? null : seatAt(nextIndex);

  // Hvert trykk setter en ny `sel`. Er `sel` den samme, var det noe utenfra som
  // flyttet skinna, og da blir den stående til sekundet er gått. «Neste» står
  // også: i appen har den en egen rad under tallknappene.
  const [standing, setStanding] = useState<{
    sel: RailSelection;
    seatId: string | null;
    skipTo: string | null;
  } | null>(null);
  const held =
    standing != null &&
    standing.sel === sel &&
    railSeatHeld({
      standing: standing.seatId,
      next: seatAt(nextActive),
      seatIds: cards.map((c) => c.userId),
    });
  // Før scorene er lest, er det ingen å bli stående på.
  const standsAt = cards.every((c) => c.loaded !== false) ? seatAt(nextActive) : null;
  if (
    !held &&
    (standing?.sel !== sel || standing.seatId !== standsAt || standing.skipTo !== nextSkip)
  ) {
    setStanding({ sel, seatId: standsAt, skipTo: nextSkip });
  }
  useEffect(() => {
    if (!held) return;
    const timer = setTimeout(() => setStanding(null), RAIL_HOLD_MS);
    return () => clearTimeout(timer);
  }, [held]);

  const activeIndex = held ? indexOf(standing.seatId) : nextActive;
  const activeSeatId = seatAt(activeIndex);
  const skipToSeatId = held ? standing.skipTo : nextSkip;

  const activeCard = activeIndex == null ? undefined : cards[activeIndex];
  const storedScore = activeCard ? scoreOf(activeCard) : null;
  // Mens skinna står stille, ser den ut som før tallet kom: «−», «+» og «Angre»
  // ville skjøvet tallknappene oppover under fingeren.
  const activeScore = held && (sel?.mode ?? 'auto') === 'auto' ? null : storedScore;

  /**
   * Nettleseren fikk ikke lagret: tallet vi regnet som ført, faller bort, og
   * skinna står fast på setet, så neste trykk på tallet treffer samme spiller.
   * Svaret kan komme etter at skinna gikk videre, så setet hentes tilbake.
   */
  function rollBack(seatId: string) {
    setWritten((prev) => {
      const rest = { ...prev };
      delete rest[seatId];
      return rest;
    });
    setSel({ seatId, mode: 'pinned' });
  }

  function rollBackIfUnsaved(seatId: string, saved: Promise<boolean>) {
    void saved.then((ok) => {
      if (!ok) rollBack(seatId);
    });
  }

  /** Skinna går videre: søk fra setet etter `seatId`. */
  function moveOnFrom(seatId: string) {
    const i = indexOf(seatId);
    const after = seatAt(i < 0 || cards.length === 0 ? null : (i + 1) % cards.length);
    setSel(after == null ? null : { seatId: after, mode: 'auto' });
  }

  function pickFor(seatId: string, strokes: number) {
    if (isLocked(seatId)) return;
    rollBackIfUnsaved(seatId, onSetScore(seatId, strokes));
    setWritten((prev) => ({ ...prev, [seatId]: strokes }));
    const card = cards.find((c) => c.userId === seatId);
    if (puttsTracking && card?.putts == null) {
      setSel({ seatId, mode: 'awaitingPutts' });
      return;
    }
    moveOnFrom(seatId);
  }

  function pick(strokes: number) {
    if (activeSeatId != null) pickFor(activeSeatId, strokes);
  }

  function step(delta: 1 | -1) {
    if (activeSeatId == null || isLocked(activeSeatId)) return;
    const strokes = stepFrom({ shown: storedScore, par, delta });
    rollBackIfUnsaved(activeSeatId, onSetScore(activeSeatId, strokes));
    setWritten((prev) => ({ ...prev, [activeSeatId]: strokes(prev[activeSeatId] ?? null) }));
    setSel({ seatId: activeSeatId, mode: sel?.mode === 'awaitingPutts' ? 'awaitingPutts' : 'pinned' });
  }

  function undo() {
    if (activeSeatId == null || isLocked(activeSeatId)) return;
    void clearScoreFor(activeSeatId);
    setWritten((prev) => {
      const rest = { ...prev };
      delete rest[activeSeatId];
      return rest;
    });
    setSel({ seatId: activeSeatId, mode: 'pinned' });
  }

  function skip() {
    if (skipToSeatId != null) setSel({ seatId: skipToSeatId, mode: 'auto' });
  }

  function selectRow(seatId: string) {
    if (isLocked(seatId)) return;
    setSel({ seatId, mode: 'pinned' });
  }

  function pickPutts(putts: number) {
    if (activeSeatId == null || isLocked(activeSeatId)) return;
    rollBackIfUnsaved(activeSeatId, onSetPutts(activeSeatId, putts));
    if (putts <= MAX_CHIP_PUTTS && storedScore != null) {
      moveOnFrom(activeSeatId);
    } else {
      setSel({ seatId: activeSeatId, mode: 'pinned' });
    }
  }

  return {
    activeSeatId,
    skipToSeatId,
    activeScore,
    pick,
    pickFor,
    step,
    undo,
    skip,
    selectRow,
    pickPutts,
  };
}
