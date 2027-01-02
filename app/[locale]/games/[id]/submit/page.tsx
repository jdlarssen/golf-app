import { first } from '@/lib/url/searchParams';
import { Fragment, Suspense, cache } from 'react';
import { getTranslations, getLocale } from 'next-intl/server';
import { SmartLink } from '@/components/ui/SmartLink';
import { notFound } from 'next/navigation';
import { redirect } from '@/i18n/navigation';
import { after } from 'next/server';
import { getServerClient } from '@/lib/supabase/server';
import { COURSE_HOLES_SELECT } from '@/lib/supabase/queryFragments';
import { getProxyVerifiedUserId } from '@/lib/auth/userId';
import { markReadOnVisit } from '@/lib/notifications/markRead';
import { isProfileIncomplete } from '@/lib/auth/profileGate';
import { AppShell } from '@/components/ui/AppShell';
import { TopBar } from '@/components/ui/TopBar';
import { Card } from '@/components/ui/Card';
import { Banner } from '@/components/ui/Banner';
import { Kicker } from '@/components/ui/Kicker';
import { Skeleton } from '@/components/ui/Skeleton';
import { submitScorecard } from './actions';
import { emptyHoleCanLeaveMatchOpen } from '@/lib/games/emptyHoleInMatch';
import { missingChoicesLine } from '@/components/games/MissingChoicesNote';
import { firstHoleToFix } from '@/lib/games/missingChoices';
import { SubmitForm } from './SubmitForm';
import { SubmitInfoLine } from './SubmitInfoLine';
import { playsWithoutTeam } from '@/lib/games/teamScope';
import { markerNote } from './markerNote';
import { ParAsideInline } from '../_components/ParAsideInline';
import { ScoreShape } from '@/components/scoring/ScoreShape';
import { scoreShape } from '@/lib/scoring/scoreShape';
import { scoreTone } from '@/lib/scoring/scoreTone';
import { getGameWithPlayers } from '@/lib/games/getGameWithPlayers';
import { nonPlayerGameDoor } from '@/lib/games/nonPlayerGameDoor';
import { formerTeamRowOwnerIds, teamScoreOwnerId } from '@/lib/games/teamCaptain';
import { ownedScoreRows, scoreOwnerUserIds } from '@/lib/games/scoreOwner';
import { getRatingForGender, playerTee, type TeeBoxRatings } from '@/lib/games/teeRating';
import { parForPlayer, teeFigureForRound, type HoleParByGender } from '@/lib/games/parDisplay';
import { localizeGameName } from '@/lib/games/autoGameName';
import { isHoleInRange, firstHoleForRange } from '@/lib/games/holeScope';
import { findSegmentSibling, type SegmentSibling } from '@/lib/games/segmentSibling';
import { frontNineLeft } from '@/lib/games/segmentSiblingRules';
import { segmentCards } from '@/lib/games/segmentCards';
import { getAdminClient } from '@/lib/supabase/admin';
import {
  loadFlightDeliveryCards,
  type FlightDeliveryCard,
} from '@/lib/games/loadFlightDelivery';
import { cardsWithSameGaps, deliversSplitDay, type DeliveryGame } from '@/lib/games/flightDelivery';
import { formatWholeHcpDisplay } from '@/lib/handicap/signFormat';
import {
  cardModeOf,
  isStablefordFamily,
  type GameMode,
  type ScoringGender,
} from '@/lib/scoring/modes/types';
import { holeRangeForGame, type HoleRange } from '@/lib/scoring/holeSegment';
import type { AppLocale } from '@/i18n/routing';
import { readMinTeeShots, teeShotDeliveryAdvice } from '@/lib/games/teeShots';
import { readTeamTeeShotStatuses } from '@/lib/games/teeShotRead';
import { deliveryCoversWholeTeam, queueGateCards } from '@/lib/games/teamDelivery';
import {
  sortByTeeShotName,
  teeShotBoxText,
  teeShotCountText,
  teeShotNames,
  type TeeShotT,
} from '@/components/games/teeShotCopy';
import { TeeShotShortBox, type TeeShotShortBoxPlayer } from '@/components/games/TeeShotShortBox';
import {
  loadMarkerChoice,
  type MarkerChoice,
  type MarkerOption,
} from '@/lib/league/setFlightMarkerCore';
import { playerNameWithNicknameAfter } from '@/lib/names/playerName';

type Params = Promise<{ id: string }>;
type SearchParams = Promise<{
  error?: string | string[];
}>;


type CourseTeeRow = {
  courses: { name: string } | null;
  tee_boxes: (TeeBoxRatings & { name: string }) | null;
};

type HoleRow = {
  hole_number: number;
  par_mens: number;
  par_ladies: number;
  par_juniors: number;
  stroke_index: number;
};

type ScoreRow = {
  hole_number: number;
  user_id: string;
  strokes: number | null;
  putts: number | null;
  entered_by: string | null;
};

