import type { Metadata } from 'next';
import { first } from '@/lib/url/searchParams';
import { parseStartType } from '@/lib/games/startType';
import { Suspense, cache, Children, isValidElement } from 'react';
import {
  type QueryData,
  type SupabaseClient,
} from '@supabase/supabase-js';
import type { Database } from '@/lib/database.types';
import { SmartLink } from '@/components/ui/SmartLink';
import { redirect } from '@/i18n/navigation';
import { getTranslations, getLocale } from 'next-intl/server';
import { AnonLanding } from './AnonLanding';
import { canonicalPath } from '@/lib/seo/canonical';
import { getServerClient } from '@/lib/supabase/server';
import { getProxyVerifiedUserId } from '@/lib/auth/userId';
import { AppShell } from '@/components/ui/AppShell';
import { Card } from '@/components/ui/Card';
import { Banner } from '@/components/ui/Banner';
import { inviteNoticeKey } from '@/lib/auth/inviteNotice';
import { LinkButton } from '@/components/ui/Button';
import { PageHeader } from '@/components/ui/PageHeader';
import { BrandMark } from '@/components/ui/BrandMark';
import { ChampagneMedallion } from '@/components/ui/ChampagneMedallion';
import { Kicker } from '@/components/ui/Kicker';
import { PullQuote } from '@/components/ui/PullQuote';
import { Skeleton } from '@/components/ui/Skeleton';
import { PinFlag } from '@/components/icons/PinFlag';
import { HomeNudges } from './HomeNudges';
import { ResumeDraftCard } from './ResumeDraftCard';
import { KnockoutHomeRow } from './KnockoutHomeRow';
import { TeamFlightLine } from './TeamFlightLine';
import { SurveyAutoOpen } from './SurveyAutoOpen';
import { UnknownSetupNotice } from './UnknownSetupNotice';
import { HandicapChip } from '@/components/handicap/HandicapChip';
import { StreakChip } from '@/components/stats/StreakChip';
import { getUserStreak } from '@/lib/stats/getUserStreak';
import { MIN_STREAK_WEEKS } from '@/lib/stats/streak';
import { firstName } from '@/lib/firstName';
import {
  formatTeeOffClockLocale,
  formatTeeOffDateLocale,
  formatWeekdayDayMonthOsloLocale,
} from '@/lib/i18n/format';
import { teeOffProximity } from '@/lib/format/teeOffProximity';
import { getFinishedGamesForUser } from '@/lib/games/getFinishedGamesForUser';
import { toFinishedEntries } from '@/lib/games/finishedEntries';
import { localizeGameName } from '@/lib/games/autoGameName';
import { FinishedRoundsSection } from '@/components/games/FinishedRoundsSection';
import { readMyKnockouts } from '@/lib/knockout/readMyKnockouts';
import { GameRowCard, GameRowMetaLine } from '@/components/games/GameRowCard';
import { HomeDiscoverySection } from './HomeDiscoverySection';
import { getDiscoverableGames } from '@/lib/games/getDiscoverableGames';
import { getGamesSocialProof } from '@/lib/games/getGameSocialProof';
import { getRegistrationSeats } from '@/lib/games/getRegistrationSeats';
import {
  getActiveGameCardData,
  type ActiveCardExtras,
} from '@/lib/games/getActiveGameCardData';
import {
  pairSplitDayGames,
  type SplitDayEntry,
} from '@/lib/games/splitDayPairing';
import { mergePairExtras } from '@/lib/games/pairActiveCard';
import type { ActiveCardState } from '@/lib/games/activeCardState';
import type { GameMode } from '@/lib/scoring/modes/types';
import { holeRangeForGame } from '@/lib/scoring/holeSegment';
import type { GameStatus } from '@/lib/games/status';
import { leftRoundOf } from '@/lib/cup/cupWithdrawalOutcome';
import { finishedCupBlocksPlay } from '@/lib/cup/finishedCup';
import { routing, type AppLocale } from '@/i18n/routing';
import { appLaunchFlag, appLaunchKey } from '@/lib/app/appLaunch';
import { ChevronRightIcon } from '@/components/icons';

/** «Gjennomgå» goes to a line of its own when large text leaves no room beside the sentence. */
const APPROVAL_NUDGE =
  'flex flex-wrap items-center justify-between gap-x-3 gap-y-1 rounded-2xl border border-accent/40 bg-accent/5 px-4 py-2.5 transition-colors hover:bg-accent/10';

/** The status goes below the name with large text, and the card's sides do not grow past the drawn ones. */
const ROUND_CARD = { wrapTrailing: true, cardClassName: 'px-[min(1.5rem,7.5vw)]' };

/** Audit 2026-11-20: what the home page shows when the discovery read fails. */
const EMPTY_DISCOVERY: Awaited<ReturnType<typeof getDiscoverableGames>> = {
  clubGames: [],
  openGames: [],
  friendGames: [],
  pendingRequests: [],
};

