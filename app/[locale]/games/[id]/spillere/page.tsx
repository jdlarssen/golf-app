import { notFound } from 'next/navigation';
import { cardModeOf, sharesBallOnSomeHole } from '@/lib/scoring/modes/types';
import { getTranslations, getLocale } from 'next-intl/server';
import { getServerClient } from '@/lib/supabase/server';
import { requireAdminOrCreator } from '@/lib/admin/auth';
import { inviteRefusalTexts, shownRosterError } from '@/lib/games/rosterErrorCodes';
import { getGameWithPlayers } from '@/lib/games/getGameWithPlayers';
import type { EarlierGuest } from '@/lib/games/earlierGuests';
import { myEarlierGuestsOrNull } from '@/lib/games/myGuests';
import { getTeamCandidates, type TeamCandidate } from '@/lib/users/getTeamCandidates';
import { AppShell } from '@/components/ui/AppShell';
import { TopBar } from '@/components/ui/TopBar';
import { PageHeader } from '@/components/ui/PageHeader';
import { Banner } from '@/components/ui/Banner';
import { ScrollToAnchorOnStatus } from '@/components/ui/ScrollToAnchorOnStatus';
import { MiniRibbon } from '@/components/ui/MiniRibbon';
import { SmartLink } from '@/components/ui/SmartLink';
import { GuestBadge } from '@/components/ui/GuestBadge';
import { PlayerTeeBadge } from '@/components/ui/PlayerTeeBadge';
import { formatRevealName } from '@/lib/names/formatRevealName';
import { supportsWithdrawal } from '@/lib/scoring';
import { ApprovePlayerButton } from '@/app/[locale]/admin/games/[id]/ApprovePlayerButton';
import { flightBuckets, hasStartlista, organizerApprovalRow } from '@/lib/games/flightScope';
import { expectedTeamSize } from '@/lib/games/teamScope';
import { ReopenScorecardButton } from '@/app/[locale]/admin/games/[id]/ReopenScorecardButton';
import {
  adminWithdrawPlayer,
  adminUndoWithdraw,
  adminApproveScorecard,
  reopenScorecard,
} from '@/app/[locale]/admin/games/[id]/actions';
import { cancelGameInvitation } from './actions';
import { BroughtGuestsNote } from './BroughtGuestsNote';
import { readBroughtGuestsInGame } from '@/lib/games/broughtGuests';
import { sendGuestResult } from '@/app/[locale]/games/guestPlayerActions';
import { isGuestPlaceholderEmail } from '@/lib/games/createGuestPlayer';
import { guestsOthersSendFor } from '@/lib/games/guestClaimAccess';
import { getAdminClient } from '@/lib/supabase/admin';
import { fetchScorecardReviewData } from '@/lib/games/scorecardReviewData';
import { ScorecardTable } from '../_components/ScorecardTable';
import { SubmitButton } from '@/components/ui/SubmitButton';
import { WithdrawPlayerButton } from './WithdrawPlayerButton';
import { lockScopeGameIds } from '@/lib/sync/queueScope';
import { isRosterFull, organizerPlayerCap } from '@/lib/games/teamFormatLimits';
import { showsSignupsLink } from '@/lib/games/signupInbox';
import { isPubliclyViewable, signupShareUrl } from '@/lib/games/publicSignupVisibility';
import { ShareLinkField } from '@/components/ui/ShareLinkField';
import { EmailInviteScope, UntilRefused } from '@/components/ui/EmailInviteForm';
import { inviteEmailToGame } from '@/app/[locale]/admin/games/[id]/inviteToGameActions';
import { CreatorRosterClient } from './CreatorRosterClient';
import type { PlayerForHole } from '@/lib/games/getGameWithPlayers';
import type { AppLocale } from '@/i18n/routing';
import { withdrawalNotes } from '@/lib/games/withdrawalNotes';
import { localizeGameName } from '@/lib/games/autoGameName';
import { bundleLock, inBundle, playersOutsideMatches, withRoundDeliveries } from '@/lib/games/roundBundle';
import { holeCountForRange } from '@/lib/games/holeScope';
import { holeRangeForGame } from '@/lib/scoring/holeSegment';

type Params = Promise<{ id: string }>;
type SearchParams = Promise<{
  status?: string;
  error?: string;
  email?: string;
  // #2569: the team a removal left short, and how many are left on it.
  team?: string;
  count?: string;
  missing?: string;
  /** The guest a refused «Send resultatet» was about. */
  guest?: string;
}>;

