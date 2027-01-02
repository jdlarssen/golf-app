import { Suspense, cache } from 'react';
import { useTranslations } from 'next-intl';
import { getTranslations, getLocale } from 'next-intl/server';
import { SmartLink } from '@/components/ui/SmartLink';
import { notFound } from 'next/navigation';
import { redirect } from '@/i18n/navigation';
import { getServerClient } from '@/lib/supabase/server';
import { getAdminClient } from '@/lib/supabase/admin';
import { COURSE_HOLES_SELECT, SCORES_SELECT } from '@/lib/supabase/queryFragments';
import { getProxyVerifiedUserId } from '@/lib/auth/userId';
import { isProfileIncomplete } from '@/lib/auth/profileGate';
import { AppShell } from '@/components/ui/AppShell';
import { TopBar } from '@/components/ui/TopBar';
import { Card } from '@/components/ui/Card';
import { Banner } from '@/components/ui/Banner';
import { LinkButton } from '@/components/ui/Button';
import { ScorecardTableSkeleton } from './TableSkeleton';
import { ParAsideInline } from '../_components/ParAsideInline';
import { strokesForHole } from '@/lib/scoring/strokeAllocation';
import { ScoreShape } from '@/components/scoring/ScoreShape';
import { scoreShape } from '@/lib/scoring/scoreShape';
import { scoreTone } from '@/lib/scoring/scoreTone';
import { computeStablefordPoints } from '@/lib/scoring/modes/stableford';
import type { StablefordPointsFn } from '@/lib/scoring/modes/stableford';
import { computeModifiedStablefordPoints } from '@/lib/scoring/modes/modifiedStableford';
import {
  revealState,
  type RevealState,
} from '@/lib/games/visibility';
import { getGameWithPlayers } from '@/lib/games/getGameWithPlayers';
import { nonPlayerGameDoor } from '@/lib/games/nonPlayerGameDoor';
import { getRatingForGender, playerTee } from '@/lib/games/teeRating';
import { scorecardTitle } from '@/lib/games/scorecardTitle';
import {
  resolveScorecardLayout,
  scorecardStrokeView,
  computeLayoutBTotals,
  type ScorecardColumnPlayer,
  type ScorecardLayout,
} from '@/lib/games/scorecardLayout';
import {
  foldTeamScoreRows,
  type FoldRosterRow,
} from '@/lib/scoring/context/foldTeamRows';
import { reviewScoreUserIds, reviewScoresByHolder } from '@/lib/games/scorecardReviewData';
import { nameInitials } from '@/lib/names/initials';
import { parForPlayer, type HoleParByGender } from '@/lib/games/parDisplay';
import { cardModeOf, type CardMode, type ScoringGender } from '@/lib/scoring/modes/types';
import { holeRangeForGame, holesForRange, type HoleRange } from '@/lib/scoring/holeSegment';
import { usesParDifference } from '@/lib/scoring/parDifference';
import { toScoringHoles } from '@/lib/scoring/context/scoringHoles';
import {
  isHoleInRange,
  holeNumbersForRange,
  lastHoleForRange,
} from '@/lib/games/holeScope';
import { nextUnfilledHole } from '@/lib/games/nextHole';
import { holesLockedByTeam } from '@/lib/games/teamDelivered';
import type { StartType } from '@/lib/games/startType';
import { formatNumber } from '@/lib/i18n/format';
import { formatSignedPoints } from '@/lib/leaderboard/vsPar';
import { localizeGameName } from '@/lib/games/autoGameName';
import { playerFirstName, playerName } from '@/lib/names/playerName';

type Params = Promise<{ id: string }>;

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

const getScorecardContext = cache(async () => {
  const supabase = await getServerClient();
  const userId = await getProxyVerifiedUserId();
  return { supabase, userId };
});

