// Native N3 (#1825): de små visnings-hjelperne skjermene deler.
//
// Ingen i18n i appen ennå (N8 eier paritet med webbens no/en) — spike-copyen er
// norsk og bor rett i skjermene. Dette er bare formatering.
import { playerFirstName, playerName } from '../../../../lib/names/playerName';
import { formatStampDate } from '../../../../lib/scorecard/scorecardStamp';
import type { ActiveCardState } from '../../../../lib/games/activeCardState';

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
 * Kort navn til billettens navneliste (#2255): fornavnet, ellers kallenavnet
 * (`playerFirstName`, #2813), ellers samme plassholder som over.
 */
export function shortDisplayName(player: {
  name: string | null;
  nickname: string | null;
}): string {
  return playerFirstName(player) ?? 'Ukjent spiller';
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

/**
 * Tee-off som «30.08. kl. 15:30» i enhetens egen tid.
 *
 * Enheten står i Oslo-tid når spilleren er på banen, så `new Date()` sine
 * lokale gettere er riktig her — i motsetning til på serveren, som kjører UTC
 * og derfor må gå veien om Oslo-hjelperne.
 */
export function formatTeeOff(iso: string | null): string | null {
  if (!iso) return null;
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return null;
  return `${pad(date.getDate())}.${pad(date.getMonth() + 1)}. kl. ${pad(
    date.getHours(),
  )}:${pad(date.getMinutes())}`;
}

/**
 * Bare klokkeslettet, som «14:05» — til «Sist purret kl. …» (#1889).
 *
 * **Enhetens egne gettere, ikke en Oslo-konvertering.** Webben pinner alt
 * bruker-synlig til `Europe/Oslo` via `Intl.DateTimeFormat`
 * (`lib/format/teeOff.ts`), fordi serveren kjører UTC. Den veien er stengt
 * her: Hermes har ikke ICU-tidssonene, og forsøket på å gjette sone-offset ved
 * å streng-sammenligne `Intl`-utdata lagret en tee-off én time feil på
 * simulatoren (hele historien står i `wizardPayload.ts`, `teeOffInstant`).
 * Appen bruker derfor gjennomgående enhetens lokaltid — samme valg som
 * {@link formatTeeOff}, og riktig for en arrangør som står på banen.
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
export function formatClock(iso: string | null): string | null {
  if (!iso) return null;
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return null;
  return `${pad(date.getHours())}:${pad(date.getMinutes())}`;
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
 * Enhetens egne gettere og månedsnavn skrevet ut her, samme valg og samme
 * grunn som {@link formatClock}: Hermes har ikke ICU-tidssonene, så `Intl` er
 * ingen trygg vei til verken Oslo-tid eller norske månedsnavn.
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
