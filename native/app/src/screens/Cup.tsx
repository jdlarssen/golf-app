// #2752: cup-rommet i appen, det nettets `/cup/[id]` og `/cup/[id]/resultater`
// viser på ett sted.
//
// Mens cupen pågår: poengmålet, «3 av 8 matcher spilt» og kampene, dine først.
// Ingen poeng og ingen vinner: eieren vil at resultatet kommer når cupen avsluttes
// (#1468, og eierens svar igjen 01.11). Ruta sender dem ikke heller. Når cupen er
// ferdig, står resultatene her (`CupResults`). Unntaket er en bygget runde (#3174):
// der sender ruta stillingen mens den spilles, og `CupLiveMatches` viser den.
//
// Alt kommer fra `GET /api/cup/[id]` (`data/cup.ts`). Skjermen henter ved hvert
// fokus og når du drar ned. Ingen lagring på disk i v1, som ligaen: uten nett står
// det skjermen alt har hentet, med en merknad; uten noe hentet står feilen med
// «Prøv igjen». Selve kampene virker uten nett som andre spill.
import { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, RefreshControl, StyleSheet, Text, View } from 'react-native';
import { Tap } from '../components/Tap';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import type { AppCupMatch, AppCupView } from '../../../../lib/cup/appCupView';
import { CupMatchRow } from '../components/cup/CupMatchRow';
import { CupLiveMatches, CupLiveSideAwards } from '../components/cup/CupLiveMatches';
import { CupResultLine, CupResults, TeamScores } from '../components/cup/CupResults';
import { ChevronIcon } from '../components/icons/Icons';
import { StatusPill } from '../components/league/LeaguePills';
import { fetchCup, type CupLoadFailure } from '../data/cup';
import { startCup } from '../data/cupSetup';
import { openOrReturn } from '../lib/backTo';
import { useLatestLoad } from '../lib/useLatestLoad';
import { useOnReturn } from '../lib/useOnReturn';
import {
  CUP_APP_TEXT,
  CUP_TEXT,
  cupStatusLabel,
  describeCupLoadFailure,
  matchesSummary,
  pointsHeader,
} from '../lib/cupCopy';
import { LINKS_TEXT } from '../lib/cupLinksCopy';
import { FINISH_TEXT, MANAGE_APP_TEXT } from '../lib/cupManageCopy';
import { playerCountLine, SETUP_APP_TEXT } from '../lib/cupSetupCopy';
import { DELETE_TEXT } from '../lib/cupDeleteCopy';
import { FORMAT_LABELS, GENERATE_TEXT, START_TEXT, startFailureText } from '../lib/cupGenerateCopy';
import { LINEUP_ROOM_TEXT } from '../lib/cupLineupCopy';
import { cupLiveModel, pointsHeaderWithTotal } from '../lib/cupLive';
import { formatMessage } from '../lib/kavalkadeCopy';
import { ROUND_TEXT } from '../lib/roundSetupCopy';
import { useMarkVisitRead } from '../lib/useMarkVisitRead';
import type { ScreenProps } from '../navigation';
import { useSession } from '../session';
import { FONTS, PILL, fraunces, interLine, TAP, useTheme, TITLE_TEXT_CAP } from '../theme';
import { SearchScrollView } from '../components/KeyboardInset';
import { NoticeText } from '../components/NoticeText';

export function Cup(props: ScreenProps<'Cup'>) {
  // Et varsel om en annen cup bytter bare parameteren på den åpne skjermen. Nøkkelen
  // gir et nytt rom, så én cup aldri står under en annens id.
  return <CupRoom key={props.route.params.cupId} {...props} />;
}

