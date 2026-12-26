import { notFound } from 'next/navigation';
import { redirect } from '@/i18n/navigation';
import { after } from 'next/server';
import { getTranslations, getLocale } from 'next-intl/server';
import { getServerClient } from '@/lib/supabase/server';
import { getProxyVerifiedUserId } from '@/lib/auth/userId';
import { markReadOnVisit } from '@/lib/notifications/markRead';
import { isProfileIncomplete } from '@/lib/auth/profileGate';
import { cardModeOf, sharesBallOnSomeHole } from '@/lib/scoring/modes/types';
import { foldTeamScoreRows } from '@/lib/scoring/context/foldTeamRows';
import { parFor } from '@/lib/scoring/modes/parResolver';
import { revealState, shouldHideNetto } from '@/lib/games/visibility';
import { getGameWithPlayers } from '@/lib/games/getGameWithPlayers';
import { nonPlayerGameDoor } from '@/lib/games/nonPlayerGameDoor';
import { formerTeamRowOwnerIds, teamScoreOwnerId } from '@/lib/games/teamCaptain';
import { holeNumbersForRange } from '@/lib/games/holeScope';
import { enteredHoles } from '@/lib/games/nextHole';
import { holesLockedByTeam } from '@/lib/games/teamDelivered';
import { HoleClient } from './HoleClient';
import { localizeGameName } from '@/lib/games/autoGameName';
import { HoleTopBanners } from './HoleTopBanners';
import {
  fetchHolePageData,
  indexScoresByUser,
  resolveGreenPinState,
  resolveMyScoredHoles,
  resolveSiblingScoreData,
} from './holePageData';
import {
  buildMiniCupHoleProps,
  buildMixedRoundHoleProps,
  computeSkinsStake,
  computeWolfContext,
} from './holePageScoring';
import { holeRangeForGame, holesForRange } from '@/lib/scoring/holeSegment';
import { toScoringHoles } from '@/lib/scoring/context/scoringHoles';
import {
  buildPlayersForClient,
  buildRoundRobinPlayers,
  buildTeeShotTeams,
  resolveFlight,
} from './holePagePlayers';
import { canReportSideClaims, resolveSideContest } from './holeSideContest';
import {
  buildHoleStripSibling,
  resolveSegmentBridges,
  resolveSiblingMatch,
} from './holeSegmentBridges';

type Params = Promise<{ id: string; holeNumber: string }>;