type SearchParams = Promise<{
  profile?: string | string[];
  // #428: set by the creator delete-flow (`/?deleted=<spillnavn>`) so we can
  // confirm the deletion here — there's no «Mine spill»-hub to land on yet.
  deleted?: string | string[];
  // #2481: «Avlys og si fra» lands here with the round's name and how many
  // players were told (`/?cancelled=<spillnavn>&told=<n>`).
  cancelled?: string | string[];
  told?: string | string[];
  // Set by /complete-profile for an invitation that gave no place.
  invite_notice?: string | string[];
}>;

// Request-scoped Supabase client + verified user id. The user id is forwarded
// by proxy.ts (which already called auth.getUser to refresh the session) so
// we don't pay another Supabase Auth round-trip per page render.
const getHomeContext = cache(async () => {
  const supabase = await getServerClient();
  const userId = await getProxyVerifiedUserId();
  return { supabase, userId };
});

// #1265: metadata for `/` — the SAME rute serves both the anonymous public
// landing and the logged-in home, so one metadata covers both audiences. Only
// `params` is read (never headers/cookies) so the route keeps its static shell
// under cacheComponents. Known trade-off: a logged-in visitor's tab title
// becomes the SEO title instead of the plain «Tørny» — accepted per contract.
export async function generateMetadata({
  params,
}: {
  params: Promise<{ locale: string }>;
}): Promise<Metadata> {
  const { locale: rawLocale } = await params;
  const locale: AppLocale = routing.locales.includes(rawLocale as AppLocale)
    ? (rawLocale as AppLocale)
    : routing.defaultLocale;
  const t = await getTranslations({ locale, namespace: 'landing' });
  return {
    // Absolute (not the «%s – Tørny» template): the front page is navigation
    // search's landing surface — the template form would hide the brand name.
    // #2562: «i appen eller på nettet» når appen er ute.
    title: { absolute: t(appLaunchKey('landing', 'metaTitle', appLaunchFlag())) },
    description: t('metaDescription'),
    alternates: { canonical: canonicalPath(locale, '/') },
  };
}

export default async function Home({
  searchParams,
}: {
  searchParams: SearchParams;
}) {
  const locale = await getLocale();
  const { userId } = await getHomeContext();
  // #1265: anonymous visitors get the public landing (proxy.ts makes `/`
  // auth-optional). Return BEFORE the Suspense/HomeBody block below so the
  // logged-in skeleton never flashes for an anon. The logged-in path is
  // otherwise byte-identical — every userId-dependent piece stays behind this
  // guard.
  if (!userId) {
    return <AnonLanding locale={locale} />;
  }

  const params = await searchParams;
  const profileUpdated = first(params.profile) === 'updated';
  const deletedGameName = first(params.deleted);
  const cancelledGameName = first(params.cancelled);
  const inviteNotice = inviteNoticeKey(first(params.invite_notice));

  const t = await getTranslations('home');
  const tOnboarding = await getTranslations('onboarding');

  return (
    <AppShell>
      {/* Brand-rad. Innboks-bjella er flyttet til bunn-nav-en (#355), så
          headeren er nå bare merket. */}
      <div className="mb-6">
        <BrandMark />
      </div>

      {/* #1797 (kontrakt #1069 K6): maks én nudge om gangen — AI-spørsmålet
          (#2561) > Install > Push > Kavalkaden > Nytt-i-Tørny > Passkey
          (`lib/home/nudgeQueue.ts`). HomeNudges avgjør server-plassene og
          HomeNudgeRail orkestrerer køen i klienten. Suksess-bannerne under står
          med vilje UTENFOR køen. */}
      <Suspense fallback={null}>
        <HomeNudges userId={userId} />
      </Suspense>

      {inviteNotice && (
        <div className="mb-4">
          <Banner tone="info" testId="home-invite-notice">{tOnboarding(inviteNotice)}</Banner>
        </div>
      )}

      {profileUpdated && (
        <div className="mb-4">
          <Banner tone="success">{t('profileUpdatedBanner')}</Banner>
        </div>
      )}

      {deletedGameName && (
        <div className="mb-4">
          <Banner tone="success">{t('gameDeletedBanner', { name: deletedGameName })}</Banner>
        </div>
      )}

      {cancelledGameName && (
        <div className="mb-4">
          <Banner tone="success">
            {t('gameCancelledBanner', {
              name: cancelledGameName,
              count: Number(first(params.told)) || 0,
            })}
          </Banner>
        </div>
      )}

      <Suspense fallback={<HomeBodySkeleton />}>
        <HomeBody hasReceipt={Boolean(profileUpdated || deletedGameName || cancelledGameName || inviteNotice)} />
      </Suspense>
    </AppShell>
  );
}

// ─── Body ────────────────────────────────────────────────────────────────