function CupRoom({ route, navigation }: ScreenProps<'Cup'>) {
  const { colors, ui } = useTheme();
  const insets = useSafeAreaInsets();
  const { cupId, notice } = route.params;
  const { userId } = useSession();
  // #2201: det du åpner, er lest: varslene om start, avdekking og resultat.
  useMarkVisitRead('cup', cupId);
  useMarkVisitRead('cupResults', cupId);
  const [view, setView] = useState<AppCupView | null>(null);
  const [failure, setFailure] = useState<CupLoadFailure | null>(null);
  const [loading, setLoading] = useState(true);
  const [pulling, setPulling] = useState(false);
  const [starting, setStarting] = useState(false);
  const [startError, setStartError] = useState<string | null>(null);
  // Knappen er deaktivert først når `starting` er tegnet. Refen stopper trykk nummer to før det.
  const sending = useRef(false);

  const latest = useLatestLoad();
  const load = useCallback(async () => {
    const token = latest.begin();
    setLoading(true);
    const result = await fetchCup(cupId);
    if (!latest.isCurrent(token)) return;
    if (result.ok) {
      setView(result.view);
      setFailure(null);
    } else {
      // Borte for deg: det skjermen hadde, skal ikke komme tilbake uten nett.
      if (result.reason === 'not_found') setView(null);
      setFailure(result.reason);
    }
    setLoading(false);
    setPulling(false);
  }, [cupId, latest]);

  useOnReturn(load);

  // Kvitteringen og et nei på starten, nullstilt når siden mister fokus.
  useEffect(
    () =>
      navigation.addListener('blur', () => {
        navigation.setParams({ notice: undefined });
        setStartError(null);
      }),
    [navigation],
  );

  const start = useCallback(async () => {
    if (sending.current) return;
    sending.current = true;
    setStarting(true);
    setStartError(null);
    const result = await startCup(cupId);
    sending.current = false;
    setStarting(false);
    if (result.ok) navigation.setParams({ notice: 'cup_started' });
    else setStartError(startFailureText(result.reason));
    // Også etter et nei: gikk svaret tapt, er cupen allerede i gang, og rommet skal vise det.
    void load();
  }, [cupId, load, navigation]);

  const onPull = useCallback(() => {
    setPulling(true);
    void load();
  }, [load]);

  if (view === null && failure === null) {
    return (
      <View style={ui.centered} testID="cup-loading">
        <ActivityIndicator color={colors.primary} />
        <Text style={ui.muted}>{CUP_APP_TEXT.loading}</Text>
      </View>
    );
  }
  if (view === null) {
    return <CupLoadFailed reason={failure ?? 'load_failed'} retrying={loading} onRetry={() => void load()} />;
  }

  const stale = failure !== null;
  // #3174: en bygget runde viser matchene for seg, og stillingen mens den spilles.
  const live = cupLiveModel(view);
  const score = view.results ? null : (view.live?.score ?? null);
  const listed = live ? live.others : view.matches;
  const mine = listed.filter((match) => match.mine);
  const rest = listed.filter((match) => !match.mine);
  const finished = view.results !== null;
  const draft = view.status === 'draft';
  // Matchene i en bygget runde åpner tavla. «Send resultatet til gjesten» står på rundens
  // side, så arrangøren trenger en vei til den for hver gruppe.
  const finishedRounds =
    finished && view.canManage && !stale
      ? (live?.groups ?? []).filter(({ rows }) => rows.some(({ match }) => match.canOpen)).map(({ group }) => group)
      : [];
  // En rad eller boksen for laguttaket står rett over lagenes poeng.
  const rowAbove = (!stale && (view.canManage || view.lineup.door !== null)) || view.lineup.revealed !== null;
  const header = finished
    ? null
    : live && view.pointsToWin !== null
      ? pointsHeaderWithTotal(view.pointsToWin)
      : pointsHeader(view.pointsToWin, view.status);
  const openMatch = (match: AppCupMatch) => {
    if (match.canOpen) {
      openOrReturn(navigation, 'GameHome', { gameId: match.gameId });
      return;
    }
    openBoard(match);
  };
  const openBoard = (match: AppCupMatch) =>
    openOrReturn(navigation, 'CupMatchBoard', {
      cupId,
      gameId: match.gameId,
      label: match.label ?? CUP_TEXT.matchFallback,
      names: `${match.side1} ${CUP_TEXT.mot} ${match.side2}`,
    });
  // Matchene i en bygget runde føres på rundekortet, så veien inn er tavla. Før
  // runden er det ingen tavle å åpne.
  const liveOpen = (match: AppCupMatch) => {
    if (match.status === 'notStarted') return undefined;
    if (match.canOpen) return () => openOrReturn(navigation, 'Leaderboard', { gameId: match.gameId });
    return match.boardOpen ? () => openBoard(match) : undefined;
  };

  return (
    <SearchScrollView
      contentContainerStyle={[styles.scroll, { backgroundColor: colors.bg, paddingBottom: insets.bottom + 24 }]}
      refreshControl={<RefreshControl refreshing={pulling} onRefresh={onPull} tintColor={colors.primary} />}
      testID="cup-screen"
    >
      <View style={styles.head}>
        <Text maxFontSizeMultiplier={TITLE_TEXT_CAP} style={[styles.title, { color: colors.text }]} accessibilityRole="header" testID="cup-name">
          {view.name}
        </Text>
        {view.results ? (
          <CupResultLine results={view.results} />
        ) : (
          <View style={styles.pill}>
            <StatusPill label={cupStatusLabel(view.status)} live={view.status === 'active'} />
          </View>
        )}
        {header ? (
          <Text style={[styles.line, { color: colors.muted }]} testID="cup-points-to-win">
            {header}
          </Text>
        ) : null}
        {finished ? null : (
          <Text style={[styles.line, live ? styles.lineTight : null, { color: colors.muted }]} testID="cup-progress">
            {matchesSummary(view.progress)}
          </Text>
        )}
      </View>

      {notice === 'cup_finished' ? <Note text={FINISH_TEXT.finishedNotice} testID="cup-notice" /> : null}
      {notice === 'cup_started' ? <Note text={START_TEXT.started} testID="cup-notice" /> : null}
      {notice === 'matches_generated' ? <Note text={START_TEXT.matchesGenerated} testID="cup-notice" /> : null}
      {notice === 'links_off' ? <Note text={`${START_TEXT.matchesGenerated} ${ROUND_TEXT.linksOff}`} testID="cup-notice" /> : null}
      {notice === 'matches_changed' ? <Note text={GENERATE_TEXT.matchesChanged} testID="cup-notice" /> : null}
      {notice === 'round_changed' ? <Note text={ROUND_TEXT.changed} testID="cup-notice" /> : null}
      {stale ? <Note text={CUP_APP_TEXT.stale} testID="cup-stale" /> : null}
      {view.selfWithdrawn ? <Note text={CUP_TEXT.withdrawnBanner} testID="cup-self-withdrawn" /> : null}
      {draft && view.canManage && !stale ? (
        <>
          <Door
            text={SETUP_APP_TEXT.continueDoor}
            onPress={() => openOrReturn(navigation, 'CreateCup', { cupId })}
            testID="cup-open-setup"
          />
          <Door
            text={SETUP_APP_TEXT.playersDoor}
            sub={playerCountLine(view.participantCount ?? 0, null)}
            onPress={() => openOrReturn(navigation, 'CupParticipants', { cupId, cupName: view.name })}
            testID="cup-open-players"
          />
          <Door
            text={ROUND_TEXT.door}
            onPress={() => openOrReturn(navigation, 'CupGenerate', { cupId })}
            testID="cup-open-generate"
          />
        </>
      ) : null}
      {/* Et utkast uten kamper har ingenting å styre ennå. */}
      {view.canManage && !stale && (!draft || view.matches.length > 0) ? (
        <Door
          text={MANAGE_APP_TEXT.roomLink}
          onPress={() => openOrReturn(navigation, 'CupManage', { cupId })}
          testID="cup-open-manage"
        />
      ) : null}
      {/* #3174: en runde bygget av matcher har én føringslenke per gruppe, også før start. */}
      {view.canManage && !stale && !finished && (view.live?.groups.length ?? 0) > 0 ? (
        <Door
          text={LINKS_TEXT.title}
          sub={LINKS_TEXT.doorSub}
          onPress={() => openOrReturn(navigation, 'CupScoringLinks', { cupId, cupName: view.name, draft })}
          testID="cup-open-links"
        />
      ) : null}
      {draft && view.canManage && !stale ? (
        <StartCup
          canStart={view.matches.length >= 2}
          built={(view.live?.groups.length ?? 0) > 0}
          starting={starting}
          error={startError}
          onStart={() => void start()}
        />
      ) : null}
      {view.lineup.door && !stale ? (
        <Door
          text={view.lineup.door.kind === 'organizer' ? LINEUP_ROOM_TEXT.organizerDoor : LINEUP_ROOM_TEXT.captainDoor}
          sub={
            view.lineup.door.kind === 'organizer'
              ? formatMessage(LINEUP_ROOM_TEXT.organizerDoorSub, { count: view.lineup.door.sessionCount })
              : LINEUP_ROOM_TEXT.captainDoorSub
          }
          onPress={() => openOrReturn(navigation, 'CupLineup', { cupId })}
          testID="cup-open-lineup"
        />
      ) : null}
      {view.lineupPending && !view.lineup.door ? <Note text={CUP_APP_TEXT.lineupPending} testID="cup-lineup-pending" /> : null}
      {view.lineup.revealed ? (
        <View style={[styles.revealed, { backgroundColor: colors.surface, borderColor: colors.border }]} testID="cup-lineup-revealed">
          <Text style={[styles.revealedTitle, { color: colors.text }]}>{LINEUP_ROOM_TEXT.revealedTitle}</Text>
          <Text style={ui.muted}>
            {formatMessage(LINEUP_ROOM_TEXT.revealedBody, {
              format: FORMAT_LABELS[view.lineup.revealed.format],
              count: view.lineup.revealed.slotCount,
            })}
          </Text>
        </View>
      ) : null}

      {view.results || (score && view.status === 'active') ? (
        <View style={rowAbove ? styles.scoresBelowRow : undefined} testID="cup-scores">
          {view.results ? <CupResults view={view} results={view.results} userId={userId} /> : null}
          {score && view.status === 'active' ? (
            <TeamScores
              names={[view.team1Name, view.team2Name]}
              points={[score.team1, score.team2]}
              compact={live?.many}
              live
            />
          ) : null}
        </View>
      ) : null}
      {!finished && !stale && !score ? (
        <Text style={[styles.pending, { color: colors.muted }]} testID="cup-results-pending">
          {CUP_TEXT.resultsPending}
        </Text>
      ) : null}

      {view.matches.length === 0 ? (
        <>
          <Heading text={CUP_TEXT.matchesHeading} />
          <Note text={CUP_TEXT.noMatches} testID="cup-no-matches" />
        </>
      ) : null}
      {live && live.groups.length > 0 ? (
        <CupLiveMatches
          model={live}
          open={liveOpen}
          onOpenCard={(gameId) => openOrReturn(navigation, 'GameHome', { gameId })}
        />
      ) : null}
      {finishedRounds.length > 0 ? (
        <View style={styles.roundDoors}>
          {finishedRounds.map((group) => (
            <Door
              key={group.gameId}
              text={formatMessage(CUP_APP_TEXT.roundDoor, { group: group.label })}
              sub={group.guestResult ? CUP_APP_TEXT.roundDoorGuests : undefined}
              onPress={() => openOrReturn(navigation, 'GameHome', { gameId: group.gameId })}
              testID={`cup-open-round-${group.gameId}`}
            />
          ))}
        </View>
      ) : null}
      {view.sideAwards ? (
        <CupLiveSideAwards
          awards={view.sideAwards}
          teamName={(team) => (team === 1 ? view.team1Name : view.team2Name)}
        />
      ) : null}
      {mine.length > 0 ? (
        <View testID="cup-my-matches">
          <Heading text={CUP_APP_TEXT.mineHeading} />
          {mine.map((match) => (
            <CupMatchRow key={match.gameId} match={match} onOpen={() => openMatch(match)} />
          ))}
        </View>
      ) : null}
      {rest.length > 0 ? (
        <View testID="cup-other-matches">
          <Heading text={mine.length > 0 ? CUP_APP_TEXT.restHeading : CUP_TEXT.matchesHeading} />
          {rest.map((match) => (
            <CupMatchRow key={match.gameId} match={match} onOpen={() => openMatch(match)} />
          ))}
        </View>
      ) : null}

      {view.canWithdrawSelf && !stale ? (
        <Tap
          accessibilityRole="button"
          onPress={() => openOrReturn(navigation, 'CupWithdraw', { cupId })}
          style={[styles.quiet, { backgroundColor: colors.surface, borderColor: colors.border }]}
          testID="cup-withdraw-self"
        >
          <Text style={[styles.quietText, { color: colors.text }]}>{CUP_TEXT.withdrawSelfLink}</Text>
        </Tap>
      ) : null}

      {draft && view.canManage && !stale ? (
        <Tap
          accessibilityRole="button"
          onPress={() => openOrReturn(navigation, 'CupDelete', { cupId })}
          style={[styles.quiet, { backgroundColor: colors.surface, borderColor: colors.border }]}
          testID="cup-open-delete"
        >
          <Text style={[styles.quietText, { color: colors.danger }]}>{DELETE_TEXT.link}</Text>
        </Tap>
      ) : null}
    </SearchScrollView>
  );
}

