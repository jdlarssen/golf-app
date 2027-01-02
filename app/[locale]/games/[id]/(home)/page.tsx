import { first, resolveErrorCode } from '@/lib/url/searchParams';
import { readSimulatorLeagueFlight } from '@/lib/league/leagueFlight';
import { withdrawLockedByDelivery } from '@/lib/league/leagueMarker';
import { Suspense } from 'react';
import { getLocale, getTranslations } from 'next-intl/server';
import type { AppLocale } from '@/i18n/routing';
import {
  formatNumber,
  formatTeeOffClockLocale,
  formatTeeOffDateLocale,
  formatTeeOffTimeLocale,
} from '@/lib/i18n/format';
import { OSLO_ZONE, teeOffZoneSuffix } from '@/lib/format/zoneTime';
import { SmartLink } from '@/components/ui/SmartLink';
import { notFound } from 'next/navigation';
import { redirect } from '@/i18n/navigation';
import { after } from 'next/server';
import { offersRematch } from '@/lib/games/rematch';
import { rematchHref } from '@/lib/wizard/lastRoundOffer';
import { expireGameCache } from '@/lib/games/expireGameCache';
import { getAdminClient } from '@/lib/supabase/admin';
import {
  isSilentBlockReason,
  isStructuralBlockReason,
} from '@/lib/notifications/autoStartBlocked';
import { AppShell } from '@/components/ui/AppShell';
import { OpenInAppButton } from '@/components/app/OpenInAppButton';
import { roundLinkPath } from '@/lib/appLinks/appLinkPaths';
import { appLinkLanding, type AppLinkQuery } from '@/lib/appLinks/openInApp';
import { PaymentInfo } from '@/components/PaymentInfo';
import { PremiebordCard } from '@/components/PremiebordCard';
import { safeParsePrizes } from '@/lib/games/prizes';
import { computePaidPotKr } from '@/lib/games/paidPot';
import { BackLink } from '@/components/ui/BackLink';
import { TopBar } from '@/components/ui/TopBar';
import { Card } from '@/components/ui/Card';
import { Banner } from '@/components/ui/Banner';
import { LinkButton } from '@/components/ui/Button';
import { PageHeader } from '@/components/ui/PageHeader';
import { Kicker } from '@/components/ui/Kicker';
import { StatusChip } from '@/components/ui/StatusChip';
import { NO_REJECTION_REASON } from '@/lib/games/rejectionReason';
import { cardModeOf, isSoloFormat, supportsWithdrawal } from '@/lib/scoring/modes/types';
import { rulesPageHref } from '@/lib/formats/formatVisibility';
import { hasHoleByHoleView } from '@/lib/leaderboard/holeByHoleView';
import { MailEnvelope } from '@/components/icons/MailEnvelope';
import { FlammeIcon } from '@/components/icons/Icons';
import { startScheduledGame } from '@/lib/games/startScheduledGame';
import { readCreatorStartBlock } from '@/lib/games/readCreatorStartBlock';
import type { StartBlock } from '@/lib/games/startBlockReason';
import { finishedCupBlocksPlay } from '@/lib/cup/finishedCup';
import { startDerivedGames } from '@/lib/games/syncDerivedGamesStatus';
import { notifyPlayersGameStarted } from '@/lib/notifications/events';
import { getGameWithPlayers } from '@/lib/games/getGameWithPlayers';
import { scorecardTitle } from '@/lib/games/scorecardTitle';
import { getRoundStreakGrowth } from '@/lib/stats/getUserStreak';
import { localizeGameName } from '@/lib/games/autoGameName';
import {
  formatDisplayLabelKey,
  resolveFormatContentKey,
} from '@/lib/games/formatLabel';
import { hasProfileTeeGenders, ratedTeeGender } from '@/lib/games/teeChoice';
import { getRatingForGender, playerTee } from '@/lib/games/teeRating';
import { formerTeamRowOwnerIds, teamScoreOwnerId } from '@/lib/games/teamCaptain';
import { playingHandicap } from '@/lib/scoring/courseHandicap';
import { markReadOnVisit, settleOnVisit } from '@/lib/notifications/markRead';
import { maybeAutoConfirmParticipation } from '@/lib/games/confirmParticipation';
import { isHandicapStale } from '@/lib/handicap/staleness';
import { formatWholeHcpDisplay } from '@/lib/handicap/signFormat';
import { HandicapConfirmCard } from '@/components/handicap/HandicapConfirmCard';
import { ModeGuideCard } from '@/components/ModeGuideCard';
import { ScheduledWaitingRoom } from '../ScheduledWaitingRoom';
import { GetTheApp } from '@/components/app/GetTheApp';
import { readTestLinks } from '@/lib/app/testLinks';
import { GameStartListener } from '../GameStartListener';
import { GAME_HOME_JOINS_SELECT, GAME_HOME_SELECT, type GameRow } from './gameHomeSelect';
import { undoWithdrawOpen } from '@/lib/games/softWithdrawRule';
import { WithdrawnBanner } from './WithdrawnBanner';
import { ScheduledActionsCard } from './ScheduledActionsCard';
import { bringGuestBlock } from '@/lib/games/bringGuest';
import { readMyBroughtGuest } from '@/lib/games/broughtGuests';
import {
  isMatchplayMode,
  computeSideShortfall,
} from '@/lib/games/matchplaySides';
import { isNotStartedCupMatch } from '@/lib/cup/cupWithdrawalOutcome';
import { cupWaitingRoomWithdrawalState } from '@/lib/cup/cupWaitingRoomWithdrawalState';
import {
  isSingleFlightGame,
  unassignedActivePlayers,
  eligibleForFlightAssignment,
  flightBuckets,
  flightIsFreeGrouping,
  noPeerApproves,
  type FlightPlayer,
} from '@/lib/games/flightScope';
import { playerTeeOff } from '@/lib/games/flightTeeTimes';
import { offeredFlightNumbers } from '@/lib/games/startlist';
import { expectedTeamSize, playsWithoutTeam, unassignedTeamPlayers } from '@/lib/games/teamScope';
import type { FlightOption } from '../ScheduledWaitingRoom';
import { getGameContext } from './gameContext';
import { FlightRoster, FlightRosterSkeleton } from './FlightRoster';
import { DraftTeamsOverview } from './DraftTeamsOverview';
import { parseTeamNames } from '@/lib/games/teamNames';
import { PendingApprovalsBanner } from './PendingApprovalsBanner';
import { CupStandingsLink } from './CupStandingsLink';
import { KnockoutLink } from '../KnockoutLink';
import { ProfileGateStripe } from './ProfileGateStripe';
import { CreatorControls } from './CreatorControls';
import { OrganiserGameView } from './OrganiserGameView';
import { CourseHead } from './CourseHead';
import { CreatorStartBlockNotice } from './CreatorStartBlockNotice';
import { FinishGameCard } from './FinishGameCard';
import { LiveFollowControl } from './LiveFollowControl';
import { FlightRow } from './FlightRow';
import { CeremonyEntry } from './CeremonyEntry';
import { ceremonyOpenFor } from '@/app/[locale]/games/[id]/premieutdeling/ceremonyData';
import { PrimaryCtaSection, PrimaryCtaSkeleton } from './PrimaryCta';
import {
  effectiveHcpAllowancePct,
  effectiveHcpMaxStrokes,
  frozenIsPlayingHandicap,
} from '@/lib/games/hcpAllowance';
import { teeFigureForRound } from '@/lib/games/parDisplay';
import { nonPlayerGameDoor } from '@/lib/games/nonPlayerGameDoor';
import { START_REFUSAL_CODES, startErrorMessageArgs } from '@/lib/games/startErrorMessage';
import { showsStartHoleNote } from '@/lib/games/startHoleNote';
import { ROUND_BUNDLE_CODES, roundStatus, scheduledDoors } from '@/lib/games/roundBundle';
import { isGroupScorecard, resultPlace } from '@/lib/games/groupScorecard';
import { ChevronRightIcon } from '@/components/icons';
import { playerName } from '@/lib/names/playerName';
import { embedSnippetHeight } from '@/lib/embed/embedHeight';
import { holeRangeForGame } from '@/lib/scoring/holeSegment';

/**
 * Audit 2026-11-20: the page's one uncached games read (see the Promise.all
 * in the page): the joins plus the columns that used to cost four more reads.
 */
type GameHomeJoins = Pick<GameRow, 'courses' | 'tee_boxes'> & {
  spectate_token: string | null;
  hcp_allowance_pct: number;
  hcp_max_strokes: number | null;
  registration_mode: string;
  registration_type: string;
  signups_closed_at: string | null;
  signup_deadline: string | null;
};

type Params = Promise<{ id: string }>;
type SearchParams = Promise<{
  status?: string | string[];
  error?: string | string[];
  // #2202: a refused start carries the rotation format and count.
  mode?: string | string[];
  count?: string | string[];
} & AppLinkQuery>;

const STATUS_BANNER_KEYS: Record<string, string> = {
  submitted: 'bannerSubmitted',
  // #2200: the server delivered fewer flightmates' cards than the form asked.
  submitted_partial: 'bannerSubmittedPartial',
  // #2814: a simulator league hands the kept cards over to their owners.
  submitted_handed_over: 'bannerSubmittedHandedOver',
};

// #2202: the organiser's «Start runden nå» and finish land here with
// ?status=started / ?status=finished. The receipt is the Sekretariat's own
// sentence in admin.game.banners: one string, one home, as with the error
// banner below. #2480: «Flytt runden» lands here with ?status=moved or
// ?status=moved_told (the group was told), or ?status=tee_off_set (#3174).
const SHARED_STATUS_BANNER_CODES = new Set(['started', 'match_started', 'finished', 'moved', 'moved_told', 'tee_off_set']);

// #1361: every ?error code a creator-facing redirect lands on /games/[id]
// with (the endGame family, delete, edit, and /avslutt's not_active bounce),
// plus not_found defensively. Texts live in admin.game.errors — same string,
// one home, shared with the Sekretariat. An unrecognised value collapses to
// 'unknown' instead of being dropped silently (the silent drop was this bug).
// #2202: plus every refusal of the organiser's «Start runden nå», read from
// the start's own list so it cannot fall behind (trap 4).
const ERROR_BANNER_CODES = new Set<string>([
  'not_active',
  'no_players',
  'not_all_submitted',
  'not_all_approved',
  'db_finish',
  'db_players',
  'not_deletable',
  'not_editable',
  ...ROUND_BUNDLE_CODES,
  'not_found',
  'unknown',
  ...START_REFUSAL_CODES,
]);

