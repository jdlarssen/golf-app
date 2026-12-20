'use client';

import { useSearchParams } from 'next/navigation';
import { Link } from '@/i18n/navigation';
import { courseFixHref } from '@/lib/courses/rettReturn';
import {
  KLUBBHUS_COURSES_PATH,
  KLUBBHUS_ORIGIN_PARAM,
  klubbhusOrigin,
} from '@/lib/url/klubbhusOrigin';

/** «Rett banen» under the course card (#3104). */
export function CourseFixAnchor({ href, label }: { href: string; label: string }) {
  return (
    <Link
      href={href}
      className="flex min-h-11 items-center justify-center text-[13px] font-semibold leading-[normal] text-primary underline"
      data-testid="course-fix-link"
    >
      {label}
    </Link>
  );
}

/**
 * «Rett banen» stands inside the course, not on the Baner list's rows
 * (owner's answer 20.12, #2495). Opened from that list (`?kilde=baner`), its
 * way back and its receipt lead to the list. The page is static, so the query
 * is read here, behind the page's Suspense, like `CourseBackLink`.
 */
export function CourseFixLink({ slug, label }: { slug: string; label: string }) {
  const fromList = klubbhusOrigin(useSearchParams().get(KLUBBHUS_ORIGIN_PARAM) ?? undefined) === 'baner';
  return <CourseFixAnchor href={courseFixHref(slug, fromList ? KLUBBHUS_COURSES_PATH : undefined)} label={label} />;
}
