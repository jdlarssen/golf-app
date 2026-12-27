// #2752: kapteinuttaket, det nettets `CupLineupRoom` og `CupLineupBoard` gir. Arrangøren ser
// begge lag og styrer øktene. Kapteinen ser og fyller sitt eget. Hemmeligheten står på
// serveren: motstanderens plasser kommer som `slots: null`, så appen har dem ikke.
//
// Alt krever nett. Etter hver handling leses tavla på nytt, også etter et nei: gikk svaret
// tapt, står handlingen kanskje likevel, og skjermen skal vise det som faktisk er.
import { useFocusEffect } from '@react-navigation/native';
import { useCallback, useRef, useState } from 'react';
import { ActivityIndicator, ScrollView, StyleSheet, Text, View } from 'react-native';
import { Tap } from '../components/Tap';
import type { AppCupLineupView } from '../../../../lib/cup/appCupLineupView';
import { Note } from '../components/create/primitives';
import { OpenSessionCard, PlannedCountCard } from '../components/cup/lineup/LineupForms';
import { LineupSessionCard, type LineupActions } from '../components/cup/lineup/LineupSessionCard';
import { KEYBOARD_SCROLL_PROPS, useBottomInsetUnlessKeyboard, useKeyboardGuard } from '../components/KeyboardInset';
import {
  fetchCupLineup,
  openCupLineupSession,
  retryCupLineupReveal,
  setCupPlannedMatchCount,
  submitCupLineup,
  unlockCupLineup,
  type CupSetupResult,
} from '../data/cupSetup';
import { openOrReturn } from '../lib/backTo';
import { LINEUP_TEXT, lineupFailureText, lineupLoadFailureText } from '../lib/cupLineupCopy';
import { SETUP_APP_TEXT, setupLoadFailureText } from '../lib/cupSetupCopy';
import { useLatestLoad } from '../lib/useLatestLoad';
import { useOnResume } from '../lib/useOnResume';
import { useReadAloud } from '../lib/useReadAloud';
import type { ScreenProps } from '../navigation';
import { FONTS, interLine, TAP, useTheme } from '../theme';
import { deliveredTeams } from './CupDeleteSession';

/** Hvilken knapp siste handling kom fra: feilen skal stå der (#2087). */
type Target = { sessionId: string | null; team: 1 | 2 | null; form: 'planned' | 'open' | null };

