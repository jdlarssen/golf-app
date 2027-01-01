import { first } from '@/lib/url/searchParams';
import { Suspense, cache } from 'react';
import { getTranslations } from 'next-intl/server';
import { redirect } from '@/i18n/navigation';
import { getLocale } from 'next-intl/server';
import { SmartLink } from '@/components/ui/SmartLink';
import { getServerClient } from '@/lib/supabase/server';
import { selectAllRowsResult } from '@/lib/supabase/selectAllRows';
import { requireAdmin } from '@/lib/admin/auth';
import { getProxyVerifiedUserId } from '@/lib/auth/userId';
import { AdminShell } from '@/components/ui/AdminShell';
import { AppShell } from '@/components/ui/AppShell';
import { TopBar } from '@/components/ui/TopBar';
import { Card } from '@/components/ui/Card';
import { AddressMessage, AddressMessageScope } from '@/components/ui/AddressMessage';
import { Banner } from '@/components/ui/Banner';
import { BrassRibbon } from '@/components/ui/BrassRibbon';
import { Skeleton } from '@/components/ui/Skeleton';
import {
  GameForm,
  type CourseOption,
  type GameFormView,
  type PlayerOption,
} from '@/app/[locale]/admin/games/new/GameForm';
import { GameWizard } from '@/app/[locale]/admin/games/new/GameWizard';
import { myEarlierGuestsOrNull } from '@/lib/games/myGuests';
import { getCourseAndTimeData, getWizardMountData } from '@/lib/wizard/getWizardMountData';
import { isTeeColor } from '@/lib/courses/teeColors';
import { teeBoxRatingsOf } from '@/lib/games/teeRating';
import { resumeExpectedPlayerCount } from '@/lib/wizard/draftResumePlan';
import { loadDraftResume } from '@/lib/wizard/loadDraftResume';
import {
  saveDraftAction,
  publishFromDraftAction,
  updateScheduledAction,
} from './actions';
import { startScheduledGameAction } from '../actions';
import { buildEditNav, editViewOf } from './editNav';
import { StoredRound } from './StoredRound';
import {
  buildEditFormInitialValues,
  buildEditInitialValues,
  storedRound,
  EDIT_GAME_SELECT,
  type EditGameRow,
  type EditGamePlayerRow,
} from '@/lib/games/editGameInitialValues';
import { bundleLock } from '@/lib/games/roundBundle';
import { localizeGameName } from '@/lib/games/autoGameName';
import { isStablefordFamily, type GameMode } from '@/lib/scoring/modes/types';
import { getAdminClient } from '@/lib/supabase/admin';

type Params = Promise<{ id: string }>;
type SearchParams = Promise<{
  error?: string | string[];
  pending?: string | string[];
  /** #2322: the part of a scheduled game that is open (`EDIT_SECTIONS`). */
  del?: string | string[];
  status?: string | string[];
}>;


type CourseRow = {
  id: string;
  name: string;
  nine_holes: boolean;
  tee_boxes: {
    id: string;
    name: string;
    color: string | null;
    slope_mens: number | null;
    course_rating_mens: number | null;
    par_total_mens: number | null;
    slope_ladies: number | null;
    course_rating_ladies: number | null;
    par_total_ladies: number | null;
    slope_juniors: number | null;
    course_rating_juniors: number | null;
    par_total_juniors: number | null;
  }[];
};

type UserRow = {
  id: string;
  name: string | null;
  nickname: string | null;
  hcp_index: number | string;
  email: string;
  profile_completed_at: string | null;
  gender: 'mens' | 'ladies' | null;
  level: 'junior' | 'normal' | 'senior';
  is_guest: boolean;
};

const getEditContext = cache(async () => {
  const supabase = await getServerClient();
  const userId = await getProxyVerifiedUserId();
  return { supabase, userId };
});

type PageProps = { params: Params; searchParams: SearchParams };

export default async function EditGamePage(props: PageProps) {
  return <AddressMessageScope>{await draw(props)}</AddressMessageScope>;
}

