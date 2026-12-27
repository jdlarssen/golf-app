// #2254: datoene på startboden — datolinja øverst på Hjem og stubben på
// billetten for neste start.
//
// **Enhetens lokaltid.** Webben regner slike datoer i Oslo-tid
// (`lib/format/teeOff.ts`, `lib/format/teeOffProximity.ts`) fordi serveren går
// på UTC. Appen regner dag-nærhet («i dag», «i morgen») og historikk i
// telefonens egen tid, som `formatTeeOff` i `display.ts`, og det er riktig for
// en spiller som står i Norge. Klokka og stubb-datoen til en runde kan leses i
// rundens egen sone (#3099, `games.timezone`): `formatStubClock` og
// `formatStubDate` tar sona som valgfritt siste argument, og uten den er alt
// som før. `Intl.DateTimeFormat` med `timeZone` fungerer i Hermes (#3099, PR
// #3103); bare `timeZoneName` feiler (app-spike.md, «Ikke bruk webbens
// Oslo-parser i appen»).
import { formatShortDateNb } from '../../../../lib/format/date';
import type { TeeOffProximity } from '../../../../lib/format/teeOffProximity';
import { teeOffZoneSuffix } from '../../../../lib/format/zoneTime';
import { formatClock, usableZone, wallParts } from './display';

/** `Date#getDay()`-rekkefølge: søndag først. */
const WEEKDAYS = ['søndag', 'mandag', 'tirsdag', 'onsdag', 'torsdag', 'fredag', 'lørdag'] as const;
const WEEKDAYS_SHORT = ['søn', 'man', 'tir', 'ons', 'tor', 'fre', 'lør'] as const;
const MONTHS = [
  'januar',
  'februar',
  'mars',
  'april',
  'mai',
  'juni',
  'juli',
  'august',
  'september',
  'oktober',
  'november',
  'desember',
] as const;

/** Samme grense som webbens `teeOffProximity`: seks dager fram, så vanlig dato. */
const MAX_SOON_DAYS = 6;

function capitalize(word: string): string {
  return word.charAt(0).toUpperCase() + word.slice(1);
}

function parse(iso: string | null): Date | null {
  if (!iso) return null;
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? null : date;
}

/**
 * En lokal `Date` på rundens kalenderdag (#3099): dag, måned og år fra rundens
 * klokke (`zone`), eller enhetens uten sone. Dato-hjelperne her leser enhetens
 * gettere, så de får denne i stedet for selve tidspunktet. Kl. 12 holder dagen
 * unna sommertid-hopp. Bare til å skrive ut dagen, ikke til å regne nærhet.
 */
export function roundDayDate(date: Date, zone?: string | null): Date {
  const p = wallParts(date, zone);
  return new Date(p.year, p.month, p.day, 12);
}

/** Datolinja øverst på Hjem: «Tirsdag 29. september». */
export function formatWeekdayDayMonth(date: Date): string {
  return `${capitalize(WEEKDAYS[date.getDay()])} ${date.getDate()}. ${MONTHS[date.getMonth()]}`;
}

/**
 * Kalenderdagen som et heltall, uten tidssone. `Date.UTC` er her bare en
 * kalender→løpenummer-tabell (samme grep som webbens regel), så sommertid og
 * sone-forskyvning aldri kommer inn i differansen.
 */
function dayNumber(date: Date): number {
  return Math.floor(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()) / 86_400_000);
}

/**
 * Hvor nær tee-off er, i kalenderdager i enhetens lokaltid. Speiler bøttene og
 * grensen i webbens `teeOffProximity`: i dag, i morgen, 2–6 dager, ellers
 * `null` (også for en dag som er passert og for manglende eller ugyldig tid).
 * Et kvarter over midnatt er «i morgen», ikke «i dag».
 */
export function teeOffProximityLocal(iso: string | null, now: Date): TeeOffProximity {
  const teeOff = parse(iso);
  if (!teeOff) return null;
  const diff = dayNumber(teeOff) - dayNumber(now);
  if (diff < 0) return null;
  if (diff === 0) return { kind: 'today' };
  if (diff === 1) return { kind: 'tomorrow' };
  if (diff <= MAX_SOON_DAYS) return { kind: 'days', days: diff };
  return null;
}

/**
 * Datoen i billettens stubb: «Lør 3. okt». Den korte datoen er den delte
 * `formatShortDateNb`, så månedsforkortelsene har ett hjem. Med `zone` (#3099)
 * er dagen den på rundens egen klokke; uten er den enhetens. Ingen « lokal
 * tid» her: det står på klokka, ikke på datoen.
 */
export function formatStubDate(iso: string | null, zone?: string | null): string | null {
  const date = parse(iso);
  if (!date) return null;
  const p = wallParts(date, zone);
  return `${capitalize(WEEKDAYS_SHORT[p.weekday])} ${formatShortDateNb(roundDayDate(date, zone))}`;
}

/** Dagen inne i en setning: «søndag 10.10» (#3199). På rundens egen klokke, som {@link formatStubDate}. */
export function formatWeekdayNumeric(iso: string | null, zone?: string | null): string | null {
  const date = parse(iso);
  if (!date) return null;
  const p = wallParts(date, zone);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${WEEKDAYS[p.weekday]} ${pad(p.day)}.${pad(p.month + 1)}`;
}

/**
 * Kalenderdatoen i enhetens lokaltid (#2265): ukesrekka i Rundedagboka leser
 * uker og år med den i stedet for webbens `osloParts` (se toppen av fila).
 */
export function localDateParts(date: Date): { year: number; month: number; day: number } {
  return { year: date.getFullYear(), month: date.getMonth(), day: date.getDate() };
}

/** Kalenderdagen i enhetens lokaltid som nøkkel (#2752): `2026-11-01`. */
export function localDayKey(date: Date): string {
  const { year, month, day } = localDateParts(date);
  return `${year}-${String(month + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

/** Datokolonnen i Rundedagboka (#2265): «20» over «Lør». */
export function formatDiaryDay(date: Date): { day: string; weekday: string } {
  return {
    day: String(date.getDate()),
    weekday: capitalize(WEEKDAYS_SHORT[date.getDay()]),
  };
}

/**
 * Overskriften over en måned i Rundedagboka (#2265): «September», eller
 * «September 2025» når året ikke er det i undertittelen. Stor forbokstav, ikke
 * versaler (eieren droppet dem 2026-10-31, #2728).
 */
export function diaryMonthLabel(year: number, month: number, currentYear: number | null): string {
  const name = capitalize(MONTHS[month]);
  return year === currentYear ? name : `${name} ${year}`;
}

/**
 * Datoen på et delt kavalkade-kort (#2265): «14. juni», med hele månedsnavnet,
 * som webbens PNG-rute skriver den.
 */
export function formatDayMonthLong(iso: string | null): string | null {
  const date = parse(iso);
  return date ? `${date.getDate()}. ${MONTHS[date.getMonth()]}` : null;
}

/**
 * Klokkeslettet i stubben: «kl. 09:30», samme form som `formatTeeOff`. Med
 * `zone` (#3099) er det rundens klokke, og utenfor Oslo står « lokal tid»
 * etter: «kl. 10:00 lokal tid». Uten sone er det enhetens klokke som før.
 */
export function formatStubClock(iso: string | null, zone?: string | null): string | null {
  const clock = formatClock(iso, zone);
  if (clock === null) return null;
  const suffix = usableZone(zone) ? teeOffZoneSuffix(zone, 'no') : '';
  return `kl. ${clock}${suffix}`;
}