export function CupLineup({ route, navigation }: ScreenProps<'CupLineup'>) {
  const { colors, ui } = useTheme();
  const bottomInset = useBottomInsetUnlessKeyboard();
  const keyboardGuard = useKeyboardGuard();
  const { cupId } = route.params;
  const [view, setView] = useState<AppCupLineupView | null>(null);
  const [failure, setFailure] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [target, setTarget] = useState<Target>({ sessionId: null, team: null, form: null });
  // Knappen er deaktivert først når `busy` er tegnet. Refen stopper trykk nummer to før det.
  const sending = useRef(false);

  const latest = useLatestLoad();
  const load = useCallback(async () => {
    const token = latest.begin();
    const result = await fetchCupLineup(cupId);
    if (!latest.isCurrent(token)) return;
    if (result.ok) {
      setView(result.view);
      setFailure(null);
    } else {
      if (result.reason === 'not_found' || result.reason === 'not_allowed') setView(null);
      setFailure(result.reason);
    }
  }, [cupId, latest]);

  useReadAloud(error);
  useOnResume(load);
  useFocusEffect(
    useCallback(() => {
      void load();
      // En gammel feil skal ikke stå igjen når du kommer tilbake fra spillerlista.
      return () => setError(null);
    }, [load]),
  );

  const run = async (next: Target, call: () => Promise<CupSetupResult>) => {
    if (sending.current) return;
    sending.current = true;
    setBusy(true);
    setError(null);
    setTarget(next);
    const result = await call();
    if (!result.ok) setError(lineupFailureText(result.reason));
    await load();
    sending.current = false;
    setBusy(false);
  };

  /** Har en annen endret antallet, vises det nye, og ingenting lagres. Er det ditt eget tall, kom svaret bare ikke fram. */
  const savePlanned = async (value: string): Promise<CupSetupResult> => {
    const now = await fetchCupLineup(cupId);
    const known = [view?.plannedMatchCount, Number(value)];
    if (!now.ok) return now;
    if (!known.includes(now.view.plannedMatchCount)) {
      // Også om hentingen etterpå feiler: feltet og neste sammenligning skal ha det nye tallet.
      setView(now.view);
      return { ok: false, reason: 'planned_changed' };
    }
    return setCupPlannedMatchCount(cupId, value);
  };

  if (view === null && failure === null) {
    return (
      <View style={ui.centered} testID="cup-lineup-loading">
        <ActivityIndicator color={colors.primary} />
        <Text style={ui.muted}>{SETUP_APP_TEXT.loading}</Text>
      </View>
    );
  }
  if (view === null) {
    const final = failure === 'not_found' || failure === 'not_allowed';
    return (
      <View style={ui.centered} testID="cup-lineup-failed">
        <Text style={[styles.failure, { color: final ? colors.text : colors.danger }]}>
          {lineupLoadFailureText(failure ?? 'load_failed')}
        </Text>
        {final ? null : <RetryButton onPress={() => void load()} />}
      </View>
    );
  }

  const organizer = view.role === 'organizer';
  // Vektede cuper har ikke noe «først til X», så de slipper spørsmålet og sperren (#1902).
  const needsPlanned = view.hasDefaultWeights && view.plannedMatchCount === null;
  // Økta kan være borte (slettet et annet sted). Da er toppen det eneste stedet igjen.
  const errorOnCard = error !== null && target.sessionId !== null && view.sessions.some((s) => s.id === target.sessionId);
  const plannedShown = organizer && view.bothCaptains && view.hasDefaultWeights;
  const openShown = organizer && view.bothCaptains;
  // Knappene står under brettet, så et nei øverst ville ikke synes uten å rulle.
  const errorOnForm = error !== null && ((target.form === 'planned' && plannedShown) || (target.form === 'open' && openShown));

  const actions: LineupActions = {
    onSubmit: (sessionId, team, slots) => {
      // Et avdekket uttak kan ikke låses opp igjen: med tastaturet oppe for et annet
      // felt på siden lukker første trykk bare tastaturet.
      if (keyboardGuard()) return;
      void run({ sessionId, team, form: null }, () => submitCupLineup(cupId, sessionId, team, slots));
    },
    onUnlock: (sessionId, team) => void run({ sessionId, team, form: null }, () => unlockCupLineup(cupId, sessionId, team)),
    onRetry: (sessionId) => void run({ sessionId, team: null, form: null }, () => retryCupLineupReveal(cupId, sessionId)),
    onDelete: (sessionId) => {
      const session = view.sessions.find((s) => s.id === sessionId);
      if (!session) return;
      openOrReturn(navigation, 'CupDeleteSession', {
        cupId,
        sessionId,
        format: session.format,
        slotCount: session.slotCount,
        delivered: deliveredTeams(session),
      });
    },
  };

  return (
    <ScrollView
      {...KEYBOARD_SCROLL_PROPS}
      contentContainerStyle={[ui.scroll, { paddingBottom: 20 + bottomInset }]}
      testID="cup-lineup-screen"
    >
      <Text style={ui.title}>{LINEUP_TEXT.pageTitle}</Text>
      <Text style={ui.muted}>{organizer ? LINEUP_TEXT.subtitleOrganizer : LINEUP_TEXT.subtitleCaptain}</Text>

      {failure !== null ? (
        <View style={styles.gapTop}>
          <Note testID="cup-lineup-stale">{setupLoadFailureText(failure)}</Note>
          <RetryButton onPress={() => void load()} />
        </View>
      ) : null}

      {error !== null && !errorOnCard && !errorOnForm ? (
        <Text style={[styles.error, { color: colors.danger }]} testID="cup-lineup-error">
          {error}
        </Text>
      ) : null}

      {organizer && !view.bothCaptains ? (
        <View style={styles.gapTop}>
          <Note testID="cup-lineup-needs-captains">{LINEUP_TEXT.needsCaptains}</Note>
          {view.cupStatus === 'draft' ? (
            <Tap
              accessibilityRole="button"
              style={ui.buttonSecondary}
              onPress={() => openOrReturn(navigation, 'CupParticipants', { cupId })}
              testID="cup-lineup-open-players"
            >
              <Text style={ui.buttonSecondaryText}>{SETUP_APP_TEXT.playersDoor}</Text>
            </Tap>
          ) : null}
        </View>
      ) : null}

      {plannedShown ? (
        <PlannedCountCard
          // Et tall lagret et annet sted skal ikke bli stående som det gamle i feltet.
          key={String(view.plannedMatchCount)}
          view={view}
          busy={busy}
          error={errorOnForm && target.form === 'planned' ? error : null}
          onSave={(value) => void run({ sessionId: null, team: null, form: 'planned' }, () => savePlanned(value))}
        />
      ) : null}

      {openShown ? (
        <OpenSessionCard
          view={view}
          busy={busy}
          needsPlanned={needsPlanned}
          error={errorOnForm && target.form === 'open' ? error : null}
          onOpen={(format, slotCount) =>
            void run({ sessionId: null, team: null, form: 'open' }, () => openCupLineupSession(cupId, format, slotCount))
          }
        />
      ) : null}

      <Text style={[ui.sectionTitle, styles.heading]}>{LINEUP_TEXT.sessionsHeading}</Text>
      {view.sessions.length === 0 ? (
        <Note testID="cup-lineup-empty">{organizer ? LINEUP_TEXT.emptyOrganizer : LINEUP_TEXT.emptyCaptain}</Note>
      ) : (
        view.sessions.map((session) => (
          <LineupSessionCard
            key={session.id}
            view={view}
            session={session}
            busy={busy}
            error={errorOnCard && target.sessionId === session.id ? error : null}
            errorTeam={target.team}
            actions={actions}
          />
        ))
      )}
    </ScrollView>
  );
}

function RetryButton({ onPress }: { onPress: () => void }) {
  const { colors } = useTheme();
  return (
    <Tap
      onPress={onPress}
      accessibilityRole="button"
      style={[styles.retry, { borderColor: colors.primary }]}
      testID="cup-lineup-retry"
    >
      <Text style={[styles.retryText, { color: colors.primary }]}>{SETUP_APP_TEXT.retry}</Text>
    </Tap>
  );
}

const styles = StyleSheet.create({
  failure: { ...interLine(15, 21, { multiline: true }), fontFamily: FONTS.sans, textAlign: 'center' },
  retry: { minHeight: TAP, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 20, borderWidth: 1, borderRadius: 22 },
  retryText: { fontSize: 15, fontFamily: FONTS.sansSemiBold },
  gapTop: { gap: 8, marginTop: 12 },
  heading: { marginTop: 16 },
  error: { ...interLine(13, 18, { multiline: true }), fontFamily: FONTS.sans, marginTop: 10 },
});
