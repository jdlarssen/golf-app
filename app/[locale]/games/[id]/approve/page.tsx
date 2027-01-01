import { first } from '@/lib/url/searchParams';
import { Suspense, cache } from 'react';
import { getTranslations, getLocale } from 'next-intl/server';
import { notFound } from 'next/navigation';
import { redirect } from '@/i18n/navigation';
import { after } from 'next/server';
import { TopBar } from '@/components/ui/TopBar';
import { getServerClient } from '@/lib/supabase/server';
import { COURSE_HOLES_SELECT, SCORES_SELECT } from '@/lib/supabase/queryFragments';
import { getProxyVerifiedUserId } from '@/lib/auth/userId';
import { AppShell } from '@/components/ui/AppShell';
import { Card } from '@/components/ui/Card';
import { Banner } from '@/components/ui/Banner';
import { Skeleton } from '@/components/ui/Skeleton';
import { approveScorecard, rejectScorecard } from './actions';
import { ReviewActions } from './ReviewActions';
import { ScorecardTable } from '../_components/ScorecardTable';
import {
  getGameWithPlayers,
  type PlayerForHole,
} from '@/lib/games/getGameWithPlayers';
import { nonPlayerGameDoor } from '@/lib/games/nonPlayerGameDoor';
import { pendingApprovalsFor } from '@/lib/games/flightScope';
import {
  reviewScoreUserIds,
  reviewScoresByHolder,
} from '@/lib/games/scorecardReviewData';
import { markReadOnVisit } from '@/lib/notifications/markRead';
import { holeCountForRange, isHoleInRange } from '@/lib/games/holeScope';
import { cardModeOf, sharesBallOnSomeHole } from '@/lib/scoring/modes/types';
import { holeRangeForGame, type HoleRange } from '@/lib/scoring/holeSegment';
import { localizeGameName } from '@/lib/games/autoGameName';
import { playerNameWithNicknameAfter } from '@/lib/names/playerName';

type Params = Promise<{ id: string }>;
type SearchParams = Promise<{
  status?: string | string[];
  error?: string | string[];
}>;

type HoleRow = {
  hole_number: number;
  par_mens: number;
  par_ladies: number;
  par_juniors: number;
  stroke_index: number;
};

type ScoreRow = {
  user_id: string;
  hole_number: number;
  strokes: number | null;
};

const getApproveContext = cache(async () => {
  const supabase = await getServerClient();
  const userId = await getProxyVerifiedUserId();
  return { supabase, userId };
});

