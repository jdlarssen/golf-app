'use client';

import { useState } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import type { AppLocale } from '@/i18n/routing';
import { BottomSheet } from '@/components/ui/BottomSheet';
import { TEE_DOT_CLASS, teeDotColor } from '@/lib/courses/teeColors';
import { getRatingForGender, type TeeGender } from '@/lib/games/teeRating';
import { formatNumber } from '@/lib/i18n/format';
import { calculateCourseHandicap } from '@/lib/scoring/courseHandicap';
import type { CourseOption, PlayerOption } from '../GameForm';
import type { GameFormState } from '../useGameFormState';

type Tee = CourseOption['tee_boxes'][number];
type Category = 'M' | 'D' | 'J';

const CATEGORIES: readonly Category[] = ['M', 'D', 'J'];
const CATEGORY_GENDER: Record<Category, TeeGender> = { M: 'mens', D: 'ladies', J: 'juniors' };
const CATEGORY_KEY = { M: 'categoryMens', D: 'categoryLadies', J: 'categoryJuniors' } as const;

/** The 12 px tee dot; a tee whose colour is unknown gets the neutral one. */
function Dot({ tee }: { tee: Tee }) {
  const color = teeDotColor({ color: tee.color ?? null, name: tee.name });
  return (
    <span
      aria-hidden="true"
      data-tee-dot={color ?? 'none'}
      className={`inline-block size-3 shrink-0 rounded-full shadow-[0_0_0_1px_rgb(0_0_0/0.25)] ${color ? TEE_DOT_CLASS[color] : 'bg-tee-none'}`}
    />
  );
}

/**
 * #3105: the two chips on a player's row, as the owner asked for 18.12 («et
 * tegn for "tee" og et tegn for "mann/dame/junior" som man kan trykke på»).
 * The tee chip shows the tee the player plays from and turns forest green
 * when it is not the round's; the category chip shows Herre, Dame or Junior.
 * A tap opens a bottom sheet with the choices and the course handicap the
 * choice gives. The tee chip only shows when the course has more than one tee
 * and the round's tee is chosen: otherwise there is nothing to choose.
 *
 * The chips post nothing: `PlayerTeeChoiceInputs` sends both values from the
 * form state, mounted outside every step (#1011). The category chip replaces
 * the M/D/J buttons (#2240, #2321) and keeps their rule: a category the tee
 * has no rating for cannot be chosen.
 */
