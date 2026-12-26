import { describe, expect, it } from 'vitest';
import en from '@/messages/en.json';
import no from '@/messages/no.json';
import {
  LEAGUE_SURVEY,
  SURVEY_MIN_ANSWERS,
  SURVEY_MINUTES,
  SURVEY_TEXT_MAX,
  parseSurveyAnswers,
  surveyMinutesLeft,
  surveyStateFor,
  surveysToOpen,
} from './survey';

// Type A (#3044): what an answer may hold, and what a player meets.

const ALL = {
  league_satisfaction: 5,
  league_best: 'Rundene i simulatoren',
  league_better: 'Flere kvelder',
  scoring_ease: 4,
  marker_ease: 'not_done',
  table_value: 3,
  annoyances: 'Nei',
  use_outdoors: 'maybe',
  use_again: 'At vennene er med',
  next_winter: 'yes',
  recommend: 0,
  platform: 'web',
};

describe('LEAGUE_SURVEY', () => {
  it('has the twelve questions in order, and only the first is required', () => {
    expect(LEAGUE_SURVEY.questions.map((q) => q.key)).toEqual(Object.keys(ALL));
    expect(LEAGUE_SURVEY.questions.filter((q) => q.required).map((q) => q.key)).toEqual(['league_satisfaction']);
  });

  it('asks for both numbers or choices and free text (the owner, 24.12)', () => {
    const texts = LEAGUE_SURVEY.questions.filter((q) => q.kind === 'text').length;
    expect({ texts, measured: LEAGUE_SURVEY.questions.length - texts }).toEqual({ texts: 4, measured: 8 });
  });
});

describe('surveyMinutesLeft', () => {
  it('starts at the estimate, never rises, and ends under a minute', () => {
    const left = LEAGUE_SURVEY.questions.map((_, i) => surveyMinutesLeft(i));
    expect(left).toEqual([3, 3, 2, 2, 2, 2, 2, 1, 1, 1, 0, 0]);
    expect(SURVEY_MINUTES).toBe(3);
  });
});

// The texts are looked up by key at runtime, so a missing one would only show on the screen.
describe.each([
  ['no', no.leagueSurvey],
  ['en', en.leagueSurvey],
])('the texts in %s', (_locale, texts) => {
  it('has every question, every end of a scale and every option, and nothing else', () => {
    const { questions } = LEAGUE_SURVEY;
    const options = questions.flatMap((q) =>
      q.kind === 'choice' ? q.options : q.kind === 'scale' && q.optOut ? [q.optOut] : [],
    );
    expect(Object.keys(texts.questions)).toEqual(questions.map((q) => q.key));
    expect(Object.keys(texts.ends)).toEqual(questions.filter((q) => q.kind === 'scale').map((q) => q.key));
    expect(Object.keys(texts.options).sort()).toEqual([...new Set(options)].sort());
  });
});