// Column-formatter — bridge fra rå game_players-rad til kolonne-data.
// Holdes her i view-laget fordi det er kun her vi vet hvilken
// name-resolution-strategi som passer presentasjons-laget.
const columnFormatter = {
  initials(p: { users: { name: string | null; nickname: string | null } | null }) {
    return nameInitials(playerName(p.users));
  },
  displayName(
    p: { users: { name: string | null; nickname: string | null } | null },
    fallback: string,
  ) {
    return playerFirstName(p.users) ?? fallback;
  },
};

export default async function ScorecardPage({ params }: { params: Params }) {
  const { id } = await params;
  const tScorecard = await getTranslations('scorecard');
  const tMixed = await getTranslations('mixedRound');
  const locale = await getLocale();

  // Auth-context (cookie round-trip) and the tag-cached game read are
  // independent — the game payload doesn't depend on the user id, and authz
  // is enforced below at the `me = players.find(...)` call-site. Fetch them in
  // parallel so the cookie round-trip and the (usually cache-hit) game read
  // overlap instead of stacking. See lib/games/getGameWithPlayers.ts for the
  // cache + authz rationale.
  const [{ userId }, result] = await Promise.all([
    getScorecardContext(),
    getGameWithPlayers(id),
  ]);
  if (!userId) redirect({ href: '/login', locale });
  if (!result) notFound();
  const { game, players } = result;

  // #1441: a derived game's scores live on the host game — there is no
  // scorecard to show here. Bounce home, which shows the read-only
  // «Slagene føres i …»-notice with a link to the host instead.
  if (game.source_game_id) {
    redirect({ href: `/games/${id}`, locale });
  }

  if (game.status === 'draft') {
    redirect({ href: '/', locale });
  }
  if (game.status === 'scheduled') {
    redirect({ href: `/games/${id}`, locale });
  }

  const me = players.find((p) => p.user_id === userId);
  if (!me) {
    // #2202: the organiser (or an admin) without a roster row goes to the
    // game page, which has a view for them; anyone else still gets a 404.
    const { data: viewer, error: viewerError } = await (await getScorecardContext()).supabase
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

  // #1176: hard profil-gate — en profil-løs spiller kan se spillet, men å
  // levere eller redigere scorekortet krever navn + handicap. userId er non-null
  // her (guardet av `if (!userId) redirect` over).
  const { supabase: gateClient } = await getScorecardContext();
  if (await isProfileIncomplete(gateClient, userId)) {
    redirect({
      href: `/complete-profile?next=${encodeURIComponent(`/games/${id}/scorecard`)}`,
      locale,
    });
  }

  // Withdrawn (#1895): a trukket spiller keeps read access to their own card —
  // the app has always shown it, and hiding a player's own strokes from that
  // player is hard to defend. The card is read-only: no submit path (#387 still
  // guards submit/page.tsx + submit/actions.ts) and no «gå til hull N» CTA.
  const withdrawn = me.withdrawn_at != null;

  const { supabase: scorecardSupabase } = await getScorecardContext();
  const courseRes = game.course_id
    ? await scorecardSupabase.from('courses').select('name').eq('id', game.course_id).maybeSingle<{ name: string }>()
    : { data: null as { name: string } | null };
  const courseName = courseRes.data?.name ?? null;

  // #3105: the tee this player plays from: their own, else the game's.
  const myTee = playerTee(me.tee_box, game.tee_box) ?? game.tee_box;
  const rating = getRatingForGender(myTee, me.tee_gender);
  const state = revealState(game.score_visibility, game.status);
  const revealActive = state === 'reveal-active';
  // #2941: a new match with the par rule spreads the extra strokes over the
  // holes in scope, so the columns need every hole's par per tee. Any other
  // game skips the read.
  const parHolesRes =
    usesParDifference(game.mode_config) && game.course_id
      ? await scorecardSupabase
          .from('course_holes')
          .select(COURSE_HOLES_SELECT)
          .eq('course_id', game.course_id)
          .returns<HoleRow[]>()
      : { data: [] as HoleRow[], error: null };
  if (parHolesRes.error) throw parHolesRes.error;
  const layout = resolveScorecardLayout(
    game,
    players,
    me,
    revealActive,
    columnFormatter,
    holesForRange(toScoringHoles(parHolesRes.data), holeRangeForGame(game)),
  );
  const titleKeys = scorecardTitle(game.game_mode, game.mode_config);
  const kickerText = tScorecard(titleKeys.titleKey as Parameters<typeof tScorecard>[0]);
  const genderLabel = tScorecard(`gender${me.tee_gender.charAt(0).toUpperCase()}${me.tee_gender.slice(1)}` as Parameters<typeof tScorecard>[0]);
  // Modified stableford (#281) bruker pro-tabellen for par-scorekortets
  // poeng-celler og footer-total; standard Stableford bruker standard-tabellen.
  const stablefordPointsFn: StablefordPointsFn =
    game.game_mode === 'modified_stableford'
      ? computeModifiedStablefordPoints
      : computeStablefordPoints;

  return (
    <AppShell showVersion={false}>
      <TopBar
        backHref={`/games/${id}`}
        backLabel={tScorecard('backLabel', { name: localizeGameName(game.name, courseName, locale) })}
        kicker={kickerText}
        kickerIsPageTitle
      />

      <div className="space-y-4">
        <Card className="px-4 py-3">
          <div className="text-xs text-muted">{tScorecard('playingFrom')}</div>
          <div className="font-serif text-base text-text" data-testid="scorecard-tee">
            {myTee.name}
            <span className="ml-1.5 text-muted text-sm">
              ({genderLabel})
            </span>
          </div>
          {rating && (
            <div className="text-xs text-muted tabular-nums">
              Slope {rating.slope} / CR{' '}
              {formatNumber(rating.courseRating, locale, {
                minimumFractionDigits: 1,
                maximumFractionDigits: 1,
              })}
            </div>
          )}
        </Card>

        {withdrawn && (
          <Banner tone="info" testId="scorecard-withdrawn-notice">
            {game.game_mode === 'mixed_round'
              ? tMixed('withdraw.notice')
              : tScorecard('withdrawnNotice')}
          </Banner>
        )}

        <Suspense fallback={<ScorecardTableSkeleton />}>
          <ScorecardTable
            gameId={id}
            courseId={game.course_id}
            layout={layout}
            roster={players}
            cardMode={cardModeOf(game.game_mode, game.mode_config)}
            submittedAt={me.submitted_at}
            gameFinished={game.status === 'finished'}
            withdrawn={withdrawn}
            revealState={state}
            myTeeGender={me.tee_gender}
            pointsFn={stablefordPointsFn}
            holeRange={holeRangeForGame(game)}
            startType={game.start_type ?? 'first_tee'}
            myTeam={me.team_number == null ? [] : players.filter((p) => p.team_number === me.team_number)}
          />
        </Suspense>
      </div>
    </AppShell>
  );
}

async function ScorecardTable({
  gameId,
  courseId,
  layout,
  roster,
  cardMode,
  submittedAt,
  gameFinished,
  withdrawn,
  revealState: state,
  myTeeGender,
  pointsFn,
  holeRange,
  startType,
  myTeam,
}: {
  gameId: string;
  courseId: string;
  layout: ScorecardLayout;
  /** #2067: the full roster (withdrawn included) and mode, for the fold below. */
  roster: readonly (FoldRosterRow & { submitted_at: string | null })[];
  cardMode: CardMode;
  submittedAt: string | null;
  /** #1351: entry is closed once the game is finished — the «gå til hull N»
   *  CTA would bounce straight back here via the hole page's finished-redirect. */
  gameFinished: boolean;
  /** #1895: entry is closed for a trukket spiller too — the hole page renders
   *  read-only for them, so the «gå til hull N» CTA would be a dead end. */
  withdrawn: boolean;
  revealState: RevealState;
  myTeeGender: ScoringGender;
  pointsFn: StablefordPointsFn;
  /** #1441: front9/back9-spill viser og navigerer kun sitt segments hull. */
  holeRange: HoleRange;
  startType: StartType;
  /** Everyone on my team, empty without one: a teammate's delivery locks the shared holes (#3174). */
  myTeam: Parameters<typeof holesLockedByTeam>[2];
}) {
  const t = await getTranslations('scorecard');
  // #3174: a round card where the team shares a ball on some holes. It is one
  // player's card with the team's strokes on those holes, and no net score: the
  // strokes received belong to the matches.
  const teamBallCard = typeof cardMode === 'object';
  const strokeView = scorecardStrokeView({ primaryHandicap: layout.primaryHandicap, teamBallCard, state });

  // Course holes via cookie-client (RLS-fine, public read). Scores via
  // admin client when multiple user_ids are involved — RLS may block
  // partners' scores under uvanlig flight-konfig. Authz beholdes call-site
  // via resolveLayout som kun returnerer userIds for me + lag-medlemmer
  // (eller motstander i matchplay) basert på game_players-radene.
  const { supabase } = await getScorecardContext();
  const adminSupabase = getAdminClient();

  const [holesRes, scoresRes] = await Promise.all([
    supabase
      .from('course_holes')
      .select(COURSE_HOLES_SELECT)
      .eq('course_id', courseId)
      .order('hole_number', { ascending: true })
      .returns<HoleRow[]>(),
    adminSupabase
      .from('scores')
      .select(SCORES_SELECT)
      .eq('game_id', gameId)
      .in('user_id', teamBallCard ? reviewScoreUserIds(cardMode, roster, layout.scoreUserIds) : layout.scoreUserIds)
      .returns<ScoreRow[]>(),
  ]);

  if (holesRes.error) throw holesRes.error;
  if (scoresRes.error) throw scoresRes.error;

  // #2067: a captain who deleted their account mid-round still holds the
  // holes entered before that. `layout.scoreUserIds` fetched their rows too;
  // the fold lays them on the row owner the layout points at.
  const scoresByUserHole = new Map<string, number | null>();
  for (const s of foldTeamScoreRows({
    roster,
    rows: scoresRes.data ?? [],
    mode: cardMode,
  })) {
    scoresByUserHole.set(`${s.user_id}#${s.hole_number}`, s.strokes);
  }
  if (teamBallCard) {
    const holderIds = [layout.primaryUserId];
    const own = reviewScoresByHolder({ rows: scoresRes.data ?? [], mode: cardMode, roster, holderIds });
    for (const [hole, strokes] of own.get(layout.primaryUserId) ?? []) {
      scoresByUserHole.set(`${layout.primaryUserId}#${hole}`, strokes);
    }
  }

  // #1441: front9/back9-spill viser/navigerer kun sitt segments hull —
  // uten filteret ville tabellen tatt med de 9 hullene som aldri spilles
  // på dette spillet.
  const holes = (holesRes.data ?? []).filter((h) =>
    isHoleInRange(h.hole_number, holeRange),
  );

  // #3174: the hole the round page opens too. A full card opens its last hole.
  const scopeHoles = holeNumbersForRange(holeRange);
  const filled = new Set(scopeHoles.filter((hole) => scoresByUserHole.get(`${layout.primaryUserId}#${hole}`) != null));
  const continueHole =
    nextUnfilledHole(holeRange, filled, startType, holesLockedByTeam(cardMode, scopeHoles, myTeam)) ??
    lastHoleForRange(holeRange);

  return (
    <>
      {layout.variant === 'a' ? (
        <LayoutATable
          holes={holes}
          scoresByUserHole={scoresByUserHole}
          primaryUserId={layout.primaryUserId}
          primaryHandicap={strokeView.handicap}
          showNetto={strokeView.showNetto}
          showHandicapTotal={strokeView.showStrokesGiven}
          myTeeGender={myTeeGender}
        />
      ) : (
        <LayoutBTable
          holes={holes}
          scoresByUserHole={scoresByUserHole}
          columns={layout.columns}
          isStableford={layout.isStableford}
          isMatchplay={layout.isMatchplay}
          isFourball={layout.isFourball}
          meTeamNumber={layout.meTeamNumber}
          showNetto={strokeView.showNetto}
          myTeeGender={myTeeGender}
          pointsFn={pointsFn}
        />
      )}

      {submittedAt || gameFinished || withdrawn ? (
        <LinkButton href={`/games/${gameId}`} full variant="secondary">
          {t('backToGame')}
        </LinkButton>
      ) : (
        <>
          <LinkButton href={`/games/${gameId}/holes/${continueHole}`} full>
            {t('goToHole', { hole: continueHole })}
          </LinkButton>

          <div className="pt-2">
            <SmartLink
              href={`/games/${gameId}`}
              className="tap-extend block text-center text-sm text-muted hover:text-text transition-colors [--tap-extend:-8px_0_-16px]"
            >
              {t('toGameOverview')}
            </SmartLink>
          </div>
        </>
      )}
    </>
  );
}

// ─── Layout A ─────────────────────────────────────────────────────────

function LayoutATable({
  holes,
  scoresByUserHole,
  primaryUserId,
  primaryHandicap,
  showNetto,
  showHandicapTotal,
  myTeeGender,
}: {
  holes: HoleRow[];
  scoresByUserHole: Map<string, number | null>;
  primaryUserId: string;
  primaryHandicap: number;
  showNetto: boolean;
  showHandicapTotal: boolean;
  myTeeGender: ScoringGender;
}) {
  const t = useTranslations('scorecard');
  const rows = holes.map((h) => {
    const strokes = scoresByUserHole.get(`${primaryUserId}#${h.hole_number}`) ?? null;
    const extra = strokesForHole(primaryHandicap, h.stroke_index);
    const parByGender: HoleParByGender = {
      mens: h.par_mens,
      ladies: h.par_ladies,
      juniors: h.par_juniors,
    };
    return {
      ...h,
      par: parForPlayer(parByGender, myTeeGender),
      parByGender,
      strokes,
      extra,
    };
  });

  const playedHoles = rows.filter((r) => r.strokes != null);
  const totalBrutto = playedHoles.reduce(
    (sum, r) => sum + (r.strokes ?? 0),
    0,
  );
  const totalExtraSlag = playedHoles.reduce((sum, r) => sum + r.extra, 0);
  const totalNetto = playedHoles.reduce(
    (sum, r) => sum + ((r.strokes ?? 0) - r.extra),
    0,
  );

  return (
    <Card className="p-0 overflow-hidden">
      <table className="w-full text-sm">
        <thead>
          <tr className="text-left bg-bg/40">
            <th className="px-3 py-2.5 text-xs font-semibold text-muted">
              {t('colHole')}
            </th>
            <th className="px-3 py-2.5 text-right text-xs font-semibold text-muted">
              {t('colPar')}
            </th>
            <th className="px-3 py-2.5 text-right text-xs font-semibold text-muted">
              {t('colSi')}
            </th>
            <th className="px-3 py-2.5 text-right text-xs font-semibold text-muted">
              {t('colStrokes')}
            </th>
            {showNetto && (
              <th className="px-3 py-2.5 text-right text-xs font-semibold text-muted">
                {t('colNetto')}
              </th>
            )}
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.hole_number} className="border-t border-border">
              <td className="score-num px-3 py-2.5 text-text">
                {r.hole_number}
              </td>
              <td className="score-num px-3 py-2.5 text-right text-muted">
                {r.par}
                <ParAsideInline
                  parByGender={r.parByGender}
                  playerGender={myTeeGender}
                />
              </td>
              <td className="score-num px-3 py-2.5 text-right text-muted">
                {r.stroke_index}
              </td>
              <td className="score-num px-3 py-2.5 text-right text-text">
                <ScoreShape
                  shape={scoreShape(r.strokes, r.par)}
                  tone={scoreTone(r.strokes, r.par)}
                  size="sm"
                >
                  {r.strokes ?? '—'}
                </ScoreShape>
              </td>
              {showNetto && (
                <td className="score-num px-3 py-2.5 text-right text-text">
                  {r.strokes !== null ? (
                    <ScoreShape
                      shape={scoreShape(r.strokes - r.extra, r.par)}
                      tone={scoreTone(r.strokes - r.extra, r.par)}
                      size="sm"
                    >
                      <span data-testid={`scorecard-a-netto-${r.hole_number}`}>
                        {r.strokes - r.extra}
                      </span>
                    </ScoreShape>
                  ) : (
                    '—'
                  )}
                </td>
              )}
            </tr>
          ))}
        </tbody>
        <tfoot>
          <tr className="border-t-2 border-border bg-primary-soft">
            <td
              colSpan={4 + (showNetto ? 1 : 0)}
              className="px-3 py-3 text-sm text-muted"
            >
              <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
                <span>
                  {t('footerPlayedHoles')}{' '}
                  <span className="inline-num">
                    {playedHoles.length}/{holes.length}
                  </span>
                </span>
                <span>
                  {t('footerBrutto')}{' '}
                  <span className="score-num text-text">{totalBrutto}</span>
                </span>
                {showHandicapTotal && (
                  <span>
                    {t('footerStrokesGiven')}{' '}
                    <span
                      className="score-num text-text"
                      data-testid="scorecard-a-total-strokes-given"
                    >
                      {totalExtraSlag}
                    </span>
                  </span>
                )}
                {showNetto && (
                  <span>
                    {t('footerNetto')}{' '}
                    <span
                      className="score-num text-text"
                      data-testid="scorecard-a-total-netto"
                    >
                      {totalNetto}
                    </span>
                  </span>
                )}
              </div>
            </td>
          </tr>
        </tfoot>
      </table>
    </Card>
  );
}