export function PlayerTeeChips({
  pid,
  player,
  name,
  state,
}: {
  pid: string;
  player: PlayerOption;
  /** The name the sheet titles use («Kari N. spiller fra»). */
  name: string;
  state: Pick<
    GameFormState,
    | 'availableTees'
    | 'selectedTeeBox'
    | 'playerTeeFor'
    | 'teeChoiceFor'
    | 'teeGenderAvailabilityFor'
    | 'setPlayerTeeBox'
    | 'setPlayerCategory'
  >;
}) {
  const t = useTranslations('wizard.sections.teams');
  const locale = useLocale() as AppLocale;
  const [open, setOpen] = useState<'tee' | 'category' | null>(null);

  const roundTee = state.selectedTeeBox;
  const tee = state.playerTeeFor(pid);
  const category = state.teeChoiceFor(pid);
  const availability = state.teeGenderAvailabilityFor(pid);
  const deviates = tee !== null && roundTee !== null && tee.id !== roundTee.id;
  const showTeeChip = roundTee !== null && state.availableTees.length > 1;

  const ratingText = (on: Tee, c: Category) => {
    const rating = on.ratings ? getRatingForGender(on.ratings, CATEGORY_GENDER[c]) : null;
    if (rating) {
      return t('ratingLine', {
        cr: formatNumber(rating.courseRating, locale, { minimumFractionDigits: 1, maximumFractionDigits: 1 }),
        slope: rating.slope,
      });
    }
    const rated = c === 'M' ? on.has_mens : c === 'D' ? on.has_ladies : on.has_juniors;
    return rated ? null : t('ratingMissing');
  };
  // The course handicap (100 %) the player gets from a tee in a category.
  // Null for a pending player (no index yet) or a tee without numbers.
  const courseHandicapOn = (on: Tee | null, c: Category) => {
    if (!on?.ratings || player.pending) return null;
    const rating = getRatingForGender(on.ratings, CATEGORY_GENDER[c]);
    if (!rating) return null;
    return calculateCourseHandicap({ hcpIndex: player.hcp_index, ...rating });
  };
  const handicapLine = () => {
    const ch = courseHandicapOn(tee, category);
    if (ch === null) return null;
    const roundCh = deviates ? courseHandicapOn(roundTee, category) : null;
    return roundCh !== null && roundTee
      ? t('courseHandicapLineFrom', { ch, tee: roundTee.name, roundCh })
      : t('courseHandicapLine', { ch });
  };

  const chip = 'flex h-11 min-w-11 items-center justify-center gap-2 rounded-xl px-3 font-sans text-sm leading-[normal] text-text transition-colors';
  const neutral = 'border border-border bg-surface hover:bg-primary-soft';
  const option = 'flex min-h-11 w-full items-center gap-2.5 rounded-xl px-3 py-2.5 text-left font-sans text-[15px] leading-[normal] text-text';
  const close = () => setOpen(null);
  const line = open ? handicapLine() : null;

  return (
    <div className="flex shrink-0 gap-1.5">
      {showTeeChip && tee && (
        <button
          type="button"
          data-testid={`tee-chip-${pid}`}
          data-deviates={deviates ? 'true' : 'false'}
          aria-haspopup="dialog"
          aria-label={t('teeChipAria', { name, tee: tee.name })}
          onClick={() => setOpen('tee')}
          className={`${chip} max-w-[9.5rem] ${deviates ? 'border border-primary bg-primary-soft font-semibold' : neutral}`}
        >
          <Dot tee={tee} />
          <span className="min-w-0 truncate">{tee.name}</span>
        </button>
      )}
      <button
        type="button"
        data-testid={`category-chip-${pid}`}
        aria-haspopup="dialog"
        aria-label={t('categoryChipAria', { name, category: t(CATEGORY_KEY[category]) })}
        onClick={() => setOpen('category')}
        className={`${chip} ${neutral}`}
      >
        {t(CATEGORY_KEY[category])}
      </button>

      <BottomSheet
        open={open === 'tee'}
        title={t('teeSheetTitle', { name })}
        onClose={close}
        doneLabel={t('sheetDone')}
        closeLabel={t('sheetClose')}
      >
        <div className="flex flex-col gap-1.5" role="radiogroup" aria-label={t('teeSheetTitle', { name })}>
          {state.availableTees.map((choice) => {
            const selected = choice.id === tee?.id;
            const rating = ratingText(choice, category);
            return (
              <button
                key={choice.id}
                type="button"
                role="radio"
                aria-checked={selected}
                data-testid={`tee-option-${choice.id}`}
                onClick={() => state.setPlayerTeeBox(pid, choice.id)}
                className={`${option} ${selected ? 'border border-primary bg-surface shadow-[0_0_0_1px_var(--color-primary)]' : 'border border-border bg-surface'}`}
              >
                <Dot tee={choice} />
                <span className="min-w-0 flex-1">
                  {choice.name}
                  {choice.id === roundTee?.id && (
                    <span className="text-muted"> · {t('roundTee')}</span>
                  )}
                </span>
                {rating && <span className="shrink-0 text-sm tabular-nums text-muted">{rating}</span>}
              </button>
            );
          })}
        </div>
        {line && <p className="font-sans text-[13px] leading-[1.4] text-muted">{line}</p>}
      </BottomSheet>

      <BottomSheet
        open={open === 'category'}
        title={t('categorySheetTitle', { name })}
        onClose={close}
        doneLabel={t('sheetDone')}
        closeLabel={t('sheetClose')}
      >
        <div className="flex flex-col gap-1.5" role="radiogroup" aria-label={t('categorySheetTitle', { name })}>
          {CATEGORIES.map((c) => {
            const selected = c === category;
            const unavailable = !availability[c];
            const rating = tee ? ratingText(tee, c) : null;
            return (
              <button
                key={c}
                type="button"
                role="radio"
                aria-checked={selected}
                disabled={unavailable}
                title={unavailable ? t('categoryNotRated') : undefined}
                data-testid={`category-option-${c}`}
                // A tap on the one that is already chosen is no choice: on a
                // tee for men only it would keep a lady as Herre on the next tee.
                onClick={() => {
                  if (!selected) state.setPlayerCategory(pid, c);
                }}
                className={`${option} ${
                  unavailable
                    ? 'border border-dashed border-border bg-surface opacity-60'
                    : selected
                      ? 'border border-primary bg-surface shadow-[0_0_0_1px_var(--color-primary)]'
                      : 'border border-border bg-surface'
                }`}
              >
                <span className="min-w-0 flex-1">{t(CATEGORY_KEY[c])}</span>
                {rating && <span className="shrink-0 text-sm tabular-nums text-muted">{rating}</span>}
              </button>
            );
          })}
        </div>
        {(tee || line) && (
          <p className="font-sans text-[13px] leading-[1.4] text-muted">
            {[tee && state.availableTees.length > 1 ? t('categoryNote', { tee: tee.name }) : null, line]
              .filter(Boolean)
              .join(' ')}
          </p>
        )}
      </BottomSheet>
    </div>
  );
}
