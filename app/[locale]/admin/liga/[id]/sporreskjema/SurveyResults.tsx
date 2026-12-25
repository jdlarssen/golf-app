import type { getTranslations } from 'next-intl/server';
import type { AppLocale } from '@/i18n/routing';
import { Card } from '@/components/ui/Card';
import { formatNumber } from '@/lib/i18n/format';
import type { SurveyQuestionResult } from '@/lib/league/surveyResults';

type Translator<N extends 'adminLeagueSurvey' | 'leagueSurvey'> = Awaited<ReturnType<typeof getTranslations<N>>>;

/** The rows of one question with fixed answers: highest number first, then the choices as asked. */
function countRows(result: Exclude<SurveyQuestionResult, { kind: 'text' }>): { value: number | string; count: number }[] {
  if (result.kind === 'choice') return result.counts;
  return [...[...result.counts].reverse(), ...(result.optOut ? [result.optOut] : [])];
}

/** #3044: the answers per question: a bar per number or choice, and the texts as they were written. */
export function SurveyResults({
  results,
  t,
  tSurvey,
  locale,
}: {
  results: readonly SurveyQuestionResult[];
  t: Translator<'adminLeagueSurvey'>;
  tSurvey: Translator<'leagueSurvey'>;
  locale: AppLocale;
}) {
  if (results.length === 0) {
    return (
      <Card>
        <p className="text-sm text-muted" data-testid="survey-no-answers">
          {t('noAnswers')}
        </p>
      </Card>
    );
  }
  return (
    <Card className="px-5 py-5 sm:px-5 sm:py-5">
      <ul className="space-y-8">
        {results.map((result) => (
          <li key={result.key} data-testid={`survey-result-${result.key}`}>
            <div className="mb-3 flex justify-between gap-3">
              <h3 className="font-sans text-[15px] font-semibold leading-[1.4] text-text">
                {tSurvey(`questions.${result.key}`)}
              </h3>
              {result.kind === 'scale' && result.average !== null && (
                <p className="whitespace-nowrap text-[13px] text-muted">
                  {t('average')}{' '}
                  <span className="font-serif text-lg font-semibold tabular-nums text-text">
                    {formatNumber(result.average, locale, { minimumFractionDigits: 1, maximumFractionDigits: 1 })}
                  </span>
                </p>
              )}
            </div>
            {result.answered === 0 ? (
              <p className="text-sm text-muted">{t('noAnswers')}</p>
            ) : result.kind === 'text' ? (
              <ul className="divide-y divide-border">
                {result.texts.map((text, i) => (
                  <li key={i} className="whitespace-pre-wrap break-words py-2.5 text-sm text-text first:pt-0 last:pb-0">
                    {text}
                  </li>
                ))}
              </ul>
            ) : (
              <dl className="grid grid-cols-[minmax(4.5rem,max-content)_minmax(0,1fr)_auto] items-center gap-x-2.5 gap-y-1 text-[13px] tabular-nums">
                {countRows(result).map(({ value, count }) => (
                  <div key={value} className="contents">
                    <dt className="text-muted">
                      {typeof value === 'number' ? value : tSurvey(`options.${value}` as Parameters<typeof tSurvey>[0])}
                    </dt>
                    <dd className="contents">
                      <span aria-hidden className="h-2.5 rounded-full bg-surface-2">
                        <span
                          className="block h-2.5 rounded-full bg-primary"
                          style={{ width: `${(count / result.answered) * 100}%` }}
                        />
                      </span>
                      <span className="text-right text-text">{count}</span>
                    </dd>
                  </div>
                ))}
              </dl>
            )}
          </li>
        ))}
      </ul>
    </Card>
  );
}