const getSubmitContext = cache(async () => {
  const supabase = await getServerClient();
  const userId = await getProxyVerifiedUserId();
  return { supabase, userId };
});

export default async function SubmitPage({
  params,
  searchParams,
}: {
  params: Params;
  searchParams: SearchParams;
}) {
  const { id } = await params;
  const sp = await searchParams;
  const t = await getTranslations('game.submit');
  const locale = await getLocale();
  const errorKey = first(sp.error);
  const errorMessage = errorKey ? t(`errors.${errorKey}` as Parameters<typeof t>[0]) : undefined;

  const { supabase, userId } = await getSubmitContext();
  if (!userId) redirect({ href: '/login', locale });

  // #2201: the surface for `deliver_reminder`. #2759: the row waits until the card
  // is delivered, so the visit only checks that. Registered before the gates
  // below: a reminder for a card already delivered is read even though the page
  // sends you home.
  after(() => markReadOnVisit({ userId, surface: 'gameSubmit', entityId: id }));

  // games + game_players from the tag-cached helper, course/tee_box joins
  // direct (kept out of the cache since invalidating on course edits would
  // require fan-out across every game using that course). Run them in
  // parallel — the joins are independent of the game row.
  const [result, courseTeeRes] = await Promise.all([
    getGameWithPlayers(id),
    supabase
      .from('games')
      .select(
        'courses(name), tee_boxes(name, slope_mens, course_rating_mens, par_total_mens, slope_ladies, course_rating_ladies, par_total_ladies, slope_juniors, course_rating_juniors, par_total_juniors)',
      )
      .eq('id', id)
      .maybeSingle<CourseTeeRow>(),
  ]);

  if (!result) notFound();
  const { game, players } = result;

  // #1441: a derived game (singles avledet fra best-ball-hosten) never has
  // its own scores — there is nothing to review/submit here. Bounce home,
  // which shows the read-only «Slagene føres i …»-notice instead.
  if (game.source_game_id) {
    redirect({ href: `/games/${id}`, locale });
  }

  // Only active games can be submitted to. Anything else: bounce home.
  if (game.status !== 'active') {
    redirect({ href: `/games/${id}`, locale });
  }

  const me = players.find((p) => p.user_id === userId);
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
  // Plus course handicap is stored negative → «+2» (#2240).
  const courseHandicapText =
    me.course_handicap != null ? formatWholeHcpDisplay(me.course_handicap, locale) : '—';

  // #1176: hard profil-gate — en profil-løs spiller kan se spillet, men å
  // levere scorekortet krever navn + handicap.
  if (await isProfileIncomplete(supabase, userId)) {
    redirect({
      href: `/complete-profile?next=${encodeURIComponent(`/games/${id}/submit`)}`,
      locale,
    });
  }

  // Withdrawn (#387): a trukket spiller can't deliver. Bounce to game-home,
  // which renders the «Du har trukket deg»-banner + Angre. Defense-in-depth —
  // the submitScorecard action refuses a direct POST too.
  if (me.withdrawn_at) {
    redirect({ href: `/games/${id}`, locale });
  }

  // #2200: the flightmates' cards I kept score for, delivered with my own.
  const flightCards = await flightCardsFor(id, userId, game);

  // Already submitted and nobody else's card to deliver: nothing more to do.
  if (me.submitted_at && flightCards.length === 0) {
    redirect({ href: `/games/${id}`, locale });
  }

  // #2661: a simulator league asks who in the league approves my card. A
  // failed read throws to the error boundary rather than delivering without.
  // #2814: there the flightmates' cards I kept are handed over, not
  // delivered, and a card a flightmate kept for me has them as marker.
  const markerChoice = await loadMarkerChoice(id, userId);
  const markerOptions = markerChoice?.options;
  const markerNote = await markerNoteFor(markerChoice, flightCards);

  // #2580 «Hvem sitt utslag»: the box over the button when someone on a team
  // this delivery covers (mine, or a flightmate's) lacks tee shots.
  const teeShotBox = await teeShotBoxFor({
    supabase,
    gameId: id,
    game,
    players,
    deliveringIds: deliveringCardIds(userId, me.submitted_at, flightCards),
    locale: locale as AppLocale,
    unknownPlayer: t('unknownPlayer'),
  });

  // Error ≠ absence (#1441): throw on query failure (error boundary), 404
  // only when the row is genuinely gone.
  if (courseTeeRes.error) throw courseTeeRes.error;
  if (!courseTeeRes.data) notFound();
  const courseTee = courseTeeRes.data;
  // #3105: the tee this player plays from: their own, else the game's.
  const myTee = playerTee(me.tee_box, courseTee.tee_boxes);
  const playerRating = myTee ? getRatingForGender(myTee, me.tee_gender) : null;
  const teePar = teeFigureForRound(playerRating?.par, holeRangeForGame(game));

  const submitAction = submitScorecard.bind(null, id);

  // #1577: the shared team row lives under the captain's id, so a non-captain
  // reviewing their card has to read the OWNER's rows — otherwise a complete
  // team card reads as 18 missing holes. No team → no owner, own rows.
  const myTeam =
    me.team_number == null
      ? []
      : players.filter((p) => p.team_number === me.team_number);

  // K11-3: the cards «Lever» waits on when my own card is already in, and the
  // holes my team shares, `player:hole` on a teammate's row (#3174). On a split
  // cup day a guest's delivery locks holes 1–9 too, so that game is in the gate.
  // ReviewBody asks with the sibling it loads itself.
  const teamIds = myTeam.map((p) => p.user_id);
  const frontSibling = me.submitted_at ? await front9SiblingOf(id, userId, game) : null;
  const deliveredUserIds = deliveredCardIds(userId, game, teamIds, frontSibling, flightCards);

  const matchCard = emptyHoleCanLeaveMatchOpen({
    tournamentId: game.tournament_id,
    isRoundCard: game.is_round_card,
    gameMode: game.game_mode,
  });

  // Individual stableford: «Lever ditt scorekort» in the top bar.
  const kicker =
    isStablefordFamily(game.game_mode) && playsWithoutTeam(game) ? t('kickerSolo') : t('kicker');

  return (
    <AppShell showVersion={false}>
      <TopBar backHref={`/games/${id}`} kicker={kicker} kickerIsPageTitle />

      {errorMessage && (
        <div className="mb-4">
          <Banner tone="error">{errorMessage}</Banner>
        </div>
      )}

      <div className="space-y-4">
        <Card>
          <p className="font-serif text-[19px] font-medium tracking-[-0.01em] text-text">
            {localizeGameName(game.name, courseTee.courses?.name ?? null, locale)}
          </p>
          <p className="text-xs text-muted mt-1.5" data-testid="submit-course-tee">
            {courseTee.courses?.name ?? t('unknownCourse')}
            {myTee
              ? ` · ${t('teePrefix')}${myTee.name}${teePar !== null ? `${t('parPrefix')}${teePar}` : ''}`
              : ''}
          </p>
          <SubmitInfoLine
            game={game}
            teamNumber={me.team_number}
            flightNumber={me.flight_number}
            handicap={courseHandicapText}
          />
        </Card>

        {me.submitted_at ? (
          // #2200: my own card is in; only the flightmates' cards are left.
          <FlightOnlyBody
            gameId={id}
            frontNineGameId={frontSibling?.gameId}
            cards={flightCards}
            submitAction={submitAction}
            deliveredUserIds={deliveredUserIds}
            teeShotBox={teeShotBox}
            holeRange={holeRangeForGame(game)}
            markerOptions={markerOptions}
            markerNote={markerNote}
            matchCard={matchCard}
          />
        ) : (
        <Suspense fallback={<ReviewBodySkeleton />}>
          <ReviewBody
            gameId={id}
            courseId={game.course_id}
            currentUserId={userId}
            gameMode={game.game_mode}
            modeConfig={game.mode_config}
            teamScoreOwner={teamScoreOwnerId(myTeam)}
            // #2067, #3174: a teammate may still hold holes from when they owned
            // the team's row.
            formerTeamRowOwnerIds={formerTeamRowOwnerIds(
              myTeam,
              cardModeOf(game.game_mode, game.mode_config),
            )}
            meTeeGender={me.tee_gender}
            holeRange={holeRangeForGame(game)}
            tournamentId={game.tournament_id}
            matchCard={matchCard}
            submitAction={submitAction}
            flightCards={flightCards}
            teamIds={teamIds}
            teeShotBox={teeShotBox}
            markerOptions={markerOptions}
            markerNote={markerNote}
          />
        </Suspense>
        )}
      </div>
    </AppShell>
  );
}

