import { first } from '@/lib/url/searchParams';
import { Suspense } from 'react';
import { getTranslations, getLocale } from 'next-intl/server';
import { redirect } from '@/i18n/navigation';
import { getServerClient } from '@/lib/supabase/server';
import { requireAdminOrCreator } from '@/lib/admin/auth';
import { AppShell } from '@/components/ui/AppShell';
import { TopBar } from '@/components/ui/TopBar';
import { PageHeader } from '@/components/ui/PageHeader';
import { Card } from '@/components/ui/Card';
import { AddressMessage, AddressMessageScope } from '@/components/ui/AddressMessage';
import { Banner } from '@/components/ui/Banner';
import { Skeleton } from '@/components/ui/Skeleton';
import { GameForm, type GameFormView } from '@/app/[locale]/admin/games/new/GameForm';
import { GameWizard } from '@/app/[locale]/admin/games/new/GameWizard';
import { getCourseAndTimeData, getOrganiserWizardMountData } from '@/lib/wizard/getWizardMountData';
import { loadDraftResume } from '@/lib/wizard/loadDraftResume';
import { resumeExpectedPlayerCount } from '@/lib/wizard/draftResumePlan';
import {
  saveDraftAction,
  publishFromDraftAction,
  updateScheduledAction,
} from '@/app/[locale]/admin/games/[id]/edit/actions';
import { startScheduledGameAction } from '@/app/[locale]/admin/games/[id]/actions';
import { buildEditNav, editViewOf } from '@/app/[locale]/admin/games/[id]/edit/editNav';
import { StoredRound } from '@/app/[locale]/admin/games/[id]/edit/StoredRound';
import { getNewGameFormData } from '@/lib/games/newGameFormData';
import { myEarlierGuestsOrNone } from '@/lib/games/myGuests';
import { withRosterPlayerOptions } from '@/lib/games/getRosterPlayerOptions';
import { localizeGameName } from '@/lib/games/autoGameName';
import {
  buildEditFormInitialValues,
  buildEditInitialValues,
  storedRound,
  EDIT_GAME_SELECT,
  type EditGameRow,
  type EditGamePlayerRow,
} from '@/lib/games/editGameInitialValues';
import { bundleLock } from '@/lib/games/roundBundle';

/**
 * Creator-facing «Rediger spill»-flate (#428) — the non-admin mirror of the
 * admin edit flow (`/admin/games/[id]/edit`), in `AppShell` instead of the
 * Sekretariat shell. Gated on `requireAdminOrCreator`, so a game's creator (or
 * an admin) can edit their own game; everyone else bounces to `/`.
 *
 * A draft resumes in the SAME `GameWizard` the admin's edit route uses (#2269,
 * `loadDraftResume`); a scheduled game, and a cup-/league-linked draft, get the
 * SAME `GameForm`. Both post to the SAME `saveDraftAction` /
 * `publishFromDraftAction` / `updateScheduledAction` server actions the admin
 * uses — those branch their redirects to `/games/*` for a non-admin caller
 * (#428). The wizard's options are `/opprett-spill`'s
 * (`getOrganiserWizardMountData`); the form's load through
 * `getNewGameFormData(false)`. Both are the e-post-fri variants (#435). Those
 * pickers hold the creator's co-players (`getCoPlayerIds`, K10-1), so an
 * organiser who does not play in this game finds none of its roster there. #2210: the
 * roster's own users are therefore added in both branches via
 * `withRosterPlayerOptions` (service-role, exactly these ids, no e-mail).
 */

type Params = Promise<{ id: string }>;
type SearchParams = Promise<{
  error?: string | string[];
  /** #2322: the part of a scheduled game that is open (`EDIT_SECTIONS`). */
  del?: string | string[];
  status?: string | string[];
}>;

type PageProps = { params: Params; searchParams: SearchParams };

export default async function CreatorEditGamePage(props: PageProps) {
  return <AddressMessageScope>{await draw(props)}</AddressMessageScope>;
}

