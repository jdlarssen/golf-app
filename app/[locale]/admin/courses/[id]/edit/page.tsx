import { first } from '@/lib/url/searchParams';
import { Suspense, cache } from 'react';
import { notFound } from 'next/navigation';
import { getTranslations, getLocale } from 'next-intl/server';
import { TopBar } from '@/components/ui/TopBar';
import { getServerClient } from '@/lib/supabase/server';
import { COURSE_HOLES_SELECT } from '@/lib/supabase/queryFragments';
import { AdminShell } from '@/components/ui/AdminShell';
import { Card } from '@/components/ui/Card';
import { Banner } from '@/components/ui/Banner';
import { BrassRibbon } from '@/components/ui/BrassRibbon';
import { Skeleton } from '@/components/ui/Skeleton';
import { CourseForm } from '../../CourseForm';
import { isTeeColor } from '@/lib/courses/teeColors';
import { updateCourse } from './actions';
import { courseFormErrorMessages } from '@/lib/courses/courseFormState';
import { SmartLink } from '@/components/ui/SmartLink';
import {
  ArchivedTeesSection,
  type ArchivedTeeRow,
} from './ArchivedTeesSection';
import { formatShortOsloDayMonthLocale } from '@/lib/i18n/format';
import { playerName, type PlayerNameParts } from '@/lib/names/playerName';
import { requireAdmin } from '@/lib/admin/auth';
import type { AppLocale } from '@/i18n/routing';
import { CourseFixedCard } from './CourseFixedCard';
import { PendingProposalsSection, type PendingProposalRow } from './PendingProposalsSection';
import { readProposalPayload } from '@/lib/courses/proposalPayload';
import { summarizeCourseChange, SHOWN_CHANGES } from '@/lib/courses/courseChangeSummary';
import { countFinishedRounds, loadCourseLayout } from '@/lib/courses/courseProposals';
import { courseChangeLines, type NotificationTranslator } from '@/lib/notifications/cardContent';

// Buffer mellom created_at og updated_at som regnes som «samme transaksjon»
// — eksisterende rader fra før 0037-migrasjonen fikk updated_at = now() ved
// migrasjons-tidspunktet, så vi vil unngå å vise «Sist endret» feilaktig på
// dem inntil de faktisk endres første gang.
const SAME_TX_BUFFER_MS = 60_000;

type Params = Promise<{ id: string }>;
type SearchParams = Promise<{
  error?: string | string[];
  status?: string | string[];
}>;

function buildAuditKicker(
  course: {
    created_at: string;
    updated_at: string;
    created_by_user: PlayerNameParts | null;
    updated_by_user: PlayerNameParts | null;
  },
  t: Awaited<ReturnType<typeof getTranslations<'admin.courses.edit'>>>,
  locale: AppLocale,
): string {
  const created = new Date(course.created_at).getTime();
  const updated = new Date(course.updated_at).getTime();
  const wasUpdated = updated - created > SAME_TX_BUFFER_MS;

  if (wasUpdated) {
    const who = playerName(course.updated_by_user);
    const when = formatShortOsloDayMonthLocale(course.updated_at, locale);
    return who
      ? t('kickerLastUpdatedBy', { date: when, who })
      : t('kickerLastUpdated', { date: when });
  }
  const who = playerName(course.created_by_user);
  const when = formatShortOsloDayMonthLocale(course.created_at, locale);
  return who
    ? t('kickerAddedBy', { date: when, who })
    : t('kickerAdded', { date: when });
}

const getEditCourseContext = cache(async () => {
  const supabase = await getServerClient();
  return { supabase };
});

