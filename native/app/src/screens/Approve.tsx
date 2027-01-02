// Native N3 (#1825): godkjenn eller send tilbake makkernes kort.
//
// Lista kommer fra den DELTE `pendingApprovalsFor` — samme regel som webbens
// godkjenn-side, spill-hjem-banneret og hjem-kortene. Den lister aldri deg selv
// (0103-triggeren forbyr selv-godkjenning uansett).
//
// #2220: lista har samme gate som «Godkjenn (N)» på spill-hjem
// (`pendingApprovals`): runden krever godkjenning og pågår. Ellers står den
// tomme tilstanden, så knappen og lista aldri sier noe forskjellig.
//
// Selve autorisasjonen ligger i scorekort-ruta (#2215): porten der avgjør hvem
// som får godkjenne og avvise, og kjernen bak den skriver, varsler og tømmer
// web-cachen. Skjermen er UX foran den porten, ikke porten selv — derfor MÅ et
// `{ ok: false }` vises, også når kortet bare ikke var til vurdering lenger.
//
// #2262: hvert kort vises som det klassiske scorekortet — UT og INN med PAR og
// SLAG — og BRUTTO under, samme kort som spilleren selv ser. Uten NETTO: den
// som godkjenner, attesterer slagene, ikke handicapen.
//
// #2577 (designlerretet, rad 68 «Godkjenningen i appen»): ett kort om gangen,
// som det signerte scorekortet med stempel, og de andre under «Venter også».
// «Send tilbake» åpner et ark med valgfri grunn, likt på iOS og Android. Når
// ingenting venter, sier skjermen om alt er godkjent eller om en makker ikke
// har levert ennå. Hvilken tavle som står, avgjør `approveScreenState`.
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { Tap } from '../components/Tap';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { parForPlayer } from '../../../../lib/games/parDisplay';
import { buildScorecardGrid, type ScorecardGrid as Grid } from '../../../../lib/scorecard/scorecardGrid';
import { resolveScorecardStamp } from '../../../../lib/scorecard/scorecardStamp';
import {
  sharesBallOnSomeHole,
  type CardMode,
  type GameMode,
  type ScoringGender,
} from '../../../../lib/scoring/modes/types';
import { RejectSheet } from '../components/approve/RejectSheet';
import { useFixedBar } from '../components/FixedBar';
import { GameLoadFailed } from '../components/GameLoadFailed';
import { DashedRing, HakeIcon } from '../components/icons/Icons';
import { kickerHeader } from '../components/KickerHeader';
import { ScorecardGrid } from '../components/scorecard/ScorecardGrid';
import {
  ScorecardStampMark,
  ScorecardStatusList,
} from '../components/scorecard/ScorecardStamp';
import { ScorecardTotals } from '../components/scorecard/ScorecardTotals';
import type { LocalScore } from '../data/db';
import type { BundleHole, GameBundle } from '../data/gameBundle';
import { approveScorecard, rejectScorecard } from '../data/playerActions';
import { describeFailure } from '../lib/actionFeedback';
import {
  APPROVE_TEXT,
  approvedLine,
  deliveredLine,
  notifiedLine,
  pendingHeading,
  positionLabel,
} from '../lib/approveCopy';
import { approveRows, approveScreenState, cardScoresByHole, type ApproveRow } from '../lib/approveState';
import { backTo } from '../lib/backTo';
import { ERROR_BOUNDARY_TEXT } from '../lib/errorBoundaryCopy';
import { SEED_FAILED_TEXT } from '../lib/seedCopy';
import { displayName, formatClock, inNameOrder, shortDisplayName } from '../lib/display';
import { findInRoster, toRoster, toStampPlayers, type RosterEntry } from '../lib/roster';
import { gameHoles } from '../lib/segmentRound';
import { useGameBundle, useLocalScores, useTeamScores } from '../lib/useGameData';
import { useReadAloud } from '../lib/useReadAloud';
import { useRepeatWhileFocused } from '../lib/useRepeatWhileFocused';
import { useScoreCatchUp } from '../lib/useScoreCatchUp';
import { useStackedText } from '../lib/useStackedText';
import { useTeamTeeShots } from '../lib/useTeamTeeShots';
import { teeShotMinimum } from '../lib/teeShotTeams';
import { TeeShotOrganizerNotice } from '../components/TeeShotOrganizerNotice';
import { teamNameOf } from '../lib/teamDisplay';
import { cardModeFor } from '../lib/teamPlay';
import type { ScreenProps } from '../navigation';
import { useSession } from '../session';
import { CTA_TEXT_CAP, FONTS, PILL, fraunces, interLine, useTheme, TITLE_TEXT_CAP } from '../theme';
import { useMarkVisitRead } from '../lib/useMarkVisitRead';
import { LineText, RowEnd, useWrappingRow } from '../components/LineText';
import { SearchScrollView } from '../components/KeyboardInset';
import { NoticeText } from '../components/NoticeText';