const STATUS_KEYS = new Set([
  'invite_added',
  'invite_sent',
  'invite_held',
  'player_removed',
  // #2569: the removal left a team one short, or with too few.
  'player_removed_team_short',
  'player_removed_team_short_shamble',
  'player_removed_team_uneven',
  'player_withdrawn',
  'player_reinstated',
  'admin_approved',
  'scorecard_reopened',
  'invite_cancelled',
  'guest_added',
  'guest_claim_sent',
]);

function playerName(p: Pick<PlayerForHole, 'users'>): string {
  return formatRevealName(p.users?.name ?? '', p.users?.nickname ?? null);
}

/**
 * #2441: a pending player without a name shows the placeholder instead of an
 * empty line; one with a name keeps it.
 */
function rosterRowName(
  p: Pick<PlayerForHole, 'users'>,
  pendingProfile: boolean,
  pendingName: string,
): string {
  return pendingProfile && !p.users?.name?.trim() ? pendingName : playerName(p);
}

type RowState =
  | { key: 'stateWithdrawn' | 'stateApproved' | 'stateSubmitted' | 'statePendingProfile' | 'stateNotSubmitted' }
  | { key: 'stateSubmittedBy'; name: string }
  | null;

/** The roster row's state line, first match wins; «Trukket» goes first. */
function rowState(row: {
  withdrawn: boolean;
  approved: boolean;
  submitted: boolean;
  delivererName: string | null;
  pendingProfile: boolean;
  isActive: boolean;
}): RowState {
  if (row.withdrawn) return { key: 'stateWithdrawn' };
  if (row.approved) return { key: 'stateApproved' };
  if (row.submitted) {
    return row.delivererName != null
      ? { key: 'stateSubmittedBy', name: row.delivererName }
      : { key: 'stateSubmitted' };
  }
  // #2441: a published game may wait for a player's profile.
  if (row.pendingProfile) return { key: 'statePendingProfile' };
  if (row.isActive) return { key: 'stateNotSubmitted' };
  return null;
}

/**
 * Creator/admin roster + approval cockpit for a single game (#429). Gated on
 * requireAdminOrCreator — a game's creator (or an admin) manages their own
 * game; everyone else bounces to `/`.
 *
 * The roster is read via getGameWithPlayers (admin-client cache), so it renders
 * even for a non-playing creator; every write goes through a request-scoped
 * server action covered by creator RLS (migrations 0071 + 0072). The surface
 * adapts to game state:
 *  - draft/scheduled → add existing co-players, invite new ones by e-post,
 *    remove players, cancel pending invites.
 *  - active → withdraw/reinstate players (#386) and, when peer approval is on,
 *    approve stuck scorecards on behalf of the flight (#360 parity).
 *  - finished → read-only roster.
 */
