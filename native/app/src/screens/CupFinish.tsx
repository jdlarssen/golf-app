// #2752: avslutte kamper og hele cupen, det nettets `CupActionsSection` gir. Hva som
// står i veien, står øverst: sidepoeng stenger knappen, og kamper uten levering gjør
// den til «Avslutt likevel». Skjermen regner ingenting selv: alt kommer fra
// `GET /api/cup/[id]/manage`, og vakta er kjernen på serveren. Peer-godkjenningen
// slakkes aldri. Alt krever nett.
import { useFocusEffect } from '@react-navigation/native';
import { useCallback, useRef, useState } from 'react';
import { ActivityIndicator, ScrollView, StyleSheet, Text, View } from 'react-native';
import { Tap } from '../components/Tap';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import type { AppCupFinishMatch, AppCupManageView } from '../../../../lib/cup/appCupManageView';
import { fetchCupManage, finishCup, finishCupMatch } from '../data/cupManage';
import { backTo, openOrReturn } from '../lib/backTo';
import { useLeaveWhenFocused } from '../lib/useLeaveWhenFocused';
import { CUP_TEXT, matchesSummary } from '../lib/cupCopy';
import { useLatestLoad } from '../lib/useLatestLoad';
import { useOnResume } from '../lib/useOnResume';
import { useReadAloud } from '../lib/useReadAloud';
import { queueGuardText, queueSyncingLabel } from '../lib/teeShotsCopy';
import { isQueueBlocked, useQueueGate } from '../lib/useQueueGate';
import {
  FINISH_APP_TEXT,
  FINISH_TEXT,
  MANAGE_APP_TEXT,
  cupFinishFailureText,
  finishTextOf,
  manageLoadFailureText,
  matchFinishFailureText,
  matchesFinishLines,
  missingAwardsLine,
  undecidedText,
  unstartedText,
} from '../lib/cupManageCopy';
import { formatMessage } from '../lib/kavalkadeCopy';
import type { ScreenProps } from '../navigation';
import { FONTS, fraunces, interLine, TAP, useTheme, withAlpha, TITLE_TEXT_CAP } from '../theme';

const isNetFailure = (reason: string) => reason === 'network' || reason === 'offline';
const labelOf = (match: AppCupFinishMatch) => match.label ?? CUP_TEXT.matchFallback;

