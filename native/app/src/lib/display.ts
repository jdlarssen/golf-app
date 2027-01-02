// Native N3 (#1825): de små visnings-hjelperne skjermene deler.
//
// Ingen i18n i appen ennå (N8 eier paritet med webbens no/en) — spike-copyen er
// norsk og bor rett i skjermene. Dette er bare formatering.
import { playerFirstName, playerName, playerShortName } from '../../../../lib/names/playerName';
import { formatStampDate } from '../../../../lib/scorecard/scorecardStamp';
import type { ActiveCardState } from '../../../../lib/games/activeCardState';
import { isTimeZone, teeOffZoneSuffix, zoneParts } from '../../../../lib/format/zoneTime';

/** Badge-teksten for et aktivt spill på hjem-kortet. */
export const ACTIVE_CARD_LABELS: Record<ActiveCardState, string> = {
  continue: 'Fortsett',
  submitted: 'Levert',
  pending_approval: 'Til godkjenning',
  withdrawn: 'Trukket',
};

/**
 * #2712 (eieren 31.10): etiketten på Hjem for en ligaflight med én spiller.
 * Kortet venter på markøren, ikke på noen i flighten. Dette handler om hvem
 * som godkjenner, ikke om plass (#2850).
 */
export const LEAGUE_MARKER_STATE: Record<ActiveCardState, string> = {
  continue: 'Fortsett',
  submitted: 'Godkjent',
  pending_approval: 'Venter på markøren',
  withdrawn: 'Trukket',
};

/** Navnet, ellers kallenavnet (`playerName`, #2813), ellers en rolig plassholder. */
export function displayName(player: {
  name: string | null;
  nickname: string | null;
}): string {
  return playerName(player) ?? 'Ukjent spiller';
}

/**
 * Spillerne etter navnet på skjermen, så etter id (#3199). Serveren lover ingen
 * rekkefølge, så en side som henter på nytt mens den står åpen, må sortere selv. Ellers
 * kan to rader bytte plass mens noen trykker.
 */
export function inNameOrder<P extends { userId: string; name: string | null; nickname: string | null }>(
  players: readonly P[],
): P[] {
  return [...players].sort(
    (a, b) => displayName(a).localeCompare(displayName(b), 'nb') || (a.userId < b.userId ? -1 : 1),
  );
}

/**
 * Kort navn til billettens navneliste (#2255): fornavnet, ellers kallenavnet
 * (`playerFirstName`, #2813), ellers samme plassholder som over. Bare for en
 * spiller som står alene: der flere står sammen, bruk {@link shortDisplayNames}.
 */
export function shortDisplayName(player: {
  name: string | null;
  nickname: string | null;
}): string {
  return playerFirstName(player) ?? 'Ukjent spiller';
}

/**
 * Kortnavnene til spillere som står sammen i én liste (#3097, #2286): fornavnet,
 * eller fullt navn når en annen i samme liste har samme fornavn. Svaret har
 * samme rekkefølge som `players`; `null` for en uten navn og kallenavn.
 *
 * Det ene hjemmet for regelen i appen: skjermer som viser flere spillere i én
 * rad eller liste kaller denne i stedet for `shortDisplayName`, som bare
 * gjelder en spiller som står alene. Selve regelen er `playerShortName`.
 */
export function shortNamesAmong(
  players: readonly { name: string | null; nickname: string | null }[],
): (string | null)[] {
  return players.map((player, i) =>
    playerShortName(
      player,
      players.filter((_, j) => j !== i).map((other) => other.name),
    ),
  );
}

/** {@link shortNamesAmong} med samme plassholder som {@link shortDisplayName}. */
export function shortDisplayNames(
  players: readonly { name: string | null; nickname: string | null }[],
): string[] {
  return shortNamesAmong(players).map((name) => name ?? 'Ukjent spiller');
}

/** {@link shortDisplayNames} som oppslag på `userId`, for skjermer som slår opp navn per id. */
export function shortNamesByUserId(
  players: readonly { userId: string; name: string | null; nickname: string | null }[],
): Map<string, string> {
  const shorts = shortDisplayNames(players);
  return new Map(players.map((player, i) => [player.userId, shorts[i]!] as const));
}

/**
 * «Marte», «Marte og Jonas», «Marte, Jonas og Kristian» — norsk oppramsing,
 * komma hele veien og «og» før den siste. Tom liste gir «». Med `'eller'`
 * (#2580): «Marte, Jonas eller Kristian».
 *
 * Det ene hjemmet for oppramsingen i appen (#2577). Bygget for hånd fordi
 * Hermes ikke kan stoles på for `Intl.ListFormat`.
 */
export function formatNameList(names: readonly string[], word: 'og' | 'eller' = 'og'): string {
  if (names.length <= 1) return names.join('');
  return `${names.slice(0, -1).join(', ')} ${word} ${names[names.length - 1]}`;
}

function pad(n: number): string {
  return String(n).padStart(2, '0');
}

/** År, dag, måned (0-indeksert), time og minutt på en vegg-klokke. */
export type WallParts = { year: number; day: number; month: number; hour: number; minute: number; weekday: number };

/**
 * Sona en runde står i, hvis den kan brukes (#3099): `null` uten sone og for en
 * sone `Intl` ikke kjenner, og da leser vi enhetens egen klokke som før.
 */
export function usableZone(zone: string | null | undefined): string | null {
  return zone && isTimeZone(zone) ? zone : null;
}

