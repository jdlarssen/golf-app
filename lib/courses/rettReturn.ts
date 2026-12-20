import { KLUBBHUS_COURSES_PATH } from '@/lib/url/klubbhusOrigin';

/**
 * Which way the «Rett banen» receipt offers (#3104, #2495). `next` wins: the
 * Baner list in Klubbhuset («Tilbake til banene») or else the wizard
 * («Tilbake til spillet»). Without `next`, the course page where it exists,
 * else a round on the course. Pure (Type A); the page maps it to copy.
 */
export type RettReceiptLabel = 'backToCourses' | 'backToGame' | 'backToCourse' | 'toWizard';

/**
 * «Rett banen» for a course. With `next` (the Baner list, #2495) the page's
 * way back and its receipt lead there; without it the page finds its own.
 */
export function courseFixHref(slug: string, next?: string): string {
  const path = `/baner/${encodeURIComponent(slug)}/rett`;
  return next ? `${path}?next=${encodeURIComponent(next)}` : path;
}

/** `next` is the Baner list, with or without a query. */
function isCoursesList(next: string): boolean {
  return next === KLUBBHUS_COURSES_PATH || next.startsWith(`${KLUBBHUS_COURSES_PATH}?`);
}

export function receiptLabelFor(next: string | null, coursePage: string | null): RettReceiptLabel {
  if (next) return isCoursesList(next) ? 'backToCourses' : 'backToGame';
  return coursePage ? 'backToCourse' : 'toWizard';
}
