'use client';

import { useEffect, useState, type CSSProperties, type JSX } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { SmartLink } from '@/components/ui/SmartLink';
import { undoWithdrawOpen } from '@/lib/games/softWithdrawRule';
import { currentDeviceUserId } from '@/lib/sync/currentUser';
import { mergeServerScore } from '@/lib/sync/mergeServerScore';
import { HoleStrip } from '@/components/hole/HoleStrip';
import { HoleHero } from '@/components/hole/HoleHero';
import { MiniCupLine } from '@/components/hole/MiniCupLine';
import { DistanceToGreen } from '@/components/hole/DistanceToGreen';
import { OnboardingBanner } from '@/components/hole/OnboardingBanner';
import { SpecificValueSheet } from '@/components/hole/SpecificValueSheet';
import { ScoreRail, type RailOption } from '@/components/hole/ScoreRail';
import {
  formatUsesScoreRail,
  railStrokes,
  strikeStrokes,
  strokeTerm,
} from '@/lib/scorecard/scoreRail';
import type { StrokeEntry } from '@/lib/scorecard/strokeEntry';
import { PokalIcon } from '@/components/icons';
import {
  isStablefordFamily,
  isScrambleFamily,
  modeCollapsesToTeamCard,
  formatCapturesPutts,
} from '@/lib/scoring/modes/types';
import {
  holeNumbersForRange,
  lastHoleForRange,
  positionInRange,
} from '@/lib/games/holeScope';
import { holeOneIsNext } from '@/lib/games/holeOneIsNext';
import { enteredHoles, groupOrder } from '@/lib/games/nextHole';
import { afterFrontNine, frontNineNotBegun } from '@/lib/games/segmentSiblingRules';
import { deliveryCoversWholeTeam } from '@/lib/games/teamDelivery';
import { WolfChoiceModal } from './WolfChoiceModal';
import { BingoBangoBongoEntry } from './BingoBangoBongoEntry';
import { HoleSideContests } from './HoleSideContests';
import {
  resolveHoleClientProps,
  type HoleClientProps,
} from './holeClientProps';
import {
  useGivenUpStrokeCount,
  useHoleCards,
  useLastDeliveredRefusal,
  useMyScoredHoles,
  usePendingSyncCount,
  useLocalEntered,
  useSiblingScoredHoles,
} from './holeLiveQueries';
import { useRefreshOnRise } from './useRefreshOnRise';
import {
  isMySeatSubmitted,
  summarizeMyCard,
  isCardLocked,
  type MySeatLookup,
} from './holeCards';
import { useLocalScoreSave } from './useLocalScoreSave';
import { useScoreRail } from './useScoreRail';
import { useMiniCupHole } from './useMiniCupHole';
import { useMixedRoundHole } from './useMixedRoundHole';
import { useWolfHole } from './useWolfHole';
import { useBingoBangoBongoHoles } from './useBingoBangoBongoHoles';
import {
  useOnboardingHint,
  usePuttsTracking,
  useSyncPulse,
} from './holeScreenState';
import { useHoleModeContextLine } from './useHoleModeContextLine';
import { PuttsTogglePill } from './PuttsTogglePill';
import { TeeShotPicker } from './TeeShotPicker';
import {
  HoleFlightList,
  HoleScoreCardList,
  HoleSyncFooter,
} from './HoleScoreList';
import { HoleBottomCta } from './HoleBottomCta';
import {
  MissingFlightScoresHint,
  SaveFailedBanner,
  WithdrawnBanner,
} from './HoleNotices';
import { FULL_ROUND, isFullRound } from '@/lib/scoring/holeSegment';

// Props-kontrakten (og defaultene) bor i `holeClientProps.ts`; re-eksportert
// her fordi callsites og tester har importert dem herfra siden #1058.
export type { HoleClientProps } from './holeClientProps';
export { ONBOARDING_KEY } from './holeScreenState';

const headerRowStyle: CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'space-between',
  padding: '14px 18px 8px',
  gap: 12,
};