// ─── Layout B ─────────────────────────────────────────────────────────

interface LayoutBPlayerHole {
  strokes: number | null;
  extra: number;
  netto: number | null;
  stablefordPoints: number | null;
}

interface LayoutBHoleRow extends HoleRow {
  par: number;
  parByGender: HoleParByGender;
  perPlayer: LayoutBPlayerHole[];
  /** Team-best netto (laveste netto blant spillerne — for best-ball-footer). */
  bestNetto: number | null;
  /** Team-poeng (MAX av spillernes stableford-poeng — for par-stableford-footer). */
  teamPoints: number;
  /** Matchplay hull-resultat fra me's perspektiv. */
  matchplayResult: 'won' | 'lost' | 'tied' | 'unplayed';
}

function LayoutBTable({
  holes,
  scoresByUserHole,
  columns,
  isStableford,
  isMatchplay,
  isFourball,
  meTeamNumber,
  showNetto,
  myTeeGender,
  pointsFn,
}: {
  holes: HoleRow[];
  scoresByUserHole: Map<string, number | null>;
  columns: ScorecardColumnPlayer[];
  isStableford: boolean;
  isMatchplay: boolean;
  isFourball: boolean;
  meTeamNumber: number | null;
  showNetto: boolean;
  myTeeGender: ScoringGender;
  pointsFn: StablefordPointsFn;
}) {
  const t = useTranslations('scorecard');
  const rows: LayoutBHoleRow[] = holes.map((h) => {
    const parByGender: HoleParByGender = {
      mens: h.par_mens,
      ladies: h.par_ladies,
      juniors: h.par_juniors,
    };
    const myPar = parForPlayer(parByGender, myTeeGender);
    const perPlayer: LayoutBPlayerHole[] = columns.map((c) => {
      const strokes =
        scoresByUserHole.get(`${c.userId}#${h.hole_number}`) ?? null;
      const extra = strokesForHole(c.courseHandicap, h.stroke_index);
      const netto = strokes !== null ? strokes - extra : null;
      // #2209: each column's points against that player's own par, as the
      // engine and the leaderboard count them (parFor(hole, p.teeGender)).
      // The par column still shows the viewer's par (`myPar`).
      const stablefordPoints =
        isStableford && netto !== null
          ? pointsFn({
              par: parForPlayer(parByGender, c.teeGender),
              netStrokes: netto,
            })
          : null;
      return { strokes, extra, netto, stablefordPoints };
    });

    const playedNettos = perPlayer
      .map((p) => p.netto)
      .filter((n): n is number => n !== null);
    const bestNetto = playedNettos.length ? Math.min(...playedNettos) : null;
    const teamPoints = perPlayer.reduce(
      (max, p) => Math.max(max, p.stablefordPoints ?? 0),
      0,
    );

    let matchplayResult: LayoutBHoleRow['matchplayResult'] = 'unplayed';
    if (isFourball && perPlayer.length === 4 && meTeamNumber != null) {
      // Fourball-matchplay: 2v2. Lag-best netto per side, så sammenligning.
      const meSideNets: number[] = [];
      const oppSideNets: number[] = [];
      columns.forEach((c, idx) => {
        const n = perPlayer[idx].netto;
        if (n === null) return;
        if (c.teamNumber === meTeamNumber) meSideNets.push(n);
        else oppSideNets.push(n);
      });
      const meBest = meSideNets.length ? Math.min(...meSideNets) : null;
      const oppBest = oppSideNets.length ? Math.min(...oppSideNets) : null;
      if (meBest !== null && oppBest !== null) {
        matchplayResult =
          meBest < oppBest ? 'won' : meBest > oppBest ? 'lost' : 'tied';
      }
    } else if (isMatchplay && perPlayer.length === 2) {
      const meNet = perPlayer[0].netto;
      const oppNet = perPlayer[1].netto;
      if (meNet !== null && oppNet !== null) {
        matchplayResult =
          meNet < oppNet ? 'won' : meNet > oppNet ? 'lost' : 'tied';
      }
    }

    return {
      ...h,
      par: myPar,
      parByGender,
      perPlayer,
      bestNetto,
      teamPoints,
      matchplayResult,
    };
  });

  const totals = computeLayoutBTotals(
    holes.map((h) => ({
      hole_number: h.hole_number,
      parByGender: { mens: h.par_mens, ladies: h.par_ladies, juniors: h.par_juniors },
      stroke_index: h.stroke_index,
    })),
    scoresByUserHole,
    columns,
    { isStableford, isMatchplay, isFourball, meTeamNumber, pointsFn },
  );
  const { perPlayer: playerTotals, teamTotalNetto, teamTotalPoints, playedTeamHoles, matchStatus } =
    totals;

  const secondaryLabel = isStableford ? 'P' : 'N';

  // #1452 (D12): showNetto === false ⟺ reveal-aktiv. Da er matchstatus og
  // total-sammenligning på tvers av lagene stillinger som ikke skal vises før
  // arrangøren avslutter — footeren begrenses til eget lags kolonner og
  // status-linja skjules. Per-hull-cellene står: føreren må kunne kontrollere
  // begge lags baller etter co-scoring.
  const hideStandings = !showNetto;
  const footerEntries = columns
    .map((c, idx) => ({ c, pt: playerTotals[idx] }))
    .filter(
      ({ c }) =>
        !hideStandings ||
        meTeamNumber === null ||
        c.teamNumber === meTeamNumber,
    );

  return (
    <Card className="p-0 overflow-hidden">
      <table className="w-full text-sm">
        <thead>
          <tr className="text-left bg-bg/40">
            <th className="px-2.5 py-2.5 text-xs font-semibold text-muted">
              {t('colHole')}
            </th>
            <th className="px-2 py-2.5 text-right text-xs font-semibold text-muted">
              {t('colPar')}
            </th>
            {columns.map((c) => (
              <th
                key={c.userId}
                className="px-2 py-2.5 text-right text-xs font-semibold text-muted"
              >
                <span className="inline-flex items-baseline gap-1 justify-end">
                  <span className="font-serif text-[13px] text-text">
                    {c.initial}
                  </span>
                </span>
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.hole_number} className="border-t border-border">
              <td className="score-num px-2.5 py-2 text-text">
                {r.hole_number}
              </td>
              <td className="score-num px-2 py-2 text-right text-muted">
                {r.par}
                <ParAsideInline
                  parByGender={r.parByGender}
                  playerGender={myTeeGender}
                />
              </td>
              {r.perPlayer.map((cell, idx) => (
                <td
                  key={columns[idx].userId}
                  className="px-2 py-2 text-right"
                >
                  {cell.strokes !== null ? (
                    <div className="inline-flex flex-col items-end leading-tight">
                      <ScoreShape
                        shape={scoreShape(cell.strokes, r.par)}
                        tone={scoreTone(cell.strokes, r.par)}
                        size="sm"
                      >
                        {cell.strokes}
                      </ScoreShape>
                      {showNetto && (
                        <span
                          className="score-num text-[10.5px] text-muted mt-0.5"
                          data-testid={
                            isStableford
                              ? `scorecard-b-points-${r.hole_number}-${columns[idx].userId}`
                              : `scorecard-b-netto-${r.hole_number}-${columns[idx].userId}`
                          }
                        >
                          {isStableford
                            ? formatSignedPoints(cell.stablefordPoints ?? 0)
                            : (cell.netto ?? '—')}
                        </span>
                      )}
                    </div>
                  ) : (
                    <span className="text-muted">—</span>
                  )}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
        <tfoot>
          <tr className="border-t-2 border-border bg-primary-soft">
            <td
              colSpan={2 + columns.length}
              className="px-3 py-3 text-xs text-muted"
            >
              <div className="flex flex-col gap-1.5">
                <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
                  {footerEntries.map(({ c, pt }) => (
                    <span key={c.userId}>
                      {c.isCurrentUser ? t('footerYou') : c.displayName}:{' '}
                      <span className="score-num text-text">{pt.brutto}</span>
                      {showNetto && (
                        <>
                          {' / '}
                          <span className="score-num text-text">
                            <span
                              data-testid={
                                isStableford
                                  ? `scorecard-b-total-points-${c.userId}`
                                  : `scorecard-b-total-netto-${c.userId}`
                              }
                            >
                              {isStableford ? formatSignedPoints(pt.points) : pt.netto}
                            </span>
                            <span className="text-muted ml-0.5 text-[10.5px]">
                              {secondaryLabel}
                            </span>
                          </span>
                        </>
                      )}
                    </span>
                  ))}
                </div>
                {showNetto && !isMatchplay && (
                  <div className="text-text">
                    {isStableford ? t('footerTeamPoints') : t('footerTeamBestNetto')}:{' '}
                    <span className="score-num" data-testid="scorecard-b-team-total">
                      {isStableford ? formatSignedPoints(teamTotalPoints) : teamTotalNetto}
                    </span>
                    <span className="text-muted ml-2">
                      {t('teamHolesPlayed', { played: playedTeamHoles, total: holes.length })}
                    </span>
                  </div>
                )}
                {isMatchplay && matchStatus && !hideStandings && (
                  <div className="text-text font-medium">{matchStatus}</div>
                )}
              </div>
            </td>
          </tr>
        </tfoot>
      </table>
    </Card>
  );
}