export default async function HolePage({ params }: { params: Params }) {
  const { id, holeNumber: holeStr } = await params;

  const holeNumber = Number(holeStr);
  if (!Number.isInteger(holeNumber) || holeNumber < 1 || holeNumber > 18) {
    notFound();
  }

  const [tHoles, tEntry, locale] = await Promise.all([
    getTranslations('leaderboard.holes'),
    getTranslations('holes.entry'),
    getLocale(),
  ]);
  const unknownPlayer = tHoles('unknownPlayer');
  const playerFallback = tEntry('playerFallback');

  const userId = await getProxyVerifiedUserId();
  if (!userId) redirect({ href: '/login', locale });

  // #2201: the surface for `missing_score_reminder`. #2759: that row waits until
  // the card is delivered, and this page renders for every stroke, so the visit
  // sends nothing (`markReadOnVisit`).
  after(() => markReadOnVisit({ userId, surface: 'gameHole', entityId: id }));

  // #1176: hard profil-gate ved scoring. Den myke stripa på spill-hjem lar en
  // fersk invitert spiller SE spillet uten profil, men å taste slag krever navn
  // + handicap (course handicap må låses før netto-scoring). Slim egen-query
  // først (før de tunge fetchene under) — lukker også scoring via en direkte
  // hull-URL med plassholder-handicap.
  const supabase = await getServerClient();
  if (await isProfileIncomplete(supabase, userId)) {
    redirect({
      href: `/complete-profile?next=${encodeURIComponent(
        `/games/${id}/holes/${holeNumber}`,
      )}`,
      locale,
    });
  }

  // games + game_players come from the tag-cached helper (see
  // lib/games/getGameWithPlayers.ts). These rows don't change during a
  // hull-bytte, so reading them from the cache saves a Supabase round-trip
  // per hole-navigation. Authorization stays here at the call-site:
  // `me = allPlayers.find(...)` notFound() below covers the auth check that
  // RLS used to provide for the per-request server client.
  const result = await getGameWithPlayers(id);
  if (!result) notFound();
  const { game, players: allPlayers } = result;

  // #1441: a derived game (singles avledet fra best-ball-hosten) never
  // renders score entry — its scores live on the host game. Bounce home,
  // which shows the read-only «Slagene føres i …»-notice instead.
  if (game.source_game_id) {
    redirect({ href: `/games/${id}`, locale });
  }

  // #1441: front9/back9-spill har kun hull i sitt segment tilgjengelig for
  // scoring. En URL utenfor segmentet (f.eks. hull 12 på et front9-spill)
  // sender spilleren til segmentets første hull i stedet for et 404 —
  // matcher den øvrige statusbaserte redirect-praksisen i denne filen.
  const segmentHoles = holeNumbersForRange(holeRangeForGame(game));
  if (!segmentHoles.includes(holeNumber)) {
    redirect({
      href: `/games/${id}/holes/${segmentHoles[0]}`,
      locale,
    });
  }

  if (game.status === 'draft') {
    redirect({ href: '/', locale });
  }
  if (game.status === 'scheduled') {
    // Round hasn't started; state #2 venterom lives on the game home page.
    redirect({ href: `/games/${id}`, locale });
  }
  if (game.status === 'finished') {
    // #1351: the round is over — entry is closed for everyone, submitted or
    // not. Without this branch the page rendered fully disabled with no
    // explanation. Game-home has its own finished state (results + scorecard),
    // and never redirects back here, so there is no bounce loop.
    redirect({ href: `/games/${id}`, locale });
  }

  const me = allPlayers.find((p) => p.user_id === userId);
  if (!me) {
    // #2202: the organiser (or an admin) without a roster row goes to the
    // game page, which has a view for them; anyone else still gets a 404.
    const { data: viewer, error: viewerError } = await supabase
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

  // Once the player has submitted their scorecard, the hole pages are
  // read-only and confusing to land on. Bounce them home.
  if (me.submitted_at) {
    redirect({ href: `/games/${id}`, locale });
  }

  const siblingMatch = await resolveSiblingMatch(game, userId);
  const { segmentSibling, broBridge } = resolveSegmentBridges({
    game,
    holeNumber,
    siblingMatch,
  });

  const cardMode = cardModeOf(game.game_mode, game.mode_config);
  const flight = resolveFlight({ game, allPlayers, me });
  const playerIds = flight.map((p) => p.user_id);

  // #1577: in the team-collapsed modes the whole team taps into ONE scores row
  // owned by the captain, so a non-captain has no rows of their own to count —
  // the deliver-CTA never appeared for them. Resolve the row owner from the
  // full team (not the flight): row ownership is a property of the team, the
  // same rule the Home card reads (#1538). Null when I have no team, when the
  // team is unreadable, or when everyone withdrew — all «count my own rows».
  const myTeamScoreOwnerId =
    me.team_number == null
      ? null
      : teamScoreOwnerId(
          allPlayers.filter((p) => p.team_number === me.team_number),
        );
  // #2067: a captain who deleted their account mid-round is withdrawn (0174) —
  // out of the flight, but still holding the holes entered before that. #3174: on
  // a round card so is a teammate after the captain's withdrawal was undone. Mine
  // feed the completion set; the flight's feed the current hole's cards.
  const myFormerTeamRowOwnerIds =
    me.team_number == null
      ? []
      : formerTeamRowOwnerIds(
          allPlayers.filter((p) => p.team_number === me.team_number),
          cardMode,
        );
  const flightTeamNumbers = new Set(flight.map((p) => p.team_number));
  const flightFormerRowOwnerIds = sharesBallOnSomeHole(cardMode)
    ? [...flightTeamNumbers].flatMap((team) =>
        team == null
          ? []
          : formerTeamRowOwnerIds(
              allPlayers.filter((p) => p.team_number === team),
              cardMode,
            ),
      )
    : [];

  const isWolf = game.game_mode === 'wolf';
  const isSkins = game.game_mode === 'skins';
  const isBBB = game.game_mode === 'bingo_bango_bongo';
  const isPatsome = game.game_mode === 'patsome';
  const isRoundRobin = game.game_mode === 'round_robin';
  const needsAllScores = game.game_mode === 'mini_cup' || game.game_mode === 'mixed_round';

  const data = await fetchHolePageData({
    supabase,
    gameId: id,
    holeNumber,
    userId,
    game,
    me,
    playerIds,
    myTeamScoreOwnerId,
    myFormerTeamRowOwnerIds,
    flightFormerRowOwnerIds,
    siblingMatch,
    modes: { isWolf, isSkins, isBBB, isPatsome, needsAllScores },
    // #2283: whether the hole's side-contest claims are read at all.
    canReportSideClaims: canReportSideClaims({ game, allPlayers, userId }),
  });

  // Error ≠ absence (#1441): fetchHolePageData throws on query failure (error
  // boundary), 404 only when the hole row is genuinely missing.
  const hole = data.hole;
  if (!hole) notFound();
  if (data.scoresRes.error) throw data.scoresRes.error;

  const { greenCenter, freshPinCount } = resolveGreenPinState({
    greenPinsRes: data.greenPinsRes,
    gameId: id,
    holeNumber,
  });

  // #2067, #3174: a former owner's row for this hole is laid on the team's owner,
  // so the card shows the stroke entered before the ownership moved and a
  // correction writes to the owner's row. The owner's own row wins.
  const scoresByUser = indexScoresByUser(
    foldTeamScoreRows({
      roster: allPlayers,
      rows: (data.scoresRes.data ?? []).map((r) => ({ ...r, hole_number: holeNumber })),
      mode: cardMode,
    }),
  );
  const myScoredHoles = resolveMyScoredHoles({
    rows: data.myScoredHolesRes.data,
    cardMode,
    userId,
    myTeamScoreOwnerId,
    myFormerTeamRowOwnerIds,
  });

  const siblingScores = await resolveSiblingScoreData({
    siblingMatch,
    siblingTeamRes: data.siblingTeamRes,
    userId,
  });
  const holeStripSibling = buildHoleStripSibling({
    siblingMatch,
    teamOwnerId: siblingScores.teamOwnerId,
    formerTeamRowOwnerIds: siblingScores.formerTeamRowOwnerIds,
    scoredHoles: siblingScores.scoredHoles,
  });

  // Reveal-modus: under an active reveal-game, hide the per-card +N SLAG
  // badge so handicap-slag count stays secret. shouldHideNetto returns true
  // only for the 'reveal-active' state — live games and finished reveal games
  // render the badge normally.
  const hideNetto = shouldHideNetto(
    revealState(game.score_visibility, game.status),
  );

  // #2313/#2314: `wolf.stake` tells the flight a hole was tied, so a running
  // reveal game never sends it to the client (see `wolfStake` below).
  const wolf = computeWolfContext({
    isWolf,
    gameId: id,
    holeNumber,
    game,
    allPlayers,
    unknownPlayer,
    wolfChoicesData: data.wolfChoicesData,
    wolfAllHolesRes: data.wolfAllHolesRes,
    wolfAllScoresRes: data.wolfAllScoresRes,
  });

  const skinsStake = computeSkinsStake({
    isSkins,
    gameId: id,
    game,
    allPlayers,
    holeNumber,
    skinsAllHolesRes: data.skinsAllHolesRes,
    skinsAllScoresRes: data.skinsAllScoresRes,
  });

  const playersForClient = buildPlayersForClient({
    game,
    holeNumber,
    flight,
    allPlayers,
    strokeIndex: hole.stroke_index,
    scoresByUser,
    unknownPlayer,
    teamName: (number, names) => tEntry('teamWithNames', { number, names }),
    // #2941: the holes in scope, for a new match's par strokes.
    scopeHoles: holesForRange(toScoringHoles(data.parHoles), holeRangeForGame(game)),
  });

  // #2283: the side contests on this hole. A failed read is a `failed` marker
  // on the claims, never a throw: the row is secondary to the score cards.
  const sideContest = resolveSideContest({
    game,
    allPlayers,
    userId,
    holeNumber,
    awardsRes: data.cupAwardsRes,
    claimsRes: data.holeClaimsRes,
    unknownPlayer,
  });

  const roundRobinPlayersForClient = buildRoundRobinPlayers({
    isRoundRobin,
    allPlayers,
    unknownPlayer,
  });

  // No AppShell here, so the page renders its own <main> landmark.
  return (
    <main
      key={holeNumber}
      className="min-h-screen bg-bg flex flex-col animate-hole-enter"
      style={{ paddingTop: 54 }}
    >
      <HoleTopBanners
        game={game}
        me={me}
        flight={flight}
        gameId={id}
        holeNumber={holeNumber}
        patsomeTeeStarterUserId={
          data.patsomeTeeStarterRes.data?.tee_starter_user_id ?? null
        }
        playerFallback={playerFallback}
      />
      <HoleClient
        gameId={id}
        gameName={localizeGameName(game.name, data.courseName, locale)}
        gameStatus={game.status}
        gameMode={game.game_mode}
        cardMode={cardMode}
        holeRange={holeRangeForGame(game)}
        lockedHoles={[
          ...holesLockedByTeam(cardMode, segmentHoles, allPlayers.filter((p) => me.team_number != null && p.team_number === me.team_number)),
        ]}
        entered={[...enteredHoles([...(data.myScoredHolesRes.data ?? []), ...siblingScores.rows])]}
        startType={game.start_type}
        withdrawn={me.withdrawn_at != null}
        selfWithdrawn={me.withdrawn_by_user_id === userId}
        currentHole={holeNumber}
        par={parFor(
          {
            number: hole.hole_number,
            par: hole.par_mens,
            parByGender: {
              mens: hole.par_mens,
              ladies: hole.par_ladies,
              juniors: hole.par_juniors,
            },
            strokeIndex: hole.stroke_index,
          },
          me.tee_gender,
        )}
        parByGender={{
          mens: hole.par_mens,
          ladies: hole.par_ladies,
          juniors: hole.par_juniors,
        }}
        playerGender={me.tee_gender}
        strokeIndex={hole.stroke_index}
        myUserId={userId}
        myTeamNumber={me.team_number}
        myTeamScoreOwnerId={myTeamScoreOwnerId}
        myFormerTeamRowOwnerIds={myFormerTeamRowOwnerIds}
        myScoredHoles={myScoredHoles}
        courseId={game.course_id}
        greenCenter={greenCenter}
        freshPinCount={freshPinCount}
        hideNetto={hideNetto}
        wolfPlayers={wolf.players}
        wolfChoices={wolf.choices}
        wolfPointsByUser={wolf.pointsByUser}
        wolfStake={hideNetto ? undefined : wolf.stake}
        wolfTurn={wolf.turn}
        wolfRule={wolf.rule}
        skinsAtStake={skinsStake.atStake}
        skinsCarriedIn={skinsStake.carriedIn}
        bingoBangoBongoHoles={isBBB ? data.bbbHolesData : undefined}
        roundRobinPlayers={roundRobinPlayersForClient}
        segmentSibling={segmentSibling}
        holeStripSibling={holeStripSibling}
        broBridge={broBridge}
        teeShots={buildTeeShotTeams({ game, allPlayers, flight, unknownPlayer })}
        sideContest={sideContest}
        miniCup={buildMiniCupHoleProps({
          game,
          allPlayers,
          me,
          unknownPlayer,
          holes: data.parHoles,
          scores: data.allScores,
        })}
        mixedRound={buildMixedRoundHoleProps({
          game,
          allPlayers,
          unknownPlayer,
          holes: data.parHoles,
          scores: data.allScores,
        })}
        players={playersForClient}
      />
    </main>
  );
}
