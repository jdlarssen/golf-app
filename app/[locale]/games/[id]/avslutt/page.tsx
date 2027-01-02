import type { ReactNode } from 'react';
import { getTranslations, getLocale } from 'next-intl/server';
import { notFound } from 'next/navigation';
import { after } from 'next/server';
import { Link, redirect } from '@/i18n/navigation';
import { getServerClient } from '@/lib/supabase/server';
import { getAdminClient } from '@/lib/supabase/admin';
import { requireAdminOrCreator } from '@/lib/admin/auth';
import { markReadOnVisit } from '@/lib/notifications/markRead';
import { AppShell } from '@/components/ui/AppShell';
import { TopBar } from '@/components/ui/TopBar';
import { PageHeader } from '@/components/ui/PageHeader';
import { QueueGatedSubmitButton } from '@/components/sync/QueueGatedSubmitButton';
import { lockScopeGameIds } from '@/lib/sync/queueScope';
import { Banner } from '@/components/ui/Banner';
import { HolesFilledNote, HolesLeftNote, LeagueFinishNote } from '@/components/games/FinishGaps';
import { RemindMissing } from '@/components/games/RemindMissing';
import {
  END_ANYWAY_FORM_ID,
  MissingPlayersWithdrawList,
} from '@/components/games/MissingPlayersWithdrawList';
import { formatRevealName } from '@/lib/names/formatRevealName';
import { finishWithdrawalOffered } from '@/lib/games/softWithdrawRule';
import {
  noPeerApproves,
  organizerApprovalRow,
  type ApprovalPlayer,
  type OrganizerApprovalRow,
} from '@/lib/games/flightScope';
import { resultPlace } from '@/lib/games/groupScorecard';
import { matchesFinishNote } from '@/lib/games/matchesFinishNote';
import { openRoundOf, withRoundDeliveries } from '@/lib/games/roundBundle';
import type { GameStatus } from '@/lib/games/status';
import { cardModeOf, type GameMode } from '@/lib/scoring/modes/types';
import { localizeGameName } from '@/lib/games/autoGameName';
import { splitFinishRoster, stampsFromRow } from '@/lib/games/finishGate';
import { loadSideSlotViews } from '@/lib/games/finishSideSlots';
import {
  SideWinnersForm,
  type PlayerOption,
} from '@/app/[locale]/admin/games/[id]/avslutt/SideWinnersForm';
import { endGameWithSideWinners } from '@/app/[locale]/admin/games/[id]/avslutt/actions';
import { endGame } from '@/app/[locale]/admin/games/[id]/actions';
import { endGameMarkingWithdrawals } from '@/app/[locale]/admin/games/[id]/avslutt-likevel/actions';
import { remindMissingPlayers } from './actions';
import { MissingChoicesNote } from '@/components/games/MissingChoicesNote';
import { OpenMatchesNote } from '@/components/games/OpenMatchesNote';
import { withdrawalNotes } from '@/lib/games/withdrawalNotes';
import { TeeShotOrganizerNotice } from '@/components/games/TeeShotOrganizerNotice';

type Params = Promise<{ id: string }>;
// `status=reminded` er kvitteringen purre-action-en redirecter tilbake med
// (#1889) — samme search-param-mønster som admin-status-siden bruker.
type SearchParams = Promise<{ error?: string; status?: string }>;

/**
 * What the wait-for-approval state can offer the organiser (#2213). A
 * non-admin organiser can't approve their own card (0168's guard), so the
 * approval override only helps for the other cards. When nobody can approve
 * the organiser's card, the way out is to reopen it on /spillere and finish
 * anyway.
 */
function unapprovedApprovalState(
  players: ApprovalPlayer[],
  gameMode: GameMode,
  viewer: { userId: string; isAdmin: boolean },
  unapprovedUserIds: string[],
): {
  anyCanApprove: boolean;
  ownCardRow: OrganizerApprovalRow | undefined;
  allOwnCardNoPeer: boolean;
  noPeer: boolean;
} {
  const rows = unapprovedUserIds.map((userId) => ({
    userId,
    row: organizerApprovalRow(players, gameMode, viewer, userId),
  }));
  return {
    anyCanApprove: rows.some((r) => r.row === 'can_approve'),
    ownCardRow: rows.find((r) => r.userId === viewer.userId)?.row,
    // #2661: also when every card waits for its marker in a simulator league:
    // nobody in the flight approves there, so «a flightmate must approve»
    // would point the player at someone who cannot.
    allOwnCardNoPeer:
      rows.length > 0 &&
      rows.every((r) => r.row === 'own_card_no_peer' || r.row === 'card_awaits_marker'),
    noPeer: noPeerApproves(players, gameMode, unapprovedUserIds),
  };
}