// The viewer's open games (draft/scheduled/active) with the embedded game +
// course. Defined as a query thunk so `GameRow` is DERIVED from the select
// string via `QueryData` — the select string is the single source of truth,
// so dropping a column tsc-fails its consumer instead of silently drifting
// (AGENTS.md trap #1, the class that drove #641/#647). `game_status` comes
// through as the generated enum, which keeps the StatusPill union honest.
const activeGamesQuery = (
  supabase: SupabaseClient<Database>,
  userId: string,
) =>
  supabase
    .from('game_players')
    .select(
      // #1449: `source_game_id` filter drops derived cup games (they never
      // render as cards); `tournament_id`/`created_at` + the cup name embed let
      // us pair the two host halves of a split cup day into one merged card.
      // #2214: the cup's status drops matches in a finished cup (see below).
      'game_id, team_number, flight_number, submitted_at, withdrawn_at, approved_at, games!inner(id, name, status, ended_at, scheduled_tee_off_at, timezone, created_at, tournament_id, require_peer_approval, game_mode, mode_config, hole_from, hole_to, start_type, courses(name), tournament:tournaments(name, status))',
    )
    .eq('user_id', userId)
    .in('games.status', ['draft', 'scheduled', 'active'])
    .is('games.source_game_id', null);

type GameRow = QueryData<ReturnType<typeof activeGamesQuery>>[number];