async function ReviewBody({
  gameId,
  courseId,
  currentUserId,
  gameMode,
  modeConfig,
  teamScoreOwner,
  formerTeamRowOwnerIds,
  meTeeGender,
  holeRange,
  tournamentId,
  matchCard,
  submitAction,
  flightCards,
  teamIds,
  teeShotBox,
  markerOptions,
  markerNote,
}: {
  gameId: string;
  courseId: string;
  currentUserId: string;
  gameMode: GameMode;
  /** A round card (#3174) says here which holes the team shares. */
  modeConfig: unknown;
  /** #1577: who owns the shared team rows, or null when I own my own. */
  teamScoreOwner: string | null;
  /** #2067: withdrawn teammates whose rows are folded onto `teamScoreOwner`. */
  formerTeamRowOwnerIds: readonly string[];
  meTeeGender: ScoringGender;
  holeRange: HoleRange;
  /** #1466: non-null on cup matches — drives the "whole round" delivery notice
   *  when this is a back9 host with an undelivered front9 sibling. */
  tournamentId: string | null;
  /** #3174: an empty hole can leave a match without a winner. */
  matchCard: boolean;
  submitAction: (formData: FormData) => void | Promise<void>;
  /** #2200: the flightmates' cards this delivery also covers. */
  flightCards: readonly FlightDeliveryCard[];
  /** K11-3: everybody on my team in this game (empty without one), for the queue gate. */
  teamIds: readonly string[];
  /** #2580: someone on a team in this delivery lacks tee shots. */
  teeShotBox: TeeShotBoxData | null;
  /** #2661: the marker picker in a simulator league, else undefined. */
  markerOptions: readonly MarkerOption[] | undefined;
  /** #2814: the marker line over the button in a simulator league (`markerNoteFor`). */
  markerNote: string | undefined;
}) {
  const t = await getTranslations('game.submit');
  const { supabase } = await getSubmitContext();
  const cardMode = cardModeOf(gameMode, modeConfig);

  // #1466: on a back9 split-cup host, this one delivery marks the whole round —
  // both halves. Surface that when the front9 sibling is still undelivered, and
  // not finished: nothing is written in a finished game (#3174).
  // findSegmentSibling only resolves for a back9 host with a tournament; every
  // other submit page pays nothing (the gate below short-circuits the lookup).
  const front9Sibling = await front9SiblingOf(gameId, currentUserId, {
    hole_from: holeRange.from,
    hole_to: holeRange.to,
    tournament_id: tournamentId,
    source_game_id: null,
  });
  const showWholeRoundNotice =
    front9Sibling != null && front9Sibling.mySubmittedAt == null && front9Sibling.status !== 'finished';
  // K11-3: the cards «Lever» waits on; the sibling decides it too (#1466).
  const deliveredUserIds = deliveredCardIds(
    currentUserId,
    { game_mode: gameMode, mode_config: modeConfig, hole_from: holeRange.from, hole_to: holeRange.to },
    teamIds,
    front9Sibling,
    flightCards,
  );

  const [holesRes, scoresRes] = await Promise.all([
    supabase
      .from('course_holes')
      .select(COURSE_HOLES_SELECT)
      .eq('course_id', courseId)
      .order('hole_number', { ascending: true })
      .returns<HoleRow[]>(),
    supabase
      .from('scores')
      .select('hole_number, user_id, strokes, putts, entered_by')
      .eq('game_id', gameId)
      .in(
        'user_id',
        scoreOwnerUserIds(cardMode, currentUserId, teamScoreOwner, formerTeamRowOwnerIds),
      )
      .returns<ScoreRow[]>(),
  ]);

  if (holesRes.error) throw holesRes.error;
  if (scoresRes.error) throw scoresRes.error;

  // #1441: front9/back9-spill reviewer kun sitt segments hull — uten filteret
  // ville missingHoles-regnestykket alltid inkludere de 9 hullene som aldri
  // skal spilles på dette spillet.
  const holesInScope = (holesRes.data ?? []).filter((h) =>
    isHoleInRange(h.hole_number, holeRange),
  );

  // #1577: keep the row that owns each hole. Identical to the old
  // `eq('user_id', me)` filter whenever I own my own rows; in a team-collapsed
  // mode it swaps in the captain's shared row — per hole, so patsome's 4BBB
  // half (1–6) still reviews MY ball and its foursomes half (7–18) the team's.
  const ownedScores = ownedScoreRows(
    (scoresRes.data ?? []).map((s) => ({
      ...s,
      holeNumber: s.hole_number,
      userId: s.user_id,
    })),
    cardMode,
    currentUserId,
    teamScoreOwner,
    formerTeamRowOwnerIds,
  );

  const scoreByHole = new Map<number, ScoreRow>();
  for (const s of ownedScores) scoreByHole.set(s.hole_number, s);

  // Fetch the names of every distinct `entered_by` user that appears on the
  // scorecard. The list is small (typically just the player themselves and
  // maybe one flight-mate) so a single IN query is cheap.
  const enteredByIds = Array.from(
    new Set(
      ownedScores
        .map((s) => s.entered_by)
        .filter((v): v is string => Boolean(v)),
    ),
  );
  const namesById = new Map<string, string>();
  if (enteredByIds.length > 0) {
    const { data: nameRows } = await supabase
      .from('users')
      .select('id, name, nickname')
      .in('id', enteredByIds)
      .returns<{ id: string; name: string | null; nickname: string | null }[]>();
    // Active-game invariant: the start gate guarantees no pending players in
    // the roster, so name is non-null in practice. Coalesce defensively.
    for (const u of nameRows ?? []) {
      const name = u.name ?? t('unknownPlayer');
      namesById.set(u.id, playerNameWithNicknameAfter(name, u.nickname));
    }
  }

  const rows = holesInScope.map((h) => {
    const s = scoreByHole.get(h.hole_number);
    const strokes = s?.strokes ?? null;
    const enteredByName = s?.entered_by ? namesById.get(s.entered_by) : null;
    const parByGender: HoleParByGender = {
      mens: h.par_mens,
      ladies: h.par_ladies,
      juniors: h.par_juniors,
    };
    return {
      ...h,
      par: parForPlayer(parByGender, meTeeGender),
      parByGender,
      strokes,
      putts: s?.putts ?? null,
      enteredByName,
    };
  });

  const playedHoles = rows.filter((r) => r.strokes != null);
  // #3174: this delivery locks holes 1–9 of a split cup day too, so its empty
  // holes count in the question.
  const frontNine = showWholeRoundNotice
    ? (await segmentCards(getAdminClient(), [{ id: front9Sibling.gameId, game_mode: front9Sibling.gameMode }])).get(currentUserId)
    : undefined;
  const missingHoles =
    rows.length - playedHoles.length + frontNineLeft(holeRange, front9Sibling, frontNine?.filled.keys() ?? null).length;
  const matchNote = matchCard ? t('emptyHoleInMatch') : undefined;
  // Wolf and Bingo Bango Bongo: holes without the choice the points come from.
  const choices = await missingChoicesLine(gameId, gameMode);
  const missingChoices = choices && {
    text: choices.text,
    gameId,
    firstHole: firstHoleToFix(
      choices.missing,
      currentUserId,
      rows.filter((r) => r.strokes == null).map((r) => r.hole_number),
    ),
  };
  const totalBrutto = playedHoles.reduce(
    (sum, r) => sum + (r.strokes ?? 0),
    0,
  );

  const { deliversFlight, fullWidthForm } = submitLayout(flightCards.length, markerOptions, markerNote);
  const editLink = (
    <SmartLink
      href={`/games/${gameId}/holes/${firstHoleForRange(holeRange)}`}
      className="inline-flex items-center justify-center min-h-[44px] rounded-full border border-border px-[18px] py-2.5 text-sm font-medium text-text hover:bg-primary-soft transition-colors"
    >
      {t('editButton')}
    </SmartLink>
  );
  const form = (
    <SubmitForm
      submitAction={submitAction}
      missingHoles={missingHoles}
      matchNote={matchNote}
      missingChoices={missingChoices}
      // #1370/#1466: the sync block covers every game this delivery
      // freezes — this round, and the front9 sibling when it exists.
      blockingGameIds={[
        gameId,
        ...(front9Sibling ? [front9Sibling.gameId] : []),
      ]}
      alsoFor={flightCards.map((c) => c.userId)}
      deliveredUserIds={deliveredUserIds}
      label={
        deliversFlight ? t('flight.submitButton', { count: flightCards.length + 1 }) : undefined
      }
      teeShotBlocked={teeShotBox != null}
      markerOptions={markerOptions}
      markerNote={markerNote}
      leading={fullWidthForm ? editLink : undefined}
    />
  );

  return (
    <>
      <Card className="p-0 overflow-hidden">
        <div className="px-4 py-3 border-b border-border">
          <Kicker tone="muted">{t('myCard')}</Kicker>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="text-left bg-bg/40">
                <th className="px-4 py-2.5 text-xs font-semibold text-muted">
                  {t('colHole')}
                </th>
                <th className="px-4 py-2.5 text-right text-xs font-semibold text-muted">
                  {t('colPar')}
                </th>
                <th className="px-4 py-2.5 text-right text-xs font-semibold text-muted">
                  {t('colSi')}
                </th>
                <th className="px-4 py-2.5 text-right text-xs font-semibold text-muted">
                  {t('colStrokes')}
                </th>
                <th className="px-4 py-2.5 text-xs font-semibold text-muted">
                  {t('colEnteredBy')}
                </th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr
                  key={r.hole_number}
                  className="border-t border-border"
                >
                  <td className="score-num px-4 py-2.5 text-text">
                    {r.hole_number}
                  </td>
                  <td className="score-num px-4 py-2.5 text-right text-muted">
                    {r.par}
                    <ParAsideInline
                      parByGender={r.parByGender}
                      playerGender={meTeeGender}
                    />
                  </td>
                  <td className="score-num px-4 py-2.5 text-right text-muted">
                    {r.stroke_index}
                  </td>
                  <td className="score-num px-4 py-2.5 text-right text-text">
                    <ScoreShape
                      shape={scoreShape(r.strokes, r.par)}
                      tone={scoreTone(r.strokes, r.par)}
                      size="sm"
                    >
                      {r.strokes ?? '—'}
                    </ScoreShape>
                  </td>
                  <td className="px-4 py-2.5 text-muted truncate max-w-[10rem]">
                    {r.enteredByName ?? '—'}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>

      <Card>
        <p className="text-sm text-muted">
          {t('summaryBrutto')}{' '}
          <span className="score-num text-text">{totalBrutto}</span>
          {' · '}
          {t('summaryHoles')}{' '}
          <span className="score-num text-text">{playedHoles.length}</span>
          <span className="inline-num">/{rows.length}</span>
        </p>
      </Card>

      {missingHoles > 0 && (
        <Banner tone="info">
          {t('missingHolesBanner', { count: missingHoles })} {matchNote}
        </Banner>
      )}

      {/* #1466: one delivery covers the whole split-cup round — tell the player
          both halves are delivered here so they don't go looking for a second
          submit on the front9 host. */}
      {showWholeRoundNotice && (
        <Banner tone="info" testId="whole-round-notice">{t('wholeRoundNotice')}</Banner>
      )}

      {deliversFlight && <FlightDeliveryNotice cards={flightCards} />}

      {teeShotBox && <TeeShotBoxOnPage box={teeShotBox} gameId={gameId} holeRange={holeRange} />}

      {/* #1793: gap-6 (24px) gir feiltrykk-margin mellom Rediger og Lever —
          de to knappene har motsatt konsekvens. #2661: med markørvelgeren
          (og #2814: markørlinja) legger skjemaet selv de to knappene side om
          side under velgeren. */}
      {fullWidthForm ? (
        form
      ) : (
        <div className="grid grid-cols-2 gap-6">
          {editLink}
          {form}
        </div>
      )}
    </>
  );
}