export default async function ApprovePage({
  params,
  searchParams,
}: {
  params: Params;
  searchParams: SearchParams;
}) {
  const { id } = await params;
  const sp = await searchParams;
  const tApprove = await getTranslations('game.approve');
  const statusKey = first(sp.status);
  const errorKey = first(sp.error);
  const statusBanner = statusKey ? tApprove(`banners.${statusKey}` as Parameters<typeof tApprove>[0]) : undefined;
  const errorMessage = errorKey ? tApprove(`errors.${errorKey}` as Parameters<typeof tApprove>[0]) : undefined;

  const locale = await getLocale();
  const { userId } = await getApproveContext();
  if (!userId) redirect({ href: '/login', locale });

  // #2759: an approval varsel waits until the card is approved or sent back, so
  // the visit only checks that. Registered before the status and door gates
  // (#2201): after() also runs when they redirect.
  after(() => markReadOnVisit({ userId, surface: 'gameApprove', entityId: id }));

  // games + game_players from the tag-cached helper. See
  // lib/games/getGameWithPlayers.ts for cache + authz rationale.
  const result = await getGameWithPlayers(id);
  if (!result) notFound();
  const { game, players } = result;

  if (game.status !== 'active') {
    redirect({ href: `/games/${id}`, locale });
  }

  const me = players.find((p) => p.user_id === userId);
  if (!me) {
    // #2202: the organiser (or an admin) without a roster row goes to the
    // game page, which has a view for them; anyone else still gets a 404.
    const { data: viewer, error: viewerError } = await (await getApproveContext()).supabase
      .from('users')
      .select('is_admin')
      .eq('id', userId)
      .maybeSingle<{ is_admin: boolean | null }>();
    const door = nonPlayerGameDoor({
      gameId: id,
      isAdmin: viewer?.is_admin === true,
      isCreator: game.created_by === userId,
      surface: 'player_page',
    });
    if (door.kind === 'redirect') redirect({ href: door.href, locale });
    // Without an answer this may be an admin, so it is not a 404 (#1441).
    if (viewerError) throw viewerError;
    notFound();
  }

  const { supabase: approveSupabase } = await getApproveContext();
  const courseRes = game.course_id
    ? await approveSupabase.from('courses').select('name').eq('id', game.course_id).maybeSingle<{ name: string }>()
    : { data: null as { name: string } | null };
  const courseName = courseRes.data?.name ?? null;

  const tScorecard = await getTranslations('scorecard');
  return (
    <AppShell showVersion={false}>
      <TopBar
        backHref={`/games/${id}`}
        backLabel={tScorecard('backLabel', { name: localizeGameName(game.name, courseName, locale) })}
        kicker={tApprove('kicker')}
        kickerIsPageTitle
      />

      {statusBanner && (
        <div className="mb-4">
          <Banner tone="success">{statusBanner}</Banner>
        </div>
      )}
      {errorMessage && (
        <div className="mb-4">
          <Banner tone="error">{errorMessage}</Banner>
        </div>
      )}

      <div className="space-y-4">
        <Suspense fallback={<PendingApprovalsSkeleton />}>
          <PendingApprovals
            gameId={id}
            courseId={game.course_id}
            currentUserId={userId}
            holeRange={holeRangeForGame(game)}
          />
        </Suspense>
      </div>
    </AppShell>
  );
}

