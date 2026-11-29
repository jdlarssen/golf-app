// native/app/src/lib/moderationCopy.ts
// #3019: tekstene for rapport, blokkering, «Blokkerte», «Kontakt oss» og
// vilkårsspørsmålet. Tekstene på tegningene (designlerretet, `Rapport-*`,
// `Konto-*`, `Filter-14`, `Vilkar-15`) står ordrett. Feilmeldingene er ikke
// tegnet; de følger appens andre feillinjer («… Prøv igjen.»).
import { CONTACT_EMAIL } from '../../../../lib/legal/terms';
import { containsBlockedWord } from '../../../../lib/moderation/blockedWords';
import type { ReportReason } from '../../../../lib/moderation/reportInput';
import type { BlockWriteFailure } from '../data/blocks';
import type { ReportFailure } from '../data/reports';
import type { WebApiFailure } from '../data/webApi';
import { friendsFailureLine } from './friendsCopy';

export { CONTACT_EMAIL };

/** Når et navn mangler. Samme plassholder som `displayName`. */
const NAME_FALLBACK = 'Ukjent spiller';

const fullOf = (name: string | null | undefined) => name?.trim() || NAME_FALLBACK;
/** Fornavnet: første ord i navnet, som i vennelista. */
export const firstOf = (name: string | null | undefined) =>
  fullOf(name).split(/\s+/)[0] || NAME_FALLBACK;

/**
 * #3030: arrangøren som ikke spiller i runden. Appen kan ikke lese navnet hens
 * (`users`-RLS krever en felles rad i `game_players`), så raden heter
 * «arrangøren». Navnet står i «Blokkerte» etterpå, for serveren leser det.
 */
export const ORGANISER_ROLE = { role: 'organiser' } as const;

/** Den teksten omtaler: et navn, et manglende navn, eller arrangøren. */
export type Who = string | null | undefined | typeof ORGANISER_ROLE;

const isRole = (who: Who): who is typeof ORGANISER_ROLE => typeof who === 'object' && who !== null;

/** Midt i en setning, og etter «Blokker»/«Rapporter»: fornavnet, eller «arrangøren». */
const inline = (who: Who) => (isRole(who) ? 'arrangøren' : firstOf(who));
/** Først i en setning: fornavnet, eller «Arrangøren». */
const lead = (who: Who) => (isRole(who) ? 'Arrangøren' : firstOf(who));
/** Hele navnet i en tittel, eller «arrangøren» etter et verb. */
const full = (who: Who) => (isRole(who) ? 'arrangøren' : fullOf(who));

export const MODERATION_TEXT = {
  /** Lenka under «Fjern venn» (1A) og nederst på startbilletten (9). */
  entry: 'Rapporter eller blokker',
  /** Lenka under påmeldingskortet (7). */
  reportRound: 'Rapporter runden',
  sheetTitle: 'Rapporter eller blokker',
  reportPersonSub: 'Si fra om et støtende navn eller trakassering.',
  cancel: 'Avbryt',
  // Arket fra startbilletten (10).
  pickTitle: 'Hva vil du si fra om?',
  pickRound: 'Runden',
  pickRoundSub: 'Navnet, premiene eller noe annet i runden',
  pickPlayers: 'En spiller',
  // Rapporten (3, 8).
  roundBody: 'Arrangøren får ikke vite hvem som har rapportert.',
  reasonLabel: 'Hva gjelder det?',
  noteLabel: 'Fortell mer (valgfritt)',
  notePlaceholder: 'Hva har skjedd?',
  send: 'Send rapport',
  sending: 'Sender …',
  // Kvitteringene (5, 6).
  sentTitle: 'Takk, rapporten er sendt',
  sentBody: 'Vi ser på den innen 24 timer.',
  blockedBody: 'Du kan oppheve blokkeringen under «Personvern og konto» i profilen.',
  done: 'Ferdig',
  // Spørsmålet før blokkering (4).
  blockConfirm: 'Blokker',
  blocking: 'Blokkerer …',
  // «Personvern og konto» (11).
  blockedRow: 'Blokkerte',
  helpSection: 'Hjelp',
  contactRow: 'Kontakt oss',
  // «Blokkerte» (12, 13).
  blockedBack: 'Personvern og konto',
  blockedTitle: 'Blokkerte',
  blockedLede:
    'De kan ikke legge deg til i runder eller cuper, og ikke sende deg venneforespørsel. De får ikke vite at du har blokkert dem.',
  blockedFootnote: 'Runder dere alt er med i sammen, står som før.',
  blockedEmpty: 'Ingen er blokkert.',
  unblock: 'Opphev',
  unblocking: 'Opphever …',
  unblockTitle: 'Oppheve blokkeringen?',
  retry: 'Prøv igjen',
  // Feil.
  blockFailed: 'Blokkeringen ble ikke lagret. Prøv igjen.',
  unblockFailed: 'Blokkeringen ble ikke opphevet. Prøv igjen.',
  listFailed: 'Fikk ikke hentet lista. Prøv igjen.',
  reportFailed: 'Rapporten ble ikke sendt. Prøv igjen.',
  reportGone: 'Rapporten ble ikke sendt. Personen eller runden finnes ikke lenger.',
  reportRateLimited: 'Du har sendt 10 rapporter det siste døgnet. Prøv igjen senere.',
  contactFailed: `Fant ingen e-postapp. Skriv til ${CONTACT_EMAIL}.`,
  // Vilkårene (15).
  termsTitle: 'Før første utslag',
  termsRules:
    'Tørny har noen få regler. Ikke skriv noe støtende i navn, rundenavn eller premier, og ikke plag andre spillere.',
  termsConsequence: 'Bryter noen reglene, kan Tørny fjerne det de har skrevet eller slette kontoen deres.',
  termsReport:
    'Ser du noe som ikke hører hjemme her, kan du rapportere det fra personen eller runden. Vi ser på alle rapporter innen 24 timer.',
  termsReadAll: 'Les hele vilkårene',
  termsAccept: 'Jeg godtar',
  termsDecline: 'Nei, logg meg ut',
  termsSaving: 'Lagrer …',
  termsLeaving: 'Logger ut …',
  termsSaveFailed: 'Fikk ikke lagret svaret. Prøv igjen.',
} as const;