const backLinkStyle: CSSProperties = {
  display: 'inline-flex',
  alignItems: 'center',
  justifyContent: 'center',
  minWidth: 44,
  minHeight: 44,
  marginLeft: -6,
  padding: 6,
  fontSize: 18,
  lineHeight: 1,
  color: 'var(--text)',
  textDecoration: 'none',
  background: 'transparent',
};

const leaderboardIconLinkStyle: CSSProperties = {
  display: 'inline-flex',
  alignItems: 'center',
  justifyContent: 'center',
  width: 44,
  height: 44,
  marginRight: -6,
  color: 'var(--text-muted)',
  textDecoration: 'none',
  background: 'transparent',
};

const titleStyle: CSSProperties = {
  flex: 1,
  textAlign: 'center',
  fontFamily: 'var(--font-sans)',
  fontSize: 12,
  fontWeight: 600,
  color: 'var(--text-muted)',
  overflow: 'hidden',
  textOverflow: 'ellipsis',
  whiteSpace: 'nowrap',
  maxWidth: '60%',
  margin: '0 auto',
};

const listStyle: CSSProperties = {
  padding: 14,
  display: 'flex',
  flexDirection: 'column',
  gap: 10,
  flex: 1,
  overflowY: 'auto',
};

// #2251: the rail and the CTA stay docked in the thumb zone while the flight
// scrolls under them. Below the sheets (SpecificValueSheet is z-index 10).
const railDockStyle: CSSProperties = {
  position: 'sticky',
  bottom: 0,
  zIndex: 5,
  background: 'var(--bg)',
};

