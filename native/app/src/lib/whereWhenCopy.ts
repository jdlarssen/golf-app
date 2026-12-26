// native/app/src/lib/whereWhenCopy.ts
// #3097 PR 4: ordene på «Hvor og når?», steg 3 i «Nytt spill».
//
// Speilet ordrett fra nettets `messages/no.json` → `wizard.stepTitle.3` og
// `wizard.sections.basics.*`. `whereWhenCopy.test.ts` krever likhet tegn for
// tegn, så en endring på nettet gjør CI rød til appen følger etter.
//
// Unntaket er `ADD_TEE_TEXT` nederst: «Legg til tee» finnes bare i appen. Ordene
// for lagret er de samme som nettets «Rett banen» (#3104, `courseForm.rett.*`).
// Et forslag gir her en tee du kan spille fra med en gang (#3104 19.12), så de
// ordene er appens egne.
//
// Datoene lages med telefonens egne gettere: veiviseren lager en ny runde, og
// den står i telefonens tid (#3099). `Intl` med `timeZone` virker i Hermes, men
// trengs ikke her (samme valg som `readyCopy.ts`).
import type { RecentCourseCardLine } from '../../../../lib/wizard/recentCourseCards';
import type { CourseChangeFailure } from '../data/courseChange';
import { COURSE_CHANGE_TEXT, COURSE_TEXT } from './courseCopy';

export const WHERE_WHEN_TEXT = {
  title: 'Hvor og når?',
  /** Kortet som samler bane, tee og tee-off (tegningen `Nyttspill-3-bane`). Bare i appen. */
  cardTitle: 'Bane og tidspunkt',
  coursePlaceholder: 'Velg bane',
  teePlaceholder: 'Velg tee',
  courseLabel: 'Bane',
  recentKicker: 'Sist brukt',
  searchPlaceholder: 'Søk etter en annen bane',
  noMatch: 'Ingen baner heter det',
  chosen: 'Valgt',
  nineHoles: '9 hull',
  /** #3198: «Hull», under banen. `holeChoiceLabelKey` velger ordet. */
  holesLabel: 'Hull',
  holesAll: 'Alle 18',
  holesFront: 'Første ni',
  holesBack: 'Siste ni',
  holesNine: '9 hull',
  holesEighteen: '18 hull',
  holesTwiceHint: 'Dere spiller banen to ganger.',
  courseNotFoundHint: 'Finner du ikke banen?',
  courseCreateLink: 'Opprett ny bane',
  teeLabel: 'Tee',
  teeRatingMens: 'herre',
  teeRatingLadies: 'dame',
  teeRatingJuniors: 'junior',
  teePlaceholderNoCourse: 'Velg bane først',
  teeOffLabel: 'Tee-off',
  teeOffNow: 'Nå',
  teeOffLater: 'Senere',
  teeOffNowTitle: 'Dere står på banen',
  teeOffNowBody:
    'Tiden settes når du publiserer, og runden starter med en gang. Gjengen får varsel og kan føre slag fra første hull.',
  dateLabel: 'Dato',
  today: 'I dag',
  otherDay: 'Annen dag',
  timeLabel: 'Tid',
  teeOffPastError: 'Tee-off kan ikke være i fortiden. Velg et tidspunkt fra nå av.',
  shotgunLabel: 'Shotgun-start',
  shotgunHint: 'Alle flightene starter samtidig, hver fra sitt eget hull.',
  /** `wizard.disabledHint.step3*`: linja under «Neste». */
  blockNoCourse: 'Velg bane først',
  blockNoTee: 'Velg tee-boks',
  blockTeeOffPast: 'Rett tee-off-tiden. Den kan ikke være i fortiden.',
} as const;

const SEASON_WORD = { spring: 'i vår', summer: 'i sommer', autumn: 'i høst', winter: 'i vinter' } as const;
const MONTHS = ['jan', 'feb', 'mar', 'apr', 'mai', 'jun', 'jul', 'aug', 'sep', 'okt', 'nov', 'des'];

/** «3 runder i høst» (`roundsThisSeason`). */
export function roundsThisSeasonText(count: number, season: keyof typeof SEASON_WORD): string {
  return `${count === 1 ? '1 runde' : `${count} runder`} ${SEASON_WORD[season]}`;
}

const LINE_WEEKDAYS = ['Søn.', 'Man.', 'Tir.', 'Ons.', 'Tor.', 'Fre.', 'Lør.'] as const;
const LINE_MONTHS = ['jan.', 'feb.', 'mar.', 'apr.', 'mai', 'jun.', 'jul.', 'aug.', 'sep.', 'okt.', 'nov.', 'des.'] as const;

