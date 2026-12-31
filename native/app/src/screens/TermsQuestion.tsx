// native/app/src/screens/TermsQuestion.tsx
// #3019: vilkårene, én gang (designlerretet, `Vilkar-15-sporsmal`). Kommer
// etter «Fullfør profilen», og for de som alt har en profil første gang etter
// oppdateringen. Samme oppsett som spørsmålet om AI-tekster: overskrift i
// Fraunces 28, brødtekst i 15, knappene 52 høye nederst.
//
// Google krever vilkår som godtas før man lager innhold andre ser, og Apple
// (1.2) krever at det står hva som ikke er lov. Det finnes ingen «senere»: uten
// ja er «Nei, logg meg ut» den andre veien.
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { StatusBarBand } from '../components/StatusBarBand';
import { Tap } from '../components/Tap';
import { PilUtIcon } from '../components/icons/Icons';
import { MODERATION_TEXT } from '../lib/moderationCopy';
import { FONTS, PILL, fraunces, interLine, useTheme, TITLE_TEXT_CAP } from '../theme';

export type TermsQuestionBusy = 'accept' | 'decline' | null;

export function TermsQuestion({
  busy,
  error,
  onAccept,
  onDecline,
  onReadAll,
}: {
  /** Knappen som jobber nå, eller `null`. */
  busy: TermsQuestionBusy;
  /** Linja over knappene når noe ikke gikk, ellers `null`. */
  error: string | null;
  onAccept: () => void;
  onDecline: () => void;
  onReadAll: () => void;
}) {
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const locked = busy !== null;

  return (
    <>
      <ScrollView
        style={{ backgroundColor: colors.bg }}
        // Tegning 15: knappene står 34 over kanten, det hjemlinja tar på en iPhone.
        contentContainerStyle={[
          styles.screen,
          { paddingTop: insets.top + 22, paddingBottom: Math.max(insets.bottom, 20) },
        ]}
        testID="terms-screen"
      >
        <View style={styles.top}>
          <Text maxFontSizeMultiplier={TITLE_TEXT_CAP} style={[styles.heading, { color: colors.text }]} accessibilityRole="header">
            {MODERATION_TEXT.termsTitle}
          </Text>
          <Text style={[styles.body, { color: colors.text }]}>{MODERATION_TEXT.termsRules}</Text>
          <Text style={[styles.body, { color: colors.text }]}>{MODERATION_TEXT.termsConsequence}</Text>
          <Text style={[styles.body, { color: colors.muted }]}>{MODERATION_TEXT.termsReport}</Text>
          <Tap
            style={styles.readAll}
            onPress={onReadAll}
            accessibilityRole="link"
            testID="terms-read-all"
          >
            <Text style={[styles.readAllText, { color: colors.primary }]}>{MODERATION_TEXT.termsReadAll}</Text>
            <PilUtIcon color={colors.primary} size={16} strokeWidth={2} />
          </Tap>
        </View>

        <View style={styles.bottom}>
          {error ? (
            <Text style={[styles.error, { color: colors.danger }]} testID="terms-error">
              {error}
            </Text>
          ) : null}
          <Tap
            style={[styles.button, { backgroundColor: colors.primary }, locked && styles.buttonOff]}
            onPress={onAccept}
            disabled={locked}
            accessibilityRole="button"
            accessibilityState={{ disabled: locked }}
            testID="terms-accept"
          >
            <Text style={[styles.buttonText, { color: colors.onPrimary }]}>
              {busy === 'accept' ? MODERATION_TEXT.termsSaving : MODERATION_TEXT.termsAccept}
            </Text>
          </Tap>
          <Tap
            style={[styles.button, styles.secondary, { borderColor: colors.border }, locked && styles.buttonOff]}
            onPress={onDecline}
            disabled={locked}
            accessibilityRole="button"
            accessibilityState={{ disabled: locked }}
            testID="terms-decline"
          >
            <Text style={[styles.buttonText, { color: colors.text }]}>
              {busy === 'decline' ? MODERATION_TEXT.termsLeaving : MODERATION_TEXT.termsDecline}
            </Text>
          </Tap>
        </View>
      </ScrollView>
      {/* Fast stripe over statuslinja når innholdet ruller under den (#1954 D3). */}
      <StatusBarBand color={colors.bg} />
    </>
  );
}

const BODY = interLine(15, 21, { multiline: true });
const HEADING = fraunces(500, 28, 32, { multiline: true });

const styles = StyleSheet.create({
  screen: { flexGrow: 1 },
  top: { paddingHorizontal: 20, gap: 14 },
  heading: { ...HEADING, marginTop: HEADING.marginTop + 6 },
  body: { ...BODY, fontFamily: FONTS.sans },
  readAll: { flexDirection: 'row', alignItems: 'center', gap: 6, minHeight: 44, alignSelf: 'flex-start' },
  readAllText: { flexShrink: 1, ...interLine(15, 21), fontFamily: FONTS.sansSemiBold },
  bottom: { marginTop: 'auto', paddingTop: 24, paddingHorizontal: 20, gap: 10 },
  error: { ...interLine(14, 19, { multiline: true }), fontFamily: FONTS.sans, textAlign: 'center' },
  button: { minHeight: 52, borderRadius: PILL, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 16 },
  secondary: { borderWidth: 1, backgroundColor: 'transparent' },
  buttonOff: { opacity: 0.45 },
  buttonText: { fontSize: 16, lineHeight: 19, fontFamily: FONTS.sansSemiBold, textAlign: 'center' },
});
