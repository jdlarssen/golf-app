'use client';

import { useTranslations } from 'next-intl';
import { useRovingFocus } from '@/hooks/useRovingFocus';
import type { LEAGUE_SURVEY } from '@/lib/league/survey';

type Question = (typeof LEAGUE_SURVEY.questions)[number];
type TileQuestion = Exclude<Question, { kind: 'text' }>;
type Value = number | string;

/**
 * The tiles in a row. The platforms have long names and stand under each other.
 * Six in a row stand closer on a narrow phone, so each is at least 44 px wide.
 */
function columns(question: TileQuestion): string {
  if (question.kind === 'choice') return question.key === 'platform' ? 'grid-cols-1' : 'grid-cols-3';
  return question.max - question.min + 1 > 5 ? 'grid-cols-6 max-[390px]:gap-1' : 'grid-cols-5';
}

/**
 * #3044: one question with fixed answers, as a radio group of tiles: a scale
 * with a word at each end, or a few choices. `SegmentedField` has at most three
 * tiles in a row and carries its own small label; the look is the same.
 */
export function SurveyTiles({
  question,
  labelledBy,
  value,
  onChange,
}: {
  question: TileQuestion;
  /** The id of the question's heading. */
  labelledBy: string;
  value: Value | undefined;
  onChange: (value: Value) => void;
}) {
  const t = useTranslations('leagueSurvey');
  const isScale = question.kind === 'scale';
  const tiles: readonly Value[] = isScale
    ? Array.from({ length: question.max - question.min + 1 }, (_, i) => question.min + i)
    : question.options;
  const optOut = isScale ? question.optOut : undefined;
  const values = optOut === undefined ? tiles : [...tiles, optOut];
  const rovingProps = useRovingFocus(values, value, onChange);
  const endsId = `${labelledBy}-ends`;

  const tile = (option: Value, i: number) => (
    <button
      key={option}
      {...rovingProps(i)}
      type="button"
      role="radio"
      aria-checked={value === option}
      onClick={() => onChange(option)}
      className={`flex min-h-[44px] items-center justify-center rounded-xl border px-1 font-sans text-[15px] tabular-nums transition-colors duration-150 ${
        value === option
          ? 'border-primary bg-primary-soft font-semibold text-text shadow-[inset_0_0_0_1px_var(--primary)]'
          : 'border-border bg-surface text-muted hover:bg-primary-soft/60 hover:text-text'
      }`}
    >
      {typeof option === 'number' ? option : t(`options.${option}` as Parameters<typeof t>[0])}
    </button>
  );

  return (
    <div role="radiogroup" aria-labelledby={labelledBy} aria-describedby={isScale ? endsId : undefined}>
      <div className={`grid gap-2 ${columns(question)}`}>{tiles.map(tile)}</div>
      {isScale && (
        <div id={endsId} className="mt-1.5 flex justify-between text-xs text-muted">
          <span>{t(`ends.${question.key}.low` as Parameters<typeof t>[0])}</span>{' '}
          <span>{t(`ends.${question.key}.high` as Parameters<typeof t>[0])}</span>
        </div>
      )}
      {optOut !== undefined && <div className="mt-2.5 grid">{tile(optOut, tiles.length)}</div>}
    </div>
  );
}