async function draw({ params, searchParams }: PageProps) {
  const { id } = await params;
  const sp = await searchParams;
  const t = await getTranslations('game.edit');
  const locale = await getLocale();

  const tErrors = await getTranslations('wizard.errors');
  const errorCode = first(sp.error);
  function buildErrorMessage(): string | undefined {
    if (!errorCode) return undefined;
    const key = errorCode as Parameters<typeof tErrors>[0];
    if (!tErrors.has(key)) return undefined;
    return tErrors(key, { list: '', held: 0 });
  }
  const errorMessage = buildErrorMessage();

  const supabase = await getServerClient();
  // Authz-gate (redirecter til '/' hvis ikke admin/oppretter), før noe av
  // spillet eller rosteren leses.
  const ctx = await requireAdminOrCreator(supabase, id);

  const { data: game, error: gameError } = await supabase
    .from('games')
    // Every column the form writes back must be read here, or a save resets it
    // (#2258): `EDIT_GAME_SELECT` is checked against the update in a test, and
    // carries the club/cup/league links the resume rule reads.
    .select(EDIT_GAME_SELECT)
    .eq('id', id)
    .maybeSingle<EditGameRow>();

  // Error ≠ absence (#1445): a transient query failure must reach the error
  // boundary, not bounce the organiser back to the game page as if the row
  // were gone. Only a genuine 0-row result redirects.
  if (gameError) {
    console.error('[GameEditPage] game fetch failed', gameError);
    throw gameError;
  }
  if (!game) {
    redirect({ href: `/games/${id}`, locale });
  }

  // Edits are allowed while the game is still in 'draft' or 'scheduled'. Once it
  // flips to 'active' or 'finished', frozen handicaps + recorded scores make the
  // roster and tee-off effectively immutable (same gate as the admin flow).
  if (game.status !== 'draft' && game.status !== 'scheduled') {
    redirect({ href: `/games/${id}?error=not_editable`, locale });
  }
  // #3174: a cup group's scorecard and its matches are set up from the cup, also
  // for an admin.
  const lock = bundleLock(game);
  if (lock) redirect({ href: `/games/${id}?error=${lock}`, locale });

  // #2269 (eierens svar 05.10, PR #2537): an organiser's draft resumes in the
  // wizard like admin's does, so «fortsett der du slapp» lands on «Klar?».
  // Same rule (`loadDraftResume`), same actions and publish path; the data are
  // the organiser's own (`/opprett-spill`'s), plus the draft's roster (#2210).
  // Scheduled games and cup-/league-linked drafts keep GameForm below.
  const resume = await loadDraftResume(supabase, id, game, () =>
    getOrganiserWizardMountData(ctx.userId),
  );
  if (resume) {
    const { wizardData, plan, playerRows } = resume;
    const players = await withRosterPlayerOptions(
      wizardData.players,
      playerRows.map((r) => r.user_id),
    );
    return (
      // `data-hides-bottom-nav`: the wizard owns its chrome, as on admin's edit
      // route (#2260).
      <div data-hides-bottom-nav>
        <AppShell showVersion={false}>
          <StoredRound {...storedRound(game, playerRows)}>
            <GameWizard
              courses={wizardData.courses}
              players={players}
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
              currentUserId={ctx.userId}
              initialExpectedPlayerCount={resumeExpectedPlayerCount(
                game.game_mode,
                playerRows.length,
              )}
              isAdmin={ctx.isAdmin}
              isClubAdmin={wizardData.isClubAdmin}
              formatGuide={wizardData.formatGuide}
              recentCourses={wizardData.recentCourses}
              teeOffNow={wizardData.teeOffNow}
              backHref={`/games/${id}`}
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
                  <Banner tone="info">{t('draftBanner')}</Banner>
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
  // `?del=` opens one of them. The overview draws its own title, so the page
  // header is only there for an open part.
  if (game.status === 'scheduled') {
    const view: GameFormView = await editViewOf(id, first(sp.del), game.mode_config);
    const tOverview = await getTranslations('wizard.form.overview');
    const tBanners = await getTranslations('admin.game.banners');
    const saved = first(sp.status) === 'updated';
    const body = (
      <Suspense fallback={<GameFormSkeleton />}>
        <EditGameFormBody gameId={id} game={game} view={view} title={title} userId={ctx.userId} />
      </Suspense>
    );
    return (
      <AppShell>
        <TopBar
          backHref={view === 'overview' ? `/games/${id}` : `/games/${id}/rediger`}
          kicker={tOverview('kicker')}
        />
        {view !== 'overview' && <PageHeader title={title} />}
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
      </AppShell>
    );
  }

  return (
    <AppShell>
      <TopBar backHref={`/games/${id}`} kicker={t('kicker')} />
      <PageHeader title={title} subtitle={t('subtitle')} />

      <div className="space-y-2">
        {errorMessage && (
          <AddressMessage>
            <Banner tone="error" testId="edit-error-banner">
              {errorMessage}
            </Banner>
          </AddressMessage>
        )}
        <Banner tone="info">{t('draftBanner')}</Banner>
      </div>

      <div className="mt-5">
        <Card>
          <Suspense fallback={<GameFormSkeleton />}>
            <EditGameFormBody gameId={id} game={game} view="full" title={title} userId={ctx.userId} />
          </Suspense>
        </Card>
      </div>
    </AppShell>
  );
}

async function EditGameFormBody({
  gameId,
  game,
  view,
  title,
  userId,
}: {
  gameId: string;
  game: EditGameRow;
  view: GameFormView;
  title: string;
  userId: string;
}) {
  const supabase = await getServerClient();
  const [{ courses, players }, playersResult, { recentCourses, teeOffNow }, earlierGuests] = await Promise.all([
    // includeEmail=false (#435): the creator-facing edit flow is non-admin, so
    // the roster must not carry co-players' e-postadresser into the payload.
    getNewGameFormData(false),
    supabase
      .from('game_players')
      .select('user_id, team_number, flight_number, tee_gender, tee_box_id, withdrawn_at')
      .eq('game_id', gameId)
      .returns<EditGamePlayerRow[]>(),
    // #2448: the signed-in user's own recent courses.
    getCourseAndTimeData(userId),
    myEarlierGuestsOrNone(userId),
  ]);

  if (playersResult.error) throw playersResult.error;

  const playerRows = playersResult.data ?? [];
  // #2433: a club tournament saves with an empty roster here too.
  const initialValues = buildEditFormInitialValues(game, playerRows);
  const stored = storedRound(game, playerRows);

  // #2210: every rostered player must be in the options, or the form hides
  // them (and best ball with finished teams crashed). Co-players the creator
  // can already see come first; the rest of the roster is added after them.
  const allPlayers = await withRosterPlayerOptions(
    players,
    playerRows.map((r) => r.user_id),
  );

  if (game.status === 'draft') {
    return (
      <StoredRound {...stored}>
        <GameForm
          courses={courses}
          players={allPlayers}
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

  // #2322 (eierens svar 25.10): the organiser gets «Start runden nå» and the
  // Startlista here too, as admin does.
  const editNav = await buildEditNav({
    gameId,
    playerRows,
    title,
    baseHref: `/games/${gameId}/rediger`,
    deleteHref: `/games/${gameId}/slett`,
    startlistHref: `/admin/games/${gameId}/startlista`,
    startAction: startScheduledGameAction.bind(null, gameId, 'game'),
  });

  return (
    <StoredRound {...stored}>
      <GameForm
        courses={courses}
        players={allPlayers}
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