/** #1466: the game with holes 1–9 of my split cup day, when this is holes 10–18. No read for any other game. */
async function front9SiblingOf(
  gameId: string,
  userId: string,
  game: Parameters<typeof deliversSplitDay>[0],
): Promise<SegmentSibling | null> {
  if (!deliversSplitDay(game)) return null;
  return findSegmentSibling(userId, {
    gameId,
    holeRange: holeRangeForGame(game),
    sourceGameId: null,
    tournamentId: game.tournament_id,
  });
}

/**
 * #2200: whose cards I kept, and may deliver with my own. A failed read offers
 * none rather than blocking my own delivery; the core reads the list again.
 */
async function flightCardsFor(
  gameId: string,
  userId: string,
  game: Omit<DeliveryGame, 'is_round_card'> & { is_round_card?: boolean },
): Promise<FlightDeliveryCard[]> {
  try {
    return await loadFlightDeliveryCards(gameId, userId, {
      game_mode: game.game_mode,
      mode_config: game.mode_config,
      hole_from: game.hole_from,
      hole_to: game.hole_to,
      tournament_id: game.tournament_id,
      source_game_id: game.source_game_id,
      is_round_card: game.is_round_card === true,
    });
  } catch (err) {
    console.error('[submit page] flight cards read failed', err);
    return [];
  }
}

