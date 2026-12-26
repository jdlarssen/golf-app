import { LEAGUE_SURVEY, type SurveyQuestionKey } from './survey';

/**
 * The answers as the admin reads them (#3044): per question, never per player.
 * No id and no row leaves this function, and every question sorts its own texts,
 * so two answers from the same player are never seen as a pair.
 */

type Count<V> = { value: V; count: number };

export type SurveyQuestionResult =
  | {
      key: SurveyQuestionKey;
      kind: 'scale';
      answered: number;
      /** Of the number answers, unrounded. `null` when there are none. */
      average: number | null;
      counts: Count<number>[];
      optOut: Count<string> | null;
    }
  | { key: SurveyQuestionKey; kind: 'choice'; answered: number; counts: Count<string>[] }
  | { key: SurveyQuestionKey; kind: 'text'; answered: number; texts: string[] };

export function buildSurveyResults(
  rows: ReadonlyArray<{ answers: Readonly<Record<string, unknown>> }>,
): SurveyQuestionResult[] {
  return LEAGUE_SURVEY.questions.map((question): SurveyQuestionResult => {
    const { key } = question;
    const values = rows.map((row) => row.answers[key]);
    const countOf = <V>(value: V): Count<V> => ({ value, count: values.filter((v) => v === value).length });
    const total = (counts: Count<unknown>[]) => counts.reduce((sum, c) => sum + c.count, 0);

    switch (question.kind) {
      case 'scale': {
        const steps = Array.from({ length: question.max - question.min + 1 }, (_, i) => question.min + i);
        const counts = steps.map(countOf);
        const optOut = question.optOut === undefined ? null : countOf<string>(question.optOut);
        const numbers = total(counts);
        const sum = counts.reduce((acc, c) => acc + c.value * c.count, 0);
        return {
          key,
          kind: 'scale',
          answered: numbers + (optOut?.count ?? 0),
          average: numbers === 0 ? null : sum / numbers,
          counts,
          optOut,
        };
      }
      case 'choice': {
        const counts = question.options.map(countOf);
        return { key, kind: 'choice', answered: total(counts), counts };
      }
      case 'text': {
        // Alphabetical, per question. Any order shared by the questions would put a
        // player's texts on the same place in every list.
        const texts = values
          .filter((v): v is string => typeof v === 'string')
          .sort((a, b) => a.localeCompare(b, 'nb'));
        return { key, kind: 'text', answered: texts.length, texts };
      }
    }
  });
}
