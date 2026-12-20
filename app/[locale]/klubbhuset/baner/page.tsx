import { getLocale, getTranslations } from 'next-intl/server';
import { getServerClient } from '@/lib/supabase/server';
import { getRoleContext } from '@/lib/admin/auth';
import { AppShell } from '@/components/ui/AppShell';
import { Kicker } from '@/components/ui/Kicker';
import { SmartLink } from '@/components/ui/SmartLink';
import type { AppLocale } from '@/i18n/routing';
import {
  formatShortOsloDateWithYearLocale,
  formatShortOsloDayMonthLocale,
} from '@/lib/i18n/format';
import { getKlubbhusCourses } from '@/lib/courses/getKlubbhusCourses';
import type { KlubbhusCourse } from '@/lib/courses/klubbhusCourses';
import { osloDay } from '@/lib/wizard/recentCourseCards';
import { KlubbhusCoursesList, type CourseListRows } from './KlubbhusCoursesList';

/**
 * Baner in Klubbhuset (#2495, artboard `Klubbhus-forslag-baner-lys/-natt`):
 * the Verktøy row in the room opens this list instead of the form for a new
 * course. The courses you played, the ones you added, a search over all of
 * them, the public list and «Legg til en bane», which comes back here
 * (owner's answer 20.12). «Rett banen» stands inside the course, not on the
 * rows (owner's answer 20.12).
 *
 * Under the Klubbhuset bottom-nav tab, so the arrow goes back to the room.
 * The top is the artboard's, as on /profile/venner: a 44 px arrow, the kicker
 * and the title, not TopBar's 32 px «‹». The rows' lines are written here, so
 * the list gets them as text (`KlubbhusCoursesList`).
 */
export default async function KlubbhusBanerPage() {
  const [t, tNav, tRoom, locale] = await Promise.all([
    getTranslations('klubbhuset.courses'),
    getTranslations('nav'),
    getTranslations('klubbhuset'),
    getLocale() as Promise<AppLocale>,
  ]);
  const supabase = await getServerClient();
  const { userId } = await getRoleContext(supabase);

  let rows: CourseListRows | null = null;
  try {
    const courses = await getKlubbhusCourses(supabase, userId, osloDay(new Date()));
    const size = (c: KlubbhusCourse) => t('size', { holes: c.holeCount, par: c.par });
    rows = {
      played: courses.played.map((c) => ({
        courseId: c.courseId,
        href: c.href,
        name: c.name,
        line: [
          size(c),
          c.roundsThisYear > 0
            ? t('roundsThisYear', { count: c.roundsThisYear })
            : c.lastPlayedAt
              ? t('lastPlayed', { date: formatShortOsloDateWithYearLocale(c.lastPlayedAt, locale) })
              : null,
        ]
          .filter(Boolean)
          .join(' · '),
        data: { 'data-rounds-this-year': c.roundsThisYear, 'data-last-played': c.lastPlayedAt ?? '' },
      })),
      own: courses.own.map((c) => ({
        courseId: c.courseId,
        href: c.href,
        name: c.name,
        line: `${size(c)} · ${t('addedOn', { date: formatShortOsloDayMonthLocale(c.createdAt, locale) })}`,
        data: { 'data-created-at': c.createdAt },
      })),
      all: courses.all.map((c) => ({ courseId: c.courseId, href: c.href, name: c.name, line: size(c) })),
    };
  } catch (error) {
    // A failed read is not «no courses» (#2490).
    console.error('[klubbhusCourses]', error);
  }

  return (
    <AppShell flush>
      <div className="leading-[normal]">
        <div className="flex items-center justify-between px-2 pt-2">
          <SmartLink
            href="/admin"
            aria-label={tNav('backToClubhouse')}
            data-testid="klubbhus-courses-back"
            className="flex size-11 items-center justify-center text-text"
          >
            <svg
              aria-hidden
              width="20"
              height="20"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <path d="M15 18l-6-6 6-6" />
            </svg>
          </SmartLink>
          <Kicker>{tRoom('kicker')}</Kicker>
          <span aria-hidden className="w-11" />
        </div>

        <div className="px-5 pt-3.5">
          <h1 className="font-serif text-[26px] font-medium leading-[1.15] text-text">{t('title')}</h1>
          <p className="mt-1 text-[13px] text-muted">{t('subtitle')}</p>
        </div>

        <KlubbhusCoursesList
          rows={rows}
          labels={{
            searchLabel: t('searchLabel'),
            searchPlaceholder: t('searchPlaceholder'),
            playedLabel: t('playedLabel'),
            ownLabel: t('ownLabel'),
            hitsLabel: t('hitsLabel'),
            playedEmpty: t('playedEmpty'),
            ownEmpty: t('ownEmpty'),
            noMatch: t('noMatch'),
            seeAll: t('seeAll'),
            add: t('add'),
          }}
        />
      </div>
    </AppShell>
  );
}
