// #2252: hvem skinna taster nå, og hva et trykk gjør — appens motstykke til
// webbens `holes/[holeNumber]/useScoreRail.ts` (#2251), med samme regler.
//
// Aktiv spiller lagres ikke direkte. Kroken husker bare hvor skinna sist ble
// satt (`sel`) og hvordan: `auto` betyr «første sete uten score fra og med
// dette», mens `pinned` (brukeren trykket på raden) og `awaitingPutts` (putter
// er på og mangler) holder setet fast. Aktivt sete regnes ut av setene ved
// hver render. Da flytter en score som kommer inn fra makkeren skinna videre
// av seg selv i `auto`, og en rad brukeren valgte blir stående.
//
// Skinna flytter seg ikke i samme øyeblikk som noe utenfra endrer seg: den står
// stille i ett sekund (`standing`), så et trykk som alt er på vei, treffer den
// spilleren brukeren så. Brukerens egne trykk flytter den med en gang.
//
// Hvilket sete som er neste, er den delte `nextRailSeat`. Hva «−»/«+» setter,
// er den delte `stepFrom`.
import { useEffect, useState } from 'react';
import {
  nextRailSeat,
  RAIL_HOLD_MS,
  railSeatHeld,
  type RailSeat,
} from '../../../../lib/scorecard/scoreRail';
import { stepFrom, type StrokeEntry } from '../../../../lib/scorecard/strokeEntry';

/** Ett sete på skinna: en spiller, eller et lag i lagformatene. */
export type ScoreRailSeat = {
  id: string;
  score: number | null;
  putts: number | null;
  /** Levert, eller runden er ikke aktiv (#2211). */
  locked: boolean;
};

type RailMode = 'auto' | 'pinned' | 'awaitingPutts';
type RailSelection = { seatId: string; mode: RailMode } | null;

// Putte-chipene 0–4 flytter skinna videre. «5+» åpner en stepper der hvert
// trykk også er et valg, så der blir skinna stående til «Neste: X →».
const MAX_CHIP_PUTTS = 4;

export type ScoreRailState = {
  /** Setet skinna taster nå, eller `null` når alle har score. */
  activeSeatId: string | null;
  /** Neste sete uten score etter det aktive, for «Neste: X →». */
  skipToSeatId: string | null;
  /** Score på aktivt sete, med vår egen skriving talt med før SQLite svarer. */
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
  seats,
  loaded,
  mySeatId,
  par,
  puttsTracking,
  onSetScore,
  onSetPutts,
  clearScoreFor,
}: {
  seats: readonly ScoreRailSeat[];
  /** Scorene er lest fra telefonen. Før det er en tom liste ikke et svar. */
  loaded: boolean;
  /** Mitt eget sete (eller lagets). Skinna starter der. */
  mySeatId: string | null;
  par: number;
  /** Formatet fanger putter, og bryteren er på. */
  puttsTracking: boolean;
  /**
   * Skrivingene svarer `true` når telefonen lagret, `false` ellers (#2228).
   * Et `false` ruller skinna tilbake, se {@link rollBack}.
   */
  onSetScore: (seatId: string, strokes: StrokeEntry) => Promise<boolean>;
  onSetPutts: (seatId: string, putts: number) => Promise<boolean>;
  clearScoreFor: (seatId: string) => Promise<boolean>;
}): ScoreRailState {
  const [sel, setSel] = useState<RailSelection>(null);
  // Våre egne skrivinger regnes som ført med en gang, så skinna ikke hopper
  // tilbake til et sete før SQLite har svart. En oppføring faller bort så
  // snart setet selv viser en score: fra da er setet sannheten, også når en
  // makker seinere nullstiller det.
  const [written, setWritten] = useState<Record<string, number>>({});
  const settled = Object.keys(written).filter(
    (id) => seats.find((s) => s.id === id)?.score != null,
  );
  if (settled.length > 0) {
    const rest = { ...written };
    for (const id of settled) delete rest[id];
    setWritten(rest);
  }

  const scoreOf = (seat: ScoreRailSeat): number | null =>
    seat.score ?? written[seat.id] ?? null;
  const isLocked = (seatId: string): boolean =>
    seats.find((s) => s.id === seatId)?.locked ?? true;
  const railSeats: RailSeat[] = seats.map((s) => ({ score: scoreOf(s), locked: s.locked }));
  const indexOf = (seatId: string | null | undefined): number =>
    seatId == null ? -1 : seats.findIndex((s) => s.id === seatId);
  const seatAt = (i: number | null): string | null =>
    i == null ? null : (seats[i]?.id ?? null);

  const myIndex = indexOf(mySeatId);
  const selIndex = indexOf(sel?.seatId);

  let nextActive: number | null;
  if (sel != null && sel.mode !== 'auto' && selIndex >= 0 && !railSeats[selIndex]!.locked) {
    nextActive = selIndex;
  } else {
    const start = selIndex >= 0 ? selIndex : Math.max(myIndex, 0);
    nextActive = nextRailSeat({ seats: railSeats, startIndex: start });
  }

  const nextIndex =
    nextActive == null ? null : nextRailSeat({ seats: railSeats, startIndex: nextActive + 1 });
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
      seatIds: seats.map((s) => s.id),
    });
  // Før scorene er lest, er det ingen å bli stående på.
  const standsAt = loaded ? seatAt(nextActive) : null;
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

  const activeSeat = activeIndex == null ? undefined : seats[activeIndex];
  const storedScore = activeSeat ? scoreOf(activeSeat) : null;
  // Mens skinna står stille, ser den ut som før tallet kom: «−», «+» og «Angre»
  // ville skjøvet tallknappene oppover under fingeren.
  const activeScore = held && (sel?.mode ?? 'auto') === 'auto' ? null : storedScore;

  /**
   * Telefonen fikk ikke lagret (#2228): tallet vi regnet som ført, faller
   * bort, og skinna står fast på setet, så neste trykk på tallet treffer
   * samme spiller. Svaret kommer etter at skinna kan ha gått videre, så
   * setet hentes tilbake.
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
    const after = seatAt(i < 0 || seats.length === 0 ? null : (i + 1) % seats.length);
    setSel(after == null ? null : { seatId: after, mode: 'auto' });
  }

  function pickFor(seatId: string, strokes: number) {
    if (isLocked(seatId)) return;
    rollBackIfUnsaved(seatId, onSetScore(seatId, strokes));
    setWritten((prev) => ({ ...prev, [seatId]: strokes }));
    const seat = seats.find((s) => s.id === seatId);
    if (puttsTracking && seat?.putts == null) {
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
    setSel({
      seatId: activeSeatId,
      mode: sel?.mode === 'awaitingPutts' ? 'awaitingPutts' : 'pinned',
    });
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
