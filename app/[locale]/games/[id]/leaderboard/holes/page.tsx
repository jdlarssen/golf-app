import { Suspense, type ReactNode } from 'react';
import { notFound } from 'next/navigation';
import { redirect } from '@/i18n/navigation';
import { getLocale } from 'next-intl/server';
import { Skeleton } from '@/components/ui/Skeleton';
import {
  LeaderboardBackLinkPlaceholder,
  LeaderboardBackLinkSpacer,
} from '@/components/ui/LeaderboardBackLink';
import { parseMode, type LeaderboardMode } from '@/lib/leaderboard';
import { leaderboardHref, parseLeaderboardNavContext } from '@/lib/leaderboard/navContext';
import { hasHoleByHoleView } from '@/lib/leaderboard/holeByHoleView';
import { revealState, shouldHideNetto } from '@/lib/games/visibility';
import { getGameWithPlayers } from '@/lib/games/getGameWithPlayers';
import { nonPlayerGameDoor, organiserFollowsLiveBoard } from '@/lib/games/nonPlayerGameDoor';
import { isGroupScorecard } from '@/lib/games/groupScorecard';
import { SpectatePoller } from '@/app/[locale]/spectate/[token]/SpectatePoller';
import { LeaderboardRealtime } from '../LeaderboardRealtime';
import { RevealHiddenView } from '../RevealHiddenView';
import { getDrilldownContext } from './holesData';
import { SkinsHolesBody } from './formats/skins';
import { WolfHolesBody } from './formats/wolf';
import { NinesHolesBody } from './formats/nines';
import { RoundRobinHolesBody } from './formats/roundRobin';
import { AceyDeuceyHolesBody } from './formats/aceyDeucey';
import { BingoBangoBongoHolesBody } from './formats/bingoBangoBongo';
import { NassauHolesBody } from './formats/nassau';
import { SoloStrokeplayHolesBody } from './formats/soloStrokeplay';
import { SoloStablefordHolesBody } from './formats/soloStableford';
import { DrilldownBody } from './formats/drilldown';
import { holeRangeForGame } from '@/lib/scoring/holeSegment';

type Params = Promise<{ id: string }>;
type SearchParams = Promise<{
  mode?: string | string[];
  team?: string | string[];
  // Back-navigation context forwarded by the leaderboard's drilldown links
  // (#1517) — carried onward so this page's own links keep it alive.
  from?: string | string[];
  return?: string | string[];
  n?: string | string[];
}>;