async function HomeBody({ hasReceipt }: { hasReceipt: boolean }) {
  const { supabase, userId } = await getHomeContext();
  const locale = await getLocale();
  const t = await getTranslations('home');
  const tStatus = await getTranslations('gameStatus');
  const tKnockout = await getTranslations('knockoutPage');
  // #878: reuse the spill-hjem peer-approval strings (pendingApprovals/reviewLink)
  // for the Home nudge — same wording, one source of truth.
  const tGameHome = await getTranslations('game.home');

  // Parallel-fetch profile, active games, finished games — they don't depend
  // on each other and roughly triple-tripled the latency when run serially.
  const [profileRes, rawActiveRes, finishedGames, discoveryData, streakSummary, knockouts] =
    await Promise.all([
      supabase
        .from('users')
        .select(
          'name, profile_completed_at, hcp_index, handicap_updated_at',
        )
        .eq('id', userId!)
        .single(),
      activeGamesQuery(supabase, userId!),
      // #571: finished games via the shared helper (same fetch the /spill-arkiv
      // page uses), already filtered + sorted newest-first (byEndedAtDesc).
      getFinishedGamesForUser(supabase, userId!),
      // #879: funn-feeden hentes for ALLE innloggede (ikke lenger gated på tom-
      // tilstand) og parallelt her, så den ikke legger til seriell latens.
      // Audit 2026-11-20: the discovery read now throws on a failed read (so
      // /finn-turneringer shows its error screen). Here it is a side section
      // of the home page, so a failure leaves the section empty, logged, and
      // the rest of the page stands.
      getDiscoverableGames(userId!).catch((err: unknown) => {
        console.error('[home] discovery read failed', err);
        return EMPTY_DISCOVERY;
      }),
      // #1194: ukentlig streak for hjem-chippen — samme «runde»-definisjon som
      // historikk. Best-effort: en dekorativ chip skal aldri velte hjem-siden,
      // så en feil degraderer til «ingen chip» (jf. #877 — men det gjaldt den
      // KRITISKE spill-fetchen, ikke denne).
      getUserStreak(supabase, userId!).catch(() => null),
      // #3199: the knockouts the viewer plays in or has made. Their balls are in the lists
      // below as well, so a failed read leaves only this section out.
      readMyKnockouts(userId!).catch((err: unknown) => {
        console.error('[home] knockouts read failed', err);
        return [];
      }),
    ]);

  // #1193: sosialt bevis per funn-rad — ett samlet roster- + venne-oppslag for
  // alle listede spill (klubb/venner/åpne). #2258: setene per rad (plass-linja,
  // «Fullt») i samme runde. Lagt etter funn-fetchen fordi begge trenger
  // spill-idene derfra; batches så det blir faste spørringer, ikke N.
  const discoveryListed = [
    ...discoveryData.clubGames,
    ...discoveryData.friendGames,
    ...discoveryData.openGames,
  ];
  const [discoverySocialProof, discoverySeats] = await Promise.all([
    getGamesSocialProof(
      discoveryListed.map((g) => g.id),
      userId,
    ),
    getRegistrationSeats(discoveryListed),
  ]);

  const { data: profile, error: profileError } = profileRes;

  // Old logic was: "no row" means not yet onboarded — but the auth.users trigger
  // now pre-creates a placeholder row, so check the completion timestamp instead.
  if (profileError) {
    throw profileError;
  }
  if (!profile?.profile_completed_at) {
    redirect({ href: '/complete-profile', locale });
  }

  // #877: must throw BEFORE deriving activeGames/isEmptyState — otherwise a
  // failed fetch falls through to `[]`, computes as `isEmptyState`, and renders
  // the «start here» welcome over a real in-progress round. error.tsx catches
  // this and shows the error screen with «Prøv igjen» instead (mirrors
  // profileError above).
  if (rawActiveRes.error) {
    throw rawActiveRes.error;
  }

  // #2214: a finished cup stands, so a match in it that never finished will
  // never start either. It leaves the list instead of showing «Planlagt» for
  // good. The query already drops finished games.
  const activeGames = (rawActiveRes.data ?? [])
    .filter((row: GameRow) => !finishedCupBlocksPlay(row.games.tournament?.status))
    .map((row: GameRow) => ({
      ...row.games,
      // The generated types widen `games.game_mode` to plain `string`; the app
      // works in the narrower GameMode union. The query never broadens it at
      // runtime, so bridge the type here (honest cast at the data boundary).
      game_mode: row.games.game_mode as GameMode,
      // The query filters status to draft/scheduled/active, so a finished game
      // never reaches the StatusPill — narrow the type to match the runtime
      // invariant (and to keep the pill's prop type free of the dead branch).
      status: row.games.status as Exclude<GameStatus, 'finished'>,
      // team_number/flight_number are nullable in the schema but always assigned
      // for a joined player; the prior hand-typed GameRow asserted them non-null
      // and the teamFlight label still does — keep that exact assumption here.
      teamNumber: row.team_number as number,
      flightNumber: row.flight_number as number,
      submitted_at: row.submitted_at,
      withdrawn_at: row.withdrawn_at,
      approved_at: row.approved_at,
      // #1449: split-day pairing needs the tournament + a day anchor; `cupName`
      // titles the merged card (the cup, not the per-match host name).
      tournament_id: row.games.tournament_id,
      created_at: row.games.created_at,
      cupName: row.games.tournament?.name ?? null,
    }));
  type ActiveGame = (typeof activeGames)[number];

  // #1449: fold split cup days into cup entries; the empty-state (and the
  // finished section) derive from the MERGED lists, so a split-day player never
  // sees the «start here» welcome and never sees the plumbing.
  const finishedEntries = toFinishedEntries(finishedGames);

  // #1449: pair the two host halves of a split cup day into one card. A half the
  // viewer withdrew from stays single (pairEligible false) so it degrades to
  // today's single-card behaviour; non-cup / full-segment games are always
  // singles. Day-bucketing anchors on tee-off, falling back to created_at.
  const activeEntries = pairSplitDayGames(
    activeGames.map((g) => ({
      gameId: g.id,
      tournamentId: g.tournament_id,
      holeRange: holeRangeForGame(g),
      dayAnchor: g.scheduled_tee_off_at
        ? new Date(g.scheduled_tee_off_at)
        : g.created_at
          ? new Date(g.created_at)
          : null,
      pairEligible: g.withdrawn_at == null,
      leftRoundId: leftRoundOf(g.mode_config),
      status: g.status,
      data: g,
    })),
  );

  const isEmptyState =
    activeEntries.length === 0 && finishedEntries.length === 0 && knockouts.length === 0;

  // An entry is «pågår nå» when any of its games is active; otherwise it's a
  // planlagt/utkast round. `now` is computed once for the relative tee-off
  // labels below and the upcoming sort.
  const now = new Date();
  const entryGames = (e: SplitDayEntry<ActiveGame>): ActiveGame[] =>
    e.kind === 'pair' ? [e.front9.data, e.back9.data] : [e.game.data];
  const isInProgressEntry = (e: SplitDayEntry<ActiveGame>) =>
    entryGames(e).some((g) => g.status === 'active');
  const earliestTeeOff = (e: SplitDayEntry<ActiveGame>) =>
    Math.min(
      ...entryGames(e).map((g) =>
        g.scheduled_tee_off_at
          ? new Date(g.scheduled_tee_off_at).getTime()
          : Infinity,
      ),
    );

  // Løft pågående runder øverst (#363): et aktivt spill skal ikke være bare
  // ett kort blant flere.
  const inProgressEntries = activeEntries.filter(isInProgressEntry);
  // #880: sorter planlagte runder stigende på tee-off (nulls sist) så nærmeste
  // ligger øverst.
  const upcomingEntries = activeEntries
    .filter((e) => !isInProgressEntry(e))
    .sort((a, b) => earliestTeeOff(a) - earliestTeeOff(b));
  const firstNameValue = firstName(profile?.name) ?? t('playerFallback');
  // The page title is today's date (Oslo wall-clock); the first name lives in
  // the profile pill next to it: «Sigrid · HCP 12,0», or just «Sigrid» when the
  // handicap is missing (always-visible reflection #209 — the pill shows the
  // handicap only when we have both fields, defensive against a degraded fetch).
  const dateTitle = formatWeekdayDayMonthOsloLocale(now, locale);
  const handicapChip = (
    <HandicapChip
      name={firstNameValue}
      hcpIndex={profile?.hcp_index != null ? Number(profile.hcp_index) : null}
      handicapUpdatedAt={profile?.handicap_updated_at ?? null}
      nextPath="/"
    />
  );
  // #1194: vis streak-chippen kun for en PÅGÅENDE streak på ≥ MIN_STREAK_WEEKS —
  // en enkelt uke er ikke en serie, og en hvilende streak vises aldri som tap.
  const streakChip =
    streakSummary &&
    streakSummary.weeklyStreakActive &&
    streakSummary.weeklyStreak >= MIN_STREAK_WEEKS ? (
      <StreakChip
        weeks={streakSummary.weeklyStreak}
        ariaLabel={t('streakChipAria', { count: streakSummary.weeklyStreak })}
      />
    ) : null;
  // Monter chippene varsomt: profil/handicap (primær refleksjon) først, streak
  // som en liten highlight ved siden.
  const headerAction = (
    <div className="flex flex-wrap items-center gap-2">
      {handicapChip}
      {streakChip}
    </div>
  );
  // #392: arrangering bor i Klubbhuset nå (Spill/Baner-seksjonene inne i
  // /admin), nådd via den universelle bunn-nav-fanen. Hjem bærer ingen create-
  // dører eller Sekretariat/Klubbhus-snarveier lenger — det er play + discover-
  // navet. Tom-tilstanden peker en fersk bruker mot Klubbhuset under.

  // #879: funn-feeden (hentet i Promise.all-en over) vises både i tom-tilstand
  // (full) og i fylt tilstand (kappet forhåndsvisning + «Se alle»-hale).
  const hasDiscoveryContent =
    discoveryData.clubGames.length > 0 ||
    discoveryData.openGames.length > 0 ||
    discoveryData.friendGames.length > 0 ||
    discoveryData.pendingRequests.length > 0;

  // #3044: a receipt at the top is read first; the questionnaire waits for the
  // next visit.
  const surveyAutoOpen = !hasReceipt && (
    <Suspense fallback={null}>
      <SurveyAutoOpen userId={userId!} />
    </Suspense>
  );

  if (isEmptyState) {
    return (
      <>
        {surveyAutoOpen}
        <section className="flex flex-col items-center text-center">
          <ChampagneMedallion className="mb-7">
            <PinFlag size={72} className="text-primary dark:text-text" />
          </ChampagneMedallion>
          <Kicker tone="accent" className="mb-2.5">
            {t('emptyKicker')}
          </Kicker>
          <h1 className="font-serif text-[30px] font-medium tracking-tight leading-tight text-text">
            {dateTitle}
          </h1>
          <p className="mt-3 font-sans text-sm leading-relaxed text-muted max-w-[280px]">
            {hasDiscoveryContent
              ? t('emptyBodyWithDiscovery')
              : t('emptyBodyNoDiscovery')}
          </p>
          <div className="mt-5">{handicapChip}</div>
          <div className="mt-8 w-full max-w-[280px]">
            <LinkButton href="/admin" full>
              {t('emptyOpenClubhouse')}
            </LinkButton>
          </div>
          <PullQuote className="mt-8">
            {t('emptyPullQuote')}
          </PullQuote>
        </section>

        {hasDiscoveryContent && (
          <HomeDiscoverySection
            data={discoveryData}
            socialProof={discoverySocialProof}
            seats={discoverySeats}
            now={now}
          />
        )}
      </>
    );
  }

  // #878: per-active-game card data — display state, «rett inn i runden»-href,
  // and peer-approval count. Bounded to the viewer's handful of active games.
  // #1449: computed for BOTH halves of an in-progress split-day pair so the
  // merged card can fold them together.
  const inProgressHostGames = inProgressEntries.flatMap(entryGames);
  const activeCardData: Map<string, ActiveCardExtras> =
    inProgressHostGames.length > 0
      ? await getActiveGameCardData(
          supabase,
          userId!,
          inProgressHostGames.map((g) => ({
            id: g.id,
            game_mode: g.game_mode,
            mode_config: g.mode_config,
            require_peer_approval: g.require_peer_approval,
            submitted_at: g.submitted_at,
            withdrawn_at: g.withdrawn_at,
            approved_at: g.approved_at,
            hole_from: g.hole_from,
            hole_to: g.hole_to,
            start_type: parseStartType(g.start_type),
          })),
        )
      : new Map();

  const defaultExtras = (id: string): ActiveCardExtras => ({
    state: 'continue',
    href: `/games/${id}`,
    pendingApprovalsForMe: 0,
    nextHole: null,
    started: false,
  });

  const stateLabelFor = (state: ActiveCardState): string =>
    state === 'continue'
      ? t('cardStateContinue')
      : state === 'submitted'
        ? t('cardStateSubmitted')
        : state === 'pending_approval'
          ? t('cardStatePendingApproval')
          : t('cardStateWithdrawn');

  // «Mine spill» (planlagte/utkast): uendret kort med status-pille, lenker til
  // spill-oversikten.
  const renderGameCard = (g: (typeof activeGames)[number]) => {
    const teeOff = g.scheduled_tee_off_at
      ? new Date(g.scheduled_tee_off_at)
      : null;
    const prox = teeOffProximity(g.scheduled_tee_off_at, now);
    // #3099: the round's own clock; the time carries «lokal tid» for another zone.
    const teeParts = teeOff
      ? {
          date: formatTeeOffDateLocale(teeOff, locale, g.timezone),
          time: formatTeeOffClockLocale(teeOff, locale, g.timezone),
        }
      : null;
    return (
      <GameRowCard
        key={g.id}
        href={`/games/${g.id}`}
        {...ROUND_CARD}
        title={localizeGameName(g.name, g.courses?.name ?? null, locale)}
        meta={
          <>
            {g.courses?.name && (
              <GameRowMetaLine>{g.courses.name}</GameRowMetaLine>
            )}
            {teeParts && (
              <>
                {prox && (
                  <span className="block text-xs font-medium text-text mt-1 truncate">
                    {prox.kind === 'today'
                      ? t('proximity.today', { time: teeParts.time })
                      : prox.kind === 'tomorrow'
                        ? t('proximity.tomorrow')
                        : t('proximity.days', { days: prox.days })}
                  </span>
                )}
                <GameRowMetaLine tabular>
                  {teeParts.date} {t('teeOffSeparator')} {teeParts.time}
                </GameRowMetaLine>
              </>
            )}
            <GameRowMetaLine>
              <TeamFlightLine round={g} />
            </GameRowMetaLine>
          </>
        }
        trailing={
          <div className="ml-auto flex items-center gap-3 shrink-0">
            <StatusPill status={g.status} label={tStatus(g.status)} />
            <ChevronRightIcon className="shrink-0 text-muted" />
          </div>
        }
      />
    );
  };

  // #878: «Pågår nå»-kortet er kjerne-løkke-bevisst — state-etikett i stedet for
  // generisk status-pille, lenker «rett inn i runden» (neste utastede hull /
  // lever-siden), og en accent-nudge-linje under kortet når en flight-peer
  // venter på din godkjenning. `continue`-kortet beholder gull-rammen (#363).
  const renderActiveGameCard = (g: ActiveGame) => {
    const extras: ActiveCardExtras = activeCardData.get(g.id) ?? defaultExtras(g.id);
    const stateLabel = stateLabelFor(extras.state);
    return (
      <div key={g.id} className="space-y-2">
        <GameRowCard
          href={extras.href}
          {...ROUND_CARD}
          highlighted={extras.state === 'continue'}
          title={localizeGameName(g.name, g.courses?.name ?? null, locale)}
          meta={
            <>
              {g.courses?.name && (
                <GameRowMetaLine>{g.courses.name}</GameRowMetaLine>
              )}
              <GameRowMetaLine>
                <TeamFlightLine round={g} />
              </GameRowMetaLine>
            </>
          }
          trailing={
            <div className="ml-auto flex items-center gap-3 shrink-0">
              <ActiveStateLabel state={extras.state} label={stateLabel} />
              <ChevronRightIcon className="shrink-0 text-muted" />
            </div>
          }
        />
        <UnknownSetupNotice round={g} />
        {extras.pendingApprovalsForMe > 0 && (
          <SmartLink
            href={`/games/${g.id}/approve`}
            className={APPROVAL_NUDGE}
          >
            <span className="min-w-0 flex-[1_1_8rem] text-xs font-medium text-text">
              {tGameHome('pendingApprovals', {
                count: extras.pendingApprovalsForMe,
              })}
            </span>
            <span className="ml-auto text-xs font-medium text-accent-text whitespace-nowrap">
              {tGameHome('reviewLink')}
            </span>
          </SmartLink>
        )}
      </div>
    );
  };

  // #1449: ETT «Pågår nå»-kort for en splittet cup-dag. Tittel = cup-navnet,
  // state + href foldet på tvers av begge halvdelene (front9 → back9 → levering
  // på inne-spillet). Spilleren starter uansett på hull 1.
  type ActivePair = Extract<SplitDayEntry<ActiveGame>, { kind: 'pair' }>;
  const renderActivePairCard = (e: ActivePair) => {
    const front9 = e.front9.data;
    const back9 = e.back9.data;
    const extras = mergePairExtras(
      { id: front9.id, extras: activeCardData.get(front9.id) ?? defaultExtras(front9.id) },
      { id: back9.id, extras: activeCardData.get(back9.id) ?? defaultExtras(back9.id) },
    );
    const stateLabel = stateLabelFor(extras.state);
    const courseName = front9.courses?.name ?? back9.courses?.name ?? null;
    return (
      <div key={`${e.tournamentId}:${e.dayKey}`} className="space-y-2">
        <GameRowCard
          href={extras.href}
          {...ROUND_CARD}
          highlighted={extras.state === 'continue'}
          title={front9.cupName ?? localizeGameName(front9.name, courseName, locale)}
          meta={
            <>
              <GameRowMetaLine>
                {[t('cupDayMarking'), courseName].filter(Boolean).join(' · ')}
              </GameRowMetaLine>
              <GameRowMetaLine>
                <TeamFlightLine round={front9} />
              </GameRowMetaLine>
            </>
          }
          trailing={
            <div className="ml-auto flex items-center gap-3 shrink-0">
              <ActiveStateLabel state={extras.state} label={stateLabel} />
              <ChevronRightIcon className="shrink-0 text-muted" />
            </div>
          }
        />
        {extras.pendingApprovalsForMe > 0 && (
          <SmartLink
            // Peer approval happens per host; cup games default to it OFF, so
            // this nudge is effectively dead here — land on the back9 host where
            // the round's delivery + review live. #1466 Builder B: one-delivery.
            href={`/games/${back9.id}/approve`}
            className={APPROVAL_NUDGE}
          >
            <span className="min-w-0 flex-[1_1_8rem] text-xs font-medium text-text">
              {tGameHome('pendingApprovals', {
                count: extras.pendingApprovalsForMe,
              })}
            </span>
            <span className="ml-auto text-xs font-medium text-accent-text whitespace-nowrap">
              {tGameHome('reviewLink')}
            </span>
          </SmartLink>
        )}
      </div>
    );
  };

  // #1449: ETT «Mine spill»-kort for en planlagt splittet cup-dag — cup-navn +
  // status-pille, lenker inn til front9-hosten (runden starter på hull 1).
  const renderUpcomingPairCard = (e: ActivePair) => {
    const front9 = e.front9.data;
    const back9 = e.back9.data;
    const courseName = front9.courses?.name ?? back9.courses?.name ?? null;
    const teeOff = front9.scheduled_tee_off_at
      ? new Date(front9.scheduled_tee_off_at)
      : null;
    const prox = teeOffProximity(front9.scheduled_tee_off_at, now);
    const teeParts = teeOff
      ? {
          date: formatTeeOffDateLocale(teeOff, locale, front9.timezone),
          time: formatTeeOffClockLocale(teeOff, locale, front9.timezone),
        }
      : null;
    return (
      <GameRowCard
        key={`${e.tournamentId}:${e.dayKey}`}
        href={`/games/${front9.id}`}
        {...ROUND_CARD}
        title={front9.cupName ?? localizeGameName(front9.name, courseName, locale)}
        meta={
          <>
            <GameRowMetaLine>
              {[t('cupDayMarking'), courseName].filter(Boolean).join(' · ')}
            </GameRowMetaLine>
            {teeParts && (
              <>
                {prox && (
                  <span className="block text-xs font-medium text-text mt-1 truncate">
                    {prox.kind === 'today'
                      ? t('proximity.today', { time: teeParts.time })
                      : prox.kind === 'tomorrow'
                        ? t('proximity.tomorrow')
                        : t('proximity.days', { days: prox.days })}
                  </span>
                )}
                <GameRowMetaLine tabular>
                  {teeParts.date} {t('teeOffSeparator')} {teeParts.time}
                </GameRowMetaLine>
              </>
            )}
            <GameRowMetaLine>
              <TeamFlightLine round={front9} />
            </GameRowMetaLine>
          </>
        }
        trailing={
          <div className="ml-auto flex items-center gap-3 shrink-0">
            <StatusPill status={front9.status} label={tStatus(front9.status)} />
            <ChevronRightIcon className="shrink-0 text-muted" />
          </div>
        }
      />
    );
  };

  return (
    <>
      {surveyAutoOpen}
      <PageHeader
        title={dateTitle}
        action={headerAction}
        actionBelow
      />

      {/* #882: not a nav landmark — these are links to data, not site/app
          navigation. The real global nav is the bottom-nav in the layout. */}
      <div className="space-y-6">
        {/* #2459: an unfinished new-game setup from this device (localStorage),
            read after mount, so nothing is rendered on the server. */}
        <ResumeDraftCard userId={userId!} />

        {inProgressEntries.length > 0 && (
          <Section label={t('sectionInProgress')} accent>
            {inProgressEntries.map((e) =>
              e.kind === 'pair'
                ? renderActivePairCard(e)
                : renderActiveGameCard(e.game.data),
            )}
          </Section>
        )}

        {knockouts.length > 0 && (
          <Section label={tKnockout('kicker')}>
            {knockouts.map((knockout) => (
              <KnockoutHomeRow key={knockout.id} knockout={knockout} />
            ))}
          </Section>
        )}

        {upcomingEntries.length > 0 && (
          <Section label={t('sectionMyGames')}>
            {upcomingEntries.map((e) =>
              e.kind === 'pair'
                ? renderUpcomingPairCard(e)
                : renderGameCard(e.game.data),
            )}
          </Section>
        )}

        {/* Vedvarende funn-inngang (#357, #392, #500, #879). Hjem er play +
            discover-navet (arrangering bor i Klubbhuset), så alle innloggede
            kan oppdage turneringer herfra — rett under egne spill, over de
            avsluttede. Med innhold: kappet forhåndsvisning (klubb/venner/åpne
            + egne forespørsler) + «Se alle»-hale. Uten: ett lenkekort som
            persistent inngang. Ingen create-dører her (#392). */}
        {hasDiscoveryContent ? (
          <HomeDiscoverySection
            data={discoveryData}
            socialProof={discoverySocialProof}
            seats={discoverySeats}
            now={now}
            preview
          />
        ) : (
          <Section label={t('sectionFindTournaments')}>
            <SmartLink
              href="/finn-turneringer"
              className="block rounded-2xl"
            >
              <Card className="min-h-[44px] flex items-center justify-between hover:bg-primary-soft transition-colors p-5">
                <span className="text-base font-medium text-text">
                  {t('discoverCard')}
                </span>
                <ChevronRightIcon className="shrink-0 text-muted" />
              </Card>
            </SmartLink>
          </Section>
        )}

        {finishedEntries.length > 0 && (
          <Section label={t('sectionFinished')}>
            {/* #571 + #865 + #986: hjem er play + discover-navet, ikke et arkiv.
                Vis de siste 3 som tette «Runder»-rader (brutto/netto), så du ser
                hvordan du gjorde det rett fra Hjem; lenk til /spill-arkiv for
                resten når det finnes flere. #1449: en splittet cup-dag vises som
                ett cup-merket kort. */}
            <FinishedRoundsSection
              entries={finishedEntries}
              userId={userId!}
              locale={locale}
            />
          </Section>
        )}

      </div>
    </>
  );
}

