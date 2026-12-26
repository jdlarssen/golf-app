// native/app/src/components/round/CoursePositionAsk.tsx
// #2464 del 3: «Står du på <bane>?» øverst på spillets hjemskjerm mens runden
// pågår. Sier spilleren «Ja, bruk posisjonen», spør telefonen om lov, og først
// da leses omtrentlig posisjon én gang og sendes til serveren, som bekrefter
// eller retter banens sted (`lib/geo/resolveCoursePosition.ts`), så været
// stemmer. Eierens svar 22.12: «Ja, bygg uendret».
//
// Kortet står bare når runden pågår i dag (`roundCanReportPosition`, serverens
// regel, men strengere: uten tee-off står kortet ikke, fordi dataene bak skjermen
// ikke har når spillet ble laget), runden ikke er en ligarunde, banen ikke er bekreftet av
// spillerne, og spilleren ikke har svart før på denne telefonen. Ligarunder står
// utenfor fordi dataene bak spillets side ikke sier om ligaen spilles i simulator;
// serveren avviser simulatorligaer uansett. Svaret huskes per bane i
// AsyncStorage: «Ikke nå», et nei fra telefonen og en sendt posisjon gir aldri
// kortet igjen for den banen. Ingen feil vises: en posisjon som ikke kom fram,
// er bare en bekreftelse som mangler, og kortet kan komme igjen neste gang.
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Location from 'expo-location';
import { useEffect, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { roundCanReportPosition } from '../../../../../lib/geo/reportWindow';
import { roundPosition } from '../../../../../lib/geo/roundPosition';
import { courseConfirmedByPlayers, sendCoursePositionReport } from '../../data/coursePositionReport';
import { COURSE_POSITION_TEXT } from '../../lib/coursePositionCopy';
import { FONTS, fraunces, interLine, useTheme } from '../../theme';
import { Tap } from '../Tap';

export const COURSE_POSITION_KEY_PREFIX = 'torny.coursePositionAsk.';

type Answer = 'sent' | 'notNow' | 'denied';

async function storedAnswer(courseId: string): Promise<string | null> {
  try {
    return await AsyncStorage.getItem(COURSE_POSITION_KEY_PREFIX + courseId);
  } catch {
    // Kan vi ikke lese svaret, spør vi ikke: heller ett spørsmål for lite enn mas.
    return 'unreadable';
  }
}

async function remember(courseId: string, answer: Answer): Promise<void> {
  try {
    await AsyncStorage.setItem(COURSE_POSITION_KEY_PREFIX + courseId, answer);
  } catch {
    // Et svar som ikke ble lagret, gir bare kortet én gang til.
  }
}

/** Telefonens omtrentlige posisjon nå, én gang og avrundet til rundt 1 km, eller `null` når den ikke kom. Aldri en gammel posisjon. */
async function approximatePosition(): Promise<{ lat: number; lng: number } | null> {
  try {
    const fix = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Low });
    return roundPosition({ lat: fix.coords.latitude, lng: fix.coords.longitude });
  } catch {
    return null;
  }
}

export function CoursePositionAsk({
  courseId,
  courseName,
  active,
  teeOffAt,
  leagueRound,
  nowMs,
}: {
  courseId: string | null;
  courseName: string | null;
  /** Runden pågår. */
  active: boolean;
  teeOffAt: string | null;
  /** Runden er en ligarunde. */
  leagueRound: boolean;
  /** Klokka testene står på. Utelatt: telefonens. */
  nowMs?: number;
}) {
  const { colors, ui } = useTheme();
  const [shown, setShown] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!active || !courseId || !courseName) return;
    // The clock is read here, not while drawing (react-hooks/purity).
    if (!roundCanReportPosition({ teeOffAt, createdAt: null, simulator: leagueRound }, nowMs ?? Date.now())) return;
    let cancelled = false;
    void (async () => {
      if ((await storedAnswer(courseId)) !== null) return;
      if ((await courseConfirmedByPlayers(courseId)) !== false) return;
      if (!cancelled) setShown(courseId);
    })();
    return () => {
      cancelled = true;
    };
  }, [active, courseId, courseName, teeOffAt, leagueRound, nowMs]);

  if (!active || !courseId || !courseName || shown !== courseId) return null;

  const hide = () => setShown(null);

  const yes = async () => {
    setBusy(true);
    try {
      const permission = await Location.requestForegroundPermissionsAsync();
      if (!permission.granted) {
        await remember(courseId, 'denied');
        return hide();
      }
      const position = await approximatePosition();
      if (!position) return hide();
      const result = await sendCoursePositionReport(courseId, position);
      if (result !== 'failed') await remember(courseId, 'sent');
      hide();
    } finally {
      setBusy(false);
    }
  };

  return (
    <View style={[styles.card, { backgroundColor: colors.surface }]} testID="course-position-ask">
      <Text style={[styles.title, { color: colors.text }]} accessibilityRole="header">
        {COURSE_POSITION_TEXT.title(courseName)}
      </Text>
      <Text style={[styles.body, { color: colors.text }]}>{COURSE_POSITION_TEXT.body}</Text>
      <Tap
        testID="course-position-yes"
        accessibilityRole="button"
        accessibilityState={{ disabled: busy, busy }}
        disabled={busy}
        onPress={() => void yes()}
        style={[ui.button, styles.button]}
      >
        <Text style={ui.buttonText}>{COURSE_POSITION_TEXT.yes}</Text>
      </Tap>
      <Tap
        testID="course-position-not-now"
        accessibilityRole="button"
        disabled={busy}
        onPress={() => {
          void remember(courseId, 'notNow');
          hide();
        }}
        style={[ui.buttonSecondary, styles.button]}
      >
        <Text style={ui.buttonSecondaryText}>{COURSE_POSITION_TEXT.notNow}</Text>
      </Tap>
    </View>
  );
}

// Samme kort som «Meld på laget ditt» (OwnTeamCard): ingen egen tegning finnes.
const styles = StyleSheet.create({
  card: { marginTop: 4, borderRadius: 18, padding: 16, gap: 12 },
  title: fraunces(500, 22),
  body: { ...interLine(15, 21.75, { multiline: true }), fontFamily: FONTS.sans },
  button: { marginTop: 0, minHeight: 52 },
});