/** Hvor ofte siden ser etter nye kort mens den står åpen, som på «Avslutt runden» (#3199). */
const NEW_CARDS_REFRESH_MS = 20_000;

/** Hvor lenge knappene er låst når siden selv har byttet kort. */
const SWAP_LOCK_MS = 1_000;

/**
 * Så lenge åpner siden. Kortet telefonen husket, kan være godkjent siden sist, og byttes
 * da med en gang: ingen har rukket å lese det, så siden sier ingenting om det.
 */
const OPENING_MS = 2_000;

/** Kortet siden selv åpnet, med knappene låst. */
const swappedTo = (entry: RosterEntry) => ({
  userId: entry.user_id,
  name: displayName(entry.player),
  locked: true,
});

type Busy = { userId: string; action: 'approve' | 'reject' };

export function Approve({ route, navigation }: ScreenProps<'Approve'>) {
  const { colors, ui } = useTheme();
  const wrap = useWrappingRow();
  const stacked = useStackedText();
  const action = stacked ? styles.actionStacked : styles.action;
  const insets = useSafeAreaInsets();
  const bar = useFixedBar();
  const { gameId } = route.params;
  const { userId } = useSession();
  // #2201: flaten for godkjenningsvarslene. #2759: de står til kortet er godkjent
  // eller sendt tilbake, så besøket merker ingenting; det gjør serveren.
  useMarkVisitRead('gameApprove', gameId);
  const { bundle, loading, answered, refresh, notFound } = useGameBundle(gameId);
  const { scores: localScores, reload } = useLocalScores(gameId);
  // #2067/#2228: hullene en trukket kaptein førte, står på den nye kapteinens
  // kort, slik webbens godkjenningsside viser dem.
  const scores = useTeamScores(localScores, bundle);
  const [busy, setBusy] = useState<Busy | null>(null);
  // `busy` is drawn one render late; the ref stops a second tap before that.
  const sending = useRef(false);
  // Feilen hører til kortet den kom fra. Åpner et annet kort seg (et trykk, eller
  // fordi kortet forsvant fra lista ved en ny henting), står den ikke der.
  const [error, setError] = useState<{ userId: string; text: string | null } | null>(null);
  const [selectedUserId, setSelectedUserId] = useState<string | null>(null);
  // Kortet siden selv åpnet da det forrige ikke ventet lenger. Linja om det står til
  // brukeren åpner et annet kort eller svarer på dette.
  const [swapped, setSwapped] = useState<{ userId: string; name: string; locked: boolean } | null>(null);
  // Kortet brukeren selv svarte på. Når det går ut av lista, er det ingen overraskelse.
  const [answeredUserId, setAnsweredUserId] = useState<string | null>(null);
  const [rejectUserId, setRejectUserId] = useState<string | null>(null);
  // Grunnen står igjen hvis kallet feilet og arket åpnes for samme kort på nytt.
  const [reasonDraft, setReasonDraft] = useState<{ userId: string; text: string } | null>(null);

  // Slagene hentes ved fokus, i forgrunnen og med nett igjen (#2228). #2580:
  // utslagene på de samme tidspunktene, bare med innstillingen på.
  const minTeeShots = bundle ? teeShotMinimum(bundle.game) : null;
  const teeShots = useTeamTeeShots(gameId, { enabled: minTeeShots != null });
  // #3199: den som godkjenner, skal se de samme slagene som er levert. Et kort som er
  // levert siden slagene ble hentet, henter dem på nytt.
  const { scoresState, retry: retryScores } = useScoreCatchUp(gameId, reload, {
    reloadTeeShots: minTeeShots != null ? teeShots.reload : undefined,
    delivery: bundle ? (latestDelivery(bundle.players) ?? 'none') : null,
  });
  const strokesUnknown = !answered || scoresState !== 'fetched';

  const awaitsCards = bundle?.game.status === 'active' && bundle.game.requirePeerApproval;
  useRepeatWhileFocused(() => (busy || !awaitsCards ? undefined : refresh()), NEW_CARDS_REFRESH_MS);

  const [opening, setOpening] = useState(true);
  const opened = bundle != null;
  useEffect(() => {
    if (!opened) return;
    const timer = setTimeout(() => setOpening(false), OPENING_MS);
    return () => clearTimeout(timer);
  }, [opened]);

  useEffect(() => {
    if (!swapped?.locked) return;
    const timer = setTimeout(() => setSwapped({ ...swapped, locked: false }), SWAP_LOCK_MS);
    return () => clearTimeout(timer);
  }, [swapped]);
  // Navnet er med, så linja leses på nytt når enda et kort er byttet.
  useReadAloud(swapped ? `${APPROVE_TEXT.swapped} ${swapped.name}` : null);

  // Spillnavnet står i toppen når bundelen er lest (navigatoren har «Godkjenn»
  // uten ord til da).
  const gameName = bundle?.game.name ?? null;
  useLayoutEffect(() => {
    if (gameName != null) navigation.setOptions(kickerHeader(gameName, APPROVE_TEXT.screenTitle));
  }, [navigation, gameName]);

  const run = async (
    next: Busy,
    action: () => Promise<Awaited<ReturnType<typeof approveScorecard>>>,
  ) => {
    if (sending.current) return;
    sending.current = true;
    try {
      await answerCard(next, action);
    } finally {
      sending.current = false;
    }
  };

  const answerCard = async (
    next: Busy,
    action: () => Promise<Awaited<ReturnType<typeof approveScorecard>>>,
  ) => {
    setBusy(next);
    setError(null);
    setSwapped(null);
    setAnsweredUserId(next.userId);
    const result = await action();
    if (next.action === 'reject') setRejectUserId(null);
    if (!result.ok) {
      setBusy(null);
      setAnsweredUserId(null);
      setError({ userId: next.userId, text: describeFailure(result) });
      return;
    }
    if (next.action === 'reject') setReasonDraft(null);
    // Hent rosteret på nytt — det er det som avgjør hvem som fortsatt står i
    // lista, og skjermen skal ikke lyve om at et kort er borte før serveren
    // sier det. Det neste kortet i lista åpnes da av seg selv. Knappene står
    // låst til da, så kortet som nettopp ble godkjent, ikke låses opp igjen.
    try {
      await refresh();
    } finally {
      setBusy(null);
    }
  };

  if (!bundle) {
    // #1954 A2: en feilet første henting uten cache sier fra, som hull- og
    // tavleskjermen. Uten dette sto «Henter kortene …» til skjermen ble åpnet
    // på nytt.
    return loading ? (
      <View style={ui.centered} testID="approve-loading">
        <Text style={ui.muted}>{APPROVE_TEXT.loading}</Text>
      </View>
    ) : (
      <View style={ui.centered} testID="approve-error">
        <GameLoadFailed notFound={notFound} onRetry={() => void refresh()} />
      </View>
    );
  }

  const roster = toRoster(inNameOrder(bundle.players));
  const gameMode = bundle.game.gameMode as GameMode;
  const cardMode = cardModeFor(bundle.game);
  const state = approveScreenState({ roster, game: bundle.game, userId });
  const waits = (id: string) => state.kind === 'pending' && state.pending.some((e) => e.user_id === id);
  // Forsvinner kortet i arket fra lista mens arket er åpent (en annen godkjente
  // det, eller det ble åpnet igjen), lukkes arket, så det ikke dukker opp av seg
  // selv hvis kortet kommer tilbake. Justert under render, som React anbefaler.
  if (rejectUserId != null && !waits(rejectUserId)) setRejectUserId(null);
  // #3199: kortet på skjermen er valgt, også når siden valgte det. Da blir det stående når
  // et nytt kort kommer inn foran det. Er det ikke til vurdering lenger, åpnes det første.
  if (state.kind === 'pending' && !state.pending.some((e) => e.user_id === selectedUserId)) {
    const next = state.pending[0]!;
    setSelectedUserId(next.user_id);
    if (!opening && selectedUserId != null && selectedUserId !== answeredUserId) {
      setSwapped(swappedTo(next));
    }
  }
  // Svaret ditt er brukt opp når kortet har gått ut av lista. Leveres det på nytt, er det
  // et nytt kort. Står etter blokken over, som leser svaret først.
  if (answeredUserId != null && !waits(answeredUserId)) setAnsweredUserId(null);
  // Svaret ditt kom ikke fram, og kortet har gått ut av lista. Feilen gjelder ikke kortet
  // som er åpent nå, så linja sier fra i stedet.
  if (error?.text && !waits(error.userId)) {
    setError(null);
    const open = state.kind === 'pending' ? state.pending.find((e) => e.user_id === selectedUserId) : undefined;
    if (open) setSwapped(swappedTo(open));
  }
  // Ingen kort venter: det neste som kommer, er ikke byttet med noe.
  if (state.kind !== 'pending' && selectedUserId != null) {
    setSelectedUserId(null);
    setSwapped(null);
  }
  const stampFor = (ownerUserId: string) =>
    resolveScorecardStamp({
      ownerUserId,
      players: toStampPlayers(bundle.players),
      gameMode,
      gameStatus: bundle.game.status,
      requirePeerApproval: bundle.game.requirePeerApproval,
      // Designet (#2385): «Markør: Jonas Berg har godkjent», fullt navn.
      markerName: 'full',
    });
  /** Brutto på kortet, eller `null` når enheten ikke ser noen slag (beslutning 3). */
  const strokesOf = (ownerId: string): number | null => {
    const grid = gridFor(gameHoles(bundle), scores, roster, cardMode, findInRoster(roster, ownerId));
    return grid.totals.played === 0 ? null : grid.totals.brutto;
  };

  // #2580: «Per har 2 av 4 utslag» på laget for hver spiller under minimum.
  const teeShotNotice =
    minTeeShots != null && teeShots.loaded ? (
      <View style={styles.teeShotNotice}>
        <TeeShotOrganizerNotice
          players={bundle.players}
          minimum={minTeeShots}
          rows={teeShots.rows}
          teamNameOf={teamNameOf(bundle.game)}
        />
      </View>
    ) : null;

  if (state.kind === 'empty') {
    return (
      // #1954 D3: luften under står over systemlinja, som baren lenger ned.
      <ScrollView contentContainerStyle={[ui.scroll, { paddingBottom: 20 + insets.bottom }]} testID="approve-screen">
        <Text style={ui.body} testID="approve-empty">
          {APPROVE_TEXT.empty}
        </Text>
      </ScrollView>
    );
  }

  if (state.kind === 'pending') {
    const { pending } = state;
    const open = pending.find((entry) => entry.user_id === selectedUserId) ?? pending[0]!;
    const others = pending.filter((entry) => entry !== open);
    const grid = gridFor(gameHoles(bundle), scores, roster, cardMode, open);
    const stamp = stampFor(open.user_id);
    const rejectEntry =
      rejectUserId == null ? undefined : pending.find((entry) => entry.user_id === rejectUserId);
    const justSwapped = swapped?.locked === true;
    const locked = busy != null || justSwapped;
    const canRetryStrokes = scoresState === 'failed' && !locked;

    return (
      <>
        <SearchScrollView
          style={{ backgroundColor: colors.bg }}
          contentContainerStyle={[styles.pendingScroll, { paddingBottom: 32 + insets.bottom }]}
          testID="approve-screen"
        >
          <View style={styles.headingBlock}>
            <Text maxFontSizeMultiplier={TITLE_TEXT_CAP} style={[styles.heading, { color: colors.text }]} accessibilityRole="header">
              {pendingHeading(pending.length)}
            </Text>
            <Text style={[styles.intro, { color: colors.muted }]}>{APPROVE_TEXT.intro}</Text>
          </View>
          {teeShotNotice}

          {swapped?.userId === open.user_id ? (
            // Siden ruller opp til linja: kortet du leste er borte, og knappen flytter
            // seg fra fingeren mens den er låst.
            <NoticeText
              key={open.user_id}
              style={[
                styles.swapped,
                { color: colors.text, backgroundColor: colors.surface, borderColor: colors.border },
              ]}
              testID="approve-swapped"
            >
              {APPROVE_TEXT.swapped}
            </NoticeText>
          ) : null}

          <View style={[styles.nameRow, wrap.row]}>
            <LineText style={[ui.value, styles.cardName, wrap.text]}>
              {displayName(open.player)}
            </LineText>
            <Text style={[styles.position, ui.num, { color: colors.muted }]}>
              {positionLabel(pending.indexOf(open) + 1, pending.length)}
            </Text>
          </View>

          <View style={styles.cardWrap} testID={`approve-card-${open.user_id}`}>
            {grid.totals.played === 0 ? (
              <Text style={ui.muted} testID={`summary-${open.user_id}`}>
                {APPROVE_TEXT.noScores}
              </Text>
            ) : (
              <View testID={`summary-${open.user_id}`}>
                <ScorecardGrid
                  grid={grid}
                  rows={['strokes']}
                  footer={
                    <ScorecardTotals totals={grid.totals} showNet={false} showPoints={false} />
                  }
                  overlay={
                    stamp ? (
                      <View style={styles.stampOffset}>
                        <ScorecardStampMark stamp={stamp} />
                      </View>
                    ) : null
                  }
                />
              </View>
            )}
          </View>

          <View
            // Hvert kort har sine egne knapper: en finger som alt ligger på den ene når
            // kortet byttes, treffer ikke det neste.
            key={`actions-${open.user_id}`}
            testID="approve-actions"
            style={[
              styles.actions,
              stacked ? styles.actionsStacked : null,
              // Stempelet henger under kortet; uten det står knappene tettere.
              { marginTop: stamp && grid.totals.played > 0 ? 44 : 16 },
            ]}
          >
            {canRetryStrokes ? (
              <Tap
                style={[ui.buttonSecondary, action]}
                onPress={retryScores}
                accessibilityRole="button"
                testID="scores-retry"
              >
                <Text maxFontSizeMultiplier={CTA_TEXT_CAP} style={ui.buttonSecondaryText}>{ERROR_BOUNDARY_TEXT.retry}</Text>
              </Tap>
            ) : (
              <Tap
                style={[ui.button, action, (strokesUnknown || justSwapped) && styles.buttonDisabled]}
                onPress={() =>
                  void run({ userId: open.user_id, action: 'approve' }, () =>
                    approveScorecard(gameId, open.user_id),
                  )
                }
                disabled={locked || strokesUnknown}
                accessibilityRole="button"
                accessibilityState={{ disabled: locked || strokesUnknown }}
                testID={`approve-${open.user_id}`}
              >
                <Text maxFontSizeMultiplier={CTA_TEXT_CAP} style={ui.buttonText}>
                  {busy?.userId === open.user_id && busy.action === 'approve'
                    ? APPROVE_TEXT.working
                    : strokesUnknown
                      ? APPROVE_TEXT.fetchingStrokes
                      : APPROVE_TEXT.approve}
                </Text>
              </Tap>
            )}
            <Tap
              style={[ui.buttonSecondary, action, justSwapped && styles.buttonDisabled]}
              onPress={() => setRejectUserId(open.user_id)}
              disabled={locked}
              accessibilityRole="button"
              accessibilityState={{ disabled: locked }}
              testID={`reject-${open.user_id}`}
            >
              <Text maxFontSizeMultiplier={CTA_TEXT_CAP} style={ui.buttonSecondaryText}>{APPROVE_TEXT.sendBack}</Text>
            </Tap>
          </View>

          {canRetryStrokes ? (
            <Text style={[ui.muted, styles.error]} testID="scores-not-fetched">
              {SEED_FAILED_TEXT}
            </Text>
          ) : null}
          {error?.userId === open.user_id && error.text ? (
            <NoticeText style={[ui.error, styles.error]} testID="approve-error">
              {error.text}
            </NoticeText>
          ) : null}

          {others.length > 0 ? (
            <>
              <Text style={[ui.kicker, styles.kicker, styles.waitingKicker]}>
                {APPROVE_TEXT.waitingAlso}
              </Text>
              <View style={styles.waitingList}>
                {others.map((entry) => (
                  <Tap
                    key={entry.user_id}
                    style={[
                      styles.rowCard,
                      styles.row,
                      wrap.row,
                      { backgroundColor: colors.surface, borderColor: colors.border },
                    ]}
                    onPress={() => {
                      setSelectedUserId(entry.user_id);
                      setError(null);
                      setSwapped(null);
                    }}
                    disabled={locked}
                    accessibilityRole="button"
                    testID={`approve-row-${entry.user_id}`}
                  >
                    <View style={[styles.rowText, wrap.text]}>
                      <LineText style={[styles.rowName, { color: colors.text }]}>
                        {displayName(entry.player)}
                      </LineText>
                      <Text style={[styles.rowSub, ui.num, { color: colors.muted }]}>
                        {deliveredLine(
                          formatClock(entry.player.submittedAt),
                          strokesOf(entry.user_id),
                        )}
                      </Text>
                    </View>
                    <RowEnd>
                      <Text style={[styles.rowLink, { color: colors.primary }]}>
                        {APPROVE_TEXT.review}
                      </Text>
                      <Text
                        style={[styles.chevron, { color: colors.muted }]}
                        accessibilityElementsHidden
                        importantForAccessibility="no-hide-descendants"
                      >
                        ›
                      </Text>
                    </RowEnd>
                  </Tap>
                ))}
              </View>
            </>
          ) : null}
        </SearchScrollView>

        {rejectEntry ? (
          <RejectSheet
            key={rejectEntry.user_id}
            name={shortDisplayName(rejectEntry.player)}
            // Ikke leveringsregelen: serveren åpner hele laget igjen i alle format
            // med delte hull, også Patsome, der hver spiller leverer selv
            // (`sharedCardUserIds`). Teksten sier det serveren gjør.
            teamCard={sharesBallOnSomeHole(cardMode)}
            guest={rejectEntry.player.isGuest}
            busy={busy?.userId === rejectEntry.user_id && busy.action === 'reject'}
            initialReason={
              reasonDraft?.userId === rejectEntry.user_id ? reasonDraft.text : undefined
            }
            onReasonChange={(text) => setReasonDraft({ userId: rejectEntry.user_id, text })}
            onSubmit={(reason) =>
              void run({ userId: rejectEntry.user_id, action: 'reject' }, () =>
                rejectScorecard(gameId, rejectEntry.user_id, reason),
              )
            }
            onCancel={() => {
              setRejectUserId(null);
              setReasonDraft(null);
            }}
          />
        ) : null}
      </>
    );
  }

  // Tavle 3 og 4: ingenting venter på meg.
  const me = findInRoster(roster, userId)!;
  const myStamp = stampFor(userId);
  const approvedRows = approveRows(state.approvedByMe, roster, gameMode);
  const notDeliveredRows =
    state.kind === 'notDelivered' ? approveRows(state.notDelivered, roster, gameMode) : [];
  const line = notifiedLine(state.notifiedNames);

  const bottomBar = (
    <View
      style={[
        styles.bottomBar,
        {
          backgroundColor: colors.bg,
          borderTopColor: colors.border,
          paddingBottom: 20 + insets.bottom,
        },
      ]}
      onLayout={bar.onBarLayout}
      testID="approve-bar"
    >
      <Tap
        style={[ui.button, styles.boardButton]}
        onPress={() => backTo(navigation, 'Leaderboard', { gameId })}
        accessibilityRole="button"
        testID="approve-see-board"
      >
        <Text style={ui.buttonText}>{APPROVE_TEXT.seeBoard}</Text>
      </Tap>
      {/* Spillsiden, ikke `goBack`: kom du fra hjem-kortet, ville det vært Hjem. */}
      <Tap
        style={styles.backButton}
        onPress={() => backTo(navigation, 'GameHome', { gameId })}
        accessibilityRole="button"
        testID="approve-back-to-game"
      >
        <Text style={[styles.backText, { color: colors.primary }]}>
          {APPROVE_TEXT.backToGame}
        </Text>
      </Tap>
    </View>
  );

  return (
    <View style={[styles.fill, { backgroundColor: colors.bg }]} testID="approve-screen" onLayout={bar.onAreaLayout}>
      <ScrollView contentContainerStyle={styles.doneScroll} testID="approve-scroll">
        <View style={styles.doneHead}>
          <View style={[styles.doneMark, { backgroundColor: colors.primarySoft }]}>
            <HakeIcon color={colors.primary} size={28} strokeWidth={2.4} />
          </View>
          <Text maxFontSizeMultiplier={TITLE_TEXT_CAP} style={[styles.doneTitle, { color: colors.text }]} accessibilityRole="header">
            {state.kind === 'allApproved'
              ? APPROVE_TEXT.allApprovedTitle
              : APPROVE_TEXT.nothingWaitingTitle}
          </Text>
          {line ? (
            <Text style={[styles.doneLine, { color: colors.muted }]} testID="approve-notified">
              {line}
            </Text>
          ) : null}
        </View>
        {teeShotNotice}

        {approvedRows.length > 0 ? (
          <>
            <Text style={[ui.kicker, styles.kicker, styles.doneKicker]}>
              {APPROVE_TEXT.approvedByYou}
            </Text>
            <View
              style={[styles.listCard, { backgroundColor: colors.surface, borderColor: colors.border }]}
              testID="approve-approved"
            >
              {approvedRows.map((row, i) => (
                <ApprovedRow
                  key={row.key}
                  row={row}
                  strokes={strokesOf(row.ownerId)}
                  last={i === approvedRows.length - 1}
                />
              ))}
            </View>
          </>
        ) : null}

        {notDeliveredRows.length > 0 ? (
          <>
            <Text style={[ui.kicker, styles.kicker, styles.doneKicker]}>
              {APPROVE_TEXT.notDeliveredYet}
            </Text>
            {/* Designet tegner raden som sitt eget kort, som radene under «Venter også». */}
            <View style={styles.waitingList} testID="approve-not-delivered">
              {notDeliveredRows.map((row) => (
                <View
                  key={row.key}
                  style={[
                    styles.rowCard,
                    styles.row,
                    wrap.row,
                    { backgroundColor: colors.surface, borderColor: colors.border },
                  ]}
                >
                  <View style={[styles.rowText, wrap.text]}>
                    <LineText style={[styles.rowName, { color: colors.text }]}>
                      {row.name}
                    </LineText>
                    <Text style={[styles.rowSub, { color: colors.muted }]}>
                      {APPROVE_TEXT.notDeliveredHint}
                    </Text>
                  </View>
                  <DashedRing color={colors.scoreUnsetFg} />
                </View>
              ))}
            </View>
          </>
        ) : null}

        {myStamp ? (
          <>
            <Text style={[ui.kicker, styles.kicker, styles.doneKicker]}>
              {APPROVE_TEXT.yourCard}
            </Text>
            <ScorecardStatusList
              stamp={myStamp}
              ownerFullName={me.player.name}
              style={styles.statusList}
            />
          </>
        ) : null}
        {bar.fixed ? null : bottomBar}
      </ScrollView>

      {bar.fixed ? bottomBar : null}
    </View>
  );
}