export const REPORT_REASON_LABELS: Record<ReportReason, string> = {
  offensive: 'Støtende navn eller tekst',
  harassment: 'Trakassering',
  other: 'Noe annet',
};

/** «Rapporter Kristian» i arket (2). */
export const reportPersonRow = (who: Who) => `Rapporter ${inline(who)}`;
/** «Blokker Kristian» i arket (2). */
export const blockPersonRow = (who: Who) => `Blokker ${inline(who)}`;
export const blockPersonSub = (who: Who) =>
  `${lead(who)} kan ikke legge deg til i runder eller sende deg venneforespørsel.`;

/** Tittelen på rapporten om en person (3). */
export const reportPersonTitle = (who: Who) => `Rapporter ${full(who)}`;
export const reportPersonBody = (who: Who) => `${lead(who)} får ikke vite hvem som har rapportert.`;
/** Bryteren i rapporten om en person (3). */
export const blockAlsoLabel = (who: Who) => `Blokker ${inline(who)} også`;

/** Spørsmålet før blokkering (4). */
export const blockConfirmTitle = (who: Who) => `Blokker ${full(who)}?`;
export const blockConfirmMessage = (who: Who) =>
  `Da er dere ikke venner lenger, og ${inline(who)} kan ikke legge deg til i runder eller cuper. ${lead(who)} får ikke beskjed.`;

/** Kvitteringen etter blokkering (6). */
export const blockedTitle = (who: Who) => `${isRole(who) ? 'Arrangøren' : fullOf(who)} er blokkert`;

/** Rapporten gikk, men «Blokker … også» ble ikke lagret. */
export const blockAlsoFailed = (who: Who) =>
  `Blokkeringen ble ikke lagret. Prøv igjen med «${blockPersonRow(who)}».`;

/** Spørsmålet før «Opphev» (13). */
export const unblockConfirmMessage = (name: string | null) =>
  `${fullOf(name)} kan igjen legge deg til i runder. Dere blir ikke venner igjen av seg selv.`;

/** Underlinja på «Blokkerte» (11): «2 personer». Uten tall står det ingen linje. */
export function blockedCountLine(count: number | null): string | undefined {
  if (count === null) return undefined;
  if (count === 0) return 'Ingen';
  return count === 1 ? '1 person' : `${count} personer`;
}

/** «Blokkert 28. november» (12). */
export const blockedOnLine = (dayMonth: string | null) => (dayMonth ? `Blokkert ${dayMonth}` : null);

/** Hele navnet, med samme plassholder som ellers. */
export const personName = (who: Who) => (isRole(who) ? 'Arrangøren' : fullOf(who));

function webFailure(reason: WebApiFailure): string {
  return friendsFailureLine(reason);
}

export function describeReportFailure(reason: ReportFailure): string {
  switch (reason) {
    case 'invalid':
      return MODERATION_TEXT.reportGone;
    case 'rate_limited':
      return MODERATION_TEXT.reportRateLimited;
    case 'db_error':
      return MODERATION_TEXT.reportFailed;
    default:
      return webFailure(reason);
  }
}

export function describeBlockFailure(reason: BlockWriteFailure, kind: 'block' | 'unblock'): string {
  if (reason === 'offline') return friendsFailureLine('offline');
  return kind === 'block' ? MODERATION_TEXT.blockFailed : MODERATION_TEXT.unblockFailed;
}

export function describeBlocksLoadFailure(reason: WebApiFailure | 'load_failed'): string {
  return reason === 'load_failed' ? MODERATION_TEXT.listFailed : webFailure(reason);
}

/**
 * Ordfilteret (14): «Kallenavnet har et ord som ikke er lov i Tørny. Velg et
 * annet.» Feltets eget navn står først, som tegningen sier for de andre
 * skjemaene. `field` er navnet med stor forbokstav og bestemt form; `other`
 * følger kjønnet («et annet» navn, «en annen» tekst).
 */
export const blockedWordLine = (field: string, other: 'et annet' | 'en annen' = 'et annet') =>
  `${field} har et ord som ikke er lov i Tørny. Velg ${other}.`;

/** #3019: feltnavnene i linja over, med stor forbokstav og bestemt form. */
export const FILTER_FIELDS = {
  name: 'Navnet',
  nickname: 'Kallenavnet',
  round: 'Rundenavnet',
  prize: 'Premieteksten',
  sponsor: 'Sponsornavnet',
  course: 'Banenavnet',
  tee: 'Teenavnet',
  cup: 'Cupnavnet',
  team: 'Lagnavnet',
} as const;

/** Ett felt skjemaet sjekker før det sender. `other` følger kjønnet, som over. */
export type FilterField = {
  field: string;
  value: string | null | undefined;
  other?: 'et annet' | 'en annen';
};

/**
 * #3019: sjekken før skrivingen. Linja for det første feltet med et ord fra
 * ordlista, ellers `null`. Lista er den samme databasen bruker
 * (`lib/moderation/blockedWords.ts`), så databasen er fortsatt porten.
 */
export function firstBlockedWordLine(fields: readonly FilterField[]): string | null {
  const hit = fields.find((f) => containsBlockedWord(f.value));
  return hit ? blockedWordLine(hit.field, hit.other) : null;
}