export function HoleClient(rawProps: HoleClientProps): JSX.Element {
  const locale = useLocale();
  const t = useTranslations('holes');
  const {
    gameId,
    gameName,
    gameStatus,
    gameMode,
    cardMode,
    holeRange,
    lockedHoles = [],
    entered = [],
    startType = 'first_tee',
    withdrawn,
    selfWithdrawn,
    currentHole,
    par,
    parByGender,
    playerGender,
    strokeIndex,
    myUserId,
    myTeamNumber,
    myTeamScoreOwnerId,
    myFormerTeamRowOwnerIds,
    myScoredHoles,
    courseId,
    greenCenter,
    freshPinCount,
    hideNetto,
    wolfPlayers,
    wolfChoices: wolfChoicesInitial,
    wolfPointsByUser,
    wolfStake,
    wolfTurn,
    wolfRule,
    skinsAtStake,
    skinsCarriedIn,
    bingoBangoBongoHoles: bingoBangoBongoHolesInitial,
    roundRobinPlayers,
    segmentSibling,
    holeStripSibling,
    broBridge,
    teeShots,
    sideContest,
    miniCup,
    mixedRound,
    players,
  } = resolveHoleClientProps(rawProps);

  const isStableford = isStablefordFamily(gameMode);
  const isWolf = gameMode === 'wolf';
  const isSkins = gameMode === 'skins';
  const isBBB = gameMode === 'bingo_bango_bongo';
  const isRoundRobin = gameMode === 'round_robin';
  // Texas scramble og Ambrose: ett kort per lag (server bygger players-array
  // med ÉN entry der userId = lag-kapteinens userId). Lookup-er som matcher
  // mot myUserId må derfor falle tilbake til lag-kortet for non-captain-
  // medlemmer. Submit-state speiler hele lagets state.
  const isTexas = isScrambleFamily(gameMode);
  // Florida Scramble (#283): step-aside-regelen vises som påminnelse på hull-flaten.
  // Kun for florida — ikke for texas eller ambrose.
  const isFlorida = gameMode === 'florida_scramble';
  // Team-collapsed moduser (#1058): server bygger ETT kort per lag i stedet
  // for ett per spiller — speiler eksakt samme gruppering som page.tsx sin
  // `playersForClient`-forgrening. Regelens ene hjem er
  // `modeCollapsesToTeamCard` (#1538/#1606): Texas-familien, alternate-shot-
  // matchplay-familien, og Patsome fra og med foursomes-segmentet på hull 7.
  // "Mitt kort" kan da ikke slås opp via `userId === myUserId` (jeg er ikke
  // nødvendigvis lag-kapteinen) — se `myCard`/`findMySeat` i holeCards.ts.
  const isTeamCollapsedMode = modeCollapsesToTeamCard(cardMode, currentHole);
  // Putt-registrering (#939): regelen styrer opt-in-bryteren og putte-chipene
  // i skinna. Siden #3042 funn 1 svarer den nei for alle format, så ingen av
  // dem vises.
  const capturesPutts = formatCapturesPutts(gameMode);
  // #2251: every format but Bingo Bango Bongo enters strokes on the rail.
  const usesRail = formatUsesScoreRail(gameMode);
  const seatLookup: MySeatLookup = {
    isTeamCollapsedMode,
    myTeamNumber,
    myUserId,
  };

  // Seed Dexie with server values on mount / hole change.
  // players is stable per render because the parent is a server component.
  // If this ever becomes a client-rendered parent, swap to a derived stable key.
  useEffect(() => {
    let cancelled = false;
    (async () => {
      // Resolved once, before any merge — a Dexie transaction must not await
      // anything non-Dexie (PrematureCommitError).
      const currentUserId = await currentDeviceUserId();
      for (const p of players) {
        if (cancelled) return;
        // #1611: the seed goes through the shared merge like realtime and
        // catch-up do. It runs FIRST on a page load, so if it overwrote without
        // detection the catch-up right after would see matching timestamps and
        // the notice would be lost one level down. `enteredBy: ''` is the
        // server row's unknown author — it never matches a user id, so a seeded
        // row is never itself treated as typed here.
        await mergeServerScore(
          {
            gameId,
            userId: p.userId,
            holeNumber: currentHole,
            strokes: p.initialStrokes,
            putts: p.initialPutts, // #939
            enteredBy: '',
            clientUpdatedAt:
              p.initialClientUpdatedAt ?? '1970-01-01T00:00:00.000Z',
            serverUpdatedAt: p.initialServerUpdatedAt,
          },
          currentUserId,
        );
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [gameId, currentHole, players]);

  const miniCupHole = useMiniCupHole({ miniCup, gameId, myUserId, currentHole });
  const mixedRoundHole = useMixedRoundHole({
    mixedRound,
    gameId,
    myUserId,
    currentHole,
    standingsHidden: hideNetto,
  });
  // A stroke refused because its player withdrew: the page learns who is out.
  const givenUpStrokes = useGivenUpStrokeCount(gameId);
  useRefreshOnRise(mixedRound ? givenUpStrokes : undefined);
  const cup = miniCupHole ?? mixedRoundHole;
  const seatCards = useHoleCards(gameId, currentHole, players);
  // #3199, #3209: in a minicup and in Byttelag the strokes belong to the match of the hole, and the
  // row says who the player meets.
  const cards = cup
    ? seatCards.map((c) => ({ ...c, extraStrokes: cup.strokes(c.userId) ?? 0, matchLine: cup.seatLine(c.userId) }))
    : seatCards;
  const scoredHoles = useMyScoredHoles({
    gameId,
    cardMode,
    myUserId,
    myTeamScoreOwnerId,
    myFormerTeamRowOwnerIds,
    myScoredHoles,
  });
  const siblingScoredHoles = useSiblingScoredHoles({
    holeStripSibling,
    myUserId,
  });
  const localEntered = useLocalEntered({ gameId, cardMode, myUserId, myTeamScoreOwnerId, holeStripSibling });
  const pendingCount = usePendingSyncCount(gameId);

  const [valueSheetFor, setValueSheetFor] = useState<string | null>(null);

  const wolf = useWolfHole({
    gameId,
    isWolf,
    currentHole,
    myUserId,
    gameStatus,
    wolfPlayers,
    wolfChoicesInitial,
    wolfPointsByUser,
    wolfStake,
    wolfTurn,
    wolfRule,
    hideNetto,
  });
  const bingoBangoBongo = useBingoBangoBongoHoles({
    gameId,
    isBBB,
    currentHole,
    initialHoles: bingoBangoBongoHolesInitial,
  });
  const hint = useOnboardingHint(currentHole);
  const putts = usePuttsTracking(gameId);
  const syncPulse = useSyncPulse(locale);
  useRefreshOnRise(useLastDeliveredRefusal(gameId));
  const holeContextLine = useHoleModeContextLine({
    currentHole,
    myUserId,
    isWolf,
    wolfBadgeText: wolf.badgeText,
    wolfCatchUp: wolf.catchUp,
    wolfCatchUpLine: wolf.catchUpLine,
    wolfFlowLine: wolf.flowLine,
    onWolfChange: wolf.onChange,
    wolfUnsaved: wolf.unsaved,
    isSkins,
    skinsAtStake,
    skinsCarriedIn,
    isRoundRobin,
    roundRobinPlayers,
    isFlorida,
  });

  // Defensive disable — server already redirects on submitted, but keep a
  // safety net for non-active states reached via stale client state.
  const gameInactive = gameStatus !== 'active';
  const mySeatSubmitted = isMySeatSubmitted(players, seatLookup);
  const disabled = gameInactive || mySeatSubmitted || (mixedRoundHole?.locked ?? false);
  // #3174: where each player delivers their own card (patsome, a round card with
  // team ball), it is a teammate's delivery that locks the strokes here. A player
  // who has delivered never reaches this page, so the way on stays open, also
  // from a hole the team left without a score.
  const lockedByTeammate =
    mySeatSubmitted && isTeamCollapsedMode && !deliveryCoversWholeTeam(gameMode);

  // #1210: chip-triggeren er TASTINGS-ØKTEN — minst ett onSetScore-kall på
  // hullet, uansett hvilket kort det gjelder (alle kall tastes av brukeren
  // selv, enteredBy = myUserId). Bevisst IKKE playerId === myUserId: i
  // team-collapsed-modi er kortets playerId lag-representantens, så et
  // eierskaps-vilkår ville ekskludert ikke-kapteiner (#1058-fella).
  // onSetPutts holdes utenfor (putter tastes gjerne i etterkant).
  const [scoredThisSession, setScoredThisSession] = useState(false);

  // #2211: the same lock the cards render with, checked again at the write so
  // a locked card is refused outside the UI too (a stale sheet, a late tap).
  function isLocked(playerId: string): boolean {
    const card = cards.find((c) => c.userId === playerId);
    return card
      ? isCardLocked(card, { pageDisabled: disabled, withdrawn, myUserId })
      : disabled;
  }

  const localSave = useLocalScoreSave({
    gameId,
    holeNumber: currentHole,
    enteredBy: myUserId,
    onSaved: syncPulse.pulse,
  });

  async function onSetScore(playerId: string, value: StrokeEntry): Promise<boolean> {
    if (isLocked(playerId)) return false;
    const fields = typeof value === 'function' ? { strokesFrom: value } : { strokes: value };
    if (!(await localSave.save(playerId, fields, 'strokes'))) return false;
    setScoredThisSession(true);
    if (hint.visible) hint.dismiss();
    return true;
  }

  function onLongPress(playerId: string) {
    if (isLocked(playerId)) return;
    setValueSheetFor(playerId);
  }

  // #939: writes only the putts field — writeScore merges, so the stroke score
  // is preserved. `next === null` clears the recorded putt count.
  async function onSetPutts(playerId: string, next: number | null): Promise<boolean> {
    if (isLocked(playerId)) return false;
    return localSave.save(playerId, { putts: next }, 'putts');
  }

  function onPickValue(value: number) {
    if (valueSheetFor != null) {
      // On the rail a pick from «Annet» moves on like a button tap.
      if (usesRail) rail.pickFor(valueSheetFor, value);
      else void onSetScore(valueSheetFor, value);
    }
    setValueSheetFor(null);
  }

  async function clearScoreFor(playerId: string): Promise<boolean> {
    if (isLocked(playerId)) return false;
    return localSave.save(playerId, { strokes: null }, 'clear');
  }

  // ⋯-arkets X-knapp: nullstiller for spilleren arket er åpnet for.
  async function onClearScore() {
    if (valueSheetFor == null) return;
    if (usesRail) rail.clear(valueSheetFor);
    else await clearScoreFor(valueSheetFor);
    setValueSheetFor(null);
  }

  // «Angre»-lenka på selve kortet: ett trykk nullstiller den spillerens score.
  function onClearFromCard(playerId: string) {
    void clearScoreFor(playerId);
  }

  const rail = useScoreRail({
    cards,
    lookup: seatLookup,
    par,
    isLocked,
    puttsTracking: capturesPutts && putts.enabled,
    onSetScore,
    onSetPutts,
    clearScoreFor,
  });
  const railCard = cards.find((c) => c.userId === rail.activeSeatId);
  // What each button gives before the tap: the term against the hole's par,
  // never net (#2635) and no points (#2735).
  const railOptions: RailOption[] = railCard
    ? railStrokes(par).map((strokes) => ({ strokes, term: strokeTerm(strokes, par) }))
    : [];
  const railSkipCard = cards.find((c) => c.userId === rail.skipToSeatId);

  // «Stryk» in the «Annet» sheet: stableford family only, net double bogey
  // for the player the sheet is open for, without points (#2735).
  const sheetCard = cards.find((c) => c.userId === valueSheetFor);
  const sheetStrike =
    isStableford && sheetCard
      ? { value: strikeStrokes(par, sheetCard.extraStrokes), label: t('scoreRail.strike') }
      : undefined;

  const { myScoreEntered, missingFlightScoreCount } = summarizeMyCard(
    cards,
    seatLookup,
  );
  // #1441: last hole + completion threshold are the SEGMENT's, not always
  // 18 — a front9 game's last hole is 9, and a back9 game's round is
  // complete at 9 holes filled (holes 10-18) even though its holes are
  // numbered up to 18.
  const totalHoles = holeNumbersForRange(holeRange).length;
  // #1441 (F5 polish): a front9/back9 game's real hole number (e.g. 12) and
  // its segment hole COUNT (9) live on different scales — HoleHero's plain
  // "{holeNumber} av {totalHoles}" suffix read as "hull 12 av 9" for those
  // games. Only set for segment games; 'full' keeps the unchanged suffix.
  const heroSegmentPosition =
    isFullRound(holeRange)
      ? undefined
      : { position: positionInRange(currentHole, holeRange), total: totalHoles };
  // Once the player has a score on every hole, the natural next action is
  // to submit — regardless of which hole they're currently editing. Skip
  // the 'Neste hull' chain and offer the submit CTA on every screen. The
  // union set (#668/#1352) covers offline-entered holes too. It's scoped to
  // this game_id, so a front9/back9 segment (#1441) compares against its own
  // totalHoles correctly.
  // #3174: a hole a teammate's delivery has locked is done for me.
  const roundComplete = holeNumbersForRange(holeRange).every((hole) => scoredHoles.has(hole) || lockedHoles.includes(hole));
  // #3174: on a split cup day holes 1–9 are another game, and the delivery locks
  // both. Before I have begun there, the day reads as one round of 18, and with
  // 10–18 full every hole has the way to hole 1 with the delivery under it.
  const toFrontNine = frontNineNotBegun(holeRange, holeStripSibling, siblingScoredHoles);
  const enteredToday = new Map(entered);
  for (const [hole, at] of enteredHoles(localEntered)) {
    enteredToday.set(hole, Math.min(enteredToday.get(hole) ?? Infinity, at));
  }
  const toHoleOne =
    !lockedHoles.includes(1) &&
    ((toFrontNine && roundComplete) ||
      holeOneIsNext(
        currentHole,
        holeNumbersForRange(toFrontNine ? FULL_ROUND : holeRange),
        enteredToday,
        startType,
        new Set(lockedHoles),
      ));

  // #3174: the strip's order, over both halves of a split cup day. With nothing
  // entered, the group went out on the hole you stand on.
  const stripOrder = groupOrder(
    holeNumbersForRange(holeStripSibling ? FULL_ROUND : holeRange),
    startType,
    enteredToday.size > 0 ? enteredToday : new Set([currentHole]),
  );

  const bottomCta = (
    <HoleBottomCta
      gameId={gameId}
      holeRange={holeRange}
      isStableford={isStableford}
      isTexas={isTexas}
      roundComplete={roundComplete && !toHoleOne}
      myScoreEntered={myScoreEntered || lockedByTeammate}
      isLastHole={currentHole === lastHoleForRange(holeRange) && !toHoleOne}
      nextHole={toHoleOne ? 1 : currentHole + 1}
      nextHoleGameId={toHoleOne && toFrontNine && holeStripSibling ? holeStripSibling.gameId : gameId}
      disabled={gameInactive || (mySeatSubmitted && !lockedByTeammate)}
      broBridge={broBridge && { ...broBridge, ...afterFrontNine(holeRange, { mySubmittedAt: null }, siblingScoredHoles) }}
      segmentSibling={segmentSibling}
    />
  );

  return (
    <>
      <div style={headerRowStyle}>
        <SmartLink
          href={`/games/${gameId}`}
          aria-label={t('entry.backAriaLabel')}
          style={backLinkStyle}
        >
          ‹
        </SmartLink>
        {/* The page heading for screen readers carries the hole number too;
            the visible game name next to it would only repeat it. */}
        <h1 className="sr-only">
          {t('entry.pageHeading', { n: currentHole, game: gameName })}
        </h1>
        <div style={titleStyle} aria-hidden="true">
          {gameName}
        </div>
        <SmartLink
          href={`/games/${gameId}/leaderboard?return=hole&n=${currentHole}`}
          aria-label={t('entry.leaderboardAriaLabel')}
          style={leaderboardIconLinkStyle}
        >
          <PokalIcon size={20} />
        </SmartLink>
      </div>

      <HoleStrip
        gameId={gameId}
        currentHole={currentHole}
        scoredHoles={scoredHoles}
        holes={holeNumbersForRange(holeRange)}
        order={stripOrder}
        sibling={
          holeStripSibling
            ? {
                gameId: holeStripSibling.gameId,
                holes: holeStripSibling.holes,
                scoredHoles: siblingScoredHoles,
              }
            : null
        }
      />
      <HoleHero
        holeNumber={currentHole}
        totalHoles={totalHoles}
        segmentPosition={heroSegmentPosition}
        par={par}
        parByGender={parByGender}
        playerGender={playerGender}
        strokeIndex={strokeIndex}
        contextLine={holeContextLine}
        puttsToggle={
          <PuttsTogglePill
            capturesPutts={capturesPutts}
            enabled={putts.enabled}
            disabled={disabled}
            onToggle={putts.toggle}
          />
        }
        distanceLine={<DistanceToGreen center={greenCenter} />}
      />
      {cup?.line && <MiniCupLine line={cup.line} />}

      <OnboardingBanner
        visible={hint.visible && !mixedRoundHole?.locked}
        onDismiss={hint.dismiss}
        variant={usesRail ? 'rail' : 'cards'}
      />

      <SaveFailedBanner key={localSave.failure?.id} action={localSave.failure?.action ?? null} />

      <WithdrawnBanner
        withdrawn={withdrawn}
        selfWithdrawn={selfWithdrawn}
        canUndo={undoWithdrawOpen({ status: gameStatus, mode: cardMode, seat: myTeamNumber })}
        gameId={gameId}
      />

      <div style={listStyle}>
        {/* #2283: the side contests are the first thing in the content, above
            the flight (H2). Only for a player the rpcs would accept a report
            from; a withdrawn player or one without a flight sees nothing. */}
        {sideContest?.canReport && (
          <HoleSideContests
            gameId={gameId}
            holeNumber={currentHole}
            cardMode={cardMode}
            par={par}
            myUserId={myUserId}
            sideContest={sideContest}
          />
        )}
        {usesRail ? (
          <HoleFlightList
            cards={cards}
            par={par}
            disabled={disabled}
            withdrawn={withdrawn}
            myUserId={myUserId}
            activeSeatId={rail.activeSeatId}
            onSelect={rail.selectRow}
          />
        ) : (
          <HoleScoreCardList
            cards={cards}
            par={par}
            disabled={disabled}
            withdrawn={withdrawn}
            myUserId={myUserId}
            onSetScore={onSetScore}
            onLongPress={onLongPress}
            onClear={onClearFromCard}
          />
        )}
        {mixedRoundHole?.hint && (
          <p data-testid="mixed-round-hint" className="px-2 py-1 text-[13px]/[18px] text-muted">
            {mixedRoundHole.hint}
          </p>
        )}
        {/* #2580: under the flight, not in the rail (the rail shrinks to one
            line once every row is scored). */}
        {teeShots && (
          <TeeShotPicker
            gameId={gameId}
            holeNumber={currentHole}
            gameMode={gameMode}
            minimum={teeShots.minimum}
            teams={teeShots.teams}
            myUserId={myUserId}
            disabled={gameInactive}
          />
        )}
        <HoleSyncFooter
          syncing={syncPulse.syncing}
          savedAt={syncPulse.savedAt}
          pendingCount={pendingCount}
          courseId={courseId}
          currentHole={currentHole}
          scoredThisSession={scoredThisSession}
          freshPinCount={freshPinCount}
          gameInactive={gameInactive}
        />
      </div>

      {/* Bingo Bango Bongo — additiv seksjon under slag-padden, speiler
          wolf-badge-mønstret (seksjonen er uavhengig av scorekortet). */}
      {isBBB && (
        <BingoBangoBongoEntry
          gameId={gameId}
          holeNumber={currentHole}
          players={players.map((p) => ({
            userId: p.userId,
            name: p.name,
          }))}
          savedHole={bingoBangoBongo.savedHole}
          disabled={gameInactive}
          onSaved={bingoBangoBongo.onSaved}
          onRefresh={bingoBangoBongo.refresh}
        />
      )}

      {/* On the rail the rows show «—» for a missing score, so the hint
          would only repeat them (#2251). */}
      {!usesRail && <MissingFlightScoresHint count={missingFlightScoreCount} />}

      {usesRail ? (
        <div style={railDockStyle} data-testid="rail-dock">
          {!disabled && (
            <ScoreRail
              active={
                railCard
                  ? {
                      playerId: railCard.userId,
                      name: railCard.name,
                      extraStrokes: railCard.extraStrokes,
                      score: rail.activeScore,
                      putts: railCard.putts,
                    }
                  : null
              }
              par={par}
              options={railOptions}
              puttsTracking={capturesPutts && putts.enabled}
              skipTo={railSkipCard ? railSkipCard.name : null}
              onPick={rail.pick}
              onOther={() => {
                if (rail.activeSeatId != null) onLongPress(rail.activeSeatId);
              }}
              onStep={rail.step}
              onUndo={rail.undo}
              onSkip={rail.skip}
              onPutts={rail.pickPutts}
            />
          )}
          {bottomCta}
        </div>
      ) : (
        bottomCta
      )}

      <SpecificValueSheet
        open={valueSheetFor !== null}
        par={par}
        onPick={onPickValue}
        onClear={onClearScore}
        onClose={() => setValueSheetFor(null)}
        strike={sheetStrike}
      />

      {wolf.modal && (
        <WolfChoiceModal
          isOpen={wolf.modal.isOpen}
          current={wolf.modal.current}
          gameId={gameId}
          holeNumber={currentHole}
          wolfUserId={wolf.modal.wolfUserId}
          otherPlayers={wolf.modal.otherPlayers}
          payout={wolf.modal.payout}
          stake={wolf.modal.stake}
          catchUp={wolf.modal.catchUp}
          catchUpGap={wolf.modal.catchUpGap}
          onClose={wolf.modal.onClose}
          onChoiceSaved={wolf.modal.onChoiceSaved}
        />
      )}
    </>
  );
}