/** En rad under «Du har godkjent»: navn, klokkeslett, brutto og hake. */
function ApprovedRow({
  row,
  strokes,
  last,
}: {
  row: ApproveRow;
  strokes: number | null;
  last: boolean;
}) {
  const { colors, ui } = useTheme();
  const wrap = useWrappingRow();
  return (
    <View
      style={[
        styles.row,
        wrap.row,
        last ? null : { borderBottomWidth: 1, borderBottomColor: colors.divider },
      ]}
      testID={`approve-approved-${row.key}`}
    >
      <View style={[styles.rowText, wrap.text]}>
        <LineText style={[styles.rowName, { color: colors.text }]}>
          {row.name}
        </LineText>
        <Text style={[styles.rowSub, ui.num, { color: colors.muted }]}>
          {approvedLine(formatClock(row.clock))}
        </Text>
      </View>
      <RowEnd>
        {strokes != null ? (
          <Text style={[styles.brutto, ui.num, { color: colors.text }]}>
            {strokes}{' '}
            <Text style={[styles.bruttoUnit, { color: colors.muted }]}>{APPROVE_TEXT.strokes}</Text>
          </Text>
        ) : null}
        <View
          style={[styles.disc, { backgroundColor: colors.primarySoft }]}
          accessibilityElementsHidden
          importantForAccessibility="no-hide-descendants"
        >
          <HakeIcon color={colors.primary} size={14} strokeWidth={2.4} />
        </View>
      </RowEnd>
    </View>
  );
}

