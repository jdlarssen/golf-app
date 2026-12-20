'use client';

import { useState } from 'react';
import { SearchField } from '@/components/ui/SearchField';
import { SectionError } from '@/components/ui/SectionError';
import { SmartLink } from '@/components/ui/SmartLink';
import { LinkButton } from '@/components/ui/Button';
import { filterCourses } from '@/lib/courses/klubbhusCourses';
import { withKlubbhusOrigin } from '@/lib/url/klubbhusOrigin';

/**
 * One row as the list draws it: the course's name over its line. `data` puts
 * the row's numbers on the link as data attributes, so the staging oracle
 * checks them without reading Norwegian copy (as the room's rows do).
 */
export type CourseListRow = {
  courseId: string;
  href: string;
  name: string;
  line: string;
  data?: Record<`data-${string}`, string | number>;
};

/** The rows of the three cards; `all` is what the search looks through. */
export type CourseListRows = {
  played: CourseListRow[];
  own: CourseListRow[];
  all: CourseListRow[];
};

export type CourseListLabels = {
  searchLabel: string;
  searchPlaceholder: string;
  playedLabel: string;
  ownLabel: string;
  hitsLabel: string;
  playedEmpty: string;
  ownEmpty: string;
  noMatch: string;
  fix: string;
  seeAll: string;
  add: string;
};

/**
 * The Baner list in Klubbhuset (#2495, artboard `Klubbhus-forslag-baner-*`):
 * the search, «Du har spilt» and «Du har lagt inn», then «Se alle baner →» and
 * «Legg til en bane». Typing swaps the groups for one card of matches over all
 * courses; the search runs here, on the courses the page read once.
 *
 * Every text comes from the page as a prop: the browser gets only the root
 * message namespaces (#2227), and `klubbhuset` is not one of them.
 * `rows` is `null` when the read failed (#2490): an error box where the groups
 * stand, with the search and the doors still there.
 */
export function KlubbhusCoursesList({
  rows,
  labels,
}: {
  rows: CourseListRows | null;
  labels: CourseListLabels;
}) {
  const [query, setQuery] = useState('');
  const searching = query.trim() !== '';
  const hits = rows && searching ? filterCourses(rows.all, query) : [];
  const announcement = !rows || !searching
    ? ''
    : hits.length === 0
      ? labels.noMatch
      : `${labels.hitsLabel}: ${hits.length}`;

  return (
    <>
      <div className="px-4 pt-3.5">
        <SearchField
          id="klubbhus-course-search"
          label={labels.searchLabel}
          placeholder={labels.searchPlaceholder}
          value={query}
          onChange={setQuery}
          size="large"
        />
      </div>
      <p className="sr-only" aria-live="polite" data-testid="klubbhus-course-hit-count">
        {announcement}
      </p>

      {rows === null ? (
        <div className="mx-4 pt-[18px]">
          <SectionError testId="klubbhus-courses-error" />
        </div>
      ) : searching ? (
        <CourseGroup group="hits" label={labels.hitsLabel} empty={labels.noMatch} rows={hits} />
      ) : (
        <>
          <CourseGroup group="played" label={labels.playedLabel} empty={labels.playedEmpty} rows={rows.played} />
          <CourseGroup group="own" label={labels.ownLabel} empty={labels.ownEmpty} rows={rows.own} fix={labels.fix} />
        </>
      )}

      <div className="px-5 pt-2">
        <SmartLink
          href="/baner"
          data-testid="klubbhus-courses-all"
          className="inline-flex min-h-11 items-center text-sm font-semibold leading-[normal] text-primary underline"
        >
          <span>
            {labels.seeAll}{' '}
            {/* Inter's latin subset has no →; the artboard falls back to system-ui (#2345). */}
            <span aria-hidden className="font-[system-ui]">→</span>
          </span>
        </SmartLink>
      </div>
      <div className="px-4 pt-3">
        <LinkButton
          href={withKlubbhusOrigin('/opprett-bane', 'baner')}
          size="large"
          full
          data-testid="klubbhus-course-add"
        >
          {labels.add}
        </LinkButton>
      </div>
    </>
  );
}

/**
 * A label over one card of rows, as the Klubbhus room draws its groups. The
 * label is `RoomGroupHeading`'s markup: that module reads the `klubbhuset`
 * messages, which a client component cannot.
 */
function CourseGroup({
  group,
  label,
  empty,
  rows,
  fix,
}: {
  group: 'played' | 'own' | 'hits';
  label: string;
  empty: string;
  rows: CourseListRow[];
  /** «Rett banen» in place of the chevron. */
  fix?: string;
}) {
  const headingId = `klubbhus-courses-${group}-heading`;
  return (
    <section aria-labelledby={headingId} data-testid={`klubbhus-courses-${group}`}>
      <div className="px-5 pt-[18px] pb-2">
        <h2 id={headingId} className="text-xs font-semibold leading-[normal] text-muted">
          {label}
        </h2>
      </div>
      <ul className="mx-4 overflow-hidden rounded-2xl border border-border bg-surface">
        {rows.length === 0 ? (
          <li
            data-testid={`klubbhus-courses-${group}-empty`}
            className="flex min-h-[60px] items-center px-3.5 py-2.5 text-[13px] leading-[normal] text-muted"
          >
            {empty}
          </li>
        ) : (
          rows.map((row, i) => (
            <CourseRow
              key={row.courseId}
              row={row}
              last={i === rows.length - 1}
              testId={`klubbhus-course-${group}-row`}
              fix={fix}
              // Matches mount and unmount with every keystroke; prefetching each
              // one would fire a request per row while you type. SmartLink still
              // prefetches on touch.
              prefetch={group === 'hits' ? false : undefined}
            />
          ))
        )}
      </ul>
    </section>
  );
}

/**
 * Name over a muted line; the whole row is one link. A course you added ends
 * in «Rett banen» instead of «›», inside the same link, so a screen reader
 * hears one link and the row has one target. «›» is the artboard's glyph, and
 * «Rett banen» is underlined like the artboard's «Meld feil» link.
 */
function CourseRow({
  row,
  last,
  testId,
  fix,
  prefetch,
}: {
  row: CourseListRow;
  last: boolean;
  testId: string;
  fix?: string;
  prefetch?: false;
}) {
  return (
    <li>
      <SmartLink
        href={row.href}
        prefetch={prefetch}
        data-testid={testId}
        data-course-id={row.courseId}
        {...row.data}
        className={`flex min-h-[60px] items-center gap-3 px-3.5 py-2.5 text-text ${last ? '' : 'border-b border-row-divider-warm'}`}
      >
        <span className="min-w-0 grow">
          <span className="block text-[15px] font-semibold leading-[normal]">{row.name}</span>
          <span className="mt-0.5 block text-xs leading-[normal] text-muted">{row.line}</span>
        </span>
        {fix ? (
          <span className="flex min-h-11 shrink-0 items-center whitespace-nowrap text-[13px] font-semibold leading-[normal] text-primary underline">
            {fix}
          </span>
        ) : (
          <span aria-hidden className="shrink-0 text-[18px] leading-[normal] text-muted">
            ›
          </span>
        )}
      </SmartLink>
    </li>
  );
}