describe('parseSurveyAnswers', () => {
  it('takes every answer', () => {
    expect(parseSurveyAnswers(ALL)).toEqual({ ok: true, answers: ALL });
  });

  it('takes the first question alone', () => {
    expect(parseSurveyAnswers({ league_satisfaction: 1 })).toEqual({ ok: true, answers: { league_satisfaction: 1 } });
  });

  it.each([
    ['nothing', {}],
    ['everything but the first question', { ...ALL, league_satisfaction: undefined }],
  ])('refuses %s', (_name, raw) => {
    expect(parseSurveyAnswers(raw)).toEqual({ ok: false, error: 'required_missing' });
  });

  it.each([
    ['null', null],
    ['a list', [5]],
    ['a string', 'league_satisfaction'],
    ['an unknown key', { ...ALL, name: 'Kari' }],
    ['a key every object has', { ...ALL, constructor: 1 }],
    ['0 on 1–5', { league_satisfaction: 0 }],
    ['6 on 1–5', { league_satisfaction: 6 }],
    ['a half', { league_satisfaction: 4.5 }],
    ['a number as text', { league_satisfaction: '4' }],
    ['11 on 0–10', { ...ALL, recommend: 11 }],
    ['«not done» where it is not offered', { ...ALL, scoring_ease: 'not_done' }],
    ['a choice that is not on the list', { ...ALL, use_outdoors: 'often' }],
    ['a number as free text', { ...ALL, league_best: 5 }],
    ['null as an answer', { ...ALL, league_best: null }],
  ])('refuses %s', (_name, raw) => {
    expect(parseSurveyAnswers(raw)).toEqual({ ok: false, error: 'invalid' });
  });

  it('takes 1000 characters and refuses 1001', () => {
    expect(SURVEY_TEXT_MAX).toBe(1000);
    const text = (n: number) => parseSurveyAnswers({ league_satisfaction: 3, league_best: 'a'.repeat(n) });
    expect(text(1000).ok).toBe(true);
    expect(text(1001)).toEqual({ ok: false, error: 'invalid' });
  });

  it('trims a text and leaves out an empty one', () => {
    expect(parseSurveyAnswers({ league_satisfaction: 3, league_best: '  Bra \n', annoyances: ' \n ' })).toEqual({
      ok: true,
      answers: { league_satisfaction: 3, league_best: 'Bra' },
    });
  });

  // Postgres takes neither in jsonb, so the answer would never be stored.
  it('drops a NUL and half an emoji, and keeps a whole one', () => {
    expect(parseSurveyAnswers({ league_satisfaction: 3, league_best: 'A\u0000B\ud83d ⛳👍' })).toEqual({
      ok: true,
      answers: { league_satisfaction: 3, league_best: 'AB ⛳👍' },
    });
  });
});

describe('surveyStateFor', () => {
  const NOW = Date.parse('2027-04-01T12:00:00Z');
  const open = { closes_at: '2027-04-11T21:59:00+00:00' };
  const past = { closes_at: '2027-04-01T12:00:00+00:00' };

  it.each([
    ['not sent', null, false, null],
    ['open', open, false, 'open'],
    ['answered', open, true, 'answered'],
    ['at the deadline', past, false, 'closed'],
    ['answered, after the deadline', past, true, 'answered'],
  ] as const)('%s', (_name, survey, answered, expected) => {
    expect(surveyStateFor(survey, answered, NOW)).toBe(expected);
  });
});

describe('what the players are promised', () => {
  it.each([
    ['no', no, `minst ${SURVEY_MIN_ANSWERS} har svart`],
    ['en', en, `at least ${SURVEY_MIN_ANSWERS} have answered`],
  ])('%s: the form, the mail and the privacy page name the limit the code uses', (_locale, messages, limit) => {
    expect(messages.leagueSurvey.privacy).toContain(limit);
    expect(messages.mail.leagueSurvey.privacy).toContain(limit);
    expect(messages.legal.privacy.leagueSurveyBody).toContain(limit);
  });
});

describe('surveysToOpen', () => {
  const NOW = Date.parse('2027-04-02T12:00:00Z');
  const hoursAgo = (hours: number) => new Date(NOW - hours * 3_600_000).toISOString();
  const invite = (league_id: string, closes_at: string, shown_at?: string) => ({ league_id, closes_at, shown_at });

  it('the nearest deadline first, once per league, and never past the deadline', () => {
    const invites = [
      invite('late', '2027-04-20T21:59:59Z'),
      invite('soon', '2027-04-05T21:59:59Z'),
      invite('late', '2027-04-20T21:59:59Z'),
      invite('closed', '2027-04-01T21:59:59Z'),
    ];
    expect(surveysToOpen(invites, NOW)).toEqual(['soon', 'late']);
  });

  it('a league whose questionnaire has been open is out, also with a second first notice', () => {
    const invites = [
      invite('seen', '2027-04-05T21:59:59Z', hoursAgo(30)),
      invite('seen', '2027-04-05T21:59:59Z'),
      invite('other', '2027-04-20T21:59:59Z'),
    ];
    expect(surveysToOpen(invites, NOW)).toEqual(['other']);
  });

  it.each([
    [23.9, []],
    [24, ['other']],
  ])('another one was open %s hours ago', (hours, expected) => {
    const invites = [invite('seen', '2027-04-05T21:59:59Z', hoursAgo(hours)), invite('other', '2027-04-20T21:59:59Z')];
    expect(surveysToOpen(invites, NOW)).toEqual(expected);
  });
});