/** «Ola og Kari» — 'no' → 'nb' so Intl gives the Norwegian conjunction. */
async function nameJoiner() {
  const locale = await getLocale();
  const tSubmit = await getTranslations('game.submit');
  const list = new Intl.ListFormat(locale === 'no' ? 'nb' : locale, { type: 'conjunction' });
  return (cards: readonly FlightDeliveryCard[]) =>
    list.format(cards.map((c) => c.name ?? tSubmit('unknownPlayer')));
}

/**
 * #2200: my own card is delivered, and I kept score for flightmates whose
 * cards are still open. Only their cards are left to deliver here.
 */
async function FlightOnlyBody({
  gameId,
  frontNineGameId,
  cards,
  submitAction,
  deliveredUserIds,
  teeShotBox,
  holeRange,
  markerOptions,
  markerNote,
  matchCard,
}: {
  gameId: string;
  /** #3174: the game with holes 1–9 of a split cup day, which this delivery locks too. */
  frontNineGameId: string | undefined;
  cards: readonly FlightDeliveryCard[];
  submitAction: (formData: FormData) => void | Promise<void>;
  /** K11-3: the cards this delivery locks; undefined in a team format. */
  deliveredUserIds: readonly string[] | undefined;
  /** #2580: someone on a team in this delivery lacks tee shots. */
  teeShotBox: TeeShotBoxData | null;
  holeRange: HoleRange;
  /** #2661: the marker picker in a simulator league, else undefined. */
  markerOptions: readonly MarkerOption[] | undefined;
  /** #2814: in a simulator league the cards are handed over, not delivered. */
  markerNote: string | undefined;
  /** #3174: a hole without a score can leave a match without a winner. */
  matchCard: boolean;
}) {
  const t = await getTranslations('game.submit.flight');
  const tSubmit = await getTranslations('game.submit');
  const joinNames = await nameJoiner();
  const matchNote = matchCard ? tSubmit('emptyHoleInMatch') : undefined;
  // Only a guest can have holes left. Those cards get a
  // button of their own, so the full ones can go in alone.
  const groups = [
    cards.filter((card) => card.missingHoles === 0),
    cards.filter((card) => card.missingHoles > 0),
  ].filter((group) => group.length > 0);
  return (
    <>
      <Card>
        <p className="text-sm text-text">{t('ownDelivered')}</p>
      </Card>
      {groups.map((group, index) => {
        const names = joinNames(group);
        const missingHoles = group.reduce((sum, card) => sum + card.missingHoles, 0);
        const missingLines =
          missingHoles > 0
            ? [
                ...cardsWithSameGaps(group, (card) => joinNames([card])).map((same) =>
                  t(same.length > 1 ? 'missingForEach' : 'missingFor', { name: joinNames(same), count: same[0]!.missingHoles }),
                ),
                t('missingForAfter', { count: missingHoles }),
              ]
            : [];
        return (
          <Fragment key={group[0]!.userId}>
            {markerNote === undefined && <FlightDeliveryNotice cards={group} />}
            {missingLines.length > 0 && (
              <Banner tone="info" testId="flight-missing-holes">
                {missingLines.map((line) => (
                  <p key={line}>{line}</p>
                ))}
                {matchNote && <p>{matchNote}</p>}
              </Banner>
            )}
            {index === 0 && teeShotBox && (
              <TeeShotBoxOnPage box={teeShotBox} gameId={gameId} holeRange={holeRange} />
            )}
            <SubmitForm
              submitAction={submitAction}
              missingHoles={missingHoles}
              confirmText={
                missingLines.length > 0
                  ? [t('confirmOthers', { names }), missingLines.join('\n'), matchNote].filter(Boolean).join('\n\n')
                  : undefined
              }
              blockingGameIds={frontNineGameId ? [gameId, frontNineGameId] : [gameId]}
              alsoFor={group.map((c) => c.userId)}
              emptyHolesOk={group.filter((c) => c.missingHoles > 0).map((c) => c.userId)}
              deliveredUserIds={deliveredUserIds}
              label={
                markerNote === undefined
                  ? t('submitOthersButton', { names })
                  : group.length === 1
                    ? t('handOverButton', { names })
                    : t('handOverButtonMany', { names })
              }
              teeShotBlocked={teeShotBox != null}
              markerOptions={markerOptions}
              markerNote={markerNote}
            />
          </Fragment>
        );
      })}
    </>
  );
}