async function draw({ params, searchParams }: PageProps) {
  const { id } = await params;
  const sp = await searchParams;

  const tErrors = await getTranslations('wizard.errors');
  const t = await getTranslations('admin.game.edit');
  const tNav = await getTranslations('admin.nav');
  const errorCode = first(sp.error);
  // #2441: no save here waits for a profile any more (the start gate does),
  // so no error names players; `{list}` stays empty.
  function buildErrorMessage(): string | undefined {
    if (!errorCode) return undefined;
    const key = `${errorCode}` as Parameters<typeof tErrors>[0];
    if (!tErrors.has(key)) return undefined;
    return tErrors(key, { list: '', held: 0 });
  }

  const locale = await getLocale();
  const { supabase, userId } = await getEditContext();
  if (!userId) redirect({ href: '/login', locale });

  // Self-gate for Fase 4 chunk 2 layout-loosening (#223). Replaces the
  // inline is_admin Promise.all-entry; the game row fetches below now
  // runs sequentially after the gate so trusted-non-admin callers don't
  // even trigger the games-select.
  await requireAdmin(supabase);
  const errorMessage = buildErrorMessage();

  const { data: game, error: gameError } = await supabase
    .from('games')
    .select(EDIT_GAME_SELECT)
    .eq('id', id)
    .maybeSingle<EditGameRow>();

  // Error ≠ absence (#1445): a transient query failure must reach the error
  // boundary, not silently bounce the admin back to the list as if the game
  // were gone. Only a genuine 0-row result redirects.
  if (gameError) {
    console.error('[AdminGameEditPage] game fetch failed', gameError);
    throw gameError;
  }
  if (!game) {
    redirect({ href: '/admin/games', locale });
  }

  // Edits are allowed while the game is still in 'draft' or 'scheduled'.
  // Once it flips to 'active' or 'finished', state changes (handicaps, scores)
  // make the roster and tee-off effectively immutable.
  if (game.status !== 'draft' && game.status !== 'scheduled') {
    redirect({ href: `/admin/games/${id}?error=not_editable`, locale });
  }
  // #3174: a cup group's scorecard and its matches are set up from the cup, also
  // for an admin.
  const lock = bundleLock(game);
  if (lock) redirect({ href: `/admin/games/${id}?error=${lock}`, locale });

  // #2260: the wizard owns its chrome (the top from the format-card artboard,
  // linen background, no bottom nav), so the choice between wizard and
  // GameForm is made here, before any chrome renders. The cost: resuming a
  // draft shows no skeleton while the wizard data loads.
  const resume = await loadDraftResume(supabase, id, game, getWizardMountData);
  if (resume) {
    const { wizardData, plan, playerRows } = resume;
    return (
      // `data-hides-bottom-nav`: the global bottom nav hides while this branch
      // is on screen (the rule in app/globals.css). The GameForm branches
      // below keep it.
      <div data-hides-bottom-nav>
        <AppShell showVersion={false}>
          <StoredRound {...storedRound(game, playerRows)}>
            <GameWizard
              courses={wizardData.courses}
              players={wizardData.players}
              initialValues={buildEditInitialValues(game, playerRows)}
              mode={{
                kind: 'edit-draft',
                gameId: id,
                saveDraftAction,
                publishAction: publishFromDraftAction,
              }}
              initialIntent={plan.intent}
              defaultGroupId={plan.groupId}
              formatsByIntent={wizardData.formatsByIntent}
              clubs={wizardData.clubs}
              friendPlayerIds={wizardData.friendPlayerIds}
              earlierGuests={wizardData.earlierGuests}
              clubMemberIdsByClub={wizardData.clubMemberIdsByClub}
              currentUserId={wizardData.userId ?? ''}
              // Uten denne står #373-telleren på default-4, og steg 2 filtrerer
              // bort utkastets eget format for alt som ikke passer fire spillere.
              initialExpectedPlayerCount={resumeExpectedPlayerCount(
                game.game_mode,
                playerRows.length,
              )}
              // Ruta er `requireAdmin`-gatet over, så Solo- og Klubb-flisene i
              // steg 1 skal vises (IntentSelector skjuler begge uten dette).
              isAdmin
              formatGuide={wizardData.formatGuide}
              recentCourses={wizardData.recentCourses}
              teeOffNow={wizardData.teeOffNow}
              backHref={`/admin/games/${id}`}
              entryLabel={t('kicker')}
              notice={
                <div className="mt-4 space-y-2">
                  {errorMessage && (
                    <AddressMessage>
                      <Banner tone="error" testId="edit-error-banner">
                        {errorMessage}
                      </Banner>
                    </AddressMessage>
                  )}
                  <Banner tone="info">{t('bannerDraft')}</Banner>
                  <Suspense fallback={null}>
                    <PlayerShortageBanner gameMode={game.game_mode} />
                  </Suspense>
                </div>
              }
            />
          </StoredRound>
        </AppShell>
      </div>
    );
  }

  const title = localizeGameName(game.name, game.courses?.name ?? null, locale);

  // #2322: a scheduled game opens on the overview of its six parts, and
  // `?del=` opens one of them, as on the organiser's /games/[id]/rediger. The
  // overview draws its own title, so the ribbon and h1 are only there for an
  // open part.
  if (game.status === 'scheduled') {
    const view: GameFormView = await editViewOf(id, first(sp.del), game.mode_config);
    const tOverview = await getTranslations('wizard.form.overview');
    const tBanners = await getTranslations('admin.game.banners');
    const saved = first(sp.status) === 'updated';
    const body = (
      <Suspense fallback={<GameFormSkeleton />}>
        <EditGameFormBody gameId={id} game={game} view={view} title={title} />
      </Suspense>
    );
    return (
      <AdminShell>
        <TopBar
          backHref={view === 'overview' ? `/admin/games/${id}` : `/admin/games/${id}/edit`}
          kicker={tOverview('kicker')}
        />
        {view !== 'overview' && (
          <h1 className="mb-4 px-1 font-serif text-2xl font-medium leading-snug tracking-[-0.015em]">
            {title}
          </h1>
        )}
        {(errorMessage || saved) && (
          // The overview pulls its title 24 px up under the top bar
          // (EditOverview), so the banner keeps 16 px to it with mb-10.
          <AddressMessage>
            <div className={`${view === 'overview' ? 'mb-10' : 'mb-4'} space-y-2`}>
              {errorMessage && (
                <Banner tone="error" testId="edit-error-banner">
                  {errorMessage}
                </Banner>
              )}
              {saved && (
                <Banner tone="success" testId="edit-saved-banner">
                  {tBanners('updated')}
                </Banner>
              )}
            </div>
          </AddressMessage>
        )}
        {view === 'overview' ? body : <Card>{body}</Card>}
      </AdminShell>
    );
  }

  return (
    <AdminShell>
      <TopBar
        backHref={`/admin/games/${id}`}
        kicker={tNav('gamesLog')}
      />

      <BrassRibbon kicker={t('kicker')} />

      <div className="px-1">
        <h1 className="mb-0.5 font-serif text-2xl font-medium leading-snug tracking-[-0.015em]">
          {title}
        </h1>
        <p className="font-sans text-[11.5px] text-muted">
          {t('subtitle')}
        </p>
      </div>

      <div className="mt-4 space-y-2">
        {errorMessage && (
          <AddressMessage>
            <Banner tone="error" testId="edit-error-banner">
              {errorMessage}
            </Banner>
          </AddressMessage>
        )}
        <Banner tone="info">{t('bannerDraft')}</Banner>
        <Suspense fallback={null}>
          <PlayerShortageBanner gameMode={game.game_mode} />
        </Suspense>
      </div>

      <div className="mt-5">
        <Card>
          <Suspense fallback={<GameFormSkeleton />}>
            <EditGameFormBody gameId={id} game={game} view="full" title={title} />
          </Suspense>
        </Card>
      </div>
    </AdminShell>
  );
}