/**
 * Creator-facing «Avslutt spill»-flate (#427) — the non-admin mirror of the
 * admin finish flow, in `AppShell` instead of the Sekretariat shell. Gated on
 * `requireAdminOrCreator`, so a game's creator (or an admin) can finish their
 * own game; everyone else bounces to `/`.
 *
 * Unlike the admin side (split across /avslutt + /avslutt-likevel), this is one
 * page that adapts to the game's state, delegating to the SAME server actions
 * the admin uses (their redirects branch to /games/* for a non-admin caller):
 *  - peer-approval still pending → blocking notice, no finish button (the gate
 *    the action would enforce anyway, surfaced here as a wait state up front;
 *    action failures also render as ?error banners on /games/[id] since #1361).
 *  - side tournament on → LD/CTP winner picker (endGameWithSideWinners). Missing
 *    submitters are listed and auto-allowed (allowMissing = missing > 0).
 *  - no side tournament + missing submitters → «avslutt likevel» with optional
 *    per-player WD (endGameMarkingWithdrawals).
 *  - no side tournament + everyone submitted → plain confirm (endGame).
 */
export default async function CreatorAvsluttPage({
  params,
  searchParams,
}: {
  params: Params;
  searchParams: SearchParams;
}) {
  const { id: gameId } = await params;
  const { error, status: notice } = await searchParams;
  const t = await getTranslations('game.finish');
  const tPlayers = await getTranslations('game.players');
  const tMixed = await getTranslations('mixedRound');
  const locale = await getLocale();
  const detailPath = `/games/${gameId}`;

  const supabase = await getServerClient();
  // Authz gate (redirects to '/' unless admin or creator). `role.userId` hides
  // the signed-in organiser's own withdraw checkbox in the list below (#1932).
  const role = await requireAdminOrCreator(supabase, gameId);
  // #2203: «Alle har levert» and the stale reminder link here. #2759: they wait
  // until the game is finished, so the visit only checks that. Registered before
  // the game read: after() also runs when a finished game redirects to the game
  // page.
  after(() => markReadOnVisit({ userId: role.userId, surface: 'gameFinish', entityId: gameId }));

  const { data: game, error: gameError } = await supabase
    .from('games')
    .select(
      'id, name, status, require_peer_approval, game_mode, mode_config, course_id, hole_from, hole_to, side_tournament_enabled, side_ld_count, side_ctp_count, side_ld_holes, side_ctp_holes, source_game_id, is_round_card, tournament_id, courses(name)',
    )
    .eq('id', gameId)
    .maybeSingle<{
      id: string;
      name: string;
      status: GameStatus;
      // K11-2b (#3042): a derived cup match keeps its strokes under the host.
      source_game_id: string | null;
      is_round_card: boolean;
      tournament_id: string | null;
      require_peer_approval: boolean;
      game_mode: GameMode;
      // #2580: for the tee-shot notice.
      mode_config: unknown;
      // #3209: the scored round, for the open holes.
      course_id: string;
      hole_from: number;
      hole_to: number;
      side_tournament_enabled: boolean;
      side_ld_count: number;
      side_ctp_count: number;
      // #2283: the hole for each slot, for the label and the flights' reports.
      side_ld_holes: (number | null)[] | null;
      side_ctp_holes: (number | null)[] | null;
      courses: { name: string } | null;
    }>();

  // #3199: a read that fails is not «finnes ikke».
  if (gameError) throw gameError;
  if (!game) notFound();
  if (game.status !== 'active') {
    redirect({ href: `${detailPath}?error=not_active`, locale });
  }
  // #3174: a match on another round is finished with it.
  const round = await openRoundOf(supabase, game);
  if (round) redirect({ href: `/games/${round}/avslutt`, locale });
  // K11-2b (#3042): the queued strokes finishing would lock.
  const lockGameIds = lockScopeGameIds(game);
  const result = resultPlace(game);

  // #2213: roster via service-role. The `users` SELECT policy has no organiser
  // branch, so a non-playing organiser got empty names in every list below.
  // The page is gated by requireAdminOrCreator above, and that gate is the
  // enforcement (same pattern as /spillere, #1542/#1586).
  const { data: ownRows } = await getAdminClient()
    .from('game_players')
    .select(
      'user_id, flight_number, submitted_at, submitted_by_user_id, marker_user_id, approved_at, withdrawn_at, users!game_players_user_id_fkey(name, nickname, is_guest)',
    )
    .eq('game_id', gameId)
    .returns<
      {
        user_id: string;
        flight_number: number | null;
        submitted_at: string | null;
        // #2200: who delivered — the one who did may not approve the card.
        submitted_by_user_id: string | null;
        // #2661: the marker approves a simulator-league card, not the flight.
        marker_user_id: string | null;
        approved_at: string | null;
        withdrawn_at: string | null;
        users: { name: string | null; nickname: string | null; is_guest: boolean } | null;
      }[]
    >();

  const gamePlayers = await withRoundDeliveries(getAdminClient(), game, ownRows ?? []);

  const displayName = (gp: { users: { name: string | null; nickname: string | null } | null }) =>
    formatRevealName(gp.users?.name ?? '', gp.users?.nickname ?? null);

  // The finish gate's lists (`finishGate`, #2222): withdrawn players are out of
  // the ranking entirely and never block the end. Peer approval (when required)
  // blocks finishing — endGame bounces unapproved scorecards. The creator's
  // sanctioned way out is the approval override on /spillere (#429), so the
  // wait state below links there instead of dead-ending.
  const { active, missing, unapproved } = splitFinishRoster(
    gamePlayers,
    stampsFromRow,
    game.require_peer_approval,
  );
  const { anyCanApprove, ownCardRow, allOwnCardNoPeer, noPeer } = unapprovedApprovalState(
    gamePlayers.map((gp) => ({ ...gp, is_guest: gp.users?.is_guest === true })),
    game.game_mode,
    role,
    unapproved.map((gp) => gp.user_id),
  );

  const sideOn =
    game.side_tournament_enabled &&
    game.side_ld_count + game.side_ctp_count > 0;

  const playerOptions: PlayerOption[] = active.map((gp) => ({
    user_id: gp.user_id,
    display_name: displayName(gp),
  }));

  // #3209: in Byttelag a hole without a score can take points from the others.
  const mixedRound = game.game_mode === 'mixed_round' ? await withdrawalNotes(game) : null;
  const own = missing.filter((gp) => gp.user_id === role.userId).map((gp) => ({ userId: gp.user_id, name: null }));
  const others = missing
    .filter((gp) => gp.user_id !== role.userId)
    .map((gp) => ({ userId: gp.user_id, name: displayName(gp) }));
  // The organiser has no tick on their own row, so only the others can be withdrawn here.
  const ending = missing.length > 0 ? mixedRound?.ending(others) : undefined;
  const ownMissing = mixedRound?.missing(own) ?? [];
  const openHoles =
    mixedRound?.openHoles(
      (id) => {
        const gp = gamePlayers.find((p) => p.user_id === id);
        return gp ? displayName(gp) : '';
      },
      // With side winners to pick, the page has no ticks.
      sideOn ? [] : others.map(({ userId }) => userId),
    ) ?? [];
  const noteLines = (notes: string[]) =>
    [...new Set(notes)].map((note) => (
      <p key={note} data-testid="missing-scores" className="text-sm text-muted">{note}</p>
    ));

  const missingList = missing.length > 0 && (
    <div
      data-testid="finish-missing"
      className="rounded-xl border border-warning/30 bg-warning/10 px-3.5 py-3 text-sm text-warning-text"
    >
      <p className="font-medium">
        {t('missingCount', { count: missing.length })}
      </p>
      <ul className="mt-1.5 list-disc space-y-0.5 pl-5">
        {missing.map((gp) => (
          <li key={gp.user_id} data-testid={`finish-missing-${gp.user_id}`}>
            {displayName(gp)}
            <HolesFilledNote gameId={gameId} userId={gp.user_id} />
          </li>
        ))}
      </ul>
      <div className="mt-2 text-text">
        <LeagueFinishNote gameId={gameId} players={gamePlayers} nameOf={displayName}>
          <p>{t('missingNote')}</p>
        </LeagueFinishNote>
      </div>
    </div>
  );

  // Purreknappen (#1889). Uten den er «marker dem som trukket» eneste vei
  // videre herfra — en destruktiv handling som det ene alternativet. Begge
  // grenene under som viser manglende leveringer rendrer den.
  // #3174: nobody can deliver on a round that is not being played, so a match
  // that is still open has nobody to remind.
  const remindBlock = missing.length > 0 && !game.source_game_id && (
    <RemindMissing
      gameId={gameId}
      remindAction={remindMissingPlayers.bind(null, gameId)}
      justReminded={notice === 'reminded'}
    />
  );

  let body: ReactNode;

  if (unapproved.length > 0) {
    // Can't finish until every submitted scorecard is approved by a co-player.
    body = (
      <div className="space-y-4 px-1">
        <div className="rounded-xl border border-warning/30 bg-warning/10 px-3.5 py-3 text-sm text-warning-text">
          <p className="font-medium">
            {t('unapprovedCount', { count: unapproved.length })}
          </p>
          <ul className="mt-1.5 list-disc space-y-0.5 pl-5">
            {unapproved.map((gp) => (
              <li key={gp.user_id}>{displayName(gp)}</li>
            ))}
          </ul>
          {!allOwnCardNoPeer && !noPeer && (
            <p className="mt-2 text-text">
              {t('unapprovedNote')}
            </p>
          )}
          {anyCanApprove && (
            <p className="mt-2 text-text">
              {t(noPeer ? 'approveOverrideNoPeer' : 'approveOverrideNote')}
            </p>
          )}
          {ownCardRow === 'own_card_needs_peer' && (
            <p data-testid="own-card-needs-peer" className="mt-2 text-text">
              {tPlayers('ownCard.needsPeer')}
            </p>
          )}
          {ownCardRow === 'own_card_no_peer' && (
            <p data-testid="own-card-no-peer" className="mt-2 text-text">
              {t('ownCardNoPeer')}
            </p>
          )}
          {ownCardRow === 'card_awaits_marker' && (
            <p data-testid="own-card-awaits-marker" className="mt-2 text-text">
              {t('ownCardAwaitsMarker')}
            </p>
          )}
        </div>
        {anyCanApprove ? (
          <Link
            href={`${detailPath}/spillere#leverte-scorekort`}
            className="block min-h-[44px] rounded-full border border-border px-4 py-3 text-center font-medium text-text transition-colors hover:bg-surface-2"
          >
            {t('approveOverrideCta')}
          </Link>
        ) : (
          <Link
            href={`${detailPath}/spillere`}
            className="block min-h-[44px] rounded-full border border-border px-4 py-3 text-center font-medium text-text transition-colors hover:bg-surface-2"
          >
            {t('ownCardCta')}
          </Link>
        )}
        <Link
          href={detailPath}
          className="block min-h-[44px] rounded-full border border-border px-4 py-3 text-center font-medium text-text transition-colors hover:bg-surface-2"
        >
          {t('backToGame')}
        </Link>
      </div>
    );
  } else if (sideOn) {
    const action = endGameWithSideWinners.bind(null, gameId, missing.length > 0);
    // #2283: the hole of each slot and what the flights reported for it, read
    // after the gate above; a failed read shows a line in the box, never
    // breaks the finish.
    const sideSlots = await loadSideSlotViews(gameId, game, gamePlayers);
    body = (
      <div className="space-y-4 px-1">
        {missingList}
        {noteLines([...ownMissing, ...(mixedRound?.missing(others) ?? []), ...openHoles])}
        {remindBlock}
        <HolesLeftNote gameId={gameId} />
        <SideWinnersForm
          gameId={gameId}
          lockGameIds={lockGameIds}
          ldCount={game.side_ld_count}
          ctpCount={game.side_ctp_count}
          players={playerOptions}
          ldSlots={sideSlots.ld}
          ctpSlots={sideSlots.ctp}
          action={action}
          // roster_changed has its own banner above every branch; passing it
          // on would also render SideWinnersForm's DB-error banner.
          error={error === 'roster_changed' ? undefined : error}
          cancelHref={detailPath}
        />
      </div>
    );
  } else if (missing.length > 0) {
    const allowWd = finishWithdrawalOffered({ tournamentId: game.tournament_id, mode: cardModeOf(game.game_mode, game.mode_config) });
    const endAnywayAction = endGameMarkingWithdrawals.bind(null, gameId);
    body = (
      <div className="space-y-4 px-1">
        <MissingPlayersWithdrawList
          players={missing.map((gp) => ({
            userId: gp.user_id,
            displayName: displayName(gp),
          }))}
          allowWd={allowWd}
          formId={END_ANYWAY_FORM_ID}
          // #1932: no checkbox on the signed-in organiser's own row. The 0168
          // guard, clause (c), rejects a non-admin withdrawing themselves;
          // same rule as the app (native/app/src/lib/endGamePlan.ts).
          selfUserId={role.userId}
          heading={t('missingCount', { count: missing.length })}
          withdrawLabel={t('withdrawLabel')}
          note={(userId) => <HolesFilledNote gameId={gameId} userId={userId} />}
        />
        {remindBlock}
        <LeagueFinishNote gameId={gameId} players={gamePlayers} nameOf={displayName} allowWd={allowWd}>
          <p className="text-sm text-muted">
            {ending
              ? tMixed('withdraw.finishing', { ending: ending.text })
              : allowWd ? t('explanationAllowWd', { result }) : t('explanationNoWd', { result, inCup: String(game.tournament_id !== null) })}
          </p>
        </LeagueFinishNote>
        <HolesLeftNote gameId={gameId} />
        {noteLines([...ownMissing, ...(ending?.notes ?? []), ...openHoles])}
        <form id={END_ANYWAY_FORM_ID} action={endAnywayAction}>
          {/* K11-2b (#3042): finishing locks every card in the game. */}
          <QueueGatedSubmitButton
            gameIds={lockGameIds}
            className="w-full"
            pendingLabel={t('finishPending')}
            data-testid="end-game-finish-anyway"
          >
            {t('finishAnywayButton')}
          </QueueGatedSubmitButton>
        </form>
        <Link
          href={detailPath}
          className="block min-h-[44px] rounded-full border border-border px-4 py-3 text-center font-medium text-text transition-colors hover:bg-surface-2"
        >
          {t('cancelButton')}
        </Link>
      </div>
    );
  } else {
    // Everyone submitted (and approved if required) — plain confirm.
    const finishAction = endGame.bind(null, gameId, false);
    body = (
      <div className="space-y-4 px-1">
        <LeagueFinishNote gameId={gameId} players={gamePlayers} nameOf={displayName} />
        <p className="text-sm text-muted">
          {t('allSubmittedNote', { result })}
        </p>
        {noteLines(openHoles)}
        <form action={finishAction}>
          <QueueGatedSubmitButton
            gameIds={lockGameIds}
            className="w-full"
            pendingLabel={t('finishPending')}
            data-testid="end-game-finish"
          >
            {t('finishButton')}
          </QueueGatedSubmitButton>
        </form>
        <Link
          href={detailPath}
          className="block min-h-[44px] rounded-full border border-border px-4 py-3 text-center font-medium text-text transition-colors hover:bg-surface-2"
        >
          {t('cancelButton')}
        </Link>
      </div>
    );
  }

  const matchesNote = await matchesFinishNote(gameId);

  return (
    <AppShell>
      <TopBar backHref={detailPath} kicker={t('kicker')} />
      <PageHeader
        title={t('heading')}
        subtitle={
          sideOn
            ? t('subtitleSide', { name: localizeGameName(game.name, game.courses?.name ?? null, locale) })
            : t('subtitlePlain', { result, name: localizeGameName(game.name, game.courses?.name ?? null, locale) })
        }
      />
      {/* #1986: endGameMarkingWithdrawals lost a race. Rendered outside the
          branches on purpose — a late submitter under require_peer_approval
          flips this page into the unapproved branch, and the banner must still
          explain why the game is not finished. */}
      {error === 'roster_changed' && (
        <div className="mb-4 px-1">
          <Banner tone="error" testId="roster-changed-banner">
            {t('rosterChanged')}
          </Banner>
        </div>
      )}
      {error === 'withdraw_in_cup' && (
        <div className="mb-4 px-1">
          <Banner tone="error" testId="withdraw-in-cup-banner">
            {t('withdrawInCup')}
          </Banner>
        </div>
      )}
      {/* #2580: who lacks tee shots; «Avslutt likevel» still ends the game. */}
      <div className="px-1">
        <TeeShotOrganizerNotice gameId={gameId} gameMode={game.game_mode} modeConfig={game.mode_config} />
        <MissingChoicesNote gameId={gameId} gameMode={game.game_mode} />
        <OpenMatchesNote gameId={gameId} gameMode={game.game_mode} />
      </div>
      {matchesNote && <p data-testid="matches-finish-note" className="whitespace-pre-line mb-4 px-1 text-sm text-muted">{matchesNote}</p>}
      {body}
    </AppShell>
  );
}