/**
 * #2814: the marker line over the button in a simulator league
 * (`markerNote`), or undefined outside one.
 */
async function markerNoteFor(
  choice: MarkerChoice | null,
  flightCards: readonly FlightDeliveryCard[],
): Promise<string | undefined> {
  if (!choice) return undefined;
  const t = await getTranslations('game.submit.marker');
  const joinNames = await nameJoiner();
  return markerNote((key, values) => t(key, values), {
    fixed: choice.fixed,
    unknownPlayer: t('unknownPlayer'),
    handOver: flightCards.length > 0 ? { names: joinNames(flightCards), count: flightCards.length } : null,
  });
}

/**
 * «Lever også kortet til Ola og Kari. Du har ført alle hullene.» A guest can
 * never deliver, and two may have shared the card, so a guest gets their own
 * sentence instead of «du har ført alle hullene».
 */
async function FlightDeliveryNotice({ cards }: { cards: readonly FlightDeliveryCard[] }) {
  const t = await getTranslations('game.submit.flight');
  const joinNames = await nameJoiner();
  const players = cards.filter((c) => !c.isGuest);
  const guests = cards.filter((c) => c.isGuest);
  return (
    <Banner tone="info" testId="flight-delivery">
      {t('intro', { count: cards.length, names: joinNames(cards) })}{' '}
      {players.length > 0 &&
        (guests.length === 0
          ? t('enteredAll')
          : t('enteredAllFor', { names: joinNames(players) }))}{' '}
      {guests.length > 0 && t('guests', { count: guests.length, names: joinNames(guests) })}
    </Banner>
  );
}