/** Stempelet til kortet som ble levert sist. */
function latestDelivery(players: GameBundle['players']): string | null {
  return players.reduce<string | null>(
    (latest, { submittedAt }) =>
      submittedAt && (latest === null || Date.parse(submittedAt) > Date.parse(latest)) ? submittedAt : latest,
    null,
  );
}

/**
 * Kortets grid: hullene, slagene på kortet til `owner` og paren for tee-kjønnet
 * hens. Det ene stedet skjermen bygger et grid, så det åpne kortet og radene
 * under regner brutto likt (#2577).
 */
function gridFor(
  holes: readonly BundleHole[],
  scores: readonly LocalScore[],
  roster: readonly RosterEntry[],
  cardMode: CardMode,
  owner: RosterEntry | undefined,
): Grid {
  const byHole = owner ? cardScoresByHole(scores, roster, cardMode, owner.user_id) : new Map<number, LocalScore>();
  const teeGender = (owner?.player.teeGender ?? 'mens') as ScoringGender;
  return buildScorecardGrid({
    rows: holes.map((hole) => ({
      holeNumber: hole.holeNumber,
      par: parForPlayer(
        { mens: hole.parMens, ladies: hole.parLadies, juniors: hole.parJuniors },
        teeGender,
      ),
      strokes: byHole.get(hole.holeNumber)?.strokes ?? null,
      extra: null,
    })),
    pointsFn: null,
  });
}

