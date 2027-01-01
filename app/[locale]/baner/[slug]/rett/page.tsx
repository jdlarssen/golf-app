import { notFound } from 'next/navigation';
import { getLocale, getTranslations } from 'next-intl/server';
import { redirect } from '@/i18n/navigation';
import { AppShell } from '@/components/ui/AppShell';
import { TopBar } from '@/components/ui/TopBar';
import { Card } from '@/components/ui/Card';
import { Banner } from '@/components/ui/Banner';
import { LinkButton } from '@/components/ui/Button';
import { CourseForm } from '@/app/[locale]/admin/courses/CourseForm';
import { getServerClient } from '@/lib/supabase/server';
import { courseFormErrorMessages, courseFormKey } from '@/lib/courses/courseFormState';
import { loadCourseForEdit, ownPendingProposal } from '@/lib/courses/courseChange';
import { loadCourseLayout } from '@/lib/courses/courseProposals';
import { listPublicCourseSlugs } from '@/lib/courses/publicCourses';
import { formatShortOsloDayMonthLocale } from '@/lib/i18n/format';
import { first } from '@/lib/url/searchParams';
import { safeInternalPath } from '@/lib/url/safeInternalPath';
import { receiptLabelFor, type RettReceiptLabel } from '@/lib/courses/rettReturn';
import type { AppLocale } from '@/i18n/routing';
import { changeCourseAction } from './actions';
import { CourseFixHeading } from './CourseFixHeading';
import { toCourseFormInitialData } from './initialData';

// #3104 B5: «Rett banen». The creator of a course that is not fixed yet saves
// a change straight away; everyone else sends it as a proposal an admin
// approves («Foreslå en endring»). Same course form as /opprett-bane. /baner is
// public in proxy.ts, so this page sends a signed-out visitor to /login itself.
// An admin edits in the Sekretariat. `?next=` leads back to the wizard, or to
// the Baner list in Klubbhuset (#2495).

type Params = Promise<{ slug: string }>;
type SearchParams = Promise<{ status?: string | string[]; next?: string | string[] }>;

/** The receipt button's copy per way back (`receiptLabelFor`). */
const RECEIPT_KEY = {
  backToCourses: 'door.backToCourses',
  backToGame: 'door.backToGame',
  backToCourse: 'rett.backToCourse',
  toWizard: 'rett.toWizard',
} as const satisfies Record<RettReceiptLabel, string>;

export default async function CourseFixPage({
  params,
  searchParams,
}: {
  params: Params;
  searchParams: SearchParams;
}) {
  const [{ slug }, sp, locale] = await Promise.all([params, searchParams, getLocale()]);
  const next = safeInternalPath(first(sp.next));
  const status = first(sp.status);
  const selfPath = `/baner/${encodeURIComponent(slug)}/rett${next ? `?next=${encodeURIComponent(next)}` : ''}`;

  const supabase = await getServerClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect({ href: `/login?next=${encodeURIComponent(selfPath)}`, locale });

  const loaded = await loadCourseForEdit(supabase, { slug }, user.id);
  if (!loaded) notFound();
  const { course, mode, isAdmin } = loaded;
  if (isAdmin) redirect({ href: `/admin/courses/${course.id}/edit`, locale });

  const [t, publicSlugs] = await Promise.all([
    getTranslations({ locale, namespace: 'courseForm' }),
    listPublicCourseSlugs(),
  ]);
  // /baner/<slug> shows only the courses an admin typed in. Without `next`,
  // the way back is that page where it exists, else Home; the receipt offers
  // a round on the course instead.
  const coursePage = publicSlugs.includes(slug) ? `/baner/${encodeURIComponent(slug)}` : null;
  const backHref = next ?? coursePage ?? '/';
  const receiptHref = next ?? coursePage ?? `/opprett-spill?bane=${course.id}`;

  if (status === 'saved' || status === 'proposed') {
    return (
      <AppShell>
        <TopBar backHref={backHref} kicker={t('rett.kicker')} />
        <div className="mt-5">
          <Card data-testid="course-fix-receipt">
            <div className="space-y-5 text-center">
              <h1 className="font-serif text-2xl font-medium leading-snug tracking-[-0.015em]">
                {status === 'saved' ? t('rett.savedHeading') : t('rett.proposedHeading')}
              </h1>
              <p className="font-sans text-sm leading-relaxed text-muted">
                {status === 'saved'
                  ? t('rett.savedBody', { name: course.name })
                  : t('rett.proposedBody')}
              </p>
              <LinkButton href={receiptHref} full>
                {t(RECEIPT_KEY[receiptLabelFor(next, coursePage)])}
              </LinkButton>
            </div>
          </Card>
        </div>
      </AppShell>
    );
  }

  const [layout, pending, usedRes] = await Promise.all([
    loadCourseLayout(supabase, course.id),
    mode === 'propose' ? ownPendingProposal(supabase, course.id, user.id) : Promise.resolve(null),
    supabase.from('games').select('id', { count: 'exact', head: true }).eq('course_id', course.id),
  ]);
  if (!layout.ok) throw new Error(`[CourseFixPage] course ${course.id} could not be read`);
  // A failed count skips the «Endre likevel?» question; update_course_with_layout
  // still refuses a hole-count switch on a used course (#2484).
  const usedInGamesCount = usedRes.error ? 0 : (usedRes.count ?? 0);

  const errorMessages = courseFormErrorMessages((code) => {
    const key = `errors.${code}` as Parameters<typeof t>[0];
    return t.has(key) ? t(key) : undefined;
  }, t('errors.db_course'));

  const initialData = toCourseFormInitialData(layout.course);

  return (
    <AppShell>
      <TopBar backHref={backHref} kicker={t('rett.kicker')} />

      <CourseFixHeading mode={mode} course={course} />

      {pending && (
        <div className="mt-3.5">
          <Banner tone="info" testId="course-fix-pending">
            {t('rett.pending', {
              date: formatShortOsloDayMonthLocale(pending.createdAt, locale as AppLocale),
            })}
          </Banner>
        </div>
      )}

      <div className="mt-3.5">
        <CourseForm
          key={courseFormKey(initialData)}
          action={changeCourseAction.bind(null, course.id, slug, next ?? null, course.updatedAt)}
          errorMessages={errorMessages}
          submitLabel={mode === 'direct' ? t('rett.saveLabel') : t('rett.sendLabel')}
          usedInGamesCount={usedInGamesCount}
          sendsProposal={mode === 'propose'}
          initialData={initialData}
        />
      </div>
    </AppShell>
  );
}