function ReviewBodySkeleton() {
  return (
    <>
      <Card className="p-0 overflow-hidden">
        <div className="px-4 py-3 border-b border-border">
          <Skeleton className="h-2.5 w-20" />
        </div>
        {[0, 1, 2, 3, 4].map((i) => (
          <div
            key={i}
            className="px-4 py-2.5 border-t border-border flex gap-2"
            style={{ borderTop: i === 0 ? 'none' : undefined }}
          >
            <Skeleton className="h-3.5 w-6" delay={i * 60} />
            <Skeleton className="h-3.5 w-6 ml-auto" delay={i * 60 + 20} />
            <Skeleton className="h-3.5 w-6" delay={i * 60 + 40} />
            <Skeleton className="h-3.5 w-8" delay={i * 60 + 60} />
            <Skeleton className="h-3.5 w-20" delay={i * 60 + 80} />
          </div>
        ))}
      </Card>
      <Card>
        <Skeleton className="h-3 w-3/5" />
      </Card>
      <div className="grid grid-cols-2 gap-6">
        <Skeleton className="h-11 rounded-full" />
        <Skeleton className="h-11 rounded-full" delay={60} />
      </div>
    </>
  );
}

/** #2580: what the tee-shot box shows; built once on the page. */
type TeeShotBoxData = {
  title: string;
  body: string;
  players: TeeShotShortBoxPlayer[];
  editLabel: string;
};