export default async function EditCoursePage({
  params,
  searchParams,
}: {
  params: Params;
  searchParams: SearchParams;
}) {
  const { id } = await params;
  const { error: errorCode, status: statusCode } = await searchParams;

  const tNav = await getTranslations('admin.nav');
  const tEdit = await getTranslations('admin.courses.edit');
  const tArchivedTees = await getTranslations('admin.courses.archivedTees');
  const locale = (await getLocale()) as AppLocale;

  const errorMessage = errorCode
    ? tEdit(`errors.${first(errorCode) ?? ''}` as Parameters<typeof tEdit>[0])
    : undefined;
  const STATUS_KEYS = {
    restored: 'statusRestored',
    fixed: 'statusFixed',
    proposal_approved: 'statusProposalApproved',
    proposal_rejected: 'statusProposalRejected',
  } as const;
  const status = first(statusCode);
  const statusMessage =
    status && status in STATUS_KEYS
      ? tEdit(STATUS_KEYS[status as keyof typeof STATUS_KEYS])
      : undefined;

  const { supabase } = await getEditCourseContext();
  // Page-level gate: admin-only.
  await requireAdmin(supabase);
  // Gating: fetch the course row so the title bar can render synchronously.
  // Inkluderer audit-felter + embed på `users` via begge FK-er for visning
  // av «Lagt til av X» / «Sist endret av Y» kicker.
  const { data: course, error: courseError } = await supabase
    .from('courses')
    .select(
      `
      id, name, nine_holes, created_at, updated_at, fixed_at,
      created_by_user:users!courses_created_by_fkey(name, nickname),
      updated_by_user:users!courses_updated_by_fkey(name, nickname),
      fixed_by_user:users!courses_fixed_by_fkey(name, nickname)
    `,
    )
    .eq('id', id)
    .maybeSingle();

  // Error ≠ absence (#1445): a transient query failure must reach the error
  // boundary, not render as «banen finnes ikke». Only a genuine 0-row result
  // (maybeSingle: data null, error null) means the course is gone.
  if (courseError) {
    console.error('[CourseEditPage] course fetch failed', courseError);
    throw courseError;
  }
  if (!course) {
    notFound();
  }

  const kicker = buildAuditKicker(course, tEdit, locale);

  const [archivedTees, pendingProposals, tFixed, tProposals] = await Promise.all([
    getArchivedTees(supabase, id),
    getPendingProposals(supabase, id, locale),
    getTranslations('admin.courses.fixed'),
    getTranslations('admin.courses.proposals'),
  ]);

  const fixedWho = playerName(course.fixed_by_user);
  const fixedWhen = course.fixed_at ? formatShortOsloDayMonthLocale(course.fixed_at, locale) : null;

  return (
    <AdminShell>
      <TopBar
        backHref="/admin/courses"
        kicker={tNav('coursesLog')}
      />

      <BrassRibbon kicker={tEdit('brassRibbon')} />

      <div className="px-1">
        <h1 className="mb-0.5 font-serif text-2xl font-medium leading-snug tracking-[-0.015em]">
          {course.name}
        </h1>
        <p className="font-sans text-[11.5px] text-muted">{kicker}</p>
      </div>

      {errorMessage && (
        <div className="mt-4">
          <Banner tone="error">{errorMessage}</Banner>
        </div>
      )}

      {statusMessage && (
        <div className="mt-4">
          <Banner tone="success">{statusMessage}</Banner>
        </div>
      )}

      <div className="mt-5 space-y-4">
        <CourseFixedCard
          courseId={id}
          fixed={course.fixed_at !== null}
          strings={{
            heading: tFixed('heading'),
            status: fixedWhen
              ? fixedWho
                ? tFixed('sinceBy', { date: fixedWhen, who: fixedWho })
                : tFixed('since', { date: fixedWhen })
              : tFixed('notFixed'),
            body: fixedWhen ? tFixed('bodyFixed') : tFixed('bodyNotFixed'),
            fixButton: tFixed('fixButton'),
            fixBusy: tFixed('fixBusy'),
          }}
        />
        <PendingProposalsSection
          courseId={id}
          proposals={pendingProposals}
          strings={{
            heading: tProposals('heading', { count: pendingProposals.length }),
            approve: tProposals('approve'),
            approveBusy: tProposals('approveBusy'),
            reject: tProposals('reject'),
            rejectBusy: tProposals('rejectBusy'),
          }}
        />
      </div>

      <div className="mt-5">
        <Suspense
          fallback={
            <Card>
              <CourseFormSkeleton />
            </Card>
          }
        >
          <EditCourseFormBody
            courseId={id}
            courseName={course.name}
            nineHoles={course.nine_holes}
            submitLabel={tEdit('submitLabel')}
          />
        </Suspense>
      </div>

      {archivedTees.length > 0 && (
        <div className="mt-6">
          <ArchivedTeesSection
            courseId={id}
            archivedTees={archivedTees}
            strings={{
              summaryLabel: (count) => tArchivedTees('summaryLabel', { count }),
              body: tArchivedTees('body'),
              archivedDate: (date) => tArchivedTees('archivedDate', { date }),
              nameConflict: tArchivedTees('nameConflict'),
              reopenButton: tArchivedTees('reopenButton'),
              reopeningBusy: tArchivedTees('reopeningBusy'),
            }}
            locale={locale}
          />
        </div>
      )}

      <div className="mt-6">
        <SmartLink
          href={`/admin/courses/${id}/slett`}
          className="block min-h-[44px] rounded-full border border-danger/30 px-4 py-3 text-center text-sm font-medium transition-colors hover:bg-surface-2"
          style={{ color: 'var(--danger-deep)' }}
        >
          {tEdit('deleteLink')}
        </SmartLink>
      </div>
    </AdminShell>
  );
}

