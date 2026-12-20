'use client';

import { useState } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { SearchField } from '@/components/ui/SearchField';
import { SectionError } from '@/components/ui/SectionError';
import { SmartLink } from '@/components/ui/SmartLink';
import { LinkButton } from '@/components/ui/Button';
import { RoomGroupHeading } from '@/components/games/ArrangedRoundsView';
import { ChevronRightIcon } from '@/components/icons';
import type { AppLocale } from '@/i18n/routing';
import {
  formatShortOsloDateWithYearLocale,
  formatShortOsloDayMonthLocale,
} from '@/lib/i18n/format';
import {
  filterCourses,
  type KlubbhusCourse,
  type KlubbhusCourses,
} from '@/lib/courses/klubbhusCourses';
import { withKlubbhusOrigin } from '@/lib/url/klubbhusOrigin';

/** One row as the list draws it. `fix` replaces the chevron with «Rett banen». */
type Row = { key: string; href: string; name: string; line: string; fix?: string };

/**
 * The Baner list in Klubbhuset (#2495, artboard `Klubbhus-forslag-baner-*`):
 * the search, «Du har spilt» and «Du har lagt inn», then «Se alle baner →» and
 * «Legg til en bane». Typing swaps the groups for one card of matches over all
 * courses; the search runs here, on the courses the page read once.
 *
 * `courses` is `null` when the read failed (#2490): an error box where the
 * groups stand, with the search and the doors still there.
 */
export function KlubbhusCoursesList({ courses }: { courses: KlubbhusCourses | null }) {
  const t = useTranslations('klubbhuset.courses');
  const locale = useLocale() as AppLocale;
  const [query, setQuery] = useState('');
  const searching = query.trim() !== '';
  const hits = courses && searching ? filterCourses(courses.all, query) : [];

  const size = (c: KlubbhusCourse) => t('size', { holes: c.holeCount, par: c.par });
  const announcement = !courses || !searching
    ? ''
    : hits.length === 0
      ? t('noMatch')
      : t('hitsCount', { count: hits.length });

  return (
    <>
      <div className="px-4 pt-3.5">
        <SearchField
          id="klubbhus-course-search"
          label={t('searchLabel')}
          placeholder={t('searchPlaceholder')}
          value={query}
          onChange={setQuery}
        />
      </div>
      <p className="sr-only" aria-live="polite" data-testid="klubbhus-course-hit-count">
        {announcement}
      </p>

      {courses === null ? (
        <div className="mx-4 pt-[18px]">
          <SectionError testId="klubbhus-courses-error" />
        </div>
      ) : searching ? (
        <CourseGroup
          id="klubbhus-courses-hits"
          label={t('hitsLabel')}
          empty={t('noMatch')}
          testId="hits"
          rows={hits.map((c) => ({ key: c.courseId, href: c.href, name: c.name, line: size(c) }))}
        />
      ) : (
        <>
          <CourseGroup
            id="klubbhus-courses-played"
            label={t('playedLabel')}
            empty={t('playedEmpty')}
            testId="played"
            rows={courses.played.map((c) => ({
              key: c.courseId,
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
            }))}
          />
          <CourseGroup
            id="klubbhus-courses-own"
            label={t('ownLabel')}
            empty={t('ownEmpty')}
            testId="own"
            rows={courses.own.map((c) => ({
              key: c.courseId,
              href: c.href,
              name: c.name,
              line: `${size(c)} · ${t('addedOn', { date: formatShortOsloDayMonthLocale(c.createdAt, locale) })}`,
              fix: t('fix'),
            }))}
          />
        </>
      )}

      <div className="px-5 pt-2">
        <SmartLink
          href="/baner"
          data-testid="klubbhus-courses-all"
          className="inline-flex min-h-11 items-center gap-1 text-sm font-semibold leading-[normal] text-primary"
        >
          {t('seeAll')}
          {/* Inter's latin subset has no →; the artboard falls back to system-ui (#2345). */}
          <span aria-hidden className="font-[system-ui]">→</span>
        </SmartLink>
      </div>
      <div className="px-4 pt-3">
        <LinkButton
          href={withKlubbhusOrigin('/opprett-bane', 'baner')}
          size="large"
          full
          data-testid="klubbhus-course-add"
        >
          {t('add')}
        </LinkButton>
      </div>
    </>
  );
}

/** A label over one card of rows, as the Klubbhus room draws its groups. */
function CourseGroup({
  id,
  label,
  empty,
  testId,
  rows,
}: {
  id: string;
  label: string;
  empty: string;
  testId: 'played' | 'own' | 'hits';
  rows: Row[];
}) {
  return (
    <section aria-labelledby={id} data-testid={`klubbhus-courses-${testId}`}>
      <div className="px-5">
        <RoomGroupHeading id={id}>{label}</RoomGroupHeading>
      </div>
      <ul className="mx-4 overflow-hidden rounded-2xl border border-border bg-surface">
        {rows.length === 0 ? (
          <li
            data-testid={`klubbhus-courses-${testId}-empty`}
            className="flex min-h-[60px] items-center px-3.5 py-2.5 text-[13px] leading-[normal] text-muted"
          >
            {empty}
          </li>
        ) : (
          rows.map((row, i) => (
            <CourseRow key={row.key} row={row} last={i === rows.length - 1} testId={`klubbhus-course-${testId}-row`} />
          ))
        )}
      </ul>
    </section>
  );
}

/**
 * Name over a muted line; the whole row is one link. A course you added ends
 * in «Rett banen» instead of «›», inside the same link, so a screen reader
 * hears one link and the row has one target.
 */
function CourseRow({ row, last, testId }: { row: Row; last: boolean; testId: string }) {
  return (
    <li>
      <SmartLink
        href={row.href}
        data-testid={testId}
        data-course-id={row.key}
        className={`flex min-h-[60px] items-center gap-3 px-3.5 py-2.5 text-text ${last ? '' : 'border-b border-row-divider-warm'}`}
      >
        <span className="min-w-0 grow">
          <span className="block text-[15px] font-semibold leading-[normal]">{row.name}</span>
          <span className="mt-0.5 block text-xs leading-[normal] text-muted">{row.line}</span>
        </span>
        {row.fix ? (
          <span className="flex min-h-11 shrink-0 items-center whitespace-nowrap text-[13px] font-semibold leading-[normal] text-primary">
            {row.fix}
          </span>
        ) : (
          <ChevronRightIcon className="shrink-0 text-muted" />
        )}
      </SmartLink>
    </li>
  );
}
