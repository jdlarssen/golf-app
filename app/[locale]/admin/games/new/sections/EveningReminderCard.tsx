'use client';

/**
 * #2450 «Minn gjengen på runden»: the switch on step 5 «Klar?» and in «Rediger
 * spill», on from the start. The evening before the round, at
 * PLAYER_REMINDER_HOUR, every player on the list gets a reminder with the time,
 * course, tee and flight (`lib/notifications/playerEveningReminder.ts`).
 *
 * While it is on and the round has a time, «Slik ser den ut» shows the reminder
 * as a player in the first flight gets it, from the same `buildNotificationText`
 * as the inbox and the push, so the two cannot say different things.
 *
 * The switch leaves `name` out: the wizard (`FormDataInputs`) and GameForm post
 * the value through a hidden field, '1' or ''. A checkbox posts nothing when it
 * is off, and a form without the field reads as on (`gamePayload`).
 *
 * Drawn as `Nyttspill-forslag-paminnelse` (row 61 of the design canvas), with
 * the kickers in sentence case like «Gjenta» (no capitals since 31.10).
 */

import { useLocale, useTranslations } from 'next-intl';
import type { AppLocale } from '@/i18n/routing';
import { Kicker } from '@/components/ui/Kicker';
import { SwitchRow } from '@/components/ui/Switch';
import { osloParts } from '@/lib/format/teeOff';
import {
  PLAYER_REMINDER_HOUR,
  summarizeFlightMates,
} from '@/lib/games/eveningBeforeRules';
import type { StartGroup, TeeTimePlayer } from '@/lib/games/flightTeeTimes';
import { buildNotificationText, type NotificationTranslator } from '@/lib/notifications/cardContent';
import { inboxPerson } from '@/lib/notifications/inboxPerson';
import type { NotificationPayload } from '@/lib/notifications/types';
import { displayNameForOthers } from '@/lib/users/displayName';

/** The clock the reminder goes at, «20:00». */
export const REMINDER_TIME = `${String(PLAYER_REMINDER_HOUR).padStart(2, '0')}:00`;

/** A placeholder id: the preview never links anywhere. */
const PREVIEW_GAME_ID = '00000000-0000-4000-8000-000000000000';

type PreviewPlayer = { id: string; name: string | null; nickname: string | null; email?: string };

/**
 * The reminder the first flight's first player would get, or `null` when the
 * round has no time yet. A round that goes out as one group has no flight,
 * and the round's tee. Pure, so the wizard's numbers can be tested.
 */
export function eveningReminderPreview(input: {
  name: string;
  /** The tee-off as ISO, or null («Nå», or no time chosen). */
  teeOffIso: string | null;
  zone: string;
  courseName: string | null;
  roundTeeName: string | null;
  startGroups: readonly StartGroup<TeeTimePlayer>[];
  players: readonly PreviewPlayer[];
  teeNameFor: (userId: string) => string | null;
}): NotificationPayload<'player_evening_reminder'> | null {
  if (!input.teeOffIso) return null;
  const group = input.startGroups[0];
  const [first, ...mates] = group?.players ?? [];
  const shortName = (id: string) => {
    const p = input.players.find((o) => o.id === id);
    return p ? (inboxPerson(displayNameForOthers({ ...p, email: p.email ?? null }))?.short ?? null) : null;
  };
  return {
    game_id: PREVIEW_GAME_ID,
    game_name: input.name.trim() || '…',
    tee_off_at: group?.teeOffAt ?? input.teeOffIso,
    timezone: input.zone,
    course_name: input.courseName,
    tee_name: first ? input.teeNameFor(first.user_id) : input.roundTeeName,
    flight_number: group ? group.group : null,
    ...summarizeFlightMates(mates.map((m) => shortName(m.user_id))),
  };
}

/** The weekday the reminder comes on: the Oslo day before the tee-off, «fre.». */
export function reminderWeekday(teeOffIso: string, locale: AppLocale): string {
  const { year, month, day } = osloParts(new Date(teeOffIso));
  return new Intl.DateTimeFormat(locale === 'no' ? 'nb-NO' : locale, {
    weekday: 'short',
    timeZone: 'UTC',
  }).format(new Date(Date.UTC(year, month, day - 1, 12)));
}

export function EveningReminderCard({
  checked,
  onChange,
  preview,
}: {
  checked: boolean;
  onChange: (next: boolean) => void;
  /** What the reminder says (`eveningReminderPreview`); null hides «Slik ser den ut». */
  preview: NotificationPayload<'player_evening_reminder'> | null;
}) {
  const t = useTranslations('wizard.ready.reminder');
  const tInbox = useTranslations('inbox');
  const locale = useLocale() as AppLocale;
  const text =
    checked && preview
      ? buildNotificationText(
          'player_evening_reminder',
          preview,
          tInbox as unknown as NotificationTranslator,
          locale,
        )
      : null;
  return (
    <>
      <Kicker className="px-1 pt-[18px] pb-2 leading-[normal]">{t('kicker')}</Kicker>
      <div
        data-focus-inset
        data-testid="evening-reminder"
        className="overflow-hidden rounded-2xl border border-border bg-surface"
      >
        <SwitchRow
          snug
          checked={checked}
          onChange={(e) => onChange(e.target.checked)}
          title={t('title')}
          description={t('when', { time: REMINDER_TIME })}
        />
      </div>
      {text && preview && (
        <>
          <Kicker className="px-1 pt-[18px] pb-2 leading-[normal]">{t('previewKicker')}</Kicker>
          <div
            data-testid="evening-reminder-preview"
            className="flex items-start gap-3 rounded-[18px] bg-surface-2 px-3.5 py-3"
          >
            <span
              aria-hidden="true"
              className="flex h-9 w-9 shrink-0 items-center justify-center rounded-[10px] bg-primary font-serif text-lg leading-[normal] font-semibold text-white dark:text-bg"
            >
              T
            </span>
            <span className="min-w-0 flex-1">
              <span className="flex justify-between gap-2 font-sans text-xs leading-[normal] text-muted">
                <span>{t('sender')}</span>
                <span className="tabular-nums">
                  {t('stamp', { weekday: reminderWeekday(preview.tee_off_at, locale), time: REMINDER_TIME })}
                </span>
              </span>
              <span className="mt-0.5 block font-sans text-sm leading-[normal] font-semibold text-text">
                {text.title}
              </span>
              <span className="block font-sans text-[13px] leading-[1.4] text-text">{text.detail}</span>
            </span>
          </div>
        </>
      )}
    </>
  );
}
