'use client';

import { useId, useMemo, useState, type ReactNode } from 'react';
import { useTranslations } from 'next-intl';
import { FormSection } from '@/components/ui/FormSection';
import { PillRadio } from '@/components/ui/PillRadio';
import { movedTeeOffIso } from '@/lib/games/moveGameChoices';
import { teeOffQuickPicks } from '@/lib/games/teeOffQuickPicks';

const TODAY = 'today';
const OTHER = 'other';
const NOW = 'now';
const LATER = 'later';

/** The day and the time of a «YYYY-MM-DDTHH:mm» value; empty parts when it is not one. */
function splitTeeOff(value: string): { day: string; time: string } {
  const m = /^(\d{4}-\d{2}-\d{2})T(\d{2}:\d{2})/.exec(value);
  return m ? { day: m[1], time: m[2] } : { day: '', time: '' };
}

/**
 * «TEE-OFF» on «Hvor og når?», after the owner's choice of 17.12 (#3097 PR 4),
 * the same choices as the app's step 3:
 *
 * - With `allowNow` (Kompis and Solo, #2463) the first row is «Nå» and
 *   «Senere». «Nå» hides the date and the time and shows «Dere står på
 *   banen»: the tee-off is set when the game is published
 *   (`resolveTeeOffForSave`), so it travels as BasicsSection's `tee_off_now`
 *   field, never as a time here.
 * - «Dato»: «I dag» or «Annen dag». «Annen dag» opens the browser's date field.
 * - «Tid»: the browser's own time field.
 *
 * The rows show the tee-off that is set, wherever it came from (#2438's
 * Saturday 09:00, a draft, the game being edited): a day other than today
 * marks «Annen dag» with the date in the field. With no tee-off yet (a
 * rematch, #1007) no day is marked, and a lone day or time waits here until
 * the other half is chosen. Nothing here posts: `scheduled_tee_off_at`
 * travels in BasicsSection's hidden field.
 *
 * `teeOffNow` is Oslo's «now» from the server, so the server and the client
 * draw the same «I dag» (defaultTeeOff.ts). With «I dag» chosen, the time
 * field's `min` is that «now»: a nudge, not the rule. The rule is
 * `isTeeOffInPast`, shown as the error under the rows (`teeOffInPast`) and
 * checked again when the server publishes.
 */
export function TeeOffQuickPicks({
  value,
  onChange,
  teeOffNow,
  allowNow = false,
  now = false,
  onNowChange,
  describedBy,
  children,
}: {
  value: string;
  onChange: (next: string) => void;
  teeOffNow: string;
  /** #2463: offer «Nå» / «Senere» first (Kompis and Solo in the wizard). */
  allowNow?: boolean;
  /** #2463: «Nå» is chosen. Only read with `allowNow`. */
  now?: boolean;
  onNowChange?: (next: boolean) => void;
  /** The id of the hint or error under the rows. */
  describedBy?: string;
  /** What stands under the rows: the hint, the error and «Shotgun-start». */
  children?: ReactNode;
}) {
  const t = useTranslations('wizard.sections.basics');
  const today = useMemo(() => teeOffQuickPicks(teeOffNow).days[0] ?? '', [teeOffNow]);

  // A half chosen before the other (only while no tee-off is set).
  const [pending, setPending] = useState({ day: '', time: '' });
  const [otherDayOpen, setOtherDayOpen] = useState(false);
  const nowBoxId = useId();
  const nowChosen = allowNow && now;

  const { day, time } = value ? splitTeeOff(value) : pending;

  function commit(nextDay: string, nextTime: string) {
    const full = nextDay && nextTime && movedTeeOffIso(nextDay, nextTime) ? `${nextDay}T${nextTime}` : '';
    setPending(full ? { day: '', time: '' } : { day: nextDay, time: nextTime });
    if (full !== value) onChange(full);
  }

  const dayChoice = otherDayOpen || (day !== '' && day !== today) ? OTHER : day === today && day !== '' ? TODAY : '';

  const minTime = dayChoice === TODAY ? splitTeeOff(teeOffNow).time || undefined : undefined;

  const fieldClass =
    'mt-2 h-11 w-full min-w-0 appearance-none rounded-xl border border-field-border bg-surface px-3.5 font-sans text-base tabular-nums text-text [&::-webkit-date-and-time-value]:text-left';
  const subLabelClass = 'mt-3 block px-1 font-sans text-[13px] font-semibold leading-[normal] text-text';

  return (
    <FormSection legend={t('teeOffLabel')} variant="bare">
      {allowNow && (
        <div
          role="radiogroup"
          aria-label={t('teeOffLabel')}
          aria-describedby={nowChosen ? nowBoxId : describedBy}
          className="flex flex-wrap gap-2"
        >
          <PillRadio
            value={NOW}
            checked={nowChosen}
            onChange={() => {
              setOtherDayOpen(false);
              setPending({ day: '', time: '' });
              onNowChange?.(true);
            }}
          >
            {t('teeOffNow')}
          </PillRadio>
          <PillRadio value={LATER} checked={!nowChosen} onChange={() => onNowChange?.(false)}>
            {t('teeOffLater')}
          </PillRadio>
        </div>
      )}
      {nowChosen ? (
        <div
          id={nowBoxId}
          data-testid="tee-off-now-box"
          className="mt-3 flex flex-col gap-1 rounded-[14px] bg-primary-soft px-3.5 py-3"
        >
          <p className="font-sans text-[15px] font-semibold leading-[normal] text-primary">
            {t('teeOffNowTitle')}
          </p>
          <p className="font-sans text-[13px] leading-[1.45] text-text">{t('teeOffNowBody')}</p>
        </div>
      ) : (
        <>
          <span id={`${nowBoxId}-date`} className={allowNow ? subLabelClass : `${subLabelClass} mt-0`}>
            {t('dateLabel')}
          </span>
          <div
            role="radiogroup"
            aria-label={t('dateLabel')}
            aria-describedby={describedBy}
            className="mt-1.5 flex flex-wrap gap-2"
          >
            <PillRadio
              value={TODAY}
              checked={dayChoice === TODAY}
              disabled={today === ''}
              onChange={() => {
                setOtherDayOpen(false);
                commit(today, time);
              }}
            >
              {t('today')}
            </PillRadio>
            <PillRadio value={OTHER} checked={dayChoice === OTHER} onChange={() => setOtherDayOpen(true)}>
              {t('otherDay')}
            </PillRadio>
          </div>
          {dayChoice === OTHER && (
            <input
              type="date"
              aria-label={t('otherDayInput')}
              data-testid="tee-off-other-day"
              value={day}
              min={today || undefined}
              onChange={(e) => commit(e.target.value, time)}
              className={fieldClass}
            />
          )}

          <label className={subLabelClass}>
            {t('timeLabel')}
            <input
              type="time"
              aria-label={t('otherTimeInput')}
              aria-describedby={describedBy}
              data-testid="tee-off-time"
              value={time}
              min={minTime}
              step={60}
              onChange={(e) => commit(day, e.target.value)}
              className={`${fieldClass} font-normal`}
            />
          </label>
        </>
      )}
      {children}
    </FormSection>
  );
}
