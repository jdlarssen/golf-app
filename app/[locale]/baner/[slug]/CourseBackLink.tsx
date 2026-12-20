'use client';

import { useSearchParams } from 'next/navigation';
import { SmartLink } from '@/components/ui/SmartLink';
import {
  KLUBBHUS_COURSES_PATH,
  KLUBBHUS_ORIGIN_PARAM,
  klubbhusBackHref,
} from '@/lib/url/klubbhusOrigin';

/** The arrow in the green top, as the course card draws it. */
export function CourseBackArrow({ href, label }: { href: string; label: string }) {
  return (
    <SmartLink
      href={href}
      aria-label={label}
      data-testid="course-back"
      className="flex size-11 items-center justify-center text-on-strong"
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
  );
}

/**
 * The course page's way back (#2495): to the Baner list in Klubbhuset when
 * you came from there (`?kilde=baner`), else to /baner. The page is static
 * (`generateStaticParams`), so the query is read here, in the browser, behind
 * the page's Suspense: the prerendered page keeps the /baner arrow and its
 * metadata, and only this arrow follows the address.
 */
export function CourseBackLink({
  labels,
}: {
  labels: { list: string; courses: string; clubhouse: string };
}) {
  const href = klubbhusBackHref(useSearchParams().get(KLUBBHUS_ORIGIN_PARAM) ?? undefined, '/baner');
  const label =
    href === KLUBBHUS_COURSES_PATH ? labels.courses : href === '/admin' ? labels.clubhouse : labels.list;
  return <CourseBackArrow href={href} label={label} />;
}
