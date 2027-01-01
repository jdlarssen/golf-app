'use client';

import { useId, useMemo, useState, useSyncExternalStore, type ReactNode } from 'react';
import { useTranslations } from 'next-intl';
import { FormSection } from '@/components/ui/FormSection';
import { PillRadio } from '@/components/ui/PillRadio';
import { movedTeeOffIso } from '@/lib/games/moveGameChoices';
import { teeOffNowLocal, teeOffQuickPicks } from '@/lib/games/teeOffQuickPicks';
import { todayTeeOffMinutes } from '@/lib/games/todayTeeOffTime';
import { OSLO_ZONE, formatDateTimeLocalInZone } from '@/lib/format/zoneTime';

const TODAY = 'today';
const OTHER = 'other';
const NOW = 'now';
const LATER = 'later';

/** The day and the time of a «YYYY-MM-DDTHH:mm» value; empty parts when it is not one. */
function splitTeeOff(value: string): { day: string; time: string } {
  const m = /^(\d{4}-\d{2}-\d{2})T(\d{2}:\d{2})/.exec(value);
  return m ? { day: m[1], time: m[2] } : { day: '', time: '' };
}

const pad = (n: number) => String(n).padStart(2, '0');
const toMinutes = (hhmm: string) => Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3, 5));

/**
 * «I dag» with the time that is set (#3097 PR 4, choice B): a time that has
 * passed today moves to the next whole quarter hour after now, read on the
 * round's clock (#3099: `zone`, Oslo for a Norwegian round) when the button is
 * pressed. The rule is `todayTeeOffMinutes`, shared with the app.
 */
function todayTime(time: string, zone: string): string {
  if (!/^\d{2}:\d{2}$/.test(time)) return time;
  const now = (
    zone === OSLO_ZONE
      ? teeOffNowLocal(new Date())
      : formatDateTimeLocalInZone(new Date().toISOString(), zone)
  ).slice(11, 16);
  const minutes = todayTeeOffMinutes(toMinutes(time), toMinutes(now));
  return minutes === null ? time : `${pad(Math.floor(minutes / 60))}:${pad(minutes % 60)}`;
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
 *   «I dag» moves a time that has passed today to the next quarter hour.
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
 * draw the same «I dag» (defaultTeeOff.ts). The time field has no `min`: a
 * browser `min` has no grace and would block a valid save in «Rediger spill»,
 * where the field can sit in a hidden panel. The rule is `isTeeOffInPast`,
 * with its grace, shown as the error under the rows (`teeOffInPast`) and
 * checked again when the server saves.
 *
 * #3099: the day and time are on the clock in `zone` (the device's for a new
 * round, the round's own on an edit). Once hydrated, a zone other than Oslo
 * counts «I dag» on its own calendar.
 */
const subscribeNever = () => () => {};

export function TeeOffQuickPicks({
  value,
  onChange,
  teeOffNow,
  zone,
  allowNow = false,
  now = false,
  onNowChange,
  describedBy,
  children,
}: {
  value: string;
  onChange: (next: string) => void;
  teeOffNow: string;
  /** #3099: the zone the clock is in. */
  zone: string;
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
  // The server's «now» is Oslo's; another zone's today waits for hydration,
  // so the server and the first client render agree.
  const mounted = useSyncExternalStore(subscribeNever, () => true, () => false);
  const localNow =
    mounted && zone !== OSLO_ZONE ? formatDateTimeLocalInZone(new Date().toISOString(), zone) : teeOffNow;
  // #3199: a page left open past midnight learns the new day when «I dag» is pressed.
  const [pressedDay, setPressedDay] = useState('');
  const localDay = pressedDay || localNow.slice(0, 10);
  const today = useMemo(() => teeOffQuickPicks(localDay).days[0] ?? '', [localDay]);

  // A half chosen before the other (only while no tee-off is set).
  const [pending, setPending] = useState({ day: '', time: '' });
  const [otherDayOpen, setOtherDayOpen] = useState(false);
  const nowBoxId = useId();
  const nowChosen = allowNow && now;

  const { day, time } = value ? splitTeeOff(value) : pending;

  function commit(nextDay: string, nextTime: string) {
    const full = nextDay && nextTime && movedTeeOffIso(nextDay, nextTime, zone) ? `${nextDay}T${nextTime}` : '';
    setPending(full ? { day: '', time: '' } : { day: nextDay, time: nextTime });
    if (full !== value) onChange(full);
  }

  const dayChoice = otherDayOpen || (day !== '' && day !== today) ? OTHER : day === today && day !== '' ? TODAY : '';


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
              // Every press counts, also on the chosen pill: yesterday's «I dag» is not today's.
              onChange={() => {}}
              onClick={() => {
                const pressed = formatDateTimeLocalInZone(new Date().toISOString(), zone).slice(0, 10);
                setPressedDay(pressed);
                setOtherDayOpen(false);
                commit(pressed, todayTime(time, zone));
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