// Linjeboksene har egne marger (`theme.ts`); designets luft legges oppå dem.
const INTRO_LINE = interLine(14, 20.3, { multiline: true });
const ROW_SUB_LINE = interLine(12, 15);
const DONE_TITLE_LINE = fraunces(500, 28, 33.6, { multiline: true });

const styles = StyleSheet.create({
  fill: { flex: 1 },
  pendingScroll: { flexGrow: 1, paddingBottom: 32 },
  // Designet: 4 pt under toppen, 20 pt på sidene og 14 pt ned til navnet.
  headingBlock: { paddingTop: 4, paddingHorizontal: 20, paddingBottom: 14 },
  // #2580: arrangørens utslagslinjer, med skjermens 20 pt fra kanten.
  teeShotNotice: { paddingHorizontal: 20, paddingBottom: 14 },
  // Som beskjeden på Hjem, med kortenes 16 pt fra kanten.
  swapped: {
    ...interLine(13, 18, { multiline: true }),
    fontFamily: FONTS.sans,
    borderWidth: 1,
    borderRadius: 12,
    overflow: 'hidden',
    paddingVertical: 10,
    paddingHorizontal: 12,
    marginHorizontal: 16,
    marginBottom: 14,
  },
  heading: { ...fraunces(500, 26, 31.2, { multiline: true }) },
  intro: { ...INTRO_LINE, fontFamily: FONTS.sans, marginTop: INTRO_LINE.marginTop + 4 },
  // Kortet har selv 4 pt over seg (`ScorecardGrid`), så raden tar 4 av designets 8.
  nameRow: {
    flexDirection: 'row',
    alignItems: 'baseline',
    justifyContent: 'space-between',
    gap: 12,
    paddingHorizontal: 20,
    paddingBottom: 4,
  },
  cardName: { flexShrink: 1 },
  position: { ...interLine(12, 15), fontFamily: FONTS.sansSemiBold },
  // Kortet går 8 pt ut over sidene (`ScorecardGrid`), så det står 12 pt fra kanten.
  cardWrap: { paddingHorizontal: 20 },
  // Designet: stempelet henger 36 pt under kortet her, mot 34 på scorekortet.
  stampOffset: { transform: [{ translateY: 2 }] },
  actions: { flexDirection: 'row', gap: 12, paddingHorizontal: 20 },
  action: { flex: 1, minHeight: 48, paddingVertical: 8, marginTop: 0 },
  // Med stor skrift: hele bredden hver, og høyden teksten trenger.
  actionsStacked: { flexDirection: 'column' },
  actionStacked: { minHeight: 48, paddingVertical: 8, marginTop: 0 },
  buttonDisabled: { opacity: 0.5 },
  error: { paddingHorizontal: 20, marginTop: 12 },
  kicker: { ...interLine(10, 12), paddingHorizontal: 20, paddingBottom: 8 },
  waitingKicker: { paddingTop: 22 },
  waitingList: { gap: 8, marginHorizontal: 16 },
  rowCard: { borderWidth: 1, borderRadius: 16 },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingVertical: 10,
    paddingHorizontal: 14,
    minHeight: 60,
  },
  rowText: { flexGrow: 1, flexShrink: 1, minWidth: 0 },
  rowName: { ...interLine(15, 19), fontFamily: FONTS.sansSemiBold },
  rowSub: { ...ROW_SUB_LINE, fontFamily: FONTS.sans, marginTop: ROW_SUB_LINE.marginTop + 2 },
  rowLink: { ...interLine(14, 17), fontFamily: FONTS.sansSemiBold },
  chevron: { fontSize: 18, fontFamily: FONTS.sans },
  doneScroll: { flexGrow: 1, paddingBottom: 24 },
  // Designet: 28 pt over og på sidene, 8 under, 10 mellom delene.
  doneHead: {
    alignItems: 'center',
    paddingTop: 28,
    paddingHorizontal: 28,
    paddingBottom: 8,
    gap: 10,
  },
  doneMark: {
    width: 56,
    height: 56,
    borderRadius: 28,
    alignItems: 'center',
    justifyContent: 'center',
  },
  doneTitle: {
    ...DONE_TITLE_LINE,
    marginTop: DONE_TITLE_LINE.marginTop + 4,
    textAlign: 'center',
  },
  doneLine: {
    ...interLine(15, 21.75, { multiline: true }),
    fontFamily: FONTS.sans,
    textAlign: 'center',
  },
  doneKicker: { paddingTop: 20 },
  listCard: { marginHorizontal: 16, borderWidth: 1, borderRadius: 16, overflow: 'hidden' },
  brutto: { ...fraunces(600, 17) },
  bruttoUnit: { fontSize: 12, fontFamily: FONTS.sansMedium },
  disc: {
    width: 22,
    height: 22,
    borderRadius: 11,
    alignItems: 'center',
    justifyContent: 'center',
  },
  statusList: { marginTop: 0, marginHorizontal: 20 },
  // Designet: 12 pt over, 16 på sidene og 20 under knappene, over hjem-streken.
  bottomBar: { borderTopWidth: 1, paddingTop: 12, paddingHorizontal: 16, gap: 6 },
  boardButton: { minHeight: 52, paddingVertical: 8, marginTop: 0 },
  backButton: { minHeight: 44, paddingVertical: 8, borderRadius: PILL, alignItems: 'center', justifyContent: 'center' },
  backText: { fontSize: 15, fontFamily: FONTS.sansSemiBold, textAlign: 'center' },
});