export default async function CreatorSpillerePage({
  params,
  searchParams,
}: {
  params: Params;
  searchParams: SearchParams;
}) {
  const { id: gameId } = await params;
  const {
    status: statusParam,
    error: errorParam,
    email: emailParam,
    team: teamParam,
    count: countParam,
    missing: missingParam,
    guest: guestParam,
  } = await searchParams;
  const detailPath = `/games/${gameId}`;

  const t = await getTranslations('game.players');
  const tApprove = await getTranslations('game.approve');
  const tMixed = await getTranslations('mixedRound');
  const locale = (await getLocale()) as AppLocale;

  const supabase = await getServerClient();
  const role = await requireAdminOrCreator(supabase, gameId);

  const gwp = await getGameWithPlayers(gameId);
  if (!gwp) notFound();

  const { game, players } = gwp;

  const courseRes = game.course_id
    ? await supabase.from('courses').select('name').eq('id', game.course_id).maybeSingle<{ name: string }>()
    : { data: null as { name: string } | null };
  const courseName = courseRes.data?.name ?? null;

  // #2440: the way back to the signup requests once their varsel is gone.
  // #2288: also the organiser's door to «Steng påmeldingen», which lives on
  // the signups page only. When the link shows is `showsSignupsLink`. RLS
  // lets the creator read both (0071, is_game_creator_or_admin). A failed
  // read hides the link, and a failed count hides «N venter» rather than
  // claiming 0. #2570: the same read carries what the share link needs, fresh
  // rather than from the game cache, so «Steng påmeldingen» hides it at once.
  const [modeRes, pendingRes] = await Promise.all([
    supabase
      .from('games')
      .select('registration_mode, group_id, status, signups_closed_at, signup_deadline, short_id, tournament_id, is_round_card, source_game_id')
      .eq('id', gameId)
      .maybeSingle<{
        registration_mode: 'invite_only' | 'manual_approval' | 'open';
        group_id: string | null;
        status: 'draft' | 'scheduled' | 'active' | 'finished';
        signups_closed_at: string | null;
        signup_deadline: string | null;
        short_id: string;
        // K11-2b (#3042): a derived cup match keeps its strokes under the host.
        source_game_id: string | null;
        tournament_id: string | null;
        is_round_card: boolean;
      }>(),
    supabase
      .from('game_registration_requests')
      .select('id', { count: 'exact', head: true })
      .eq('game_id', gameId)
      .eq('status', 'pending'),
  ]);
  if (modeRes.error || pendingRes.error) {
    console.error('[spillere] signup link reads failed', {
      gameId,
      modeError: modeRes.error,
      pendingError: pendingRes.error,
    });
  }
  const modeRow = modeRes.error ? null : modeRes.data;
  // K11-2b (#3042): the queued strokes a withdrawal waits for. A failed read
  // keeps the game's own id: its strokes are the usual case.
  const lockGameIds = lockScopeGameIds({ id: gameId, source_game_id: modeRow?.source_game_id ?? null });
  const takesRequests =
    modeRow?.registration_mode === 'manual_approval' || modeRow?.registration_mode === 'invite_only';
  const pendingCount = pendingRes.error ? null : (pendingRes.count ?? 0);
  const pendingSignups = takesRequests ? pendingCount : null;
  const showSignupsLink =
    modeRow != null &&
    showsSignupsLink({
      status: game.status,
      registrationMode: modeRow.registration_mode,
      groupId: modeRow.group_id,
      cup: modeRow,
      pendingCount,
    });
  // #2570: an organiser without the admin role shares the signup link from
  // here (the admin card is behind requireAdmin). Same rule as the admin card
  // and the poster: isPubliclyViewable. A failed read shows nothing.
  const shareShortId = modeRow != null && isPubliclyViewable(modeRow) ? modeRow.short_id : null;
  const status = game.status;
  // #2289: the organiser's way to the Startlista, where they split the players
  // into flights. Same guard as the page itself and the game page's row.
  // Not for a scorecard or a match on a cup round: their flights are set in the cup.
  const showStartlistaLink = bundleLock(game) === null && hasStartlista(
    status,
    game.game_mode,
    expectedTeamSize(game.mode_config),
    players,
  );
  const unassignedFlightCount = showStartlistaLink ? flightBuckets(players).unassigned.length : 0;
  const tFlights = await getTranslations('admin.game.flights');
  const isPreStart = status === 'draft' || status === 'scheduled';
  // #1937: a cup match's roster is changed by swapping players on the cup,
  // never by removing a row here (RLS 0178 refuses it for non-admins).
  // #3174: a round and its matches keep the same players, also for an admin.
  const bundled = isPreStart && (await inBundle(getAdminClient(), gameId, game));
  const isCupRosterLocked = bundled || (game.tournament_id !== null && !role.isAdmin);
  // #3174: but one who is in none of its matches can only leave from here.
  const outside = isPreStart && isCupRosterLocked ? await playersOutsideMatches(getAdminClient(), gameId, game) : new Set<string>();
  const canRemove = (id: string) => isPreStart && (!isCupRosterLocked || outside.has(id));
  const isActive = status === 'active';
  // A cup group's card is open for all of them, and a shared card opens for the whole team.
  const matesLocked = !game.is_round_card && !sharesBallOnSomeHole(cardModeOf(game.game_mode, game.mode_config));
  const canWithdraw = supportsWithdrawal(cardModeOf(game.game_mode, game.mode_config));
  // #2213: no Trekk/Angre on a non-admin organiser's own row.
  // 0168's guard, clause (c), refuses a player changing their own
  // withdrawn_at, so the button always ended in ?error=db_players.
  // The same guard is why /avslutt (#1932) and the app
  // (endGamePlan.ts) hide the self checkbox. Admins pass the
  // guard on is_admin(), so they keep the buttons here.
  const canWithdrawRow = (p: PlayerForHole) => canWithdraw && (role.isAdmin || p.user_id !== role.userId);
  // #3209: «Trekk» and «Angre» act without a question here, so what they can
  // cost in Byttelag is said above the list.
  const mixedRound =
    isActive && game.game_mode === 'mixed_round'
      ? (await withdrawalNotes(game)).playing(
          players
            .filter((p) => canWithdrawRow(p) && !p.withdrawn_at)
            .map((p) => ({ userId: p.user_id, name: p.user_id === role.userId ? null : playerName(p) })),
        )
      : null;
  const undoNotes = mixedRound
    ? players
        .filter((p) => canWithdrawRow(p) && p.withdrawn_at && p.team_number !== null)
        .map((p) =>
          tMixed('withdraw.undo', { who: p.user_id === role.userId ? 'you' : 'other', name: playerName(p) }),
        )
    : [];
  // Same cap as the signup link and the add actions, over active players (#2059).
  const playerCap = organizerPlayerCap(game.game_mode, game.mode_config);
  const isFull = isRosterFull(playerCap, players.filter((p) => !p.withdrawn_at).length);

  // Pre-start the page needs two independent reads: the pending game-scoped
  // invitations and the creator's co-player network for the add-picker. They
  // don't depend on each other, so fetch them in parallel rather than letting
  // the invitations round-trip block the network lookup.
  //  - pendingInvites: request-scoped (creator sees their own via RLS 0072,
  //    admin sees all). Only meaningful before the round starts.
  //  - candidates: co-player network, minus whoever's already on the roster.
  // #1009 claim: på avsluttede spill listes gjestene med et «Send resultatet»-
  // skjema. E-postene hentes målrettet via service-role (de holdes bevisst ute
  // av getGameWithPlayers-payloaden, #435-disiplinen) — siden er gated bak
  // requireAdminOrCreator over.
  const isFinished = status === 'finished';
  // #3174: a match that reads another round's scorecard sends nothing
  // (`sendGuestResult.ts`): the guest's result belongs to the scorecard.
  let guestPlayers = isFinished && !modeRow?.source_game_id
    ? players.filter((p) => p.users?.is_guest)
    : [];
  let guestEmailById = new Map<string, string>();
  // #3174: guests whose result someone else sends (`guestClaimAccess.ts`).
  let othersSend: Set<string> | null = new Set();
  if (guestPlayers.length > 0) {
    // #1012: anonymiserte gjester (deleted_at satt) er ikke claimbare og
    // filtreres ut av claim-seksjonen — claimGuestEmail avviser dem uansett.
    const { data: guestRows } = await getAdminClient()
      .from('users')
      .select('id, email')
      .in(
        'id',
        guestPlayers.map((p) => p.user_id),
      )
      .is('deleted_at', null)
      .returns<{ id: string; email: string }[]>();
    guestEmailById = new Map((guestRows ?? []).map((r) => [r.id, r.email]));
    guestPlayers = guestPlayers.filter((p) => guestEmailById.has(p.user_id));
    othersSend = await guestsOthersSendFor(role.userId, gameId, [...guestEmailById.keys()]);
  }

  let pendingInvites: { id: string; email: string }[] = [];
  // #2207: the creator's network with masked addresses only (getTeamCandidates);
  // adding someone goes by id (recipient_user_id).
  let candidates: TeamCandidate[] = [];
  // #3174: the caller's own guests, over «Legg til gjest».
  let earlierGuests: EarlierGuest[] | null = [];
  // #2441: who on the roster has not finished their profile. The rule is the
  // start gate's RPC, fed the whole roster like the gate is. Display only: a
  // failed read marks nobody, and the gate still stops the start.
  let pendingProfileIds = new Set<string>();
  const readPendingProfiles = async (): Promise<Set<string>> => {
    if (players.length === 0) return new Set();
    const { data, error } = await supabase.rpc('incomplete_profile_ids', {
      p_user_ids: players.map((p) => p.user_id),
    });
    if (error) {
      console.error('[spillere] pending-profile read failed', { gameId, error });
      return new Set();
    }
    return new Set((data ?? []).map((r) => r.id));
  };
  // #2607: who brought which guests, so the row says the guests leave with
  // the player. One read for the whole roster, through the service role (the
  // guests' requests are not readable for the organiser under RLS; the page is
  // gated behind requireAdminOrCreator above). Display only: a failed read
  // shows no line, and «Fjern» still takes the guests with it.
  let guestNamesByHost = new Map<string, string[]>();
  const readGuestNames = async (): Promise<Map<string, string[]>> => {
    if (!players.some((p) => canRemove(p.user_id))) return new Map();
    const read = await readBroughtGuestsInGame(getAdminClient(), gameId);
    if (!read.ok) return new Map();
    return new Map(
      [...read.byHost].map(([host, guests]) => [
        host,
        guests.flatMap((g) => (g.name ? [g.name] : [])),
      ]),
    );
  };
  if (isPreStart) {
    const rosterIds = new Set(players.map((p) => p.user_id));
    const [invitesRes, network, pendingIds, guestNames, guestsBefore] = await Promise.all([
      supabase
        .from('invitations')
        .select('id, email')
        .eq('game_id', gameId)
        .is('accepted_at', null)
        .order('created_at', { ascending: true })
        .returns<{ id: string; email: string }[]>(),
      getTeamCandidates(role.userId),
      readPendingProfiles(),
      readGuestNames(),
      myEarlierGuestsOrNull(role.userId),
    ]);
    earlierGuests = guestsBefore;
    pendingProfileIds = pendingIds;
    guestNamesByHost = guestNames;
    pendingInvites = invitesRes.data ?? [];
    candidates = network.filter((c) => !rosterIds.has(c.id));
  }

  // #1067: admin_approved skips the top banner — the redirect now lands (or,
  // via ScrollToAnchorOnStatus, scrolls) straight to the pending-approvals
  // section further down, and a banner up here would force a scroll back to
  // page top, undoing the whole point of the anchor jump.
  const rosterError = shownRosterError(errorParam, status);
  const banner = statusParam && statusParam !== 'admin_approved' && STATUS_KEYS.has(statusParam) ? (
    // #2569: a team left with too few is a warning; the rest report success.
    <Banner tone={statusParam === 'player_removed_team_uneven' ? 'warning' : 'success'}>
      {t(`statusMessages.${statusParam}` as Parameters<typeof t>[0], {
        email: emailParam ?? '',
        team: Number(teamParam ?? 0),
        count: Number(countParam ?? 0),
        missing: Number(missingParam ?? 1),
      })}
    </Banner>
  ) : rosterError ? (
    <Banner
      tone={
        rosterError === 'guest_claim_mail_failed' ||
        rosterError === 'invites_failed'
          ? 'warning'
          : rosterError === 'game_full'
            ? 'info'
            : 'error'
      }
    >
      {t(`errorMessages.${rosterError}`, {
        max: playerCap ?? 0,
        email: emailParam ?? '',
        name: guestPlayers.map((p) => (p.user_id === guestParam ? playerName(p) : '')).join(''),
      })}
    </Banner>
  ) : null;

  // #3174: the players of a match deliver on the round, so the state line reads
  // it there. The buttons stay with the rows of this game.
  const cards = await withRoundDeliveries(getAdminClient(), game, players);

  // Pending approvals across all flights (override use-case: a peer vanished).
  const awaitingApproval =
    isActive && game.require_peer_approval
      ? players.filter((p) => !p.withdrawn_at && p.submitted_at && !p.approved_at)
      : [];
  // #2213: a non-admin organiser can never approve their own card (0168's
  // guard only lets them clear it), so that row gets an explanation instead
  // of a button that always fails.
  const approvalPlayers = players.map((p) => ({ ...p, is_guest: p.users?.is_guest === true }));
  const approvalRowFor = (cardUserId: string) =>
    organizerApprovalRow(
      approvalPlayers,
      game.game_mode,
      { userId: role.userId, isAdmin: role.isAdmin },
      cardUserId,
    );
  const anyCanApprove = awaitingApproval.some(
    (p) => approvalRowFor(p.user_id) === 'can_approve',
  );

  // #1586: den som godkjenner må kunne se kortet. Scores via service-role —
  // siden er gated bak requireAdminOrCreator (samme mønster som gjeste-
  // e-postene, #1009); RLS-klienten ville returnert tomt for andre flighter
  // eller skjult visning (#1542: gaten på call-site ER håndhevelsen).
  // #2213: the card follows the row owner, so a teammate in the one-ball
  // formats shows the team's strokes (whole roster, withdrawn included).
  const { holes: approvalHoles, scoresByHolder: approvalScores } =
    await fetchScorecardReviewData(
      supabase,
      getAdminClient(),
      gameId,
      game.course_id,
      {
        mode: cardModeOf(game.game_mode, game.mode_config),
        roster: players,
        holderIds: awaitingApproval.map((p) => p.user_id),
      },
    );

  return (
    <AppShell>
      {/* #1067: server-action redirects drop URL hash fragments, so this
          fallback scrolls to the pending-approvals section client-side
          whenever the admin_approved redirect lands here. */}
      <ScrollToAnchorOnStatus
        status={statusParam}
        matchStatus="admin_approved"
        anchorId="leverte-scorekort"
      />
      <TopBar backHref={detailPath} kicker={t('kicker')} />
      <PageHeader
        title={t('heading')}
        subtitle={t('subtitle', { name: localizeGameName(game.name, courseName, locale) })}
      />

      <EmailInviteScope action={inviteEmailToGame.bind(null, gameId)}>
      <div className="space-y-6">
        <UntilRefused>{banner}</UntilRefused>

        {showSignupsLink && (
          <SmartLink
            href={`/admin/games/${gameId}/signups`}
            data-testid="signups-link"
            className="flex min-h-[44px] flex-wrap items-center justify-between gap-x-3 rounded-full border border-border bg-surface px-4 py-3 text-sm font-medium text-text transition-colors hover:bg-primary-soft"
          >
            <span>{t('signupsLink')}</span>
            {pendingSignups !== null && (
              <span className="tabular-nums text-muted">
                {t('signupsWaiting', { count: pendingSignups })}
              </span>
            )}
          </SmartLink>
        )}

        {shareShortId && (
          <section data-testid="share-signup-section">
            <MiniRibbon>{t('shareSection')}</MiniRibbon>
            <div className="space-y-3">
              <ShareLinkField
                url={signupShareUrl(shareShortId)}
                ariaLabel={t('shareUrlAriaLabel')}
                copyLabel={t('shareCopy')}
                copiedLabel={t('shareCopied')}
                errorText={t('shareCopyFailure')}
                testId="share-signup-link"
              />
              <SmartLink
                href={`/signup/${shareShortId}/plakat`}
                data-testid="poster-link"
                className="block min-h-[44px] rounded-full border border-border bg-surface px-4 py-3 text-center text-sm font-medium text-text transition-colors hover:bg-primary-soft"
              >
                {t('sharePoster')}
              </SmartLink>
            </div>
          </section>
        )}

        {showStartlistaLink && (
          <SmartLink
            href={`/admin/games/${gameId}/startlista`}
            data-testid="startlista-link"
            className="flex min-h-[44px] flex-wrap items-center justify-between gap-x-3 rounded-full border border-border bg-surface px-4 py-3 text-sm font-medium text-text transition-colors hover:bg-primary-soft"
          >
            <span>{tFlights('sectionLabel')}</span>
            {unassignedFlightCount > 0 && (
              <span className="tabular-nums text-warning-text">
                {tFlights('unassignedShort', { count: unassignedFlightCount })}
              </span>
            )}
          </SmartLink>
        )}

        {/* ── Roster ───────────────────────────────────────────────── */}
        <section>
          <MiniRibbon>{t('rosterSection')}</MiniRibbon>
          {isPreStart && isCupRosterLocked && (
            <p className="mb-2 px-1 text-sm text-muted" data-testid="cup-roster-locked-hint">
              {t('cupRosterLockedHint')}
            </p>
          )}
          {/* #3209: «Trekk» acts without a question here, so the line comes first. */}
          {mixedRound && (
            <p className="mb-2 px-1 text-sm text-muted" data-testid="mixed-round-withdraw-hint">
              {mixedRound.text}
            </p>
          )}
          {[...(mixedRound?.notes ?? []), ...undoNotes].map((note) => (
            <p key={note} data-testid="missing-scores" className="mb-2 px-1 text-sm text-muted">{note}</p>
          ))}
          {players.length === 0 ? (
            <p className="px-1 text-sm text-muted">{t('noPlayers')}</p>
          ) : (
            <ul className="space-y-2">
              {players.map((p, i) => {
                const card = cards[i];
                const wd = !!p.withdrawn_at;
                const submitted = !!p.submitted_at;
                // #2200: «Levert av …» when the scorekeeper delivered the card.
                const deliverer =
                  card.submitted_by_user_id != null && card.submitted_by_user_id !== p.user_id
                    ? players.find((q) => q.user_id === card.submitted_by_user_id)
                    : undefined;
                const pendingProfile = pendingProfileIds.has(p.user_id);
                const state = rowState({
                  withdrawn: !!card.withdrawn_at,
                  approved: !!card.approved_at,
                  submitted: !!card.submitted_at,
                  delivererName: deliverer ? playerName(deliverer) : null,
                  pendingProfile,
                  isActive,
                });
                const stateLabel =
                  state === null
                    ? null
                    : state.key === 'stateSubmittedBy'
                      ? t('stateSubmittedBy', { name: state.name })
                      : t(state.key);
                return (
                  <li
                    key={p.user_id}
                    className="flex items-center justify-between gap-3 rounded-xl border border-border bg-surface px-3.5 py-3"
                  >
                    <div className="min-w-0">
                      <div className="flex min-w-0 items-center gap-2">
                        <p className={`truncate text-sm font-medium ${wd ? 'text-muted line-through' : 'text-text'}`}>
                          {rosterRowName(p, pendingProfile, t('pendingPlayerName'))}
                        </p>
                        {p.users?.is_guest && <GuestBadge className="shrink-0" />}
                        {/* #3105: a player off another tee than the round's. */}
                        {p.tee_box_id && p.tee_box && (
                          <PlayerTeeBadge teeName={p.tee_box.name} className="shrink-0" />
                        )}
                      </div>
                      {stateLabel && (
                        <p
                          className="mt-0.5 text-xs text-muted"
                          data-testid="player-state"
                          data-delivered-by={deliverer?.user_id}
                        >
                          {stateLabel}
                        </p>
                      )}
                      <BroughtGuestsNote
                        guestNames={guestNamesByHost.get(p.user_id)}
                        playerName={playerName(p)}
                      />
                    </div>

                    {/* Row actions. Wrapped so a submitted player in a
                        withdrawal-capable mode can show both Trekk and Åpne
                        for redigering without justify-between pushing them
                        apart (#1362). */}
                    <div className="flex shrink-0 flex-wrap items-center justify-end gap-2">
                      {/* Destructive: «Fjern» opens its own confirm page,
                          which names the guests that leave too (audit
                          2026-11-20). */}
                      {canRemove(p.user_id) && (
                        <SmartLink
                          href={`/games/${gameId}/spillere/fjern/${p.user_id}`}
                          data-testid="remove-player-button"
                          className="flex min-h-[44px] items-center rounded-full border border-border px-3.5 py-2 text-sm font-medium text-muted transition-colors hover:border-danger/40 hover:text-danger"
                        >
                          {t('removeButton')}
                        </SmartLink>
                      )}

                      {isActive && canWithdrawRow(p) && !wd && (
                        <form action={adminWithdrawPlayer.bind(null, gameId, p.user_id)}>
                          <WithdrawPlayerButton
                            gameIds={lockGameIds}
                            playerId={p.user_id}
                            label={t('withdrawButton')}
                          />
                        </form>
                      )}

                      {isActive && canWithdrawRow(p) && wd && (
                        <form action={adminUndoWithdraw.bind(null, gameId, p.user_id)}>
                          <button
                            type="submit"
                            data-testid="undo-withdraw-player"
                            className="min-h-[44px] whitespace-nowrap rounded-full border border-border px-3.5 py-2 text-sm font-medium text-muted transition-colors hover:border-accent/50 hover:text-text"
                          >
                            {t('undoWithdrawButton')}
                          </button>
                        </form>
                      )}

                      {/* #1362: gjenåpning gjelder ALLE leverte kort, også de
                          godkjente — det er der den eneste angreveien mangler
                          (peer-avvisningen forsvinner ved godkjenning). */}
                      {isActive && submitted && (
                        <ReopenScorecardButton
                          reopenAction={reopenScorecard.bind(null, gameId, p.user_id)}
                          playerName={playerName(p)}
                          guest={p.users?.is_guest ? { matesLocked } : undefined}
                        />
                      )}
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </section>

        {/* ── Send resultatet til gjesten (finished, #1009) ─────────── */}
        {guestPlayers.length > 0 && (
          <section>
            <MiniRibbon>{t('guestClaim.section')}</MiniRibbon>
            {guestPlayers.some((p) => !othersSend?.has(p.user_id)) && (
              <p className="mb-2 px-1 text-sm text-muted">{t('guestClaim.hint')}</p>
            )}
            <ul className="space-y-2">
              {guestPlayers.map((p) => {
                if (othersSend?.has(p.user_id)) {
                  return (
                    <li key={p.user_id} className="rounded-xl border border-border bg-surface px-3.5 py-3">
                      <p className="text-sm text-text">
                        {t('errorMessages.guest_claim_not_maker', { name: playerName(p) })}
                      </p>
                    </li>
                  );
                }
                const guestEmail = guestEmailById.get(p.user_id) ?? '';
                const claimedTo =
                  guestEmail && othersSend && !isGuestPlaceholderEmail(guestEmail)
                    ? guestEmail
                    : null;
                return (
                  <li
                    key={p.user_id}
                    className="rounded-xl border border-border bg-surface px-3.5 py-3"
                  >
                    <div className="flex min-w-0 items-center gap-2">
                      <p className="truncate text-sm font-medium text-text">
                        {playerName(p)}
                      </p>
                      <GuestBadge className="shrink-0" />
                    </div>
                    {claimedTo && (
                      <p className="mt-1 text-xs text-muted">
                        {t('guestClaim.sentTo', { email: claimedTo })}
                      </p>
                    )}
                    <form
                      action={sendGuestResult.bind(null, gameId)}
                      className="mt-2 flex flex-col gap-2 sm:flex-row"
                    >
                      <input type="hidden" name="guest_user_id" value={p.user_id} />
                      <input
                        type="email"
                        name="guest_email"
                        required
                        autoComplete="off"
                        defaultValue={claimedTo ?? undefined}
                        placeholder={t('guestClaim.emailPlaceholder')}
                        aria-label={t('guestClaim.emailAriaLabel')}
                        className="flex-1 rounded-xl border border-border bg-bg px-3.5 py-3 text-text placeholder-muted/70 transition-[border-color,box-shadow] duration-150 focus:border-accent"
                      />
                      <SubmitButton
                        pendingLabel={t('guestClaim.sendPending')}
                        className="min-h-[44px] rounded-full bg-primary px-4 py-3 font-medium text-white transition-colors hover:bg-primary-hover dark:text-bg"
                      >
                        {claimedTo
                          ? t('guestClaim.resendButton')
                          : t('guestClaim.sendButton')}
                      </SubmitButton>
                    </form>
                  </li>
                );
              })}
            </ul>
          </section>
        )}

        {/* ── Pending approvals (active + peer approval) ───────────── */}
        {/* id="leverte-scorekort" (#1067): shared anchor name with the admin
            Sekretariatet page's equivalent section, so the post-approve
            redirect can scroll straight back here instead of to page top. */}
        {awaitingApproval.length > 0 && (
          <section id="leverte-scorekort">
            <MiniRibbon>{t('approvalSection')}</MiniRibbon>
            {anyCanApprove && (
              <p className="mb-2 px-1 text-sm text-muted">
                {t('approvalHint')}
              </p>
            )}
            <ul className="space-y-2">
              {awaitingApproval.map((p) => {
                const approvalRow = approvalRowFor(p.user_id);
                return (
                  <li
                    key={p.user_id}
                    data-testid={`awaiting-approval-${p.user_id}`}
                    className="rounded-xl border border-border bg-surface px-3.5 py-3"
                  >
                    <div className="flex items-center justify-between gap-3">
                      <p className="min-w-0 truncate text-sm font-medium text-text">
                        {playerName(p)}
                      </p>
                      {approvalRow === 'can_approve' && (
                        <ApprovePlayerButton
                          approveAction={adminApproveScorecard.bind(null, gameId, p.user_id)}
                        />
                      )}
                    </div>
                    {approvalRow === 'own_card_needs_peer' && (
                      <p
                        data-testid="own-card-needs-peer"
                        className="mt-1 text-sm text-muted"
                      >
                        {t('ownCard.needsPeer')}
                      </p>
                    )}
                    {approvalRow === 'own_card_no_peer' && (
                      <p
                        data-testid="own-card-no-peer"
                        className="mt-1 text-sm text-muted"
                      >
                        {t('ownCard.noPeer')}
                      </p>
                    )}
                    {approvalHoles.length > 0 && (
                      <details
                        data-testid="submitted-scorecard-details"
                        className="mt-2"
                      >
                        <summary className="tap-extend text-sm text-muted cursor-pointer hover:text-text transition-colors [--tap-extend:-8px_0_-16px]">
                          {tApprove('showCard', { holes: holeCountForRange(holeRangeForGame(game)) })}
                        </summary>
                        <ScorecardTable
                          holes={approvalHoles}
                          scores={approvalScores.get(p.user_id) ?? new Map()}
                          teeGender={p.tee_gender}
                          holeRange={holeRangeForGame(game)}
                        />
                      </details>
                    )}
                  </li>
                );
              })}
            </ul>
          </section>
        )}

        {/* ── Pending invitations (pre-start) ──────────────────────── */}
        {isPreStart && pendingInvites.length > 0 && (
          <section>
            <MiniRibbon>{t('pendingInvitesSection')}</MiniRibbon>
            <ul className="space-y-2">
              {pendingInvites.map((inv) => (
                <li
                  key={inv.id}
                  className="flex items-center justify-between gap-3 rounded-xl border border-border bg-surface px-3.5 py-3"
                >
                  <p className="min-w-0 truncate text-sm text-text">{inv.email}</p>
                  <form action={cancelGameInvitation.bind(null, gameId)}>
                    <input type="hidden" name="invitation_id" value={inv.id} />
                    <button
                      type="submit"
                      className="min-h-[44px] rounded-full border border-border px-3.5 py-2 text-sm font-medium text-muted transition-colors hover:border-danger/40 hover:text-danger"
                    >
                      {t('cancelInviteButton')}
                    </button>
                  </form>
                </li>
              ))}
            </ul>
          </section>
        )}

        {/* ── Add players (pre-start) ──────────────────────────────── */}
        {isPreStart && !bundled && (
          <section>
            <MiniRibbon>{t('addPlayersSection')}</MiniRibbon>
            <div className="rounded-xl border border-border bg-surface px-3.5 py-4">
              {isFull && (
                <div className="mb-4">
                  <Banner tone="info" testId="roster-game-full-banner">
                    {t('fullBanner', { max: playerCap ?? 0 })}
                  </Banner>
                </div>
              )}
              <CreatorRosterClient
                gameId={gameId}
                candidates={candidates}
                disabled={isFull}
                earlierGuests={earlierGuests}
                inRound={players.map((p) => ({ id: p.user_id, name: p.users?.name ?? null }))}
                inviteReasons={inviteRefusalTexts((code, values) => t(`errorMessages.${code}`, values), playerCap)}
              />
            </div>
          </section>
        )}
      </div>
      </EmailInviteScope>
    </AppShell>
  );
}
