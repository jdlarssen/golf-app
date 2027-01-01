import { first } from '@/lib/url/searchParams';
import { notFound } from 'next/navigation';
import { getTranslations } from 'next-intl/server';
import { getServerClient } from '@/lib/supabase/server';
import { requireAdmin } from '@/lib/admin/auth';
import { AdminShell } from '@/components/ui/AdminShell';
import { TopBar } from '@/components/ui/TopBar';
import { Banner } from '@/components/ui/Banner';
import { BrassRibbon } from '@/components/ui/BrassRibbon';
import { SubmitButton } from '@/components/ui/SubmitButton';
import { SmartLink } from '@/components/ui/SmartLink';
import { isCourseInUse, readCourseUsage } from '@/lib/courses/courseUsage';
import { throwOnReadError } from '@/lib/supabase/throwOnReadError';
import { isUuid } from '@/lib/url/isUuid';
import { deleteCourse } from '../edit/actions';

type Params = Promise<{ id: string }>;
type SearchParams = Promise<{ error?: string | string[] }>;

type CourseRow = { id: string; name: string };

/**
 * Dedikert bekreftelses-side for bane-sletting (#363). Erstatter den gamle
 * inline-`window.confirm`-knappen — destruktive admin-handlinger får alltid
 * en egen `/slett`-rute, som spill og spillere. Sletting cascader hull +
 * tee-bokser via FK; er banen i bruk i et spill eller en liga, sier siden det og
 * viser ingen knapp. `deleteCourse` spør det samme stedet (`readCourseUsage`).
 */
export default async function SlettBanePage({
  params,
  searchParams,
}: {
  params: Params;
  searchParams: SearchParams;
}) {
  const { id } = await params;
  const sp = await searchParams;
  const errorCode = first(sp.error);

  const t = await getTranslations('admin.courses.delete');
  const tNav = await getTranslations('admin.nav');

  const errorMessage = errorCode
    ? t(`errors.${errorCode}` as Parameters<typeof t>[0])
    : undefined;

  const supabase = await getServerClient();
  await requireAdmin(supabase);

  if (!isUuid(id)) notFound();

  const { data: course, error: courseError } = await supabase
    .from('courses')
    .select('id, name')
    .eq('id', id)
    .maybeSingle<CourseRow>();

  if (courseError) throw courseError;
  if (!course) notFound();

  // Tell barn-rader (for «Slettes permanent»-lista) + det som bruker banen.
  const [holesRes, teesRes, usage] = await Promise.all([
    supabase
      .from('course_holes')
      .select('hole_number', { count: 'exact', head: true })
      .eq('course_id', id),
    supabase
      .from('tee_boxes')
      .select('id', { count: 'exact', head: true })
      .eq('course_id', id),
    readCourseUsage(supabase, id),
  ]);

  throwOnReadError(holesRes, teesRes);

  const holeCount = holesRes.count ?? 0;
  const teeCount = teesRes.count ?? 0;
  const inUseMessage =
    usage.games > 0 && usage.leagues > 0
      ? t('inUseBothBanner', { games: usage.games, leagues: usage.leagues })
      : usage.leagues > 0
        ? t('inUseLeaguesBanner', { count: usage.leagues })
        : t('inUseBanner', { count: usage.games });

  const deleteAction = deleteCourse.bind(null, id);

  return (
    <AdminShell>
      <TopBar
        backHref={`/admin/courses/${id}/edit`}
        kicker={tNav('klubbhus')}
      />

      <BrassRibbon kicker={t('brassRibbon')} />

      <div className="px-1">
        <h1 className="mb-3 font-serif text-2xl font-medium leading-snug tracking-[-0.015em]">
          {t('heading', { name: course.name })}
        </h1>
      </div>

      {errorMessage && (
        <div className="mt-4">
          <Banner tone="error">{errorMessage}</Banner>
        </div>
      )}

      {isCourseInUse(usage) ? (
        <div className="mt-4">
          <Banner tone="warning">{inUseMessage}</Banner>
        </div>
      ) : (
        <>
          <div
            className="mt-5 rounded-xl border border-danger/20 bg-surface px-4 py-3.5"
          >
            <p className="mb-2 font-sans text-xs font-semibold text-muted">
              {t('permanentLabel')}
            </p>
            <ul className="space-y-1 font-sans text-[13px] text-text">
              <li>{t('courseItem', { name: course.name })}</li>
              {holeCount > 0 && <li>{t('hullCount', { count: holeCount })}</li>}
              {teeCount > 0 && (
                <li>{t('teeCount', { count: teeCount })}</li>
              )}
            </ul>
            <p className="mt-3 font-sans text-[12px] leading-relaxed text-muted">
              {t('cannotUndo')}
            </p>
          </div>

          <div className="mt-6 flex flex-col gap-2.5">
            <form action={deleteAction}>
              <SubmitButton
                className="w-full"
                style={{
                  background: 'var(--danger-deep)',
                  borderColor: 'var(--danger-deep)',
                }}
                pendingLabel={t('deletingBusy')}
              >
                {t('submitButton')}
              </SubmitButton>
            </form>
            <SmartLink
              href={`/admin/courses/${id}/edit`}
              className="rounded-full border border-border bg-surface px-3 py-3 text-center font-sans text-[13px] font-medium text-text"
            >
              {t('cancel')}
            </SmartLink>
          </div>
        </>
      )}
    </AdminShell>
  );
}