/**
 * Veggklokka til et tidspunkt: rundens egen (`zone`) eller enhetens (ingen
 * sone). Hermes kan `Intl.DateTimeFormat` med `timeZone` (sjekket i #3099, PR
 * #3103); det er bare `timeZoneName`-strengene som feiler, og dem leser vi
 * ikke. Tallene kommer fra `zoneParts`, aldri fra en streng-sammenligning.
 */
export function wallParts(date: Date, zone?: string | null): WallParts {
  const z = usableZone(zone);
  if (z) {
    const { year, day, month, hour, minute, weekday } = zoneParts(date, z);
    return { year, day, month, hour, minute, weekday };
  }
  return {
    year: date.getFullYear(),
    day: date.getDate(),
    month: date.getMonth(),
    hour: date.getHours(),
    minute: date.getMinutes(),
    weekday: date.getDay(),
  };
}

/**
 * Tee-off som «30.08. kl. 15:30».
 *
 * Uten `zone` er det enhetens egen tid: `new Date()` sine lokale gettere, i
 * motsetning til på serveren, som kjører UTC. Med `zone` (#3099, `games.timezone`)
 * er det veggklokka i rundens egen sone, og utenfor Oslo står « lokal tid»
 * etter klokka, som på nettet. En runde fra før #3099 har ingen sone og viser
 * enhetens tid som før.
 */
export function formatTeeOff(iso: string | null, zone?: string | null): string | null {
  if (!iso) return null;
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return null;
  const p = wallParts(date, zone);
  const suffix = usableZone(zone) ? teeOffZoneSuffix(zone, 'no') : '';
  return `${pad(p.day)}.${pad(p.month + 1)}. kl. ${pad(p.hour)}:${pad(p.minute)}${suffix}`;
}

/**
 * Bare klokkeslettet, som «14:05» — til «Sist purret kl. …» (#1889).
 *
 * **Enhetens egne gettere, ikke en Oslo-konvertering.** Webben pinner alt
 * bruker-synlig til `Europe/Oslo` via `Intl.DateTimeFormat`
 * (`lib/format/teeOff.ts`), fordi serveren kjører UTC. Appen bruker enhetens
 * lokaltid for alt som ikke er en runde sin tee-off: forsøket på å gjette
 * sone-offset ved å streng-sammenligne `Intl`-utdata lagret en tee-off én time
 * feil på simulatoren (historien står i `wizardPayload.ts`, `teeOffInstant`).
 * #3099 viste at `Intl.DateTimeFormat` med `timeZone` fungerer i Hermes på
 * begge plattformer; bare `timeZoneName`-strengene («GMT+2») feiler. En runde
 * sin tee-off går derfor via {@link wallParts} med rundens sone. Med `zone`
 * er klokka rundens egen; uten er den enhetens, som {@link formatTeeOff}.
 *
 * Kolon og ikke punktum: begge er korrekt norsk, men {@link formatTeeOff} rett
 * over skriver «kl. 15:30», og to skrivemåter for klokkeslett i samme app er
 * verre for arrangøren enn valget mellom dem. Kontrakten skrev «HH.MM», men ga
 * samtidig formatet som byggerens skjønn — og da veier appens egen form tyngst.
 *
 * @param iso tidsstempel fra basen, eller `null` når det ikke finnes noe.
 * @returns klokkeslettet, eller `null` for både manglende og ulesbar verdi —
 *   kalleren dropper linja i stedet for å vise «Sist purret kl. NaN».
 */
export function formatClock(iso: string | null, zone?: string | null): string | null {
  if (!iso) return null;
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return null;
  const p = wallParts(date, zone);
  return `${pad(p.hour)}:${pad(p.minute)}`;
}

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

/**
 * Når et scorekort ble signert, som «27. september 2026 · 14:32» — det
 * skjermleseren leser om stempelet på et levert kort (#2262). Stempelet selv
 * viser den korte formen, {@link formatStampDateLocal}.
 *
 * Enhetens egne gettere og månedsnavn skrevet ut her, samme valg som
 * {@link formatClock}: Hermes har ikke de samme lokalene på alle telefoner, så `Intl` er ingen
 * trygg vei til norske månedsnavn, og stempelet er alltid enhetens tid.
 *
 * @returns teksten, eller `null` for en ulesbar verdi.
 */
export function formatSignedAt(iso: string): string | null {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return null;
  return `${date.getDate()}. ${MONTHS[date.getMonth()]} ${date.getFullYear()} · ${formatClock(iso)}`;
}

/**
 * «28. november» (#3019, «Blokkert 28. november»): dag og måned fra enhetens
 * egne gettere, samme grunn som {@link formatSignedAt}.
 *
 * @returns teksten, eller `null` for en ulesbar verdi.
 */
export function formatDayMonth(iso: string): string | null {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return null;
  return `${date.getDate()}. ${MONTHS[date.getMonth()]}`;
}

/**
 * Datoen i stempelet, som «27.09 · 14:32» (#2385, designlerretet): den delte
 * `formatStampDate` med dag, måned og klokkeslett fra enhetens egne gettere,
 * samme grunn som {@link formatClock}.
 *
 * @returns teksten, eller `null` for en ulesbar verdi.
 */
export function formatStampDateLocal(iso: string): string | null {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return null;
  return formatStampDate({
    day: date.getDate(),
    month: date.getMonth() + 1,
    hour: date.getHours(),
    minute: date.getMinutes(),
  });
}