// ─── Body skeleton ───────────────────────────────────────────────────────

// Skeleton-troskap (#881): a neutral loading state that doesn't lurch.
// Two earlier problems: (a) flat `h-[72px]` cards nearly doubled to ~116px
// when real cards (Card + p-5 + serif title + meta lines) streamed in, and
// (b) the skeleton always rendered the filled-list shape with section labels,
// which jumped for a fresh user whose real state is the centered hero. Now:
// a title line + card-shaped skeletons that match the real card frame and
// height, with no section labels committing to the filled layout.
function HomeBodySkeleton() {
  return (
    <div className="space-y-6">
      <Skeleton className="h-9 w-3/5" />
      <div className="space-y-3">
        <HomeCardSkeleton delay={0} />
        <HomeCardSkeleton delay={120} />
      </div>
    </div>
  );
}

function HomeCardSkeleton({ delay }: { delay: number }) {
  return (
    <Card className="p-5">
      <div className="space-y-2.5">
        <Skeleton className="h-5 w-1/2" delay={delay} />
        <Skeleton className="h-3 w-2/3" delay={delay + 30} />
        <Skeleton className="h-3 w-1/3" delay={delay + 60} />
      </div>
    </Card>
  );
}

// ─── Helpers ─────────────────────────────────────────────────────────────