export default async function LeaderboardHolesPage({
  params,
  searchParams,
}: {
  params: Params;
  searchParams: SearchParams;
}) {
  const { id } = await params;
  const sp = await searchParams;
  const requestedMode: LeaderboardMode = parseMode(sp.mode);
  const teamParam = Array.isArray(sp.team) ? sp.team[0] : sp.team;
  const requestedTeam = teamParam ? Number.parseInt(teamParam, 10) : null;
  const navContext = parseLeaderboardNavContext(sp);

  const locale = await getLocale();
  const { supabase, userId } = await getDrilldownContext();
  if (!userId) redirect({ href: '/login', locale });

  // Game + players come from the tag-cached helper. Admin check stays
  // direct since it isn't game-scoped.
  const [gwp, profileRes] = await Promise.all([
    getGameWithPlayers(id),
    supabase
      .from('users')
      .select('is_admin')
      .eq('id', userId)
      .maybeSingle<{ is_admin: boolean }>(),
  ]);

  if (!gwp) notFound();
  const game = gwp.game;

  if (game.status === 'draft' || game.status === 'scheduled') {
    redirect({ href: `/games/${id}`, locale });
  }
  const isActive = game.status === 'active';

  // Reveal-modus override: in reveal-active state, force brutto. Netto-mode
  // would expose the very ordering the admin has chosen to hide until the
  // game finishes. Stale `?mode=netto` query params from bookmarks or
  // before-the-toggle-flip links also fall through to brutto.
  const state = revealState(game.score_visibility, game.status);
  const forceBrutto = shouldHideNetto(state);
  const mode: LeaderboardMode = forceBrutto ? 'brutto' : requestedMode;

  const isAdmin = profileRes.data?.is_admin === true;
  const isParticipant = gwp.players.some((p) => p.user_id === userId);
  // Non-admin, non-participants may open FINISHED games — samme finished-
  // unntak som leaderboard-siden (#1456/#1468): State4Views lagrader lenker
  // hit for ferdige cup-matcher. Under spill fortsatt kun for deltakere,
  // og (#2202, eierens valg C) for arrangøren som ikke spiller: samme dør og
  // samme lese-regel som tavla. Denne gaten er låsen.
  if (!isAdmin && !isParticipant) {
    const door = nonPlayerGameDoor({
      gameId: id,
      isAdmin: false,
      isCreator: game.created_by === userId,
      surface: 'board',
      status: game.status,
    });
    if (door.kind === 'redirect') redirect({ href: door.href, locale });
    if (door.kind !== 'board') {
      // Without an answer this may be an admin, so it is not a 404 (#1441).
      if (profileRes.error) throw profileRes.error;
      notFound();
    }
  }
  // #3174: a cup group's scorecard has no board of its own, as in `../page.tsx`.
  if (isGroupScorecard(game)) {
    redirect({ href: game.tournament_id ? `/cup/${game.tournament_id}` : `/games/${id}/leaderboard`, locale });
  }
  // Realtime on `scores` follows RLS, so a non-playing organiser gets no
  // events; the drilldown refreshes on a timer for them (#2202).
  const organiserPolls =
    !isParticipant &&
    organiserFollowsLiveBoard({ status: game.status, createdBy: game.created_by, viewerId: userId });

  // Live auto-refresh (#679). Per-hull-siden rendrer ikke gjennom
  // `LeaderboardShell`, så den får sin egen montering. Gatet på aktivt spill:
  // et avsluttet «Hull for hull» trenger ingen WebSocket. Wrapper hver
  // format-gren så alle per-hull-visningene arver den.
  const withRealtime = (body: ReactNode) => (
    <>
      {/* #3174: a match on a round card has its strokes on the card. */}
      <LeaderboardRealtime gameId={game.source_game_id ?? id} active={isActive} />
      {organiserPolls && <SpectatePoller live />}
      {body}
    </>
  );

  // #2217: formatene uten egen hullvisning (matchplay-familien, scramble,
  // shamble, patsome og lag-stableford) nådde før den generiske best ball-
  // drilldownen og fikk tall og plasser som stred mot tavla. Gamle lenker og
  // bokmerker havner nå på tavla, der hullene står (eller i scorekortet).
  if (!hasHoleByHoleView(game.game_mode, game.mode_config)) {
    redirect({
      href: leaderboardHref({ gameId: id, mode, context: navContext }),
      locale,
    });
  }

  // Format-bevisst «Hull for hull» (epic #496): solo-formatene får sin egen
  // per-hull-visning — Skins + Wolf + Nines + Round Robin + Acey-Deucey +
  // Bingo Bango Bongo + Nassau + solo strokeplay + solo/modified stableford.
  // Best ball bruker den generiske drilldownen nederst. Alle andre format
  // sendes til tavla (#2217, `hasHoleByHoleView`).
  if (game.game_mode === 'skins') {
    return withRealtime(
      <Suspense fallback={<DrilldownSkeleton />}>
        <SkinsHolesBody
          gameId={id}
          courseId={game.course_id}
          navContext={navContext}
        />
      </Suspense>,
    );
  }

  if (game.game_mode === 'wolf') {
    return withRealtime(
      <Suspense fallback={<DrilldownSkeleton />}>
        <WolfHolesBody
          gameId={id}
          courseId={game.course_id}
          navContext={navContext}
        />
      </Suspense>,
    );
  }

  if (game.game_mode === 'nines') {
    return withRealtime(
      <Suspense fallback={<DrilldownSkeleton />}>
        <NinesHolesBody
          gameId={id}
          courseId={game.course_id}
          navContext={navContext}
        />
      </Suspense>,
    );
  }

  if (game.game_mode === 'round_robin') {
    return withRealtime(
      <Suspense fallback={<DrilldownSkeleton />}>
        <RoundRobinHolesBody
          gameId={id}
          courseId={game.course_id}
          navContext={navContext}
        />
      </Suspense>,
    );
  }

  if (game.game_mode === 'acey_deucey') {
    return withRealtime(
      <Suspense fallback={<DrilldownSkeleton />}>
        <AceyDeuceyHolesBody
          gameId={id}
          courseId={game.course_id}
          navContext={navContext}
        />
      </Suspense>,
    );
  }

  if (game.game_mode === 'bingo_bango_bongo') {
    return withRealtime(
      <Suspense fallback={<DrilldownSkeleton />}>
        <BingoBangoBongoHolesBody
          gameId={id}
          courseId={game.course_id}
          navContext={navContext}
        />
      </Suspense>,
    );
  }

  if (game.game_mode === 'nassau') {
    return withRealtime(
      <Suspense fallback={<DrilldownSkeleton />}>
        <NassauHolesBody
          gameId={id}
          courseId={game.course_id}
          navContext={navContext}
        />
      </Suspense>,
    );
  }

  if (game.game_mode === 'solo_strokeplay') {
    return withRealtime(
      <Suspense fallback={<DrilldownSkeleton />}>
        <SoloStrokeplayHolesBody
          gameId={id}
          courseId={game.course_id}
          navContext={navContext}
        />
      </Suspense>,
    );
  }

  // Solo stableford + modified stableford. Par-/team-stableford
  // (team_size === 2) er et lag-format uten egen side og er alt sendt til
  // tavla av `hasHoleByHoleView` over.
  if (
    game.mode_config.kind === 'stableford' ||
    game.mode_config.kind === 'modified_stableford'
  ) {
    return withRealtime(
      <Suspense fallback={<DrilldownSkeleton />}>
        <SoloStablefordHolesBody
          gameId={id}
          courseId={game.course_id}
          navContext={navContext}
        />
      </Suspense>,
    );
  }

  // #1448 (D12): reveal-active best ball må ikke lekke stilling her —
  // samme RevealHiddenView-gate som leaderboardContent. Solo-formatene over
  // beholder sin brutto-tvungne drilldown (paritet med RevealBruttoView).
  if (shouldHideNetto(state)) {
    return (
      <RevealHiddenView
        gameId={id}
        gameName={game.name}
        backHref={navContext.from ?? `/games/${id}`}
      />
    );
  }

  return withRealtime(
    <Suspense fallback={<DrilldownSkeleton />}>
      <DrilldownBody
        gameId={id}
        courseId={game.course_id}
        mode={mode}
        isActive={isActive}
        requestedTeam={requestedTeam}
        holeRange={holeRangeForGame(game)}
        navContext={navContext}
      />
    </Suspense>,
  );
}