/** Locale-aware thousands-separator. 6124 → "6 124" (no) / "6,124" (en). */
function formatLengthMeters(n: number, locale: AppLocale): string {
  return formatNumber(n, locale);
}

/** Course rating, always one decimal. 71.5 → "71,5" (no) / "71.5" (en). */
function formatCourseRating(n: number, locale: AppLocale): string {
  return formatNumber(n, locale, { minimumFractionDigits: 1, maximumFractionDigits: 1 });
}

/**
 * #2441: which of `userIds` have not finished their profile, by the start
 * gate's RPC. No ids, no call; a failed read logs and marks nobody (display
 * only, the gate itself stays the authority).
 */
async function pendingProfileIdsAmong(
  supabase: Awaited<ReturnType<typeof getGameContext>>['supabase'],
  userIds: string[],
  gameId: string,
): Promise<Set<string>> {
  if (userIds.length === 0) return new Set();
  const { data, error } = await supabase.rpc('incomplete_profile_ids', {
    p_user_ids: userIds,
  });
  if (error) {
    console.error('[game-home] flight picker pending-profile read failed', { gameId, error });
    return new Set();
  }
  return new Set((data ?? []).map((r) => r.id));
}

export default async function GameHomePage({
  params,
  searchParams,
}: {
  params: Params;
  searchParams: SearchParams;
}) {
  const { id } = await params;
  const locale = await getLocale();
  const sp = await searchParams;
  const openInApp = (
    <OpenInAppButton path={roundLinkPath(id)} locale={locale} {...appLinkLanding(sp)} className="mb-4" />
  );
  const t = await getTranslations('game.home');
  const tModes = await getTranslations('modes');
  const tScorecard = await getTranslations('scorecard');
  const tCeremony = await getTranslations('ceremony');
  // #1361: cross-namespace read from a server component — same precedent as
  // the Sekretariat page. The strings have one home; a reword hits both.
  const tGameErrors = await getTranslations('admin.game.errors');
  const tGameBanners = await getTranslations('admin.game.banners');
  const errorCode = resolveErrorCode(first(sp.error), ERROR_BANNER_CODES, 'unknown');
  const statusCode = first(sp.status) ?? '';
  // Error outranks status — a failure must never be masked by a receipt.
  const statusBannerKey = errorCode
    ? undefined
    : (STATUS_BANNER_KEYS[statusCode] ??
      (SHARED_STATUS_BANNER_CODES.has(statusCode) ? statusCode : undefined));
  // Rendered in BOTH returns below and in the organiser view: the scheduled
  // early return has no other banner slot, and ?error=not_active is reachable
  // on a scheduled game.
  // #2202: the key comes from startErrorMessageArgs (a refused start's
  // rotation sentence needs format and count). A key the catalog lacks, like a
  // bare rotation_player_count without a valid format, shows 'unknown' — never
  // a silent drop (#1361). This page never names the players (#2207).
  const errorArgs = errorCode
    ? startErrorMessageArgs({ code: errorCode, mode: first(sp.mode), count: first(sp.count) })
    : null;
  const errorKey = errorArgs?.key as Parameters<typeof tGameErrors>[0] | undefined;
  const errorBanner = errorArgs ? (
    <div data-testid={`game-error-${errorCode}`} className="mb-4">
      <Banner tone="error">
        {errorKey && tGameErrors.has(errorKey)
          ? tGameErrors(errorKey, { ...errorArgs.values, list: '' })
          : tGameErrors('unknown')}
      </Banner>
    </div>
  ) : null;

  // Snapshot "now" once per request for the E1 auto-start guard below.
  // The react-hooks/purity lint rule flags Date.now() as impure regardless
  // of context, but this IS a server component that runs once per request —
  // the snapshot is semantically equivalent to a server-side "now()" call.
  // eslint-disable-next-line react-hooks/purity
  const nowMs = Date.now();

  const { supabase, userId } = await getGameContext();
  // Proxy redirects unauthenticated users, but be defensive.
  if (!userId) redirect({ href: '/login', locale });

  // #2201: opening the game marks the notifications that link here as read.
  // Registered before the game read, the door and the draft gate: after()
  // also runs when they redirect or 404, so the organiser's view and an admin
  // sent on to the Sekretariat are covered too.
  after(() => markReadOnVisit({ userId, surface: 'gameHome', entityId: id }));

  // Initial gating data — game + game_players come from the tag-cached
  // helper (per-hole-bytte cache hit; see lib/games/getGameWithPlayers.ts).
  // The `courses(...)` / `tee_boxes(...)` joins are NOT cached (would
  // require cross-game fan-out on course-edits), so they ride a slim
  // direct fetch in parallel. Authorization stays at the call-site via
  // `me = players.find(...)` and, without a roster row, nonPlayerGameDoor below.
  //
  // Audit 2026-11-20: this one uncached read also carries the columns the page
  // used to fetch in four more games reads (live-follow token, handicap share
  // and cap, the sign-up columns). None of them changes on the auto-start
  // flip below, so they are read once here.
  const [gwp, joinsRes, ownProfileRes] = await Promise.all([
    getGameWithPlayers(id),
    supabase
      .from('games')
      .select(GAME_HOME_JOINS_SELECT)
      .eq('id', id)
      .maybeSingle<GameHomeJoins>(),
    // #1176: slim egen-profil-sjekk for den myke profil-stripa. Ligger utenfor
    // getGameWithPlayers (som bevisst dropper profile_completed_at) — egen rad,
    // RLS tillater lesing. #2202: is_admin rides along for the door below.
    supabase
      .from('users')
      .select('profile_completed_at, is_admin')
      .eq('id', userId)
      .maybeSingle<{ profile_completed_at: string | null; is_admin: boolean | null }>(),
  ]);

  if (!gwp) notFound();
  // Error ≠ absence (#1441): a transient query failure must surface via the
  // error boundary, not masquerade as a 404. Only a genuine 0-row result
  // (game gone) falls through to notFound().
  if (joinsRes.error) throw joinsRes.error;
  // #2445: this read IS the draft gate. It uses the user's client, so RLS hides
  // a draft from everyone but its organiser and global admins, and a player on
  // someone else's draft gets 404 here. Moving it to the service client would
  // open the draft to its players (getGameWithPlayers bypasses RLS).
  if (!joinsRes.data) notFound();

  let game: GameRow = {
    ...gwp.game,
    // #3099: a cache entry from before the column counts as Norwegian.
    timezone: gwp.game.timezone ?? OSLO_ZONE,
    courses: joinsRes.data.courses,
    tee_boxes: joinsRes.data.tee_boxes,
  };

  const statusBanner = !statusBannerKey
    ? undefined
    : STATUS_BANNER_KEYS[statusCode]
      ? t(statusBannerKey as Parameters<typeof t>[0])
      : tGameBanners(statusBannerKey as Parameters<typeof tGameBanners>[0], { result: resultPlace(game) } as never);
  // Rendered in the default return, the scheduled view and the organiser view.
  const statusBannerNode = statusBanner ? (
    <div className="mb-4" data-testid={`game-status-${statusBannerKey}`}>
      <Banner tone="success">{statusBanner}</Banner>
    </div>
  ) : null;

  // #427: the game's creator gets an «Avslutt spill»-affordance on game-home
  // (admins finish from Sekretariatet). Read from the immutable created_by on
  // the cached game row: the auto-start refetch below only selects the
  // `GameRow` columns (GAME_HOME_SELECT), and created_by isn't one of them.
  // #2688 (owner's choice 30.10): not in a simulator-league flight; the player
  // who starts one is `created_by` without being its organiser, so the
  // organiser controls below stay hidden. An ordinary league flight keeps its
  // creator as organiser: nobody else finishes it.
  const simulatorFlight = Boolean(
    gwp.game.league_round_id && (await readSimulatorLeagueFlight(id)),
  );
  const isCreator = gwp.game.created_by === userId && !simulatorFlight;
  // #3174: a cup game or a match may wait for its round, or have its time set in the cup.
  const doors =
    isCreator && gwp.game.status === 'scheduled' && (gwp.game.tournament_id || gwp.game.source_game_id)
      ? await scheduledDoors(getAdminClient(), id)
      : { start: true, time: true, closed: null, alone: null };
  // #2712, #2850: the prize-giving crowns a winner, so a league flight has
  // none; owner 22.11 («Skjul den»): nor a game nobody won. Only the
  // organiser sees the entry (the creator on the page, or the organiser view
  // for someone off the roster), so only they pay for the result build.
  const ceremonyOpen =
    isCreator || !gwp.players.some((p) => p.user_id === userId)
      ? await ceremonyOpenFor(gwp.game)
      : false;

  // #938: current spectate_token (null = live-follow disabled).
  const spectateToken: string | null = joinsRes.data.spectate_token ?? null;

  const me = gwp.players.find((p) => p.user_id === userId);
  if (!me) {
    // #2202: not on the roster. The organiser gets their own view (every
    // organiser flow lands here), an admin goes to the Sekretariat, anyone
    // else a 404. Mark-read is already registered above (#2201); the visit's
    // other side effects below (auto-confirm, streak, auto-start) return
    // before here: none of them concern a non-player.
    const door = nonPlayerGameDoor({
      gameId: id,
      isAdmin: ownProfileRes.data?.is_admin === true,
      isCreator,
      surface: 'home',
    });
    if (door.kind === 'redirect') redirect({ href: door.href, locale });
    if (door.kind === 'not_found') {
      // Without an answer this may be an admin, so it is not a 404 (#1441).
      if (ownProfileRes.error) throw ownProfileRes.error;
      notFound();
    }
    // #2204: this view runs no E1, so the block is read before and after
    // tee-off alike. A refused «Start runden nå» with the same reason would
    // say the notice's sentence twice, so its ?error= banner gives way.
    const organiserStartBlock =
      game.status === 'scheduled' ? await readCreatorStartBlock(id) : null;
    return (
      <OrganiserGameView
        id={id}
        game={game}
        doors={doors}
        locale={locale}
        ceremonyOpen={ceremonyOpen}
        spectateToken={spectateToken}
        embed={embedSnippetHeight(gwp.game)}
        errorBanner={
          organiserStartBlock && organiserStartBlock.reason === errorCode ? null : errorBanner
        }
        statusBanner={statusBannerNode}
        startBlockNotice={
          organiserStartBlock && (
            <CreatorStartBlockNotice block={organiserStartBlock} gameId={id} isMatch={doors.alone !== null} />
          )
        }
        openInApp={openInApp}
      />
    );
  }

  // #1194 — etter-runde-feiring: sjekk om NETTOPP denne runden fikk den ukentlige
  // streaken til å vokse. Hentes KUN på finished-visningen (finished auto-starter
  // aldri, så gwp.game.status er fasit her), så den vanlige aktiv-runde-stien er
  // upåvirket. Best-effort — en streak-lesing skal aldri velte spill-hjem.
  const streakGrowth =
    gwp.game.status === 'finished'
      ? await getRoundStreakGrowth(
          supabase,
          userId,
          id,
          new Date(nowMs),
        ).catch(() => null)
      : null;

  // #1176: den myke profil-stripa vises for et medlem som ikke har fullført
  // profilen (gjester unntas — de fyller ikke ut profilskjemaet). Finished-
  // unntaket gjøres per render-gren (da er det ingen slag å taste).
  // Uten svar vet vi ikke, og da ber ikke siden om det.
  const profileIncomplete = !ownProfileRes.error && !ownProfileRes.data?.profile_completed_at;
  const meIsGuest = me.users?.is_guest === true;

  // #1051: premiebordet (self-hider når tomt). Vises før (venterom) og under
  // (aktiv) runden. safeParse så en malformert blob aldri krasjer spill-hjem.
  const prizes = safeParsePrizes(gwp.game.prizes);

  // #1175: innbetalt pott — ankerlinje ved siden av startkontingenten. Regnes
  // fra den allerede lastede `gwp.players`-listen (paid_at + withdrawn_at er
  // med i selecten) → null ekstra DB-runde. Gis videre til full-variant
  // PaymentInfo-kallene (venterom + draft/finished); compact-linjen under
  // runden holdes ren.
  const potKr = computePaidPotKr(gwp.players, gwp.game.entry_fee_kr);

  // #463: å åpne spillet er en aktivitet = implisitt bekreftelse. Rydder
  // «Ikke bekreftet»-badgen for aktive spillere uten et eksplisitt trykk.
  // Wrap i `after()` så DB-mutasjonen deferes til etter render. Mark-read
  // er registrert øverst (#2201). #2759: etter bekreftelsen sjekkes besøket på
  // nytt, ellers venter invitasjonen i innboksen til neste besøk.
  after(async () => {
    if (me.accepted_at != null) return;
    await maybeAutoConfirmParticipation({ gameId: id, userId });
    await settleOnVisit({ userId, surface: 'gameHome', entityId: id });
  });

  // #1814: en cup-kamp trekker man seg fra på cup-nivå — `/games/[id]/trekk-fra`
  // sletter `game_players`-raden, som på en cup-kamp etterlot en ufullstendig
  // side auto-start aldri kunne starte. Cup-siden viser konsekvensen for HVER
  // kamp og lar arrangøren velge om en fourball-makker spiller alene.
  // Liga-runder beholder dagens vei ut.
  //
  // Kun FØR start: en cup-kamp som er i gang har ingen DELETE-gren å beskytte
  // mot, og det myke trekket underveis (#386, `withdrawn_at` på en pågående
  // best ball) er fortsatt riktig vei ut. Ruter vi den til cup-siden, møter
  // spilleren en side som sier «ingenting å trekke seg fra».
  const withdrawHref =
    game.tournament_id && isNotStartedCupMatch(game.status)
      ? `/cup/${game.tournament_id}/trekk`
      : `/games/${id}/trekk-fra`;

  // The draft branch in the default return below is reached only by the
  // organiser and global admins: players get 404 at `joinsRes` above (#2445).

  // #2204: why E1 could not start the round, when it is something the
  // organiser has to fix (a structural reason). Drives the waiting-room
  // banners below; silent reasons (a cup match that will never be played) and
  // transient DB errors leave it null.
  let startBlock: StartBlock | null = null;
  // «After tee-off» for the organiser's notice: E1 ran, so its answer is used
  // instead of a second read.
  let e1Ran = false;

  // E1: server-side auto-start fallback. When the admin scheduled a tee-off
  // time but didn't manually click "Start runden nå", any player loading
  // this page after tee-off has passed triggers the same freeze-handicaps
  // + flip-to-active transition the admin button would have done. The
  // helper is idempotent and optimistic-locked, so concurrent loads (or a
  // race with the admin button) converge on the same active state.
  if (
    game.status === 'scheduled' &&
    game.scheduled_tee_off_at &&
    new Date(game.scheduled_tee_off_at).getTime() <= nowMs
  ) {
    // #427: run the start-transition on the service-role client. Any player
    // (not just the admin/creator) can be the first to open the page after
    // tee-off, and the transition writes ALL players' course_handicap + flips
    // games.status — both gated to is_admin()/creator under RLS. On the
    // request-scoped client a non-owner's writes silently no-op (0 rows), so
    // the game would stay stuck in 'scheduled'. The transition is system-level,
    // idempotent and optimistic-locked; authorization is already settled by the
    // fact that this player could load the game at all.
    const result = await startScheduledGame(getAdminClient(), id);
    e1Ran = true;
    if (!result.ok) {
      if (isStructuralBlockReason(result.reason)) {
        startBlock = {
          reason: result.reason,
          rotationMode: result.rotationMode,
          rotationActiveCount: result.rotationActiveCount,
          pendingUserIds: result.pendingUserIds,
        };
      }
      // Log to Vercel server logs so a "stuck in scheduled" report has a
      // trail. Don't crash — fall through to the existing scheduled fallback.
      // #1971: a match decided by a withdrawal stays `scheduled` on purpose,
      // so every visit after tee-off lands here. Log it at info level, like
      // the cron sweep, so it doesn't drown real errors.
      if (isSilentBlockReason(result.reason)) {
        console.log(`[auto-start] game ${id} not started: ${result.reason}`);
      } else {
        console.error(
          `[auto-start] game ${id} could not flip to active: ${result.reason}`,
        );
      }
    } else {
      // Invalidate the getGameWithPlayers cache for this game so the hull-page
      // (which reads from that tag) doesn't keep serving the pre-flip
      // `status='scheduled'` snapshot. Scheduled via `after()` because
      // `revalidateTag` throws when called during render — `after()` defers
      // the call until the response has been sent. `{ expire: 0 }` forces
      // the next read to wait for fresh data instead of stale-while-revalidate
      // bouncing the player back through the `status='scheduled'` redirect.
      after(() => {
        expireGameCache(id);
      });
      // #1441 (D3): this visit won the flip → start every derived game too.
      // Best-effort, see startDerivedGames. Live for cup games since F3d: a
      // cup with a start time gives every generated match a
      // `scheduled_tee_off_at`, so a player who opens the greensome at tee-off
      // can win the flip here before the cron sweep does — same fan-out as the
      // other start paths (the admin button and the app's start route, both via
      // `announceStartedGame`, and the cron sweep). Inside after()
      // because it expires each derived game's cache, which throws during
      // render (#2068).
      if (result.started) {
        after(() => startDerivedGames(getAdminClient(), id));
      }
      // #502: this visit won the flip → tell the other players the round is
      // live. The visitor is excluded (they're looking at it), withdrawn
      // players too. Inside after() because notify() calls revalidateTag,
      // which throws in the render phase. Losers of a cron/admin race have
      // started=false and skip this — exactly-once fan-out.
      if (result.started) {
        const playersToNotify = gwp.players.filter(
          (p) => p.withdrawn_at == null && p.user_id !== userId,
        );
        after(() =>
          notifyPlayersGameStarted(
            playersToNotify,
            // #1450: a derived match never announces itself — its host owns
            // the cup-start varsel. A match that left its round (#3174) does.
            { id, name: game.name, sourceGameId: result.leftRound ? null : game.source_game_id },
            'auto-start',
          ),
        );
      }
    }
    // Re-fetch so the rest of this render sees the post-flip state.
    const { data: refreshed, error: refreshError } = await supabase
      .from('games')
      .select(GAME_HOME_SELECT)
      .eq('id', id)
      .single<GameRow>();
    if (refreshError) {
      console.error(`[auto-start] game ${id} refetch failed`, refreshError);
    } else if (refreshed) {
      game = refreshed;
    }
  }

  // #544 / #543 / #1669 / #2441: the four waiting-room banners that name what
  // is missing, read from E1's block (#2204: one variable, one source).
  const autoStartBlockedByIncompleteSides = startBlock?.reason === 'incomplete_sides';
  const autoStartBlockedByUnassignedFlights = startBlock?.reason === 'unassigned_flights';
  const autoStartBlockedByUnassignedTeams = startBlock?.reason === 'unassigned_teams';
  const autoStartPendingProfileCount =
    startBlock?.reason === 'pending_players' ? (startBlock.pendingUserIds?.length ?? 0) : 0;

  // #2204: the creator sees why the round would not start, before tee-off too.
  // After tee-off E1's answer is used; before it (also a game without a
  // tee-off, which the organiser's own start stops on the same block) one read.
  const creatorStartBlock =
    isCreator && game.status === 'scheduled'
      ? e1Ran
        ? startBlock
        : await readCreatorStartBlock(id)
      : null;
  // The notice already says what a refused «Start runden nå» with the same
  // reason would say in the ?error= banner.
  const shownErrorBanner =
    creatorStartBlock && creatorStartBlock.reason === errorCode ? null : errorBanner;

  // #2200: the delivery reminder no longer fires from a visit to this page.
  // A sweep (app/api/cron/delivery-reminder) sends it to whoever keeps the
  // card, a quarter of an hour after the last hole, on web and app alike.

  // #3105: the tee this player plays from: their own, else the game's.
  const myTee = playerTee(me.tee_box, game.tee_boxes);
  // Resolve this player's rating-set from that tee. Drives Par/Slope/CR
  // surfacing in both the scheduled-state hero and the active-state info-card.
  // #3174: until the handicap is frozen, a category from the profile is clamped to
  // the tee, as the start will do.
  const teeGender =
    me.course_handicap == null &&
    hasProfileTeeGenders({ tournamentId: game.tournament_id, leagueRoundId: game.league_round_id })
      ? ratedTeeGender(me.tee_gender, myTee)
      : me.tee_gender;
  const playerRating = myTee ? getRatingForGender(myTee, teeGender) : null;
  const teePar = teeFigureForRound(playerRating?.par, holeRangeForGame(game));

  // #640 item 1: DIN INFO showed «Banehandicap —» for a beat right after an
  // auto-start — startScheduledGame had frozen course_handicap, but the cache
  // invalidation runs in after(), so the cached `me.course_handicap` was still
  // the pre-start NULL. CH is a pure HCP+tee+allowance function, so compute it
  // on the fly for display when the frozen value isn't visible yet. Once the
  // cache refreshes, `me.course_handicap` is non-null and we show the frozen
  // value verbatim (no extra fetch). playingHandicap reuses the exact
  // raw → allowance pipeline from start, so display and frozen never drift.
  let displayedCourseHandicap: number | null = me.course_handicap;
  // #2712: the share and cap also decide the label (frozenIsPlayingHandicap),
  // so they are read for every render, not only before the freeze. Wrapped in
  // a real promise: a PostgREST builder fetches again on every await, and this
  // one is awaited twice.
  // Audit 2026-11-20: read with the joins above, not a games read of its own.
  const allowancePromise = Promise.resolve({
    data: {
      hcp_allowance_pct: joinsRes.data.hcp_allowance_pct,
      hcp_max_strokes: joinsRes.data.hcp_max_strokes,
    },
  });
  if (displayedCourseHandicap == null && playerRating) {
    const [meHcpRes, allowanceRes] = await Promise.all([
      supabase
        .from('users')
        .select('hcp_index')
        .eq('id', userId)
        .single<{ hcp_index: number | string }>(),
      allowancePromise,
    ]);
    if (meHcpRes.data && allowanceRes.data) {
      displayedCourseHandicap = playingHandicap({
        hcpIndex: Number(meHcpRes.data.hcp_index),
        slope: playerRating.slope,
        courseRating: playerRating.courseRating,
        par: playerRating.par,
        // #2210: the same percentage the freeze at start applies.
        allowancePct: effectiveHcpAllowancePct(
          game.game_mode,
          allowanceRes.data.hcp_allowance_pct,
        ),
        // #2660: and the same cap on the strokes.
        maxStrokes: effectiveHcpMaxStrokes(game.game_mode, allowanceRes.data.hcp_max_strokes),
      });
    }
  }
  // #2712: «Spillehandicap» when the number already has the game's share or
  // cap taken off (a league at 75 %), «Banehandicap» otherwise.
  const allowanceRow = (await allowancePromise).data;
  const handicapLabel =
    displayedCourseHandicap != null &&
    allowanceRow != null &&
    frozenIsPlayingHandicap(
      game.game_mode,
      allowanceRow.hcp_allowance_pct,
      allowanceRow.hcp_max_strokes,
      displayedCourseHandicap,
    )
      ? t('playingHandicap')
      : t('courseHandicap');
  // Plus course handicap is stored negative → «+2» (#2240).
  const courseHandicapText =
    displayedCourseHandicap != null
      ? formatWholeHcpDisplay(displayedCourseHandicap, locale)
      : '—';

  // Mode content from the message catalog (i18n Fase D, #592). One read shared
  // by both ModeGuideCard call sites below (scheduled branch + draft/finished
  // branch — #1068 dropped the active-branch card, see the isActive ? … split
  // further down). modeLabel is also used directly by the active branch's
  // merged course card.
  // #3174: nobody wins a cup group's scorecard, also after the cup is deleted.
  const groupCard = isGroupScorecard(game);
  const modeTeamSize =
    (gwp.game.mode_config as { team_size?: number } | null)?.team_size ?? 1;
  const tFormatContent = await getTranslations('formatGuide');
  const mergedModeContent = tFormatContent.raw(
    `content.${resolveFormatContentKey(game.game_mode, modeTeamSize)}` as Parameters<
      typeof tFormatContent.raw
    >[0],
  ) as { summary: string; points: string[] };
  const modeCardLabels = {
    showRulesLabel: tFormatContent('cardShowRules'),
    hideRulesLabel: tFormatContent('cardHideRules'),
    readMoreLabel: tFormatContent('cardReadMore'),
  };
  const modeLabelKey = formatDisplayLabelKey(game.game_mode, game.mode_config);
  const modeLabel = tModes(modeLabelKey as Parameters<typeof tModes>[0]);
  const modeDetailHref = rulesPageHref(game.game_mode);
  // #3174: where the order of the holes decides who wins what.
  const startHoleNote = showsStartHoleNote({
    mode: game.game_mode,
    startType: gwp.game.start_type,
    status: game.status,
  })
    ? (await getTranslations('wizard.sections.startHole'))('note')
    : undefined;

  // Turneringsraden bak en cup-kamp. Ett oppslag dekker to behov:
  //  - Walkover-banneret skal si HVEM som får kampen — «motstanderne» er
  //    ingen hjelp for en spiller som åpner appen den morgenen, og
  //    lagnavnene bor her, ikke på spill-raden.
  //  - #1814: trekk-lenka under peker til cup-siden, og der finnes ingen
  //    knapp før cupen er i gang (`wrong_status`).
  // Service-role som resten av cup-flatene (#1542) — gaten er ruta.
  // #1964: read once for both pre-start branches (scheduled and draft), and
  // only for a cup game that has not started. That is exactly when
  // `withdrawHref` points at the cup page; other games make no extra query.
  const cupRow =
    game.tournament_id && isNotStartedCupMatch(game.status)
      ? (
          await getAdminClient()
            .from('tournaments')
            .select('status, team_1_name, team_2_name')
            .eq('id', game.tournament_id)
            .maybeSingle<{
              status: string;
              team_1_name: string;
              team_2_name: string;
            }>()
        ).data
      : null;

  // #1814: en cup-kamp står `scheduled` lenge før cupen selv er i gang
  // (matchene genereres mens cupen er utkast). Cup-siden har ingen
  // trekk-knapp da — bare setningen «Cupen er ikke i gang» — så lenka hit
  // ville vært en blindvei. Ikke-cup-spill beholder sin vanlige vei ut.
  // Og den som alt har trukket seg skal ikke bli spurt en gang til: cup-siden
  // har ingen knapp igjen til hen. Samme gate som den aktive grenen nedenfor.
  // #1964: the draft branch uses the same gate; a draft cup game used to
  // show the link with no guard at all.
  const showWithdrawLink =
    !me.withdrawn_at && (!game.tournament_id || cupRow?.status === 'active');

  // State #2 — Scorekort venter. Shell renders synchronously; the flight
  // roster query streams in behind Suspense.
  if (game.status === 'scheduled') {
    const teeBox = myTee;
    const teeLength = teeFigureForRound(teeBox?.length_meters, holeRangeForGame(game));
    const teeOffDate = game.scheduled_tee_off_at
      ? new Date(game.scheduled_tee_off_at)
      : null;

    // Slim fetch (not cached) for the player's master handicap + last-
    // confirmed timestamp. Lives outside getGameWithPlayers because
    // cross-game cache fan-out on profile edits would be expensive — same
    // trade-off as for the courses(...)/tee_boxes(...) joins above.
    // #2607: «Ta med en gjest». The sign-up columns are not in the cached
    // row (GAME_HOME_SELECT), so they are read here, slim, next to meUser.
    const { data: meUser } = await supabase
      .from('users')
      .select('hcp_index, handicap_updated_at')
      .eq('id', userId)
      .single<{ hcp_index: number; handicap_updated_at: string }>();
    // Audit 2026-11-20: the sign-up columns come with the joins read above.
    const signupCols = {
      registration_mode: joinsRes.data.registration_mode,
      registration_type: joinsRes.data.registration_type,
      signups_closed_at: joinsRes.data.signups_closed_at,
      signup_deadline: joinsRes.data.signup_deadline,
    };
    // The row shows only where the player may bring a guest; a failed read
    // shows no row (the page itself gates again).
    const canBringGuest =
      signupCols != null &&
      bringGuestBlock(
        { ...game, created_by: gwp.game.created_by, ...signupCols },
        { userId, seat: { withdrawn_at: me.withdrawn_at }, isGuest: meIsGuest },
      ) === null;
    const myBroughtGuest = canBringGuest
      ? await readMyBroughtGuest(getAdminClient(), id, userId)
      : null;
    const showHandicapCard = meUser
      ? isHandicapStale(meUser.handicap_updated_at)
      : false;

    // #544: beregn mangel per side for venter-banneret. Bruker den allerede
    // lastede gwp.players-listen (team_number + withdrawn_at er inkludert).
    // Vises bare når autostart ble blokkert av incomplete_sides — unngår å
    // forvirre spillere i normale spill som venter på tee-off.
    const incompleteSidesShortfall =
      autoStartBlockedByIncompleteSides &&
      isMatchplayMode(game.game_mode)
        ? computeSideShortfall(gwp.players, modeTeamSize)
        : null;

    // #1814: cup-kampen kan alt være avgjort fordi noen trakk seg. Da skal
    // hverken nedtellingen eller start-CTA-en vises — den starter aldri.
    // #2040: the derivation lives in `cupWaitingRoomWithdrawalState`; the two
    // fallbacks stay here because they need `t()`.
    const cupPlayerName = (uid: string) => {
      const u = gwp.players.find((p) => p.user_id === uid)?.users;
      return playerName(u) ?? t('withdrawnPlayerFallback');
    };
    const {
      decision: cupWithdrawalDecision,
      decidedNames,
      pendingPartner: cupPlayOnPendingPartner,
      winnerTeam: decidedWinnerTeam,
    } = cupWaitingRoomWithdrawalState({
      // #3174: a round card is no match, so no withdrawal decides it.
      tournamentId: game.is_round_card ? null : game.tournament_id,
      gameMode: game.game_mode,
      scheduledTeeOffAt: game.scheduled_tee_off_at,
      modeConfig: gwp.game.mode_config,
      players: gwp.players,
      cup: cupRow,
      roundStatus: gwp.players.some((p) => p.withdrawn_at != null)
        ? await roundStatus(getAdminClient(), gwp.game.source_game_id)
        : null,
      nameOf: cupPlayerName,
      teamFallback: (side) => t('teamValue', { number: side }),
    });

    // #543: venteroms-velger og unassigned_flights-banner.
    // Vises bare når spillet er eligible for flight-inndeling (solo-format, ikke
    // wolf, >4 aktive — #2290).
    const flightPlayers: FlightPlayer[] = gwp.players.map((p) => ({
      user_id: p.user_id,
      flight_number: p.flight_number,
      withdrawn_at: p.withdrawn_at,
    }));
    // Spillere med lag har flight = lag (satt av validatoren) — velgeren er
    // for solo-formater der flighten er en fri gruppering. `joinFlight` avviser
    // det samme på serversiden (#2009).
    const showFlightPicker =
      eligibleForFlightAssignment(
        game.game_mode,
        expectedTeamSize(game.mode_config),
        flightPlayers,
      ) && me.team_number == null;

    // Bygg flight-alternativ-listen for velgeren. Grupper aktive spillere på
    // flight_number. The numbers are the Startlista's (`offeredFlightNumbers`,
    // #2289): one empty flight more so players can split 3+3, plus any used
    // flight above that.
    let flightOptions: FlightOption[] | null = null;
    if (showFlightPicker) {
      const activePlayers2 = gwp.players.filter((p) => !p.withdrawn_at);
      const byFlight = flightBuckets(gwp.players).assigned;
      // #2441: a published game may hold a friend who has not finished the
      // profile. A nameless member is «Invitert spiller» when the start gate's
      // RPC says so, as in the participant list. Asked only when someone lacks
      // a name; a failed read falls back to «(ukjent)».
      const memberLabel = (p: (typeof gwp.players)[number]) =>
        playerName(p.users);
      const pendingNameless = await pendingProfileIdsAmong(
        supabase,
        activePlayers2.filter((p) => memberLabel(p) === null).map((p) => p.user_id),
        id,
      );
      flightOptions = offeredFlightNumbers(activePlayers2.length, byFlight.keys()).map((flightNum) => {
        const members = (byFlight.get(flightNum) ?? []).map(
          (p) =>
            memberLabel(p) ??
            (pendingNameless.has(p.user_id) ? t('pendingPlayerName') : t('unknownPlayer')),
        );
        return {
          flightNumber: flightNum,
          memberCount: members.length,
          memberNames: members,
        };
      });
    }

    // #2451: the player's own start time when the round has several start
    // groups (the shared rule). «i flight 2» where the flight is the start
    // group (free grouping, best ball), «med lag 2» in the other team formats.
    // The countdown still counts to the round's start.
    const ownTeeOff = (() => {
      const teamSize = expectedTeamSize(game.mode_config);
      const own = playerTeeOff(
        {
          game_mode: game.game_mode,
          team_size: teamSize,
          scheduled_tee_off_at: game.scheduled_tee_off_at,
          tee_interval_minutes: gwp.game.tee_interval_minutes ?? null,
          players: gwp.players,
        },
        me,
      );
      if (!own) return null;
      const byFlight = game.game_mode === 'best_ball' || flightIsFreeGrouping(game.game_mode, teamSize);
      return {
        time: formatTeeOffClockLocale(new Date(own.teeOffAt), locale, game.timezone),
        flight: byFlight ? own.group : null,
        team: byFlight ? null : me.team_number,
      };
    })();

    // Teller ufordelte spillere for banneret (vises bare etter tee-tid).
    const unassignedCount = autoStartBlockedByUnassignedFlights
      ? unassignedActivePlayers(flightPlayers).length
      : 0;

    // #1669: samme banner for lag-formater der noen står uten lag.
    const unassignedTeamCount = autoStartBlockedByUnassignedTeams
      ? unassignedTeamPlayers(
          gwp.players.map((p) => ({
            user_id: p.user_id,
            team_number: p.team_number,
            flight_number: p.flight_number,
            withdrawn_at: p.withdrawn_at,
          })),
        ).length
      : 0;

    // #2204: a match in a finished cup is never played (#2214). Said before
    // and after tee-off, in place of the countdown, like a match decided by a
    // withdrawal (#1814). `cupRow` is already read for every unstarted cup match.
    const cupFinished = game.tournament_id != null && finishedCupBlocksPlay(cupRow?.status);
    // #2204: never promise a start that will not come. A pending play-on choice
    // can still get the match played (#1967).
    const willNotBePlayed = cupFinished || (cupWithdrawalDecision !== null && !cupPlayOnPendingPartner);
    // #2204: what the organiser has to fix. Players learn it after tee-off
    // (E1), the creator also before.
    const structuralBlock = startBlock ?? creatorStartBlock;
    // The reasons without a banner of their own get one shared banner, in the
    // inbox card's words (#2569: uneven teams among them). Not for the
    // creator: their notice below says it precisely, and «the organiser has
    // to fix it» is about them.
    const tInbox = await getTranslations('inbox');
    const sharedBlockReason =
      startBlock &&
      !isCreator &&
      (startBlock.reason === 'rotation_player_count' ||
        startBlock.reason === 'tee_missing_rating' ||
        startBlock.reason === 'tee_missing' ||
        startBlock.reason === 'no_players' ||
        startBlock.reason === 'player_outside_matches' ||
        startBlock.reason === 'uneven_teams')
        ? tInbox(`blockReasons.${startBlock.reason}`)
        : null;

    return (
      <AppShell>
        <header className="mb-6 flex items-center justify-between gap-4">
          <BackLink href="/">{t('backHome')}</BackLink>
          <Kicker tone="accent">
            {localizeGameName(game.name, game.courses?.name ?? null, locale)}
          </Kicker>
          <span className="w-12" aria-hidden />
        </header>

        {openInApp}

        {shownErrorBanner}
        {/* #2480: «Flytt runden» lands on the scheduled view with its receipt. */}
        {statusBannerNode}

        {/* #2219: catches the start for every scheduled game, with or without
            a tee-off. The countdown below only mounts with one. */}
        <GameStartListener gameId={id} />

        {profileIncomplete && !meIsGuest && (
          <ProfileGateStripe gameId={id} />
        )}

        {showHandicapCard && meUser && (
          <HandicapConfirmCard
            gameId={id}
            hcpIndex={Number(meUser.hcp_index)}
            handicapUpdatedAt={meUser.handicap_updated_at}
          />
        )}

        {/* Hero */}
        <section className="flex flex-col items-center text-center px-6 pt-6 pb-7">
          <MailEnvelope size={56} className="text-primary" />
          <Kicker tone="muted" className="mt-4">
            {t('registered')}
          </Kicker>
          <h1 className="mt-1.5 font-serif text-[26px] font-medium tracking-[-0.015em] leading-tight text-text">
            {willNotBePlayed
              ? t('matchWillNotBePlayed')
              : structuralBlock || cupPlayOnPendingPartner
                ? t('scorecardOpensWhenFixed')
                : teeOffDate
                  ? t('scorecardOpensAtTeeOff')
                  : t('scorecardOpensWhenOrganizerStarts')}
          </h1>
        </section>

        {/* #2607 (the owner's answer 31.10): the drawing's list card under
            «Du er påmeldt»: «Ta med en gjest» when the player may bring one,
            then calendar and map, which used to be buttons in the course card. */}
        <ScheduledActionsCard
          gameId={id}
          guestRow={myBroughtGuest?.ok ? { guest: myBroughtGuest.guest } : null}
          calendarHref={teeOffDate && !willNotBePlayed ? `/${locale}/games/${id}/calendar` : null}
          mapHref={
            game.courses?.name
              ? `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(game.courses.name)}`
              : null
          }
        />

        {/* #1068: startkontingent-oppfordring flyttet hit — venterommet er
            der spillere faktisk venter og har konteksten (#1049 rendret den
            tidligere kun i aktiv/draft/finished-grenen, aldri her). */}
        <PaymentInfo
          entryFeeKr={gwp.game.entry_fee_kr}
          paymentLink={gwp.game.payment_link}
          paid={me.paid_at != null}
          potKr={potKr}
          className="mx-4 mb-4"
        />

        {/* #1051: premiebord i venterommet — spillerne ser hva som står på spill. */}
        {prizes.length > 0 && (
          <div className="mx-4 mb-4">
            <PremiebordCard prizes={prizes} />
          </div>
        )}

        {/* Course card */}
        <Card className="mx-4 p-[18px]">
          <div className="flex justify-between items-baseline gap-4">
            <div className="min-w-0">
              <CourseHead
                game={game}
                beside
                figures={
                  teeBox
                    ? `${teePar !== null ? ` · Par ${teePar}` : ''}${teeLength ? ` · ${formatLengthMeters(teeLength, locale)} m` : ''}`
                    : null
                }
              />
            </div>
            <div className="text-right shrink-0">
              <Kicker tone="muted">{t('teeOffLabel')}</Kicker>
              {teeOffDate ? (
                <>
                  <p className="mt-1 font-serif text-[22px] font-semibold tracking-[-0.02em] text-text tabular-nums">
                    {formatTeeOffTimeLocale(teeOffDate, locale, game.timezone)}
                  </p>
                  <p className="mt-1 text-[11px] text-muted">
                    {formatTeeOffDateLocale(teeOffDate, locale, game.timezone)}
                    {teeOffZoneSuffix(game.timezone, locale) && ` ·${teeOffZoneSuffix(game.timezone, locale)}`}
                  </p>
                </>
              ) : (
                <p className="mt-1 text-[11px] text-muted">{t('teeOffNotSet')}</p>
              )}
            </div>
          </div>

          <div className="h-px bg-border my-3.5" />

          {(() => {
            // #543: ny roster-logikk for scheduled-tilstand.
            //
            // Regler:
            //   1. Ikke-solo + singleFlight (≤4 aktive eller wolf):
            //      «DIN FLIGHT» viser hele gruppen (flight IS alle).
            //      FlightRoster med flightNumber=null betyr «hele spillet».
            //   2. Solo + flight satt (>4 med inndeling, ankomst Chunk 3):
            //      «DIN FLIGHT» viser flight-medlemmene.
            //   3. Solo + flightless (dagens default, ≤4 solo):
            //      «DELTAKERE» viser alle (uendret).
            //   4. Ikke-solo + flight satt (>4 best-ball):
            //      «DIN FLIGHT» viser kun min flight (uendret).
            const singleFlight = isSingleFlightGame(
              game.game_mode,
              gwp.players,
            );
            const soloMode = isSoloFormat(game.game_mode, modeTeamSize);
            if (!soloMode && singleFlight) {
              // Regel 1: team/matchplay ≤4 — hele gruppen er én flight.
              return (
                <>
                  <Kicker tone="muted">{t('flightLabel')}</Kicker>
                  <Suspense fallback={<FlightRosterSkeleton />}>
                    <FlightRoster
                      gameId={id}
                      flightNumber={null}
                      currentUserId={userId}
                    />
                  </Suspense>
                </>
              );
            } else if (soloMode && me.flight_number != null) {
              // Regel 2: solo med inndeling (Chunk 3).
              return (
                <>
                  <Kicker tone="muted">{t('flightLabel')}</Kicker>
                  <Suspense fallback={<FlightRosterSkeleton />}>
                    <FlightRoster
                      gameId={id}
                      flightNumber={me.flight_number}
                      currentUserId={userId}
                    />
                  </Suspense>
                </>
              );
            } else if (soloMode) {
              // Regel 3: solo uten inndeling — vis alle deltakere (uendret).
              // FlightRoster med flightNumber=null henter hele game_players-tabellen,
              // identisk med den tidligere SoloRoster-varianten (#814).
              return (
                <>
                  <Kicker tone="muted">{t('participantsLabel')}</Kicker>
                  <Suspense fallback={<FlightRosterSkeleton />}>
                    <FlightRoster
                      gameId={id}
                      flightNumber={null}
                      currentUserId={userId}
                      testId="solo-participant-list"
                    />
                  </Suspense>
                </>
              );
            } else {
              // Regel 4: ikke-solo med assigned flights (>4 best-ball).
              return (
                <>
                  <Kicker tone="muted">{t('flightLabel')}</Kicker>
                  <Suspense fallback={<FlightRosterSkeleton />}>
                    <FlightRoster
                      gameId={id}
                      flightNumber={me.flight_number}
                      currentUserId={userId}
                    />
                  </Suspense>
                </>
              );
            }
          })()}
        </Card>

        {/* #2562: «Hent appen» rett under startbilletten. Rendrer ingenting
            før appen er ute (NEXT_PUBLIC_APP_LAUNCH) eller i test (#3164). */}
        <GetTheApp testLinks={readTestLinks()} className="mx-4 mt-4" />

        {/* Spillform — gir spilleren en rask forklaring av modusen før start
            (#299). Synlig uavhengig av om de kjenner formatet fra før. Et
            rundekort (#3174) er ingen spillform: matchene på det avgjør, og
            «færrest slag vinner» ville vært feil. */}
        {!groupCard && (
          <div className="mx-4 mt-4">
            <Kicker tone="muted" className="mb-2 px-1">
              {t('formatLabel')}
            </Kicker>
            <ModeGuideCard
              label={modeLabel}
              summary={mergedModeContent.summary}
              points={mergedModeContent.points}
              note={startHoleNote}
              detailHref={modeDetailHref}
              {...modeCardLabels}
            />
          </div>
        )}

        {/* Cup-stilling — synlig allerede i venterommet hvis match-en
            tilhører en cup (#347). */}
        <div className="mx-4 mt-4">
          <Suspense fallback={null}>
            <CupStandingsLink tournamentId={game.tournament_id} />
            <KnockoutLink gameId={id} modeConfig={game.mode_config} />
          </Suspense>
        </div>

        {/* #1814: kampen er avgjort uten spill. Banneret ERSTATTER nedtellingen
            — spillerne åpner appen den morgenen og skal se med én gang at det
            ikke blir noe av, ikke en klokke som teller ned til ingenting. */}
        {cupFinished ? (
          /* #2204: the cup is finished, so the match is never played. */
          <div className="mx-4 mt-4">
            <Banner tone="warning" testId="cup-finished-banner">
              {t('startBlockedCupFinished')}
            </Banner>
          </div>
        ) : cupPlayOnPendingPartner ? (
          /* #1967: the organiser has not decided yet. No countdown here
             either: the match cannot start while the choice is open. */
          <div className="mx-4 mt-4">
            <Banner tone="warning" testId="cup-playon-pending-banner">
              {t('cupPlayOnPending', {
                names: decidedNames,
                partner: cupPlayOnPendingPartner,
              })}
            </Banner>
          </div>
        ) : cupWithdrawalDecision ? (
          <div className="mx-4 mt-4">
            <Banner tone="warning">
              {cupWithdrawalDecision.outcome === 'halved'
                ? t('cupDecidedHalved', { names: decidedNames })
                : t('cupDecidedWalkover', {
                    names: decidedNames,
                    team: decidedWinnerTeam,
                  })}
            </Banner>
          </div>
        ) : (
          /* Countdown banner + flight-velger (#543) */
          teeOffDate && (
            <div className="mx-4 mt-4">
              <ScheduledWaitingRoom
                gameId={id}
                teeOffAt={game.scheduled_tee_off_at!}
                flightOptions={flightOptions}
                currentFlightNumber={me.flight_number}
                ownTeeOff={ownTeeOff}
                blockedReason={structuralBlock?.reason ?? null}
              />
            </div>
          )
        )}

        {/* #544: venter-banner etter tee-tid når sidene ikke er fulltallige */}
        {incompleteSidesShortfall && (
          <div className="mx-4 mt-3">
            <Banner tone="warning">
              {(() => {
                const { side1Needs, side2Needs } = incompleteSidesShortfall;
                const parts = [
                  ...(side1Needs > 0 ? [t('incompleteSidesPart', { side: 1, count: side1Needs })] : []),
                  ...(side2Needs > 0 ? [t('incompleteSidesPart', { side: 2, count: side2Needs })] : []),
                ];
                return t('incompleteSidesBanner', { parts: parts.join(t('incompleteSidesAnd')) });
              })()}
            </Banner>
          </div>
        )}

        {/* #543: venter-banner etter tee-tid når ikke alle er fordelt i flighter */}
        {unassignedCount > 0 && (
          <div className="mx-4 mt-3">
            <Banner tone="warning">
              {t('unassignedFlightBanner', { count: unassignedCount })}
            </Banner>
          </div>
        )}

        {/* #1669: venter-banner etter tee-tid når noen står uten lag */}
        {unassignedTeamCount > 0 && (
          <div className="mx-4 mt-3">
            <Banner tone="warning">
              {t('unassignedTeamBanner', { count: unassignedTeamCount })}
            </Banner>
          </div>
        )}

        {/* #2441: venter-banner etter tee-tid når noen ikke har fullført
            profilen. Ingen navn: den det gjelder, ser ProfileGateStripe. */}
        {autoStartPendingProfileCount > 0 && (
          <div className="mx-4 mt-3">
            <Banner tone="warning" testId="pending-profiles-banner">
              {t('pendingProfilesBanner', { count: autoStartPendingProfileCount })}
            </Banner>
          </div>
        )}

        {/* #2204: the reasons without a banner of their own, after tee-off */}
        {sharedBlockReason && (
          <div className="mx-4 mt-3">
            <Banner tone="warning" testId="start-blocked-banner">
              {t('startBlockedBanner', { reason: sharedBlockReason })}
            </Banner>
          </div>
        )}

        {/* Footer caption */}
        <p className="mt-2 px-6 pt-4 pb-2 text-center font-serif italic text-[11.5px] text-muted">
          {t('teeArriveEarly')}
        </p>

        {/* #2204: why the round would not start, for the creator, before and
            after tee-off. */}
        {creatorStartBlock && (
          <div className="mx-4 mt-4">
            <CreatorStartBlockNotice block={creatorStartBlock} gameId={id} isMatch={doors.alone !== null} />
          </div>
        )}

        {/* #428: rediger/slett for oppretter, også i venterommet (scheduled). */}
        {isCreator && (
          <div className="mx-4 mt-4">
            <CreatorControls gameId={id} status={game.status} hasTeeOff={game.scheduled_tee_off_at != null} game={game} doors={doors} startBlocked={creatorStartBlock !== null} />
          </div>
        )}

        {/* Self-withdraw — kun pre-active (#199 chunk 11). Trekker brukeren
            ut av game_players + sender team_member_withdrew-varsel til
            kapteinen hvis bruker var team-medlem. */}
        {showWithdrawLink && (
          <div className="pt-2 pb-4">
            <SmartLink
              href={withdrawHref}
              className="flex min-h-[44px] items-center justify-center text-center text-xs text-muted hover:text-text transition-colors underline underline-offset-2 decoration-muted/40"
            >
              {t('withdrawLink')}
            </SmartLink>
          </div>
        )}
      </AppShell>
    );
  }

  const isActive = game.status === 'active';
  const isDraft = game.status === 'draft';
  const isMixedRound = game.game_mode === 'mixed_round';
  const isFinished = game.status === 'finished';
  const draftTeeOffDate =
    isDraft && game.scheduled_tee_off_at
      ? new Date(game.scheduled_tee_off_at)
      : null;

  // #1441: a derived game (avledet spill) never has its own scores — the
  // active branch below swaps the score-entry CTA for a minimal, read-only
  // notice linking to the host game instead. Only fetched when actually
  // needed (active + derived) so every other status/game keeps zero extra
  // cost. Request-scoped client is fine here: the current player is always
  // also a player in the host game (design D3 — same physical foursome),
  // so RLS already grants read access.
  let hostGameName: string | null = null;
  if (isActive && game.source_game_id) {
    const { data: hostGame } = await supabase
      .from('games')
      .select('name, courses(name)')
      .eq('id', game.source_game_id)
      .maybeSingle<{ name: string; courses: { name: string } | null }>();
    hostGameName = hostGame
      ? localizeGameName(hostGame.name, hostGame.courses?.name ?? null, locale)
      : null;
  }

  // #1880: in matchplay `team_number` is a side in the duel, not a team, and
  // the flight is always 1. A side outside {1, 2} is stale data — show nothing
  // rather than falling back to «Lag».
  const isMatchplay = isMatchplayMode(game.game_mode);
  const matchplaySide =
    me.team_number === 1 || me.team_number === 2 ? me.team_number : null;

  return (
    <AppShell>
      <TopBar
        backHref="/"
        backLabel={t('backToHome')}
        kicker={t('tournamentKicker')}
      />
      <PageHeader title={localizeGameName(game.name, game.courses?.name ?? null, locale)} />

      {openInApp}

      <div className="mb-4">
        <StatusChip status={game.status} />
      </div>

      {profileIncomplete && !meIsGuest && !isFinished && (
        <ProfileGateStripe gameId={id} />
      )}

      {/* #1049/#1068: startkontingent-oppfordring — vises til arrangøren huker
          av spilleren som betalt. Self-hider når spillet ikke har kontingent.
          Kun draft + finished her — venterommet (scheduled) har sin egen
          fulle boks lenger opp i den grenen, og aktiv-runden viser i stedet en
          kompakt ubetalt-kun linje rett ved CTA-en (se lenger ned) slik at
          «Fortsett runden» ikke konkurrerer med betalingsboksen midt i runden. */}
      {!isActive && (
        <PaymentInfo
          entryFeeKr={gwp.game.entry_fee_kr}
          paymentLink={gwp.game.payment_link}
          paid={me.paid_at != null}
          potKr={potKr}
          className="mb-4"
        />
      )}

      {/* #1194: etter-runde-feiring — KUN når nettopp denne runden fikk den
          ukentlige streaken til å vokse. Ren anerkjennelse; ingen nedtelling,
          ingen «ikke bryt den»-press (guardrail). Skjuler seg selv ellers. */}
      {isFinished && streakGrowth?.grew && (
        <Card className="mb-4 border-accent/40 bg-accent/5">
          <div className="flex items-center gap-3" data-testid="streak-celebration">
            <FlammeIcon size={28} className="shrink-0 text-accent-text" />
            <div>
              <p className="font-serif text-base font-medium text-text">
                {t('streakGrewTitle', { count: streakGrowth.weeklyStreak })}
              </p>
              <p className="mt-0.5 font-sans text-sm text-muted">
                {t('streakGrewBody')}
              </p>
            </div>
          </div>
        </Card>
      )}

      {isDraft && (
        <div className="mb-4">
          <Banner tone="warning">
            {t('draftBanner')}
          </Banner>
        </div>
      )}

      {errorBanner}

      {statusBannerNode}

      {me.rejection_reason && (
        <div className="mb-4">
          <Banner tone="info">
            {/* #1364: sentinelen betyr «avvist uten begrunnelse» — vis en egen
                helsetning i leserens locale i stedet for å sitere et maskinord.
                Ekte begrunnelser (og historiske rader med norsk plassholder)
                siteres som før. */}
            {me.rejection_reason === NO_REJECTION_REASON
              ? t('rejectionBannerNoReason')
              : `${t('rejectionBannerPrefix')}${me.rejection_reason}${t('rejectionBannerSuffix')}`}
          </Banner>
        </div>
      )}

      <Suspense fallback={null}>
        <PendingApprovalsBanner
          gameId={id}
          gameMode={game.game_mode}
          currentUserId={userId}
          requirePeerApproval={game.require_peer_approval}
          isActive={isActive}
        />
      </Suspense>

      <div className="space-y-4">
        {isActive ? (
          <>
            {/* #1068: primær-CTA først i aktiv-grenen, over kortene — «Fortsett
                runden» skal være første interaktive element uten scroll
                (fremtids-flyt 3: «Åpne spillet → Start runden» som ett tapp). */}
            {game.source_game_id ? (
              // #1441: avledet spill — ingen score-entry-UI. Minimal,
              // read-only lenke til host-spillet der slagene faktisk føres.
              <div className="rounded-2xl border border-border bg-surface px-4 py-4">
                <p className="mb-1 font-sans text-[14px] font-medium text-text">
                  {t('derivedNoticeHeading')}
                </p>
                <p className="mb-3 font-sans text-[12px] leading-relaxed text-muted">
                  {t('derivedNoticeBody', {
                    hostName: hostGameName ?? t('derivedNoticeUnknownHost'),
                  })}
                </p>
                <LinkButton
                  href={`/games/${game.source_game_id}`}
                  variant="secondary"
                  full
                >
                  {t('derivedNoticeLink', {
                    hostName: hostGameName ?? t('derivedNoticeUnknownHost'),
                  })}
                </LinkButton>
              </div>
            ) : me.withdrawn_at ? (
              // WD — viser banneret i stedet for scorekort-CTA (#386). Angre
              // bare for den som trakk seg selv (#2358).
              <WithdrawnBanner
                gameId={id}
                selfWithdrawn={me.withdrawn_by_user_id === userId}
                canUndo={undoWithdrawOpen({
                  status: game.status,
                  mode: cardModeOf(game.game_mode, game.mode_config),
                  seat: me.team_number,
                })}
                pointsStand={isMixedRound}
              />
            ) : (
              <Suspense fallback={<PrimaryCtaSkeleton />}>
                <PrimaryCtaSection
                  gameId={id}
                  currentUserId={userId}
                  submittedAt={me.submitted_at}
                  approvedAt={me.approved_at}
                  requirePeerApproval={game.require_peer_approval}
                  leagueFlight={game.league_round_id != null}
                  noPeerApproves={noPeerApproves(
                    gwp.players.map((p) => ({ ...p, is_guest: p.users?.is_guest === true })),
                    game.game_mode,
                    [userId],
                  )}
                  isRoundCard={game.is_round_card === true}
                  holeRange={holeRangeForGame(game)}
                  startType={gwp.game.start_type ?? 'first_tee'}
                  tournamentId={game.tournament_id}
                  gameMode={game.game_mode}
                  modeConfig={game.mode_config}
                  myTeam={me.team_number == null ? [] : gwp.players.filter((p) => p.team_number === me.team_number)}
                  teamScoreOwnerId={
                    // #1624: row ownership is a property of the team (#1538) —
                    // resolved from the already-loaded roster, null = own rows.
                    me.team_number == null
                      ? null
                      : teamScoreOwnerId(
                          gwp.players.filter(
                            (p) => p.team_number === me.team_number,
                          ),
                        )
                  }
                  formerTeamRowOwnerIds={
                    // #2067, #3174: a teammate may still hold entered holes.
                    me.team_number == null
                      ? []
                      : formerTeamRowOwnerIds(
                          gwp.players.filter(
                            (p) => p.team_number === me.team_number,
                          ),
                          cardModeOf(game.game_mode, game.mode_config),
                        )
                  }
                />
              </Suspense>
            )}

            {/* #1068: kompakt betalingslinje — kun for ubetalte, aldri for
                spillere med paid_at satt (de ser ingenting under runden).
                Løser payment_reminder-deeplinken (lib/notifications/deeplink.ts)
                som peker hit uansett status: uten denne linja landet en
                purring midt i runden på en blind side.
                #1145: trukne spillere er unntatt — de ser angre-banneret over,
                og skal ikke bes betale for en runde de er ute av. */}
            {me.paid_at == null && me.withdrawn_at == null && (
              <PaymentInfo
                entryFeeKr={gwp.game.entry_fee_kr}
                paymentLink={gwp.game.payment_link}
                compact
              />
            )}

            {/* #1051: premiebord under runden — hva spillerne kjemper om. */}
            {prizes.length > 0 && (
              <div className="mb-4">
                <PremiebordCard prizes={prizes} />
              </div>
            )}

            {/* #1068: bane-kort + «DIN INFO» slått sammen til ett kort, flyttet
                under CTA-en. Lag/Flight-radene for lag-formater følger med inn
                (ikke bare CH). CH-gating uendret: krever courses + tee_boxes. */}
            {game.courses?.name && (
              <Card>
                <CourseHead game={game} />
                {myTee && (
                  <p className="text-xs text-muted mt-1.5 tabular-nums" data-testid="game-home-tee">
                    {t('teeInfo', { teeName: myTee.name })}
                    {playerRating
                      ? ` · Slope ${playerRating.slope} · CR ${formatCourseRating(playerRating.courseRating, locale)}${teePar !== null ? ` · Par ${teePar}` : ''}`
                      : ''}
                    {` · ${handicapLabel} `}
                    <span data-testid="game-home-handicap-value">{courseHandicapText}</span>
                  </p>
                )}
                {isMatchplay ? (
                  matchplaySide != null && (
                    <dl className="grid grid-cols-[1fr_auto] gap-y-1.5 text-sm mt-3 pt-3 border-t border-border">
                      <dt className="text-muted">{t('sideLabel')}</dt>
                      <dd className="text-text text-right" data-testid="game-home-side-value">
                        {t('sideValue', { number: matchplaySide })}
                      </dd>
                    </dl>
                  )
                ) : (
                  !isSoloFormat(game.game_mode, modeTeamSize) && (
                    <dl className="grid grid-cols-[1fr_auto] gap-y-1.5 text-sm mt-3 pt-3 border-t border-border">
                      <dt className="text-muted">{t('teamLabel')}</dt>
                      <dd className="text-text text-right" data-testid="game-home-team-value">
                        {t('teamValue', { number: me.team_number })}
                      </dd>
                      <FlightRow game={game} flightNumber={me.flight_number} />
                    </dl>
                  )
                )}
              </Card>
            )}
          </>
        ) : (
          <>
            {game.courses?.name && (
              <Card>
                <CourseHead game={game} />
                {myTee && (
                  <p className="text-xs text-muted mt-1.5 tabular-nums" data-testid="game-home-tee">
                    {t('teeInfo', { teeName: myTee.name })}
                    {playerRating
                      ? ` · Slope ${playerRating.slope} · CR ${formatCourseRating(playerRating.courseRating, locale)}${teePar !== null ? ` · Par ${teePar}` : ''}`
                      : ''}
                  </p>
                )}
              </Card>
            )}

            {/* Spillform — modus-forklaring tilgjengelig fra spill-siden (#299).
                Kun draft/finished — aktiv-grenen dropper dette kortet (#1068):
                for solo-formater dupliserte det modeLabel som DIN INFO-kortet
                viste rett under. */}
            {!groupCard && (
              <div>
                <Kicker tone="muted" className="mb-2">
                  {t('formatLabel')}
                </Kicker>
                <ModeGuideCard
                  label={modeLabel}
                  summary={mergedModeContent.summary}
                  points={mergedModeContent.points}
                  note={startHoleNote}
                  detailHref={modeDetailHref}
                  {...modeCardLabels}
                />
              </div>
            )}

            {isDraft && (
              <Card>
                <Kicker tone="muted" className="mb-2">
                  {t('draftTeeOffLabel')}
                </Kicker>
                {draftTeeOffDate ? (
                  <p className="text-sm text-text tabular-nums">
                    {t('draftTeeOffPlanned')}{' '}
                    <span className="font-medium">
                      {formatTeeOffDateLocale(draftTeeOffDate, locale, game.timezone)} {t('draftTeeOffDateAt')}{' '}
                      {formatTeeOffClockLocale(draftTeeOffDate, locale, game.timezone)}
                    </span>
                  </p>
                ) : (
                  <p className="text-sm text-muted">
                    {t('draftTeeOffUnknown')}
                  </p>
                )}
              </Card>
            )}

            {isDraft ? (
              <Card>
                <Kicker tone="muted" className="mb-2">
                  {t(isMatchplay ? 'draftSidesLabel' : playsWithoutTeam(game) ? 'draftPlayersLabel' : 'draftTeamsLabel')}
                </Kicker>
                <Suspense
                  fallback={
                    <p className="text-sm text-muted text-center py-4">
                      {t('draftTeamsLoading')}
                    </p>
                  }
                >
                  <DraftTeamsOverview
                    gameId={id}
                    currentUserId={userId}
                    isMatchplay={isMatchplay}
                    seatsOnly={playsWithoutTeam(game)}
                    teamNames={parseTeamNames(gwp.game.team_names)}
                  />
                </Suspense>
              </Card>
            ) : (
              <Card>
                <Kicker tone="muted" className="mb-2">
                  {t('infoLabel')}
                </Kicker>
                {playsWithoutTeam(game) && !groupCard ? (
                  // Solo-modus har ingen lag- eller flight-tilordning, så den
                  // klassiske dl-listen leser tomt («Lag —, Flight —»). Vi
                  // erstatter med en kort modus-undertittel + CH-only-rad slik
                  // at brukeren skjønner formatet med ett blikk. Gjelder hele
                  // solo-familien (stableford solo, Wolf, Nassau, Skins, BBB,
                  // Nines, Round Robin, Acey Deucey, solo slagspill).
                  <>
                    <p className="text-sm text-text font-serif">{modeLabel}</p>
                    {/* #3209: in Byttelag you are on a team on many of the holes. */}
                    {!isMixedRound && (
                      <p className="text-xs text-muted mt-1">
                        {t('soloIndividual')}
                      </p>
                    )}
                    <dl className="grid grid-cols-[1fr_auto] gap-y-1.5 text-sm mt-2">
                      <dt className="text-muted">{handicapLabel}</dt>
                      <dd className="score-num text-text text-right" data-testid="game-home-handicap-value">
                        {courseHandicapText}
                      </dd>
                    </dl>
                  </>
                ) : (
                  <dl className="grid grid-cols-[1fr_auto] gap-y-1.5 text-sm">
                    {isMatchplay ? (
                      matchplaySide != null && (
                        <>
                          <dt className="text-muted">{t('sideLabel')}</dt>
                          <dd className="text-text text-right" data-testid="game-home-side-value">
                            {t('sideValue', { number: matchplaySide })}
                          </dd>
                        </>
                      )
                    ) : (
                      <>
                        <dt className="text-muted">{t('teamLabel')}</dt>
                        <dd className="text-text text-right" data-testid="game-home-team-value">
                          {t('teamValue', { number: me.team_number })}
                        </dd>
                        <FlightRow game={game} flightNumber={me.flight_number} />
                      </>
                    )}
                    <dt className="text-muted">{handicapLabel}</dt>
                    <dd className="score-num text-text text-right" data-testid="game-home-handicap-value">
                      {courseHandicapText}
                    </dd>
                  </dl>
                )}
              </Card>
            )}

            {isFinished && groupCard ? null : isFinished ? (
              <LinkButton href={`/games/${id}/leaderboard`} full>
                {t('leaderboardButton')}
              </LinkButton>
            ) : isDraft ? null : (
              <div className="rounded-2xl border border-border px-4 py-3 text-sm text-muted text-center">
                {t('gameNotStarted')}
              </div>
            )}
          </>
        )}

        {/* #2298: the organiser runs the prize-giving on the big screen. */}
        {isFinished && isCreator && ceremonyOpen && (
          <CeremonyEntry gameId={id} label={tCeremony('entryLink')} />
        )}

        {/* #1007: «Revansje?» — dupliserer dette spillet inn i opprett-
            veiviseren, ferdig utfylt. Synlig for ALLE deltakere (ikke bare
            arrangøren) — den viktigste veksthendelsen appen har er at en
            invitert spiller blir arrangør selv. Skjult for cup-matches og
            liga-runder (`tournament_id`/`league_round_id`) — de eies av
            cupen/ligaen sin egen rematch-mekanikk, ikke en frittstående
            knapp her. Rent navigasjons-lenke; ingenting skrives til DB. */}
        {offersRematch(game) && !groupCard && (
          <LinkButton
            href={rematchHref(id)}
            variant="secondary"
            full
            data-testid="revansje-button"
          >
            {t('revansjeButton')}
          </LinkButton>
        )}

        {/* #2217: bare formatene med sin egen hullvisning — resten viste
            best ball-tall. Hullene deres står på tavla eller i scorekortet
            under. */}
        {game.status === 'finished' && !groupCard && hasHoleByHoleView(game.game_mode, game.mode_config) && (
          <SmartLink
            href={`/games/${id}/leaderboard/holes`}
            className="block"
            data-testid="hull-for-hull-link"
          >
            <Card className="min-h-[44px] flex items-center justify-between transition-colors hover:border-primary/30">
              <span className="text-base font-medium text-text">
                {t('hullForHull')}
              </span>
              <ChevronRightIcon className="shrink-0 text-muted" />
            </Card>
          </SmartLink>
        )}

        {!isDraft && (
          <SmartLink href={`/games/${id}/scorecard`} className="block">
            <Card className="min-h-[44px] flex items-center justify-between transition-colors hover:border-primary/30">
              <span className="text-base font-medium text-text">
                {tScorecard(scorecardTitle(game.game_mode, game.mode_config).cardLabelKey as Parameters<typeof tScorecard>[0])}
              </span>
              <ChevronRightIcon className="shrink-0 text-muted" />
            </Card>
          </SmartLink>
        )}

        {/* #3174: et rundekort har ingen tavle; «Se cupen» under viser matchene. */}
        {isActive && !groupCard && (
          <SmartLink href={`/games/${id}/leaderboard`} className="block">
            <Card className="min-h-[44px] flex items-center justify-between transition-colors hover:border-primary/30">
              <span className="text-base font-medium text-text">
                {t('leaderboard')}
              </span>
              <ChevronRightIcon className="shrink-0 text-muted" />
            </Card>
          </SmartLink>
        )}

        {/* #427: arrangør-kontroll — kun synlig for den som opprettet spillet.
            Understated (under score-CTA + leaderboard), egen forklaring så det
            er tydelig hvorfor nettopp du ser den. */}
        {isActive && isCreator && <FinishGameCard gameId={id} result={resultPlace(game)} />}

        {/* #938: live-følg — kun for oppretter på aktive spill. Lar oppretteren
            dele en offentlig live-lenke uten at tilskuere trenger konto. */}
        {isActive && isCreator && !groupCard && (
          <LiveFollowControl
            gameId={id}
            spectateToken={spectateToken}
            locale={locale}
            gameName={localizeGameName(game.name, game.courses?.name ?? null, locale)}
            embed={embedSnippetHeight(gwp.game)}
          />
        )}

        {/* #428: rediger/slett for oppretter — vises kun ved draft/scheduled
            (CreatorControls self-gater på status). */}
        {isCreator && <CreatorControls gameId={id} status={game.status} hasTeeOff={game.scheduled_tee_off_at != null} game={game} doors={doors} />}

        {/* Cup-stilling — for spill som tilhører en cup (#347). Self-gated:
            renderer null for ikke-cup-spill. */}
        <Suspense fallback={null}>
          <CupStandingsLink tournamentId={game.tournament_id} />
          <KnockoutLink gameId={id} modeConfig={game.mode_config} />
        </Suspense>

        {isDraft && showWithdrawLink && (
          <div className="pt-2">
            <SmartLink
              href={withdrawHref}
              className="flex min-h-[44px] items-center justify-center text-center text-xs text-muted hover:text-text transition-colors underline underline-offset-2 decoration-muted/40"
            >
              {t('withdrawLink')}
            </SmartLink>
          </div>
        )}

        {/* Aktive spill med WD-støtte: la spilleren trekke seg (#386). Vises
            kun til spillere som ikke allerede er trukket — trukne ser angre-
            banneret ovenfor i stedet. Diskret lenke-stil, ikke et prominent
            kall-til-handling. */}
        {isActive &&
          !me.withdrawn_at &&
          supportsWithdrawal(cardModeOf(game.game_mode, game.mode_config)) &&
          // #2712 (owner 31.10): one attempt per round in a simulator league,
          // so no withdrawal once the card is delivered.
          !withdrawLockedByDelivery({ simulatorFlight, submittedAt: me.submitted_at }) && (
            <div className="pt-1">
              <SmartLink
                href={withdrawHref}
                className="flex min-h-[44px] items-center justify-center text-center text-xs text-muted hover:text-text transition-colors underline underline-offset-2 decoration-muted/40"
              >
                {t('withdrawLink')}
              </SmartLink>
            </div>
          )}

        <div className="pt-2">
          <SmartLink
            href="/"
            className="flex min-h-[44px] items-center justify-center text-center text-sm text-muted hover:text-text transition-colors"
          >
            {t('backToHome')}
          </SmartLink>
        </div>
      </div>
    </AppShell>
  );
}
