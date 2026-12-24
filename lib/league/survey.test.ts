import { describe, expect, it } from 'vitest';
import { LEAGUE_SURVEY, SURVEY_TEXT_MAX, parseSurveyAnswers, surveyStateFor } from './survey';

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