function Section({
  label,
  accent = false,
  children,
}: {
  label: string;
  accent?: boolean;
  children: React.ReactNode;
}) {
  return (
    <div>
      <div className="flex items-center gap-2 mb-3">
        {/* #882: section labels are h2s (mirrors HomeDiscoverySection) so
            screen-reader rotor/heading nav has more than the single h1.
            Same styling → no visual change. */}
        <h2
          className={`text-xs font-semibold ${
            accent ? 'text-accent-text' : 'text-muted'
          }`}
        >
          {label}
        </h2>
        <div
          className={`h-px flex-1 ${accent ? 'bg-accent/30' : 'bg-border'}`}
        />
      </div>
      {/* #885: a list of games is a list — give it ul/li semantics so a screen
          reader announces «list, 3 items» / «1 of 3». list-none p-0 keeps it
          pixel-identical to the old `space-y-3` div (Preflight already zeroes
          ul margin). Children.toArray strips falsy children (e.g. a
          `cond && <…>` that is false) so no empty <li> is emitted. */}
      <ul className="list-none p-0 space-y-3">
        {Children.toArray(children).map((child, index) => (
          <li key={isValidElement(child) ? child.key : index}>{child}</li>
        ))}
      </ul>
    </div>
  );
}

function StatusPill({
  status,
  label,
}: {
  // The Home query only surfaces draft/scheduled/active games, so this pill is
  // never asked to render a finished one — the type excludes it so a future
  // mis-use is a tsc error, not a silently-dead branch.
  status: Exclude<GameStatus, 'finished'>;
  label: string;
}) {
  const classes =
    status === 'active'
      ? 'bg-primary-soft text-primary border-primary/20'
      : status === 'scheduled'
        ? // #884: a planlagt (not-yet-played) game must not wear success-green —
          // green reads as «done/ok» and made a waiting round look finished.
          // Calm forest tone signals «informative, upcoming» instead.
          'bg-primary-soft text-primary border-primary/20'
        : // draft — the only remaining status (finished never reaches this pill).
          'bg-warning/10 text-warning-text border-warning/30';
  return (
    <span
      className={`inline-flex items-center whitespace-nowrap font-sans text-xs font-semibold px-[7px] py-[3px] rounded-full border ${classes}`}
    >
      {label}
    </span>
  );
}

// #878: state-aware chip for the «Pågår nå» card. Distinct tones per state:
// continue = forest (act now), submitted = success-green (done — semantically
// «ferdig», so green is correct here, unlike the scheduled-pill in #884),
// pending_approval = amber (waiting on a peer), withdrawn = muted (out).
// Non-uppercase so longer labels («Til godkjenning») stay legible on mobile.
function ActiveStateLabel({
  state,
  label,
}: {
  state: ActiveCardState;
  label: string;
}) {
  const classes =
    state === 'continue'
      ? 'bg-primary-soft text-primary border-primary/20'
      : state === 'submitted'
        ? 'bg-success/10 text-success-text border-success/30'
        : state === 'pending_approval'
          ? 'bg-warning/10 text-warning-text border-warning/30'
          : 'bg-border/40 text-muted border-border';
  return (
    <span
      className={`inline-flex items-center whitespace-nowrap font-sans text-[11px] font-semibold px-[7px] py-[3px] rounded-full border ${classes}`}
    >
      {label}
    </span>
  );
}