const getOptions = cache(async () => {
  const { supabase } = await getEditContext();
  const [coursesResult, usersResult] = await Promise.all([
    supabase
      .from('courses')
      .select(
        'id, name, nine_holes, tee_boxes(id, name, color, slope_mens, course_rating_mens, par_total_mens, slope_ladies, course_rating_ladies, par_total_ladies, slope_juniors, course_rating_juniors, par_total_juniors)',
      )
      .order('name', { ascending: true })
      .returns<CourseRow[]>(),
    // Paged (#2227): the picker lists every user, past PostgREST's 1 000-row cap.
    selectAllRowsResult(
      (from, to) =>
        getAdminClient()
          .from('users')
          .select('id, name, nickname, hcp_index, email, profile_completed_at, gender, level, is_guest')
          // #1012/#2323: anonymised accounts must not be selectable.
          .is('deleted_at', null)
          .order('profile_completed_at', { ascending: true, nullsFirst: false })
          .order('name', { ascending: true, nullsFirst: true })
          .order('id')
          .range(from, to)
          .returns<UserRow[]>(),
      'edit game users',
    ),
  ]);
  if (coursesResult.error) throw coursesResult.error;
  if (usersResult.error) throw usersResult.error;

  const courses: CourseOption[] = (coursesResult.data ?? []).map((c) => ({
    id: c.id,
    name: c.name,
    nineHoles: c.nine_holes,
    tee_boxes: (c.tee_boxes ?? [])
      .map((t) => ({
        id: t.id,
        name: t.name,
        // #2448: the dot on the tee button.
        color: isTeeColor(t.color) ? t.color : null,
        has_mens:
          t.slope_mens !== null &&
          t.course_rating_mens !== null &&
          t.par_total_mens !== null,
        has_ladies:
          t.slope_ladies !== null &&
          t.course_rating_ladies !== null &&
          t.par_total_ladies !== null,
        has_juniors:
          t.slope_juniors !== null &&
          t.course_rating_juniors !== null &&
          t.par_total_juniors !== null,
        // #2455: the handicap-share example on step 5 counts strokes from these.
        ratings: teeBoxRatingsOf(t),
      }))
      .sort((a, b) => a.name.localeCompare(b.name, 'no')),
  }));

  const playerOptions: PlayerOption[] = (usersResult.data ?? []).map((u) => ({
    id: u.id,
    name: u.name,
    nickname: u.nickname ?? null,
    hcp_index: Number(u.hcp_index),
    email: u.email,
    pending: u.profile_completed_at === null,
    gender: u.gender,
    level: u.level,
    // #2570: the same guest flag /opprett-spill sends. A resumed draft needs
    // it for the guest stop on «Klar?»; a scheduled round (GameForm) gets the
    // «Gjest» chip from it, but never the stop (`publishes: false`).
    isGuest: u.is_guest,
  }));

  return { courses, playerOptions };
});

