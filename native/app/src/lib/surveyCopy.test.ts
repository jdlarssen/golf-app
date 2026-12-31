// #3044: spørreskjemaets ord i appen er nettets, tegn for tegn (Type A).
import { Platform } from 'react-native';
import source from '../../../../messages/no.json';
import { LEAGUE_SURVEY } from '../../../../lib/league/survey';
import {
  SURVEY_TEXT,
  describeSurveySendFailure,
  surveyCardBody,
  surveyClosedBody,
  surveyEnds,
  surveyEstimate,
  surveyNotNowHint,
  surveyOptionLabel,
  surveyProgress,
  surveyTimeLeft,
} from './surveyCopy';

it('hele teksten er lik messages/no.json', () => {
  // Datoen settes inn ferdig her, og innloggingen i fanen finnes bare på nett.
  const web = JSON.parse(
    JSON.stringify(source.leagueSurvey).replaceAll('{closesAt, date, ::dMMMM}', '{closesAt}'),
  ) as typeof source.leagueSurvey;
  const { signIn: _signIn, errors, ...rest } = web;
  const { signed_out: _signedOut, ...shared } = errors;
  expect(SURVEY_TEXT).toEqual({ ...rest, errors: shared });
});

it('hvert spørsmål, hver ende og hvert valg har et ord', () => {
  for (const question of LEAGUE_SURVEY.questions) {
    expect(SURVEY_TEXT.questions[question.key]).toBeTruthy();
    if (question.kind === 'scale') expect(surveyEnds(question.key)).toBeDefined();
    const options = question.kind === 'choice' ? question.options : question.kind === 'scale' && question.optOut ? [question.optOut] : [];
    for (const option of options) expect(surveyOptionLabel(option)).not.toBe(option);
  }
});

// Svaret som lagres er `android` på begge, så tallene kan legges sammen.
it.each([
  ['ios', 'En annen telefon'],
  ['android', 'Android-appen'],
] as const)('på %s heter valget «android» «%s»', (os, word) => {
  const platform = jest.replaceProperty(Platform, 'OS', os);
  expect(surveyOptionLabel('android')).toBe(word);
  expect(surveyOptionLabel('ios')).toBe('iPhone-appen');
  platform.restore();
});

it('fremdriften, tiden og anslaget', () => {
  expect(surveyProgress(8, 12)).toBe('Spørsmål 9 av 12');
  expect(LEAGUE_SURVEY.questions.map((_q, i) => surveyTimeLeft(i))).toEqual([
    'Omtrent 3 min igjen',
    'Omtrent 3 min igjen',
    'Omtrent 2 min igjen',
    'Omtrent 2 min igjen',
    'Omtrent 2 min igjen',
    'Omtrent 2 min igjen',
    'Omtrent 2 min igjen',
    'Omtrent 1 min igjen',
    'Omtrent 1 min igjen',
    'Omtrent 1 min igjen',
    'Under 1 min igjen',
    'Under 1 min igjen',
  ]);
  expect(surveyEstimate()).toBe('Det tar omtrent 3 minutter.');
});

it('fristen er dagen i Norge, uansett telefonens klokke', () => {
  // 11. april kl. 23:59 i Oslo.
  const closesAt = '2027-04-11T21:59:59.000Z';
  expect(surveyCardBody(12, closesAt)).toBe(
    '12 spørsmål om ligaen og Tørny. Det tar omtrent 3 minutter. Du kan svare til 11. april.',
  );
  expect(surveyClosedBody(closesAt)).toBe('Det stengte 11. april.');
  expect(surveyNotNowHint(closesAt)).toBe('Du kan svare til 11. april. Du finner skjemaet i innboksen i Tørny.');
});

it('uten et svar fra serveren påstår ikke teksten at ingenting ble lagret', () => {
  for (const reason of ['offline', 'network', 'save_failed'] as const) {
    expect(describeSurveySendFailure(reason)).toBe('Vi fikk ikke bekreftet at svarene ble lagret. Prøv igjen.');
  }
  expect(describeSurveySendFailure('unauthorized')).toBe(
    'Svarene ble ikke lagret. Prøv igjen. Hjelper det ikke, må du logge inn og svare på nytt.',
  );
});
