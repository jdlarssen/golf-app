import { describe, expect, it } from 'vitest';
import { buildSurveyResults } from './surveyResults';

// Type A (#3044): the answers per question, never per player.

const row = (id: string, answers: Record<string, unknown>) => ({ id, answers });
const of = (rows: ReturnType<typeof row>[], key: string) => buildSurveyResults(rows).find((r) => r.key === key);

describe('buildSurveyResults', () => {
  it('a scale: every step with its count, and the average', () => {
    const rows = [5, 5, 4, 2].map((n, i) => row(`${i}`, { league_satisfaction: n }));
    expect(of(rows, 'league_satisfaction')).toEqual({
      key: 'league_satisfaction',
      kind: 'scale',
      answered: 4,
      average: 4,
      counts: [
        { value: 1, count: 0 },
        { value: 2, count: 1 },
        { value: 3, count: 0 },
        { value: 4, count: 1 },
        { value: 5, count: 2 },
      ],
      optOut: null,
    });
  });

  it('«not done» is counted beside the scale and stays out of the average', () => {
    const rows = [row('a', { marker_ease: 'not_done' }), row('b', { marker_ease: 2 }), row('c', { marker_ease: 3 })];
    expect(of(rows, 'marker_ease')).toMatchObject({ answered: 3, average: 2.5, optOut: { value: 'not_done', count: 1 } });
  });

  it('no number answers: no average, not 0', () => {
    expect(of([row('a', { marker_ease: 'not_done' })], 'marker_ease')).toMatchObject({ answered: 1, average: null });
    expect(of([], 'recommend')).toMatchObject({ answered: 0, average: null });
  });

  it('0 on 0–10 counts as an answer', () => {
    expect(of([row('a', { recommend: 0 }), row('b', { recommend: 10 })], 'recommend')).toMatchObject({
      answered: 2,
      average: 5,
    });
  });

  it('a choice: every option with its count', () => {
    const rows = [row('a', { platform: 'ios' }), row('b', { platform: 'web' }), row('c', { platform: 'ios' }), row('d', {})];
    expect(of(rows, 'platform')).toEqual({
      key: 'platform',
      kind: 'choice',
      answered: 3,
      counts: [
        { value: 'ios', count: 2 },
        { value: 'android', count: 0 },
        { value: 'web', count: 1 },
      ],
    });
  });

  // One order for the whole form, whichever it is, puts a player's texts on the
  // same place under every question: know one, and you can read the rest.
  it('each question sorts its own texts, so a place in one list says nothing about the next', () => {
    const rows = [
      row('a', { league_best: 'Tabellen', league_better: 'Alt var bra', annoyances: 'Nei' }),
      row('b', { league_best: 'Å spille', league_better: 'Kortere runder', annoyances: 'Batteriet' }),
      row('c', { league_best: 'Gjengen', league_better: 'Flere baner', annoyances: 'Åpningstida' }),
    ];
    const texts = (key: string, from = rows) => (of(from, key) as { texts: string[] }).texts;
    expect(texts('league_best')).toEqual(['Gjengen', 'Tabellen', 'Å spille']);
    expect(texts('league_better')).toEqual(['Alt var bra', 'Flere baner', 'Kortere runder']);
    expect(texts('annoyances')).toEqual(['Batteriet', 'Nei', 'Åpningstida']);
    // Nor does the order the rows come in show.
    const other = [rows[2]!, rows[0]!, rows[1]!];
    expect(buildSurveyResults(other)).toEqual(buildSurveyResults(rows));
  });

  it('a stored value the question no longer takes is left out', () => {
    const rows = [row('a', { league_satisfaction: 9, platform: 'fax', league_best: 7 }), row('b', { league_satisfaction: 3 })];
    expect(of(rows, 'league_satisfaction')).toMatchObject({ answered: 1, average: 3 });
    expect(of(rows, 'platform')).toMatchObject({ answered: 0 });
    expect(of(rows, 'league_best')).toMatchObject({ answered: 0, texts: [] });
  });

  it('no row id leaves the function', () => {
    const results = buildSurveyResults([row('svar-1', { league_satisfaction: 5, league_best: 'Alt' })]);
    expect(JSON.stringify(results)).not.toContain('svar-1');
  });
});