export function CupFinish({ route, navigation }: ScreenProps<'CupFinish'>) {
  const { colors, ui } = useTheme();
  const insets = useSafeAreaInsets();
  const { cupId } = route.params;
  const [view, setView] = useState<AppCupManageView | null>(null);
  const [failure, setFailure] = useState<string | null>(null);
  // Kampen slik den var da spørsmålet kom, så siden står også når kampen er borte fra lista.
  const [confirming, setConfirming] = useState<AppCupFinishMatch | null>(null);
  const [busy, setBusy] = useState(false);
  // `busy` is drawn one render late; the ref stops a second tap before that.
  const sending = useRef(false);
  /** Telefonen våknet mens et trykk ble sendt. Hentingen venter, så den ikke kaster svaret etter trykket. */
  const wokeWhileSending = useRef(false);
  const leaveWhenFocused = useLeaveWhenFocused(navigation);
  const [error, setError] = useState<{ text: string; net: boolean } | null>(null);
  const [matchDone, setMatchDone] = useState<string | null>(null);

  const latest = useLatestLoad();
  const shown = useRef(false);
  /** `afterSend`: hentingen ventet på et trykk. Svaret på trykket er nytt, så linja om nettet står mens cupen er i gang. */
  const load = useCallback(async ({ woke = false, afterSend = false } = {}) => {
    const token = latest.begin();
    const result = await fetchCupManage(cupId);
    if (!latest.isCurrent(token)) return result.ok ? result.view : null;
    if (result.ok) {
      shown.current = true;
      setView(result.view);
      setFailure(null);
      // Nå er det nett. Andre feil står.
      if (!afterSend || result.view.status !== 'active') setError((was) => (was?.net ? null : was));
      return result.view;
    }
    const gone = result.reason === 'not_found' || result.reason === 'not_manager';
    // Våknet telefonen uten svar, står skjermen. Her finnes ingen «Prøv igjen», så skjermen står til neste henting.
    if (woke && shown.current && !gone) return null;
    if (gone) {
      shown.current = false;
      setView(null);
    }
    setFailure(result.reason);
    return null;
  }, [cupId, latest]);

  // K11-2a (#3042): avslutningen låser kortene i kampene som pågår. Et slag i
  // telefonens kø for en av dem avvises etterpå og er tapt, så knappene venter
  // til det er sendt. Én kamp venter bare på sine egne. Står før fokus-effekten
  // under: lista lastes på nytt der.
  const { counts: queueCountsFor, confirmClear } = useQueueGate(
    view ? view.finish.activeMatches.map((match) => match.gameId) : null,
  );

  useOnResume(
    useCallback(() => {
      if (sending.current) wokeWhileSending.current = true;
      else void load({ woke: true });
    }, [load]),
  );
  useFocusEffect(
    useCallback(() => {
      void load();
    }, [load]),
  );

  const listed = view?.finish.activeMatches.find((match) => match.gameId === confirming?.gameId);
  // Mens trykket er underveis, kan kampen være borte fordi du selv avslutter den. Svaret sier hva som gjelder.
  const active = listed ?? (busy ? confirming : null);
  const matchGone = confirming !== null && active === null;
  // Bare det som står på skjermen, leses opp.
  const shownText = matchGone ? matchFinishFailureText('not_active') : (error?.text ?? null);
  useReadAloud(view === null ? null : shownText);

  if (view === null && failure === null) {
    return (
      <View style={ui.centered} testID="cup-finish-loading">
        <ActivityIndicator color={colors.primary} />
        <Text style={ui.muted}>{MANAGE_APP_TEXT.loading}</Text>
      </View>
    );
  }
  if (view === null) {
    const final = failure === 'not_found' || failure === 'not_manager';
    return (
      <View style={ui.centered} testID="cup-finish-failed">
        <Text style={[styles.failure, { color: final ? colors.text : colors.danger }]}>
          {manageLoadFailureText(failure ?? 'load_failed')}
        </Text>
        {final ? null : (
          <Tap
            onPress={() => void load()}
            accessibilityRole="button"
            style={[styles.retry, { borderColor: colors.primary }]}
            testID="cup-finish-retry"
          >
            <Text style={[styles.retryText, { color: colors.primary }]}>{MANAGE_APP_TEXT.retry}</Text>
          </Tap>
        )}
      </View>
    );
  }

  const stale = failure !== null;
  const { activeMatches, missingAwards, progress } = view.finish;
  const blocking = activeMatches.filter((match) => match.blocksFinish);
  const anyway = blocking.length > 0;
  const awardsOpen = missingAwards.length > 0;
  const running = view.status === 'active';
  const unstarted = unstartedText(view.finish.unstarted);
  const undecided = undecidedText(view.finish.undecided);
  const current = active ?? confirming;
  const matchUndecided = undecidedText(active?.undecided);
  const cupQueue = queueCountsFor();
  const cupQueueBlocked = isQueueBlocked(cupQueue);
  const cupQueueSyncing = cupQueue != null && cupQueueBlocked;

  const leave = () => backTo(navigation, 'CupManage', { cupId });

  const sent = () => {
    sending.current = false;
    if (!wokeWhileSending.current) return;
    wokeWhileSending.current = false;
    void load({ woke: true, afterSend: true });
  };

  const submitCup = async () => {
    if (sending.current) return;
    sending.current = true;
    try {
      await sendCupFinish();
    } finally {
      sent();
    }
  };

  const sendCupFinish = async () => {
    setBusy(true);
    setError(null);
    setMatchDone(null);
    // K11-2a: køen én gang til rett før kallet.
    if (!(await confirmClear())) {
      setBusy(false);
      return;
    }
    const result = await finishCup(cupId, anyway);
    if (result.ok) {
      leaveWhenFocused(() => backTo(navigation, 'Cup', { cupId, notice: 'cup_finished' }));
      return;
    }
    const fresh = await load();
    // De to første betyr at skjermen er utdatert: den nye lista sier hva som mangler.
    // Feilen navngir kampene som fortsatt pågår, som på nettet: de andre rakk det.
    // Kom bare svaret bort, sier siden alt at cupen er avsluttet.
    const done = isNetFailure(result.reason) && fresh?.status === 'finished';
    if (!done && result.reason !== 'side_awards_missing' && result.reason !== 'matches_not_submitted') {
      const left = fresh?.finish.activeMatches ?? activeMatches;
      setError({ text: cupFinishFailureText(result.reason, left.map(labelOf).join(', ')), net: isNetFailure(result.reason) });
    }
    setBusy(false);
  };

  const submitMatch = async (match: AppCupFinishMatch) => {
    if (sending.current) return;
    sending.current = true;
    try {
      await sendMatchFinish(match);
    } finally {
      sent();
    }
  };

  const sendMatchFinish = async (match: AppCupFinishMatch) => {
    setBusy(true);
    setError(null);
    if (!(await confirmClear({ gameId: match.gameId }))) {
      setBusy(false);
      return;
    }
    const result = await finishCupMatch(cupId, match.gameId, match.blocksFinish);
    if (result.ok) {
      setConfirming(null);
      setMatchDone(finishTextOf(match).matchFinished);
    }
    await load();
    if (!result.ok && result.reason !== 'not_all_submitted') {
      setError({ text: matchFinishFailureText(result.reason), net: isNetFailure(result.reason) });
    }
    setBusy(false);
  };

  if (current !== null) {
    const matchQueue = queueCountsFor({ gameId: current.gameId });
    const matchQueueBlocked = isQueueBlocked(matchQueue);
    const matchQueueSyncing = matchQueue != null && matchQueueBlocked;
    return (
      <ScrollView
        contentContainerStyle={[styles.scroll, { backgroundColor: colors.bg, paddingBottom: insets.bottom + 24 }]}
        testID="cup-finish-match-screen"
      >
        <View style={styles.head}>
          <Text maxFontSizeMultiplier={TITLE_TEXT_CAP} style={[styles.title, { color: colors.text }]} accessibilityRole="header" testID="cup-finish-match-title">
            {formatMessage(FINISH_APP_TEXT.matchHeading, { match: labelOf(current) })}
          </Text>
          <Text style={[styles.line, { color: colors.muted }]}>
            {current.side1} {CUP_TEXT.mot} {current.side2}
          </Text>
        </View>
        {active ? null : <Note text={matchFinishFailureText('not_active')} testID="cup-finish-match-gone" />}
        {active?.blocksFinish ? (
          <Warning
            text={formatMessage(finishTextOf(current).matchNotSubmitted, { match: labelOf(current) })}
            testID="cup-finish-match-missing"
          />
        ) : null}
        {active?.matchesOnIt ? (
          <Note text={matchesFinishLines(active.matchesOnIt).join(' ')} testID="cup-finish-match-matches" />
        ) : null}
        {matchUndecided ? <Warning text={matchUndecided} testID="cup-finish-match-undecided" /> : null}
        {active && error ? (
          <Text style={[styles.error, { color: colors.danger }]} testID="cup-finish-error">
            {error.text}
          </Text>
        ) : null}
        {active && matchQueueSyncing ? (
          <Text style={[styles.line, { color: colors.muted }]} testID="cup-finish-match-queue-guard">
            {queueGuardText(matchQueue)}
          </Text>
        ) : null}
        <View style={styles.actions}>
          {active ? (
            <Tap
              accessibilityRole="button"
              disabled={busy || stale || matchQueueBlocked}
              style={[
                ui.button,
                active.blocksFinish ? { backgroundColor: colors.danger } : null,
                stale || matchQueueBlocked ? styles.dimmed : null,
              ]}
              onPress={() => void submitMatch(active)}
              testID="cup-finish-match-submit"
            >
              <Text style={ui.buttonText}>
                {busy
                  ? FINISH_APP_TEXT.matchPending
                  : matchQueueSyncing
                    ? queueSyncingLabel(matchQueue)
                    : active.blocksFinish
                      ? FINISH_TEXT.anywayButton
                      : finishTextOf(active).matchButton}
              </Text>
            </Tap>
          ) : null}
          <Tap
            accessibilityRole="button"
            disabled={busy}
            style={ui.buttonSecondary}
            onPress={() => {
              setConfirming(null);
              setError(null);
            }}
            testID="cup-finish-match-cancel"
          >
            <Text style={ui.buttonSecondaryText}>{active ? FINISH_APP_TEXT.cancel : FINISH_APP_TEXT.back}</Text>
          </Tap>
        </View>
      </ScrollView>
    );
  }

  return (
    <ScrollView
      contentContainerStyle={[styles.scroll, { backgroundColor: colors.bg, paddingBottom: insets.bottom + 24 }]}
      testID="cup-finish-screen"
    >
      <View style={styles.head}>
        <Text maxFontSizeMultiplier={TITLE_TEXT_CAP} style={[styles.title, { color: colors.text }]} accessibilityRole="header" testID="cup-finish-name">
          {view.name}
        </Text>
        <Text style={[styles.line, { color: colors.muted }]} testID="cup-finish-progress">
          {matchesSummary(progress)}
        </Text>
      </View>

      {stale ? <Note text={FINISH_APP_TEXT.stale} testID="cup-finish-stale" /> : null}
      {matchDone ? <Note text={matchDone} testID="cup-finish-match-done" /> : null}
      {error ? (
        <Text style={[styles.error, { color: colors.danger }]} testID="cup-finish-error">
          {error.text}
        </Text>
      ) : null}

      {view.status === 'finished' ? <Note text={FINISH_TEXT.alreadyFinished} testID="cup-finish-already" /> : null}
      {view.status === 'draft' ? <Note text={FINISH_APP_TEXT.notRunning} testID="cup-finish-not-running" /> : null}

      {running && awardsOpen ? (
        <View testID="cup-finish-awards-missing">
          <Warning
            text={formatMessage(FINISH_TEXT.sideAwardsHint, { awards: missingAwardsLine(missingAwards) })}
            testID="cup-finish-awards-hint"
          />
          {stale ? null : (
            <Tap
              accessibilityRole="button"
              onPress={() => openOrReturn(navigation, 'CupSideAwards', { cupId })}
              style={styles.link}
              testID="cup-finish-open-awards"
            >
              <Text style={[styles.linkText, { color: colors.primary }]}>{FINISH_APP_TEXT.registerLink}</Text>
            </Tap>
          )}
        </View>
      ) : null}
      {running && anyway ? (
        <Warning
          text={formatMessage(FINISH_TEXT.notSubmitted, { matches: blocking.map(labelOf).join(', ') })}
          testID="cup-finish-not-submitted"
        />
      ) : null}

      {running && undecided ? <Warning text={undecided} testID="cup-finish-undecided" /> : null}
      {running && unstarted ? <Note text={unstarted} testID="cup-finish-unstarted" /> : null}

      {running && activeMatches.length > 0 ? (
        <View testID="cup-finish-active">
          <Text accessibilityRole="header" style={[styles.heading, { color: colors.muted }]}>
            {FINISH_APP_TEXT.activeHeading}
          </Text>
          {activeMatches.map((match) => (
            <View
              key={match.gameId}
              style={[styles.row, { backgroundColor: colors.surface, borderColor: colors.border }]}
              testID={`cup-finish-match-${match.gameId}`}
            >
              <View style={styles.text}>
                <Text style={[styles.label, { color: colors.muted }]}>{labelOf(match)}</Text>
                <Text style={[styles.names, { color: colors.text }]}>
                  {match.side1} <Text style={[styles.mot, { color: colors.muted }]}>{CUP_TEXT.mot}</Text> {match.side2}
                </Text>
                <Text style={[styles.small, { color: colors.muted }]}>
                  {match.blocksFinish ? CUP_TEXT.matchInProgress : CUP_TEXT.matchScorecardsSubmitted}
                </Text>
              </View>
              {stale ? null : (
                <Tap
                  accessibilityRole="button"
                  accessibilityLabel={`${finishTextOf(match).matchLink}: ${labelOf(match)}`}
                  disabled={busy}
                  onPress={() => {
                    setConfirming(match);
                    setMatchDone(null);
                    setError(null);
                  }}
                  style={styles.link}
                  testID={`cup-finish-open-match-${match.gameId}`}
                >
                  <Text style={[styles.linkText, { color: colors.primary }]}>{finishTextOf(match).matchLink}</Text>
                </Tap>
              )}
            </View>
          ))}
        </View>
      ) : null}

      {running && cupQueueSyncing ? (
        <Text style={[styles.line, { color: colors.muted }]} testID="cup-finish-queue-guard">
          {queueGuardText(cupQueue)}
        </Text>
      ) : null}
      <View style={styles.actions}>
        {running ? (
          <Tap
            accessibilityRole="button"
            disabled={busy || awardsOpen || stale || cupQueueBlocked}
            style={[
              ui.button,
              anyway ? { backgroundColor: colors.danger } : null,
              awardsOpen || stale || cupQueueBlocked ? styles.dimmed : null,
            ]}
            onPress={() => void submitCup()}
            testID="cup-finish-submit"
          >
            <Text style={ui.buttonText}>
              {busy
                ? anyway
                  ? FINISH_TEXT.anywayPending
                  : FINISH_TEXT.pending
                : cupQueueSyncing
                  ? queueSyncingLabel(cupQueue)
                  : anyway
                    ? FINISH_TEXT.anywayButton
                    : FINISH_TEXT.button}
            </Text>
          </Tap>
        ) : null}
        <Tap
          accessibilityRole="button"
          disabled={busy}
          style={ui.buttonSecondary}
          onPress={leave}
          testID="cup-finish-cancel"
        >
          <Text style={ui.buttonSecondaryText}>{FINISH_APP_TEXT.cancel}</Text>
        </Tap>
      </View>
    </ScrollView>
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

function Warning({ text, testID }: { text: string; testID: string }) {
  const { colors } = useTheme();
  return (
    <View
      style={[
        styles.note,
        { backgroundColor: withAlpha(colors.accent, 0.14), borderColor: withAlpha(colors.accent, 0.5) },
      ]}
      testID={testID}
    >
      <Text style={[styles.noteText, { color: colors.text }]}>{text}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  scroll: { flexGrow: 1, paddingHorizontal: 16 },
  head: { paddingTop: 10, gap: 6, paddingBottom: 8 },
  title: { ...fraunces(500, 26, 30, { multiline: true }) },
  line: { ...interLine(13, 18, { multiline: true }), fontFamily: FONTS.sans },
  note: { borderWidth: 1, borderRadius: 12, paddingVertical: 10, paddingHorizontal: 12, marginTop: 4, marginBottom: 8 },
  noteText: { ...interLine(13, 18, { multiline: true }), fontFamily: FONTS.sans },
  error: { ...interLine(13, 18, { multiline: true }), fontFamily: FONTS.sans, paddingTop: 4 },
  heading: { fontSize: 12, fontFamily: FONTS.sansSemiBold, marginTop: 12, marginBottom: 6 },
  row: {
    minHeight: TAP,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingVertical: 8,
    paddingHorizontal: 12,
    borderRadius: 14,
    borderWidth: 1,
    marginBottom: 8,
  },
  text: { flex: 1, gap: 2 },
  label: { fontSize: 12, fontFamily: FONTS.sansSemiBold },
  names: { ...fraunces(500, 15, 20, { multiline: true }) },
  mot: { fontSize: 12, fontFamily: FONTS.sans },
  small: { ...interLine(12, 16, { multiline: true }), fontFamily: FONTS.sans },
  link: { minHeight: TAP, justifyContent: 'center' },
  linkText: { fontSize: 13, fontFamily: FONTS.sansMedium, textDecorationLine: 'underline' },
  actions: { paddingTop: 14, gap: 8 },
  dimmed: { opacity: 0.45 },
  failure: { ...interLine(15, 21, { multiline: true }), fontFamily: FONTS.sans, textAlign: 'center' },
  retry: { minHeight: TAP, justifyContent: 'center', paddingHorizontal: 20, borderWidth: 1, borderRadius: 22 },
  retryText: { fontSize: 15, fontFamily: FONTS.sansSemiBold, textAlign: 'center' },
});