function DrilldownSkeleton() {
  return (
    <div className="min-h-screen bg-bg text-text">
      <div className="mx-auto max-w-md pb-12">
        <header className="flex items-center justify-between gap-2 px-4 pb-2 pt-3.5">
          <LeaderboardBackLinkPlaceholder />
          <Skeleton className="h-3 w-32" />
          <LeaderboardBackLinkSpacer />
        </header>
        <div className="flex items-center gap-3.5 px-4 pt-1.5 pb-3.5">
          <Skeleton className="h-12 w-12 rounded-md" />
          <div className="min-w-0 flex-1">
            <Skeleton className="h-5 w-2/5" delay={30} />
            <Skeleton className="mt-1 h-3 w-3/5" delay={60} />
          </div>
          <div className="shrink-0 text-right">
            <Skeleton className="ml-auto h-6 w-12" delay={90} />
            <Skeleton className="ml-auto mt-1 h-2.5 w-10" delay={120} />
          </div>
        </div>
        <div className="mx-4 mt-2 overflow-hidden rounded-2xl border border-border bg-surface">
          {[0, 1, 2, 3, 4, 5, 6, 7, 8].map((i) => (
            <div
              key={i}
              className="grid items-center gap-2.5 px-3.5 py-2.5"
              style={{
                gridTemplateColumns: '28px 30px 1fr auto 32px 14px',
                borderTop:
                  i === 0 ? 'none' : '1px solid var(--border)',
              }}
            >
              <Skeleton className="h-3 w-4" delay={i * 40} />
              <Skeleton className="h-3 w-6" delay={i * 40 + 20} />
              <Skeleton className="h-3 w-16" delay={i * 40 + 40} />
              <Skeleton className="ml-auto h-4 w-6" delay={i * 40 + 60} />
              <Skeleton className="h-3 w-8" delay={i * 40 + 80} />
              <span />
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
