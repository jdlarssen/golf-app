// native/app/src/lib/cupLinksCopy.ts
// #3174: teksten på «Føringslenker» og scorekortet til en gruppe (`10-arrangorens-lenker`).
import type { HoleRange } from '../../../../lib/scoring/holeSegment';
import { formatNameList } from './display';
import { formatMessage } from './kavalkadeCopy';
import { ownEntry } from './ownEntry';
import { rangeText } from './roundSetupCopy';

export const LINKS_TEXT = {
  title: 'Føringslenker',
  intro: 'Den som har lenken, kan føre slag for gruppa i nettleseren. Det krever verken konto eller app.',
  on: 'På',
  off: 'Av',
  share: 'Del lenken',
  replaceHint: 'Lager du en ny lenke, slutter den gamle å virke straks.',
  turnOff: 'Slå av',
  makeNew: 'Lag ny lenke',
  make: 'Lag lenke',
  before: 'Be gruppa åpne lenken før start. Da virker den også uten nett på banen.',
  offBody: 'Ingen kan føre via lenken nå. Slagene som er ført, blir stående.',
  noneBody: 'Lag en lenke og del den med gruppa.',
  finishedBody: 'Runden er avsluttet, så lenken virker ikke lenger.',
  scoreFor: 'Før slag for {group}',
  scoreForSub: 'Du kan føre selv om du ikke spiller',
  scoreForNotStarted: 'Start runden først',
  notStarted: 'Runden er ikke startet ennå',
  card: 'Scorekortet til {group}',
  cardNone: 'Ingen slag er ført via lenken',
  cardOne: '1 slag er ført via lenken',
  cardMany: '{count} slag er ført via lenken',
  fallbackGroup: 'Gruppe',
  empty: 'Lenkene kommer når du har satt opp runden.',
  loading: 'Henter lenkene …',
  loadFailed: 'Fikk ikke tak i lenkene. Prøv igjen.',
  notFound: 'Fant ikke cupen. Den finnes ikke, eller du har ikke tilgang.',
  savedAgain: 'Runden er lagret på nytt. Se over lenkene, og prøv igjen.',
  notManager: 'Det er arrangøren som deler lenkene.',
  needsNet: 'Du trenger nett for å gjøre dette. Sjekk nettet og prøv igjen.',
  retry: 'Prøv igjen',
  doorSub: 'Del lenker og før slag for gruppene',
} as const;

const ERRORS: Record<string, string> = {
  offline: LINKS_TEXT.needsNet,
  network: LINKS_TEXT.needsNet,
  unauthorized: 'Logg inn på nytt og prøv igjen.',
  not_manager: LINKS_TEXT.notManager,
  not_found: LINKS_TEXT.notFound,
  finished: LINKS_TEXT.finishedBody,
};

export function linksLoadFailureText(reason: string): string {
  return ownEntry(ERRORS, reason) ?? LINKS_TEXT.loadFailed;
}

export function linkFailureText(reason: string): string {
  return ownEntry(ERRORS, reason) ?? 'Klarte ikke å endre lenken. Prøv igjen.';
}

/** «Gruppe 1» midt i en setning: «gruppe 1». */
const inSentence = (group: string | null) => {
  const name = group ?? LINKS_TEXT.fallbackGroup;
  return name.charAt(0).toLowerCase() + name.slice(1);
};

export const scoreForLine = (group: string | null) => formatMessage(LINKS_TEXT.scoreFor, { group: inSentence(group) });
export const cardTitle = (group: string | null) => formatMessage(LINKS_TEXT.card, { group: inSentence(group) });

/** «8 slag er ført via lenken». */
export function linkStrokeLine(count: number): string {
  if (count === 0) return LINKS_TEXT.cardNone;
  return count === 1 ? LINKS_TEXT.cardOne : formatMessage(LINKS_TEXT.cardMany, { count });
}

export const GROUP_CARD_TEXT = {
  hint: 'Trykk på et tall for å rette det.',
  front: 'Hull 1–9',
  back: 'Hull 10–18',
  hole: 'Hull',
  empty: '–',
  viaLink: 'ført via lenken',
  legend: 'Ført via lenken: {count} slag på hull {holes}',
  teamBall: 'Laget delte én ball, hull {holes}',
  cell: '{name}, hull {hole}: {value}',
  noScore: 'ingen score',
  notStarted: 'Du kan føre slag når runden har startet.',
  finished: 'Runden er avsluttet, så tallene kan ikke rettes.',
  submitted: 'Kortet til {names} er levert og kan ikke rettes her.',
  submittedMany: 'Kortene til {names} er levert og kan ikke rettes her.',
  saveFailed: 'Telefonen fikk ikke lagret tallet. Prøv igjen.',
  marksFailed: 'Fikk ikke sjekket hvilke slag som kom via lenken. Dra ned for å prøve igjen.',
  loadFailed: 'Fikk ikke tak i scorekortet. Prøv igjen.',
} as const;

/** «Ført via lenken: 8 slag på hull 11 og 12». `null` uten slag. */
export function legendLine(holes: readonly number[]): string | null {
  if (holes.length === 0) return null;
  const distinct = [...new Set(holes)].sort((a, b) => a - b).map(String);
  return formatMessage(GROUP_CARD_TEXT.legend, { count: holes.length, holes: formatNameList(distinct) });
}

/** «Laget delte én ball, hull 1–6». */
export function teamBallLegend(ranges: readonly HoleRange[]): string {
  const sorted = [...ranges].sort((a, b) => a.from - b.from);
  return formatMessage(GROUP_CARD_TEXT.teamBall, { holes: formatNameList(sorted.map(rangeText)) });
}

export function submittedLine(names: readonly string[]): string | null {
  if (names.length === 0) return null;
  return formatMessage(names.length === 1 ? GROUP_CARD_TEXT.submitted : GROUP_CARD_TEXT.submittedMany, {
    names: formatNameList(names),
  });
}
