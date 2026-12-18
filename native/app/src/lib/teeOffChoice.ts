// native/app/src/lib/teeOffChoice.ts
// #3097 PR 4: reglene bak tee-off på «Hvor og når?» (eierens valg 17.12).
//
// «Nå» eller «Senere». Under «Senere»: dato («I dag» eller «Annen dag») og tid
// (et hjul med timer og minutter). Alt her er rene funksjoner på telefonens
// klokke, så komponenten bare tegner. Hermes mangler ICU-tidssonene, så ingen
// `Intl`; `teeOffInstant` gjør valget til et øyeblikk, som før.
//
// Reglene er nettets der de finnes: standardvalget er nettets lørdag 09:00
// (`daysToDefaultTeeOff`), og en passert tid er nettets `isTeeOffInPast` med de
// samme 5 minuttene slingringsmonn.
import { DEFAULT_TEE_OFF_HOUR, daysToDefaultTeeOff } from '../../../../lib/games/defaultTeeOffDay';
import { isTeeOffInPast } from '../../../../lib/games/gamePayload';
import { todayTeeOffMinutes } from '../../../../lib/games/todayTeeOffTime';
import { combineDateAndTime } from './teeOffPicker';
import { teeOffInstant } from './wizardPayload';

/** Første lørdag 09:00 fra `now`, på telefonens klokke (nettets `defaultTeeOffAt`). */
export function defaultTeeOffDate(now: Date = new Date()): Date {
  const days = daysToDefaultTeeOff(now.getDay(), now.getHours());
  return new Date(now.getFullYear(), now.getMonth(), now.getDate() + days, DEFAULT_TEE_OFF_HOUR, 0, 0, 0);
}

export function isSameLocalDay(a: Date, b: Date): boolean {
  return a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();
}

/** Har tiden passert? Nettets regel, med slingringsmonnet. */
export function teeOffPassed(date: Date, nowMs: number = Date.now()): boolean {
  return isTeeOffInPast(teeOffInstant(date), nowMs);
}

/**
 * «I dag»: dagens dato med klokkeslettet som står. Har det passert i dag, flyttes
 * det til neste hele kvarter etter nå (`todayTeeOffMinutes`, nettets regel).
 */
export function onToday(current: Date, now: Date = new Date()): Date {
  const minutes = todayTeeOffMinutes(
    current.getHours() * 60 + current.getMinutes(),
    now.getHours() * 60 + now.getMinutes(),
  );
  const time = minutes === null ? current : new Date(0, 0, 1, Math.floor(minutes / 60), minutes % 60);
  return combineDateAndTime(now, time);
}

/** En dato fra kalenderen, med klokkeslettet som står. */
export function onDay(current: Date, day: Date): Date {
  return combineDateAndTime(day, current);
}

/**
 * Et klokkeslett fra hjulet, på datoen som står. En tid som har passert, tas
 * imot som på nettet: feillinja og sperra på «Neste» (`teeOffPassed`) sier fra,
 * så hjulet og raden aldri viser hver sin tid.
 */
export function atTime(current: Date, time: Date): Date {
  return combineDateAndTime(current, time);
}

/** Klokka nå, eller testens. Lest ved hver tegning, så steget er riktig etter midnatt. */
export function currentTime(nowMs?: number): Date {
  return new Date(nowMs ?? Date.now());
}

const pad = (n: number) => String(n).padStart(2, '0');

/** Telefonens kalenderdag, «YYYY-MM-DD» (dagen «Sist brukt» leser sesongen fra). */
export function localDay(date: Date): string {
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}