async function PendingApprovals({
  gameId,
  courseId,
  currentUserId,
  holeRange,
}: {
  gameId: string;
  courseId: string;
  currentUserId: string;
  holeRange: HoleRange;
}) {
  const t = await getTranslations('game.approve');
  const { supabase } = await getApproveContext();

  // The roster comes from the tag-cached helper (already warm from the
  // outer page render — typically a ~1ms cache hit). Course holes (static)
  // stay a direct fetch.
  const [gwp, holesRes] = await Promise.all([
    getGameWithPlayers(gameId),
    supabase
      .from('course_holes')
      .select(COURSE_HOLES_SELECT)
      .eq('course_id', courseId)
      .order('hole_number', { ascending: true })
      .returns<HoleRow[]>(),
  ]);

  if (!gwp) notFound();
  if (holesRes.error) throw holesRes.error;

  // #1359: the attestation rule lives in flightScope, not here. Raw flight
  // equality hid the ONLY approver in singles matchplay (sides get flight 1 vs
  // 2), so the deep link from the peer-approval notification landed on an empty
  // page and the game could never be finished.
  const pending = pendingApprovalsFor(
    gwp.players,
    gwp.game.game_mode,
    currentUserId,
  );

  // For each pending card, fetch its scores so we can show the table inline.
  // #2213: in the one-ball formats the captain owns the team's rows, so the
  // fetch covers the pending players' teams too (`reviewScoreUserIds`) and the
  // card is built from the row owner's rows per hole (`reviewScoresByHolder`).
  // At most 3 approvable cards plus their teams, 18 rows each: tiny.
  const pendingIds = pending.map((p) => p.user_id);
  const cardMode = cardModeOf(gwp.game.game_mode, gwp.game.mode_config);
  const scoreUserIds = reviewScoreUserIds(
    cardMode,
    gwp.players,
    pendingIds,
  );
  const { data: scoresData, error: scoresError } = pendingIds.length
    ? await supabase
        .from('scores')
        .select(SCORES_SELECT)
        .eq('game_id', gameId)
        .in('user_id', scoreUserIds)
        .returns<ScoreRow[]>()
    : { data: [] as ScoreRow[], error: null };
  if (scoresError) throw scoresError;

  // #1441: front9/back9-spill viser kun sitt segments hull i godkjennings-
  // kortet — ellers ville brutto/hull-tellingen og /18-badgen ta med de 9
  // hullene som aldri spilles på dette spillet.
  const holes = (holesRes.data ?? []).filter((h) =>
    isHoleInRange(h.hole_number, holeRange),
  );
  const scoresByHolder = reviewScoresByHolder({
    rows: scoresData ?? [],
    mode: cardMode,
    roster: gwp.players,
    holderIds: pendingIds,
  });

  function displayName(p: PlayerForHole): string {
    if (!p.users) return t('unknownPlayer');
    // Should be non-null here per the invariant above, but coalesce so TS
    // (and any future flow that loosens the invariant) stays honest.
    const name = p.users.name ?? t('unknownPlayer');
    return playerNameWithNicknameAfter(name, p.users.nickname);
  }

  if (pending.length === 0) {
    return (
      <Card>
        <p className="text-sm text-muted">
          {t('noPending')}
        </p>
      </Card>
    );
  }

  return (
    <>
      {pending.map((p) => {
        const inner = scoresByHolder.get(p.user_id);
        const played = holes
          .map((h) => inner?.get(h.hole_number) ?? null)
          .filter((v): v is number => v != null);
        const total = played.reduce((s, n) => s + n, 0);
        const approveAction = approveScorecard.bind(null, gameId, p.user_id);
        const rejectAction = rejectScorecard.bind(null, gameId);
        const name = displayName(p);

        return (
          <Card key={p.user_id} className="p-0 overflow-hidden">
            <div className="px-4 py-3 border-b border-border flex items-center justify-between gap-3">
              <div className="min-w-0">
                <p className="font-serif text-base font-medium text-text truncate">
                  {name}
                </p>
                <p className="text-xs text-muted mt-0.5">
                  {t('brutto')} <span className="score-num">{total}</span> ·{' '}
                  {t('playedHoles')}{' '}
                  <span
                    className="score-num"
                    data-testid="approve-played-count"
                  >
                    {played.length}
                  </span>
                  <span className="inline-num">/{holes.length}</span>
                </p>
              </div>
            </div>

            {/* #1365: open by default — the approver must see the holes they
                attest. <summary> stays as a collapse toggle. */}
            <details
              open
              data-testid="approve-scorecard-details"
              className="px-4 py-3 border-b border-border"
            >
              <summary className="tap-extend text-sm text-muted cursor-pointer hover:text-text transition-colors [--tap-extend:-12px_0]">
                {t('showCard', { holes: holeCountForRange(holeRange) })}
              </summary>
              <ScorecardTable
                holes={holes}
                scores={inner ?? new Map()}
                teeGender={p.tee_gender}
                holeRange={holeRange}
              />
            </details>

            <div className="px-4 py-3">
              <ReviewActions
                playerUserId={p.user_id}
                playerName={name}
                teamCard={sharesBallOnSomeHole(cardMode)}
                guest={p.users?.is_guest ?? false}
                approveAction={approveAction}
                rejectAction={rejectAction}
              />
            </div>
          </Card>
        );
      })}
    </>
  );
}

function PendingApprovalsSkeleton() {
  return (
    <>
      {[0, 1].map((i) => (
        <Card key={i} className="p-0 overflow-hidden">
          <div className="px-4 py-3 border-b border-border flex items-center gap-3">
            <div className="min-w-0 flex-1">
              <Skeleton className="h-4 w-3/5" delay={i * 120} />
              <Skeleton className="mt-1 h-3 w-2/5" delay={i * 120 + 30} />
            </div>
          </div>
          <div className="px-4 py-3 border-b border-border space-y-2">
            <Skeleton className="h-3 w-32" delay={i * 120 + 60} />
            {[0, 1, 2, 3, 4, 5].map((row) => (
              <Skeleton
                key={row}
                className="h-4 w-full"
                delay={i * 120 + 60 + row * 20}
              />
            ))}
          </div>
          <div className="px-4 py-3">
            <Skeleton className="h-11 w-full rounded-full" delay={i * 120 + 90} />
          </div>
        </Card>
      ))}
    </>
  );
}