/**
 * How the review body lays out the delivery. `deliversFlight`: the
 * flightmates' cards go with mine (#2200), except in a simulator league,
 * where they are handed over (`markerNote`, #2814) and I deliver my own.
 * `fullWidthForm`: the marker picker (#2661) or the marker line (#2814) needs
 * the full width, so the form lays the two buttons side by side under it.
 */
function submitLayout(
  flightCardCount: number,
  markerOptions: readonly MarkerOption[] | undefined,
  markerNote: string | undefined,
): { deliversFlight: boolean; fullWidthForm: boolean } {
  return {
    deliversFlight: flightCardCount > 0 && markerNote === undefined,
    fullWidthForm: markerOptions !== undefined || markerNote !== undefined,
  };
}

/**
 * K11-3 (#3042): the cards «Lever» waits on by owner, for the queue gate
 * (`queueGateCards`, the app asks the same). `undefined` when the delivery
 * locks a whole team's card, here or in the front9 sibling: every queued
 * stroke blocks there.
 */
function deliveredCardIds(
  userId: string,
  game: { game_mode: GameMode; mode_config: unknown; hole_from: number; hole_to: number },
  teamIds: readonly string[],
  sibling: { gameMode: GameMode; myTeamNumber: number | null } | null,
  flightCards: readonly { userId: string }[],
): string[] | undefined {
  return (
    queueGateCards({
      userId,
      gameMode: game.game_mode,
      modeConfig: game.mode_config,
      holeRange: holeRangeForGame(game),
      teamIds,
      sibling,
      mateIds: flightCards.map((c) => c.userId),
    }) ?? undefined
  );
}

/** The cards a tap on «Lever» sends in: my own (unless it is in) and the flight's. */
function deliveringCardIds(
  userId: string,
  mySubmittedAt: string | null,
  flightCards: readonly { userId: string }[],
): string[] {
  return [...(mySubmittedAt ? [] : [userId]), ...flightCards.map((c) => c.userId)];
}

/**
 * #2580: the first team in this delivery where someone lacks tee shots (mine
 * first), as the box's text. Null when the setting is off or nobody is short.
 * The count and the advice come from lib/games/teeShots.ts.
 */
async function teeShotBoxFor(args: {
  supabase: Awaited<ReturnType<typeof getServerClient>>;
  gameId: string;
  game: { game_mode: GameMode; mode_config: unknown };
  players: readonly {
    user_id: string;
    team_number: number | null;
    withdrawn_at: string | null;
    users: { name: string | null; nickname: string | null } | null;
  }[];
  deliveringIds: readonly string[];
  locale: AppLocale;
  unknownPlayer: string;
}): Promise<TeeShotBoxData | null> {
  const { supabase, gameId, game, players, deliveringIds, locale, unknownPlayer } = args;
  const minimum = readMinTeeShots(game.game_mode, game.mode_config);
  if (minimum === null || deliveringIds.length === 0) return null;
  const statuses = await readTeamTeeShotStatuses(
    supabase,
    gameId,
    minimum,
    sortByTeeShotName(players, unknownPlayer),
  );
  const teams = [
    ...new Set(
      deliveringIds
        .map((uid) => players.find((p) => p.user_id === uid)?.team_number)
        .filter((n): n is number => n != null),
    ),
  ];
  const team = teams.find((n) => statuses.get(n)?.canDeliver === false);
  if (team === undefined) return null;
  const status = statuses.get(team)!;
  const advice = teeShotDeliveryAdvice(status);
  if (!advice) return null;

  const t = (await getTranslations('teeShots')) as unknown as TeeShotT;
  const names = teeShotNames(
    players.filter((p) => p.team_number === team),
    unknownPlayer,
  );
  const nameOf = (uid: string) => names.get(uid) ?? unknownPlayer;
  const { title, body } = teeShotBoxText(
    advice,
    status,
    deliveryCoversWholeTeam(game.game_mode),
    nameOf,
    t,
    locale,
  );
  return {
    title,
    body,
    players: status.players.map((p) => ({
      userId: p.userId,
      name: nameOf(p.userId),
      countText: teeShotCountText(p, minimum, t),
      short: p.missing > 0,
    })),
    editLabel: t('boxEdit'),
  };
}

function TeeShotBoxOnPage({
  box,
  gameId,
  holeRange,
}: {
  box: TeeShotBoxData;
  gameId: string;
  holeRange: HoleRange;
}) {
  return (
    <TeeShotShortBox
      title={box.title}
      body={box.body}
      players={box.players}
      action={
        <SmartLink
          href={`/games/${gameId}/holes/${firstHoleForRange(holeRange)}`}
          // 20 px of text; tap-extend makes the target 44 px (8 up into the
          // gap above, 16 down into the box's padding) without moving the box.
          className="tap-extend self-start font-sans text-sm font-semibold text-primary underline underline-offset-2 [--tap-extend:-8px_0_-16px]"
        >
          {box.editLabel}
        </SmartLink>
      }
    />
  );
}
