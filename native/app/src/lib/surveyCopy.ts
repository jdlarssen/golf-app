// native/app/src/lib/surveyCopy.ts
// #3044: ordene i spørreskjemaet om ligaen. De er nettets (`leagueSurvey.*` i
// messages/no.json), tegn for tegn, og `surveyCopy.test.ts` holder dem like.
// Spørsmålene selv (nøkler, skalaer, valg og anslaget) ligger i den delte
// `lib/league/survey.ts`.
//
// Én forskjell i malene: nettet skriver datoen med ICU (`{closesAt, date, …}`),
// og her settes den ferdige teksten inn (`{closesAt}`).
import { Platform } from 'react-native';
import { SURVEY_MINUTES, surveyMinutesLeft } from '../../../../lib/league/survey';
import type { LeagueSurveySendFailure } from '../data/leagueSurvey';
import { formatDayMonthLong, roundDayDate } from './homeDates';
import { formatMessage } from './kavalkadeCopy';
import { WEB_LINK_TEXT } from './webLink';

export const SURVEY_TEXT = {
  title: 'Hva syntes du om ligaen?',
  estimate: 'Det tar omtrent {minutes, plural, one {# minutt} other {# minutter}}.',
  privacy:
    'Svarene lagres uten navnet ditt. Vi ser hvem som har svart, men ikke hva du svarte. Vi leser svarene når skjemaet er stengt, og bare hvis minst 3 har svart. Ikke skriv navn i tekstfeltene.',
  progress: 'Spørsmål {current} av {total}',
  minutesLeft: '{minutes, plural, =0 {Under 1 min igjen} other {Omtrent # min igjen}}',
  required: 'Må besvares',
  clear: 'Fjern svaret',
  back: 'Tilbake',
  next: 'Neste',
  submit: 'Send svarene',
  submitting: 'Sender',
  finalNote: 'Du kan ikke endre svarene etter at du har sendt dem.',
  notNow: {
    button: 'Ikke nå',
    hint: 'Du kan svare til {closesAt}. Du finner skjemaet i innboksen i Tørny.',
  },
  errors: {
    required: 'Velg et svar før du går videre.',
    failed: 'Vi fikk ikke bekreftet at svarene ble lagret. Prøv igjen.',
    closed: 'Svarene ble ikke lagret, fordi skjemaet er stengt.',
    not_participant: 'Svarene ble ikke lagret, fordi du ikke kan svare på dette skjemaet lenger.',
  },
  receipt: {
    title: 'Takk for svarene!',
    body: 'De er lagret uten navnet ditt.',
    already: 'Du har alt svart. Det er de første svarene dine som gjelder.',
  },
  closed: { title: 'Skjemaet er stengt', body: 'Det stengte {closesAt}.' },
  toLeague: 'Til ligaen',
  createGame: 'Opprett spill',
  card: {
    body: '{count} spørsmål om ligaen og Tørny. Det tar omtrent {minutes, plural, one {# minutt} other {# minutter}}. Du kan svare til {closesAt}.',
    button: 'Svar på skjemaet',
  },
  questions: {
    league_satisfaction: 'Hvor fornøyd er du med ligaen?',
    league_best: 'Hva var det beste med ligaen?',
    league_better: 'Hva kunne vært bedre?',
    scoring_ease: 'Hvor lett var det å føre slagene i Tørny?',
    marker_ease: 'Hvor lett var det å godkjenne et kort som markør?',
    table_value: 'Hvor nyttig var tabellen og oppsummeringen etter hver runde?',
    annoyances: 'Var det noe som ikke virket, eller som irriterte deg?',
    use_outdoors: 'Vil du bruke Tørny når du spiller ute på banen?',
    use_again: 'Hva skal til for at du bruker Tørny igjen, også ute på banen?',
    next_winter: 'Vil du være med på en ny liga neste vinter?',
    recommend: 'Hvor sannsynlig er det at du anbefaler Tørny til en golfvenn?',
    platform: 'Hva brukte du mest?',
  },
  ends: {
    league_satisfaction: { low: 'Lite fornøyd', high: 'Svært fornøyd' },
    scoring_ease: { low: 'Veldig vanskelig', high: 'Veldig lett' },
    marker_ease: { low: 'Veldig vanskelig', high: 'Veldig lett' },
    table_value: { low: 'Lite nyttig', high: 'Svært nyttig' },
    recommend: { low: 'Lite sannsynlig', high: 'Svært sannsynlig' },
  },
  options: {
    not_done: 'Har ikke gjort det',
    yes: 'Ja',
    maybe: 'Kanskje',
    no: 'Nei',
    ios: 'iPhone-appen',
    android: 'Android-appen',
    web: 'Nettsiden',
  },
} as const;

/** Bare i appen: her finnes ingen fane å komme tilbake til, så ny innlogging tømmer skjemaet. */
export const SURVEY_SIGNED_OUT =
  'Svarene ble ikke lagret. Prøv igjen. Hjelper det ikke, må du logge inn og svare på nytt.';

export const surveyEstimate = (): string => formatMessage(SURVEY_TEXT.estimate, { minutes: SURVEY_MINUTES });

export const surveyProgress = (index: number, total: number): string =>
  formatMessage(SURVEY_TEXT.progress, { current: index + 1, total });

export const surveyTimeLeft = (index: number): string =>
  formatMessage(SURVEY_TEXT.minutesLeft, { minutes: surveyMinutesLeft(index) });

/** «11. april»: dagen i Norge, som på nettet. Fristen er kl. 23:59 norsk tid. */
function closingDay(closesAt: string): string {
  return formatDayMonthLong(roundDayDate(new Date(closesAt), 'Europe/Oslo').toISOString()) ?? '';
}

export const surveyCardBody = (count: number, closesAt: string): string =>
  formatMessage(SURVEY_TEXT.card.body, { count, minutes: SURVEY_MINUTES, closesAt: closingDay(closesAt) });

export const surveyClosedBody = (closesAt: string): string =>
  formatMessage(SURVEY_TEXT.closed.body, { closesAt: closingDay(closesAt) });

export const surveyNotNowHint = (closesAt: string): string =>
  formatMessage(SURVEY_TEXT.notNow.hint, { closesAt: closingDay(closesAt) });

/**
 * Bare på iPhone: Apple vil ikke ha navnet på en annen plattform i en iPhone-app
 * (App Review Guidelines 2.3.10). Svaret som lagres, er fortsatt `android`.
 */
const SURVEY_OTHER_PHONE = 'En annen telefon';

/** Teksten på en rute: tallet, eller ordet for valget. */
export function surveyOptionLabel(option: number | string): string {
  if (option === 'android' && Platform.OS === 'ios') return SURVEY_OTHER_PHONE;
  const labels: Record<string, string> = SURVEY_TEXT.options;
  return typeof option === 'number' ? String(option) : (labels[option] ?? option);
}

/** Ordene i hver ende av en skala. */
export function surveyEnds(key: string): { low: string; high: string } | undefined {
  const ends: Record<string, { low: string; high: string }> = SURVEY_TEXT.ends;
  return ends[key];
}

export function describeSurveySendFailure(reason: LeagueSurveySendFailure): string {
  switch (reason) {
    case 'unauthorized':
      return SURVEY_SIGNED_OUT;
    case 'no-web-base-url':
      return WEB_LINK_TEXT.missingBaseUrl;
    case 'closed':
    case 'not_participant':
      return SURVEY_TEXT.errors[reason];
    case 'offline':
    case 'network':
    case 'save_failed':
      return SURVEY_TEXT.errors.failed;
  }
}