async function PlayerShortageBanner({ gameMode }: { gameMode: GameMode }) {
  // Stableford trenger bare 1 spiller — banner-en (som nudge om total
  // klubb-størrelse) er ikke relevant her, og «partall registrerte
  // spillere»-teksten ville vært direkte misvisende for et solo-format.
  if (isStablefordFamily(gameMode)) return null;
  const { playerOptions } = await getOptions();
  // #1838: samme terskel som `/opprett-spill` (#1794) og `/admin/games/new`.
  if (playerOptions.length > 1) return null;
  const tEdit = await getTranslations('admin.game.edit');
  return (
    <Banner tone="info" testId="player-shortage-banner">
      {tEdit.rich('playerShortageBanner', {
        link: (chunks) => (
          <SmartLink href="/admin/spillere" className="underline hover:no-underline">
            {chunks}
          </SmartLink>
        ),
      })}
    </Banner>
  );
}

async function EditGameFormBody({
  gameId,
  game,
  view,
  title,
}: {
  gameId: string;
  game: EditGameRow;
  view: GameFormView;
  title: string;
}) {
  const { supabase, userId } = await getEditContext();

  const [playersResult, { courses, playerOptions }, { recentCourses, teeOffNow }, earlierGuests] = await Promise.all([
    supabase
      .from('game_players')
      .select('user_id, team_number, flight_number, tee_gender, tee_box_id, withdrawn_at')
      .eq('game_id', gameId)
      .returns<EditGamePlayerRow[]>(),
    getOptions(),
    // #2448: the signed-in admin's own recent courses.
    getCourseAndTimeData(userId),
    userId ? myEarlierGuestsOrNull(userId) : [],
  ]);

  if (playersResult.error) throw playersResult.error;

  const playerRows = playersResult.data ?? [];
  // #2433: the edit form knows a club tournament (group_id), the wizard
  // branch above does not need it (it has defaultGroupId).
  const initialValues = buildEditFormInitialValues(game, playerRows);
  const stored = storedRound(game, playerRows);

  if (game.status === 'draft') {
    return (
      <StoredRound {...stored}>
        <GameForm
          courses={courses}
          players={playerOptions}
          initialValues={initialValues}
          recentCourses={recentCourses}
          earlierGuests={earlierGuests}
          teeOffNow={teeOffNow}
          mode={{
            kind: 'edit-draft',
            gameId,
            saveDraftAction,
            publishAction: publishFromDraftAction,
          }}
        />
      </StoredRound>
    );
  }

  const editNav = await buildEditNav({
    gameId,
    playerRows,
    title,
    baseHref: `/admin/games/${gameId}/edit`,
    deleteHref: `/admin/games/${gameId}/slett`,
    startlistHref: `/admin/games/${gameId}/startlista`,
    startAction: startScheduledGameAction.bind(null, gameId),
  });

  return (
    <StoredRound {...stored}>
      <GameForm
        courses={courses}
        players={playerOptions}
        initialValues={initialValues}
        recentCourses={recentCourses}
        earlierGuests={earlierGuests}
        teeOffNow={teeOffNow}
        mode={{
          kind: 'edit-scheduled',
          gameId,
          updateAction: updateScheduledAction,
        }}
        view={view}
        editNav={editNav}
      />
    </StoredRound>
  );
}

function GameFormSkeleton() {
  return (
    <div className="space-y-4">
      <Skeleton className="h-10 w-full rounded-lg" />
      <Skeleton className="h-10 w-full rounded-lg" delay={60} />
      <Skeleton className="h-32 w-full rounded-lg" delay={120} />
      <Skeleton className="h-32 w-full rounded-lg" delay={180} />
      <Skeleton className="h-12 w-full rounded-full" delay={240} />
    </div>
  );
}