async function getArchivedTees(
  supabase: Awaited<ReturnType<typeof getServerClient>>,
  courseId: string,
): Promise<ArchivedTeeRow[]> {
  // Fetch both archived + active in parallel: archived tees go in the
  // panel, active tees are needed only to flag name conflicts that would
  // surface on restore.
  const [archivedResult, activeResult] = await Promise.all([
    supabase
      .from('tee_boxes')
      .select('id, name, archived_at, length_meters')
      .eq('course_id', courseId)
      .not('archived_at', 'is', null)
      .order('archived_at', { ascending: false }),
    supabase
      .from('tee_boxes')
      .select('name')
      .eq('course_id', courseId)
      .is('archived_at', null),
  ]);
  if (archivedResult.error || activeResult.error) return [];

  const activeNames = new Set(
    (activeResult.data ?? []).map((t) => t.name.toLowerCase()),
  );

  return (archivedResult.data ?? []).map((t) => ({
    id: t.id,
    name: t.name,
    archived_at: t.archived_at as string,
    length_meters: t.length_meters,
    has_active_name_conflict: activeNames.has(t.name.toLowerCase()),
  }));
}

/**
 * «Forslag som venter» (#3104 B7): each pending proposal against the course as
 * it is now, in the same lines as the admin's inbox card. A failed read of the
 * course or the rounds shows the proposals without lines rather than hiding
 * them; a proposal whose payload is not a course says so.
 */
async function getPendingProposals(
  supabase: Awaited<ReturnType<typeof getServerClient>>,
  courseId: string,
  locale: AppLocale,
): Promise<PendingProposalRow[]> {
  const { data, error } = await supabase
    .from('course_change_proposals')
    .select(
      'id, created_at, payload, proposer:users!course_change_proposals_proposed_by_fkey(name, nickname)',
    )
    .eq('course_id', courseId)
    .eq('status', 'pending')
    .order('created_at', { ascending: true });
  if (error) throw error;
  if (!data || data.length === 0) return [];

  const [layout, finished, tInbox, tProposals] = await Promise.all([
    loadCourseLayout(supabase, courseId),
    countFinishedRounds(supabase, courseId),
    getTranslations('inbox'),
    getTranslations('admin.courses.proposals'),
  ]);
  const t: NotificationTranslator = (key, values) =>
    tInbox(key as Parameters<typeof tInbox>[0], values);

  return data.map((row) => {
    const after = readProposalPayload(row.payload);
    const byline = tProposals('byline', {
      who: playerName(row.proposer) ?? tProposals('someone'),
      date: formatShortOsloDayMonthLocale(row.created_at, locale),
    });
    if (!after) return { id: row.id, byline, lines: [tProposals('badPayload')] };
    if (!layout.ok) return { id: row.id, byline, lines: [] };
    const summary = summarizeCourseChange(layout.course, after);
    const lines = courseChangeLines(
      {
        changes: summary.changes.slice(0, SHOWN_CHANGES),
        more_changes: Math.max(0, summary.changes.length - SHOWN_CHANGES),
        finished_rounds: summary.holesChanged ? (finished ?? 0) : 0,
      },
      t,
    );
    return { id: row.id, byline, lines: lines.length > 0 ? lines : [tProposals('noChanges')] };
  });
}

