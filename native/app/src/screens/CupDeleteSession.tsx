// #2752: bekreftelsen før en økt i uttaket slettes. Destruktive flyter har egen skjerm, og
// knappen sto rett under «Prøv igjen» (eierens svar 02.11). Er økta avdekket imens, sier
// serveren nei. En økt som alt er borte, er det du ville.
import { useCallback, useEffect, useRef, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { Tap } from '../components/Tap';
import type { AppCupLineupSession } from '../../../../lib/cup/appCupLineupView';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { deleteCupLineupSession, fetchCupLineup } from '../data/cupSetup';
import { backTo } from '../lib/backTo';
import { useLatestLoad } from '../lib/useLatestLoad';
import { useLeaveWhenFocused } from '../lib/useLeaveWhenFocused';
import { useOnReturn } from '../lib/useOnReturn';
import { useReadAloud } from '../lib/useReadAloud';
import { DELETE_TEXT, SESSION_DELETE_TEXT } from '../lib/cupDeleteCopy';
import { FORMAT_LABELS } from '../lib/cupGenerateCopy';
import { LINEUP_TEXT, lineupFailureText } from '../lib/cupLineupCopy';
import { formatMessage } from '../lib/kavalkadeCopy';
import type { ScreenProps } from '../navigation';
import { FONTS, fraunces, interLine, useTheme, TITLE_TEXT_CAP } from '../theme';
import { SearchScrollView } from '../components/KeyboardInset';
import { NoticeText } from '../components/NoticeText';

const DELIVERED_TEXT = [
  SESSION_DELETE_TEXT.deliveredNone,
  SESSION_DELETE_TEXT.deliveredOne,
  SESSION_DELETE_TEXT.deliveredBoth,
] as const;

/** Hvor mange lag som har levert uttaket i økta. */
export const deliveredTeams = (session: AppCupLineupSession) =>
  session.teams.filter((team) => team.submittedAt !== null).length as 0 | 1 | 2;

export function CupDeleteSession({ route, navigation }: ScreenProps<'CupDeleteSession'>) {
  const { colors, ui } = useTheme();
  const insets = useSafeAreaInsets();
  const { cupId, sessionId, format, slotCount, delivered } = route.params;
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  /** Beskjeden kom da appen våknet, og ikke etter et trykk. */
  const [byItself, setByItself] = useState(false);
  useReadAloud(error);
  const sending = useRef(false);
  const leaveWhenFocused = useLeaveWhenFocused(navigation);

  // Tallet fra tavla kan være gammelt, så serveren svarer før knappen virker. Er økta alt
  // borte, står tallet: slettingen er da det du ville.
  const [count, setCount] = useState(delivered);
  const [answered, setAnswered] = useState(false);
  const read = useCallback(async () => {
    const result = await fetchCupLineup(cupId);
    if (!result.ok) return result;
    const session = result.view.sessions.find((one) => one.id === sessionId);
    return { ok: true as const, count: session ? deliveredTeams(session) : null };
  }, [cupId, sessionId]);
  // Tallet som står på skjermen når knappen virker. Før det er ingen endring å si fra om.
  const shown = useRef<number | null>(null);
  useEffect(() => {
    shown.current = answered ? count : null;
  });
  const latest = useLatestLoad();
  const load = useCallback(async () => {
    if (sending.current) return;
    const token = latest.begin();
    const now = await read();
    if (!latest.isCurrent(token)) return;
    if (now.ok && now.count !== null) {
      setCount(now.count);
      if (shown.current !== null && shown.current !== now.count) {
        setByItself(true);
        setError(SESSION_DELETE_TEXT.deliveredChanged);
      }
    }
    // Serveren svarte. Da er linja om nettet over. Andre beskjeder står.
    if (now.ok) setError((was) => (was === lineupFailureText('network') ? null : was));
    setAnswered(true);
  }, [latest, read]);
  useOnReturn(load);

  const leave = () => backTo(navigation, 'CupLineup', { cupId });

  const submit = async () => {
    if (sending.current) return;
    sending.current = true;
    setBusy(true);
    setByItself(false);
    setError(null);
    // Et eldre svar skal ikke bytte tallet mens du svarer på det.
    latest.begin();
    const now = await read();
    const changed = now.ok && now.count !== null && now.count !== count;
    if (!now.ok || changed) {
      if (now.ok) setCount(now.count ?? count);
      setError(now.ok ? SESSION_DELETE_TEXT.deliveredChanged : lineupFailureText(now.reason));
      sending.current = false;
      setBusy(false);
      return;
    }
    const result = await deleteCupLineupSession(cupId, sessionId);
    sending.current = false;
    if (result.ok) {
      // The session is gone: the button stays locked, and a screen opened on
      // top stays in front until you come back here.
      leaveWhenFocused(leave);
      return;
    }
    setError(lineupFailureText(result.reason));
    setBusy(false);
  };

  return (
    <SearchScrollView
      contentContainerStyle={[styles.scroll, { backgroundColor: colors.bg, paddingBottom: insets.bottom + 24 }]}
      testID="cup-delete-session-screen"
    >
      <Text maxFontSizeMultiplier={TITLE_TEXT_CAP} style={[styles.title, { color: colors.text }]} accessibilityRole="header">
        {SESSION_DELETE_TEXT.heading}
      </Text>
      <Text style={[styles.body, { color: colors.text }]} testID="cup-delete-session-what">
        {`${FORMAT_LABELS[format]}: ${formatMessage(LINEUP_TEXT.slotSummary, { count: slotCount })}`}
      </Text>
      <View style={[styles.box, { backgroundColor: colors.surface, borderColor: colors.border }]}>
        <Text style={[styles.small, { color: colors.text }]} testID="cup-delete-session-delivered">
          {DELIVERED_TEXT[count]}
        </Text>
        <Text style={[styles.small, { color: colors.text }]}>{SESSION_DELETE_TEXT.noMatches}</Text>
        <Text style={[styles.small, { color: colors.muted }]}>{DELETE_TEXT.irreversibleNote}</Text>
      </View>

      <View style={styles.actions}>
        <Tap
          accessibilityRole="button"
          accessibilityState={{ disabled: busy || !answered }}
          disabled={busy || !answered}
          style={[ui.button, { backgroundColor: colors.danger }, answered ? null : styles.waiting]}
          onPress={() => void submit()}
          testID="cup-delete-session-submit"
        >
          <Text style={ui.buttonText}>{busy ? DELETE_TEXT.pending : SESSION_DELETE_TEXT.button}</Text>
        </Tap>
        <Tap
          accessibilityRole="button"
          disabled={busy}
          style={ui.buttonSecondary}
          onPress={leave}
          testID="cup-delete-session-cancel"
        >
          <Text style={ui.buttonSecondaryText}>{DELETE_TEXT.cancel}</Text>
        </Tap>
      </View>

      {/* Under knappene: beskjeden kan komme når appen våkner, og da skal ikke «Slett økten» flytte seg. */}
      {error ? (
        <NoticeText still={byItself} style={[styles.error, { color: colors.danger }]} testID="cup-delete-session-error">
          {error}
        </NoticeText>
      ) : null}
    </SearchScrollView>
  );
}

const styles = StyleSheet.create({
  scroll: { flexGrow: 1, paddingHorizontal: 16, paddingTop: 10, gap: 8 },
  title: { ...fraunces(500, 26, 30, { multiline: true }), marginBottom: 4 },
  body: { ...interLine(15, 21, { multiline: true }), fontFamily: FONTS.sans },
  box: { borderWidth: 1, borderRadius: 12, paddingVertical: 12, paddingHorizontal: 14, gap: 6, marginTop: 4 },
  small: { ...interLine(13, 18, { multiline: true }), fontFamily: FONTS.sans },
  error: { ...interLine(13, 18, { multiline: true }), fontFamily: FONTS.sans, marginTop: 4 },
  actions: { paddingTop: 14, gap: 8 },
  waiting: { opacity: 0.6 },
});
