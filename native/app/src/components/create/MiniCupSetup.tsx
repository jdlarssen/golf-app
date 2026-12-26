// native/app/src/components/create/MiniCupSetup.tsx
// #3199: oppsettet av en Minicup (tegningen `oppsettet.png`): hvem som møtes i
// semifinalene, og regelen når en match ender likt. Tittelen og «Neste» er
// veiviserens. Skjermen vet ikke om veiviseren, så kompisrunden kan bruke den.
import type { ReactNode } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import {
  MINI_CUP_PLAYERS,
  MINI_CUP_TIE_RULES,
  type MiniCupTieRule,
} from '../../../../../lib/games/miniCup';
import { FOUR_SEAT_PAIRINGS, type FourSeatPairing } from '../../../../../lib/games/fourSeats';
import { MINI_CUP_SETUP_TEXT, semifinalsLine } from '../../lib/formatSetupCopy';
import { FONTS, interLine, useTheme } from '../../theme';
import { Tap } from '../Tap';

export function MiniCupSetup({
  names,
  pairing,
  tie,
  onPairing,
  onTie,
}: {
  /** Kortnavnene i listas rekkefølge. Bare med fire kan semifinalene velges. */
  names: readonly string[];
  pairing: FourSeatPairing;
  tie: MiniCupTieRule;
  onPairing: (pairing: FourSeatPairing) => void;
  onTie: (tie: MiniCupTieRule) => void;
}) {
  const { colors } = useTheme();
  return (
    <View testID="create-step-mini-cup" style={styles.root}>
      <Text style={[styles.body, styles.intro, { color: colors.muted }]}>{MINI_CUP_SETUP_TEXT.intro}</Text>

      <Question label={MINI_CUP_SETUP_TEXT.pairingLabel}>
        {names.length === MINI_CUP_PLAYERS
          ? FOUR_SEAT_PAIRINGS.map((option, i) => (
              <Option
                key={option}
                first={i === 0}
                testID={`mini-cup-pairing-${option}`}
                title={semifinalsLine(option, names)}
                selected={option === pairing}
                onPress={() => onPairing(option)}
              />
            ))
          : null}
      </Question>
      {names.length === MINI_CUP_PLAYERS ? null : (
        <Text style={[styles.hint, { color: colors.muted }]}>{MINI_CUP_SETUP_TEXT.notFourYet}</Text>
      )}

      <Question label={MINI_CUP_SETUP_TEXT.tieLabel}>
        {MINI_CUP_TIE_RULES.map((option, i) => (
          <Option
            key={option}
            first={i === 0}
            testID={`mini-cup-tie-${option}`}
            title={MINI_CUP_SETUP_TEXT.ties[option].title}
            hint={MINI_CUP_SETUP_TEXT.ties[option].hint}
            selected={option === tie}
            onPress={() => onTie(option)}
          />
        ))}
      </Question>
      <Text style={[styles.hint, styles.note, { color: colors.muted }]}>{MINI_CUP_SETUP_TEXT.tieNote}</Text>
    </View>
  );
}

/** Et spørsmål med svarene i ett kort. Uten svar å velge står bare spørsmålet. */
function Question({ label, children }: { label: string; children: ReactNode }) {
  const { colors } = useTheme();
  return (
    <>
      <Text style={[styles.label, { color: colors.text }]} accessibilityRole="header">
        {label}
      </Text>
      {children ? (
        <View
          accessibilityRole="radiogroup"
          accessibilityLabel={label}
          style={[styles.card, { backgroundColor: colors.surface, borderColor: colors.border }]}
        >
          {children}
        </View>
      ) : null}
    </>
  );
}

function Option({
  title,
  hint,
  selected,
  onPress,
  first,
  testID,
}: {
  title: string;
  hint?: string;
  selected: boolean;
  onPress: () => void;
  first: boolean;
  testID: string;
}) {
  const { colors } = useTheme();
  return (
    <Tap
      testID={testID}
      accessibilityRole="radio"
      accessibilityState={{ selected, checked: selected }}
      onPress={onPress}
      style={[styles.option, first ? null : { borderTopWidth: 1, borderTopColor: colors.divider }]}
    >
      <View style={[styles.dot, selected ? { borderColor: colors.primary, borderWidth: 6 } : { borderColor: colors.muted }]} />
      <View style={styles.optionText}>
        <Text style={[styles.body, selected && styles.chosen, { color: colors.text }]}>{title}</Text>
        {hint ? <Text style={[styles.hint, { color: colors.muted }]}>{hint}</Text> : null}
      </View>
    </Tap>
  );
}

const styles = StyleSheet.create({
  // Tegningen har alt 16 fra kanten; skjermen har 20.
  root: { marginHorizontal: -4 },
  body: { ...interLine(14, 20, { multiline: true }), fontFamily: FONTS.sans },
  chosen: { fontFamily: FONTS.sansSemiBold },
  hint: { ...interLine(13, 18, { multiline: true }), fontFamily: FONTS.sans },
  intro: { marginTop: 4 },
  note: { marginTop: 8 },
  label: { ...interLine(13, 16, { multiline: true }), fontFamily: FONTS.sansSemiBold, marginTop: 16, marginBottom: 6 },
  card: { borderWidth: 1, borderRadius: 14, overflow: 'hidden' },
  option: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 50, paddingVertical: 7, paddingHorizontal: 12 },
  optionText: { flex: 1 },
  dot: { width: 20, height: 20, borderRadius: 10, borderWidth: 1.5 },
});