async function EditCourseFormBody({
  courseId,
  courseName,
  nineHoles,
  submitLabel,
}: {
  courseId: string;
  courseName: string;
  nineHoles: boolean;
  submitLabel: string;
}) {
  const { supabase } = await getEditCourseContext();
  const tEdit = await getTranslations('admin.courses.edit');
  const [holesResult, teesResult, usedGamesResult] = await Promise.all([
    supabase
      .from('course_holes')
      .select(COURSE_HOLES_SELECT)
      .eq('course_id', courseId)
      .order('hole_number', { ascending: true }),
    supabase
      .from('tee_boxes')
      .select(
        'id, name, color, length_meters, slope_mens, course_rating_mens, slope_ladies, course_rating_ladies, slope_juniors, course_rating_juniors',
      )
      .eq('course_id', courseId)
      .is('archived_at', null)
      // #3104 19.12: a proposed tee is decided in «Forslag som venter», not here.
      .is('proposed_at', null)
      .order('name', { ascending: true }),
    // #2484: every game on the course, scheduled and finished alike. Above 0 the form
    // locks the hole count (update_course_with_layout refuses the switch) and
    // asks before a change to par, index, slope or CR (#237, audit 2026-11-20).
    supabase
      .from('games')
      .select('id', { count: 'exact', head: true })
      .eq('course_id', courseId),
  ]);

  if (holesResult.error) throw holesResult.error;
  if (teesResult.error) throw teesResult.error;
  // A failed count leaves the choice open and skips the question; the RPC still
  // refuses a switch on a used course, and the form shows that as
  // hole_count_locked. Losing the question beats blocking the edit.
  const usedInGamesCount = usedGamesResult.error ? 0 : (usedGamesResult.count ?? 0);

  // Numeric fields are stringified so the form's controlled inputs preserve
  // in-progress decimal entry (see CourseForm.tsx for context). Per-kjønn-
  // par sendes ned slik at avvik kan vises og endres i form.
  const initialHoles = (holesResult.data ?? []).map((h) => ({
    hole_number: h.hole_number,
    par_mens: String(h.par_mens),
    par_ladies: String(h.par_ladies),
    par_juniors: String(h.par_juniors),
    stroke_index: String(h.stroke_index),
  }));

  const initialTees = (teesResult.data ?? []).map((t) => ({
    id: t.id,
    name: t.name,
    color: isTeeColor(t.color) ? t.color : null,
    length_meters: t.length_meters == null ? '' : String(t.length_meters),
    slope_mens: t.slope_mens == null ? '' : String(t.slope_mens),
    course_rating_mens:
      t.course_rating_mens == null ? '' : String(t.course_rating_mens),
    slope_ladies: t.slope_ladies == null ? '' : String(t.slope_ladies),
    course_rating_ladies:
      t.course_rating_ladies == null ? '' : String(t.course_rating_ladies),
    slope_juniors: t.slope_juniors == null ? '' : String(t.slope_juniors),
    course_rating_juniors:
      t.course_rating_juniors == null ? '' : String(t.course_rating_juniors),
  }));

  // Pre-bind the course id so the form's action handler only deals with the
  // FormData payload — keeps CourseForm reusable across create + edit.
  const updateAction = updateCourse.bind(null, courseId);

  // Key on the stored course so React unmounts + remounts CourseForm when it
  // changes: a tee archived or restored, a proposal approved, or a save while
  // Next kept this page alive, hidden. Without this, the client component's
  // useState stays seeded with the old values even after a server re-render —
  // and a subsequent Lagre would send the stale form state, causing updateCourse
  // to treat a just-restored tee as "removed" and re-archive it (PR #228), or to
  // write the old par and slope back.
  const teesById = [...initialTees].sort((a, b) => a.id.localeCompare(b.id));
  const courseKey = JSON.stringify([courseName, nineHoles, initialHoles, teesById]);

  return (
    <CourseForm
      key={courseKey}
      action={updateAction}
      errorMessages={courseFormErrorMessages((code) => {
        const key = `errors.${code}` as Parameters<typeof tEdit>[0];
        return tEdit.has(key) ? tEdit(key) : undefined;
      }, tEdit('errors.db_course'))}
      submitLabel={submitLabel}
      usedInGamesCount={usedInGamesCount}
      tone="admin"
      initialData={{
        name: courseName,
        nineHoles,
        holes: initialHoles,
        teeBoxes: initialTees,
      }}
    />
  );
}

function CourseFormSkeleton() {
  return (
    <div className="space-y-4">
      <Skeleton className="h-10 w-full rounded-lg" />
      <Skeleton className="h-64 w-full rounded-lg" delay={60} />
      <Skeleton className="h-32 w-full rounded-lg" delay={120} />
      <Skeleton className="h-12 w-full rounded-full" delay={180} />
    </div>
  );
}