function Door({ text, sub, onPress, testID }: { text: string; sub?: string; onPress: () => void; testID: string }) {
  const { colors } = useTheme();
  return (
    <Tap
      accessibilityRole="button"
      onPress={onPress}
      style={[styles.doorRow, { backgroundColor: colors.surface, borderColor: colors.border }]}
      testID={testID}
    >
      <View style={styles.doorBody}>
        <Text style={[styles.doorText, { color: colors.text }]}>{text}</Text>
        {sub ? <Text style={[styles.doorSub, { color: colors.muted }]}>{sub}</Text> : null}
      </View>
      <ChevronIcon direction="right" color={colors.primary} size={16} strokeWidth={2} />
    </Tap>
  );
}

function Heading({ text }: { text: string }) {
  const { colors } = useTheme();
  return (
    <Text accessibilityRole="header" style={[styles.heading, { color: colors.muted }]}>
      {text}
    </Text>
  );
}

function Note({ text, testID }: { text: string; testID: string }) {
  const { colors } = useTheme();
  return (
    <View style={[styles.note, { backgroundColor: colors.surface, borderColor: colors.border }]} testID={testID}>
      <Text style={[styles.noteText, { color: colors.muted }]}>{text}</Text>
    </View>
  );
}

function StartCup({
  canStart,
  built,
  starting,
  error,
  onStart,
}: {
  canStart: boolean;
  /** En runde bygget av matcher. En vanlig match kan fortsatt endres på nettet. */
  built: boolean;
  starting: boolean;
  error: string | null;
  onStart: () => void;
}) {
  const { colors, ui } = useTheme();
  const disabled = !canStart || starting;
  return (
    <View style={styles.start}>
      <Tap
        accessibilityRole="button"
        accessibilityState={{ disabled, busy: starting }}
        disabled={disabled}
        style={[ui.button, disabled && styles.startDimmed]}
        onPress={onStart}
        testID="cup-start"
      >
        <Text style={ui.buttonText}>{starting ? START_TEXT.pending : START_TEXT.button}</Text>
      </Tap>
      {canStart && !built ? null : (
        <Text style={ui.muted} testID={canStart ? 'cup-start-locks' : 'cup-start-hint'}>
          {canStart ? START_TEXT.locks : START_TEXT.hint}
        </Text>
      )}
      {error ? (
        <NoticeText style={[styles.startError, { color: colors.danger }]} testID="cup-start-error">
          {error}
        </NoticeText>
      ) : null}
    </View>
  );
}