/** «Lør. 26. des.»: dagen i tee-off-linja og i datofeltet. Telefonens kalender. */
export function teeOffDayText(date: Date): string {
  return `${LINE_WEEKDAYS[date.getDay()]} ${date.getDate()}. ${LINE_MONTHS[date.getMonth()]}`;
}

/**
 * «Lør. 26. des. kl. 09:00»: tee-off-linja når den er lukket. Klokka med kolon,
 * som `formatTeeOff` og `formatClock` (to skrivemåter i samme app er verre enn
 * valget mellom dem).
 */
export function teeOffLineText(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${teeOffDayText(date)} kl. ${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

/** «12. aug», eller «12. aug 2025» i et annet år. `day` er «YYYY-MM-DD». */
export function shortDayText(day: string, withYear: boolean): string {
  const [year, month, date] = day.split('-').map(Number);
  const text = `${date}. ${MONTHS[(month ?? 1) - 1]}`;
  return withYear ? `${text} ${year}` : text;
}

/** «Sist 12. aug» (`lastPlayed`). */
export const lastPlayedText = (date: string) => `Sist ${date}`;

/** Linja under navnet på et «Sist brukt»-kort, som nettets `RecentCoursePicker`. */
export function recentCardLineText(line: RecentCourseCardLine, nineHoles: boolean): string {
  const parts: string[] = [];
  if (nineHoles) parts.push(WHERE_WHEN_TEXT.nineHoles);
  if (line?.kind === 'chosen') parts.push(WHERE_WHEN_TEXT.chosen);
  if (line?.kind === 'season') parts.push(roundsThisSeasonText(line.count, line.season));
  if (line?.kind === 'last') parts.push(lastPlayedText(shortDayText(line.day, line.withYear)));
  return parts.join(' · ');
}

/** Hvem teen er vurdert for: «herre · dame · junior» (nettets `formatRatingBadge`). */
export function teeRatingText(tee: { hasMens: boolean; hasLadies: boolean; hasJuniors: boolean }): string {
  const parts: string[] = [];
  if (tee.hasMens) parts.push(WHERE_WHEN_TEXT.teeRatingMens);
  if (tee.hasLadies) parts.push(WHERE_WHEN_TEXT.teeRatingLadies);
  if (tee.hasJuniors) parts.push(WHERE_WHEN_TEXT.teeRatingJuniors);
  return parts.join(' · ');
}

/**
 * «Legg til tee» (#3097 PR 4, kontrakt-tillegg 18.12): bare i appen. Lagret og
 * sendt er nettets «Rett banen»-ord (#3104 `courseForm.rett.*`).
 */
export const ADD_TEE_TEXT = {
  link: 'Legg til tee',
  sheetTitle: 'Legg til tee',
  colorLegend: 'Hvilken tee mangler?',
  submit: 'Legg til tee-en',
  submitting: 'Sender …',
  missingColor: 'Velg hvilken tee som mangler.',
  savedHeading: 'Banen er lagret',
  savedBody: (tee: string) => `${tee} er lagt til, og du kan velge den nå.`,
  // #3104 19.12: et forslag gir en tee du kan bruke i spillet med en gang.
  proposedHeading: 'Teen er valgt',
  proposedBody: (tee: string) =>
    `Du kan spille fra ${tee} i dette spillet nå. Admin får beskjed og må godkjenne teen før andre kan bruke den.`,
  pending: (date: string) =>
    `Du sendte et forslag på banen ${date}, og admin har ikke sett på det ennå. Den nye teen kommer med i forslaget, sammen med tee-ene du har foreslått før.`,
} as const;

/**
 * Linja når teen ikke kom inn. Switchen har ingen `default`, så en ny kode gir
 * rød `tsc` til noen har skrevet setningen.
 */
export function describeAddTeeFailure(reason: CourseChangeFailure): string {
  switch (reason) {
    case 'offline':
    case 'network':
      return COURSE_TEXT.saveOffline;
    case 'blocked_word':
      return COURSE_TEXT.saveBlockedWord;
    case 'text_too_long':
      return COURSE_TEXT.saveTooLong;
    case 'no_changes':
      return 'Banen har denne tee-en fra før.';
    case 'not_found':
      return COURSE_CHANGE_TEXT.notFound;
    case 'rate_limited':
      return COURSE_CHANGE_TEXT.rateLimited;
    case 'unauthorized':
      return COURSE_CHANGE_TEXT.signedOut;
    case 'course_changed':
      return COURSE_CHANGE_TEXT.courseChanged;
    case 'no-web-base-url':
    case 'read_failed':
    case 'invalid':
    case 'hole_count_locked':
    case 'failed':
      return COURSE_TEXT.saveFailed;
  }
}