function CupLoadFailed({
  reason,
  retrying,
  onRetry,
}: {
  reason: CupLoadFailure;
  retrying: boolean;
  onRetry: () => void;
}) {
  const { colors, ui } = useTheme();
  const text = describeCupLoadFailure(reason);
  return (
    <View style={ui.centered} testID={reason === 'not_found' ? 'cup-not-found' : 'cup-load-failed'}>
      <Text style={[styles.failure, { color: reason === 'not_found' ? colors.text : colors.danger }]}>{text}</Text>
      {reason === 'not_found' ? null : (
        <Tap
          onPress={onRetry}
          accessibilityRole="button"
          style={[styles.retry, { borderColor: colors.primary }]}
          testID="cup-retry"
        >
          <Text style={[styles.retryText, { color: colors.primary }]}>
            {retrying ? CUP_APP_TEXT.retrying : CUP_APP_TEXT.retry}
          </Text>
        </Tap>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  revealed: { borderWidth: 1, borderRadius: 14, padding: 12, gap: 4, marginTop: 8 },
  revealedTitle: { ...fraunces(500, 18, 24) },
  start: { gap: 6, marginTop: 12 },
  startDimmed: { opacity: 0.45 },
  startError: { ...interLine(13, 18, { multiline: true }), fontFamily: FONTS.sans },
  scroll: { flexGrow: 1, paddingHorizontal: 16 },
  head: { paddingTop: 10, gap: 6, paddingBottom: 8 },
  title: { ...fraunces(500, 26, 30, { multiline: true }) },
  pill: { flexDirection: 'row' },
  line: { ...interLine(13, 18, { multiline: true }), fontFamily: FONTS.sans },
  // #3174 (tegning 7): linjene om poeng og matcher står tett.
  lineTight: { marginTop: -6 },
  pending: { ...interLine(12, 16, { multiline: true }), fontFamily: FONTS.sans, paddingTop: 4 },
  note: { borderWidth: 1, borderRadius: 12, paddingVertical: 10, paddingHorizontal: 12, marginTop: 4, marginBottom: 4 },
  noteText: { ...interLine(13, 18, { multiline: true }), fontFamily: FONTS.sans },
  heading: { fontSize: 12, fontFamily: FONTS.sansSemiBold, marginTop: 16, marginBottom: 6 },
  // Lagboksene har 4 selv; 4 til gir radenes 8.
  scoresBelowRow: { marginTop: 4 },
  roundDoors: { marginTop: 12 },
  doorRow: {
    minHeight: TAP,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingVertical: 10,
    paddingHorizontal: 12,
    borderRadius: 14,
    borderWidth: 1,
    marginTop: 8,
  },
  doorBody: { flex: 1, gap: 2 },
  doorText: { fontSize: 14, fontFamily: FONTS.sansMedium },
  doorSub: { ...interLine(12, 16), fontFamily: FONTS.sans },
  quiet: { minHeight: TAP, alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderRadius: PILL, marginTop: 18 },
  quietText: { fontSize: 13, fontFamily: FONTS.sansMedium, textAlign: 'center' },
  failure: { ...interLine(15, 21, { multiline: true }), fontFamily: FONTS.sans, textAlign: 'center' },
  retry: { minHeight: TAP, justifyContent: 'center', paddingHorizontal: 20, borderWidth: 1, borderRadius: 22 },
  retryText: { fontSize: 15, fontFamily: FONTS.sansSemiBold, textAlign: 'center' },
});
