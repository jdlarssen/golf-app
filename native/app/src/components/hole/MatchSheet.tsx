// #3174 (tegning 5, `3174-runde8`): arket med alle matchene dine på hullet.
// Hver match sier hvem som får slag, og hvordan det står. Samme ark som «Slag i
// gruppa» (`GroupStrokesSheet`): lista ruller, og knappen står fast nederst.
import { Modal, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useReduceMotion } from '../../lib/useReduceMotion';
import type { HoleMatches } from '../../lib/roundMatches';
import { useStackedText } from '../../lib/useStackedText';
import {
  ROUND_MATCH_TEXT,
  capitalized,
  sheetSubtitle,
  sheetTitle,
  standingText,
} from '../../lib/roundMatchesCopy';
import { FONTS, PILL, TAP, fraunces, interLine, sheetGrabber, sheetScrim, useTheme } from '../../theme';
import { Tap } from '../Tap';
import { useWindowInsets } from '../windowInsets';

export function MatchSheet({
  holeNumber,
  matches,
  onClose,
}: {
  holeNumber: number;
  matches: HoleMatches;
  onClose: () => void;
}) {
  const { colors, scheme } = useTheme();
  const insets = useWindowInsets();
  const reduceMotion = useReduceMotion();
  const stacked = useStackedText();
  return (
    <Modal
      visible
      transparent
      animationType={reduceMotion ? 'none' : 'slide'}
      onRequestClose={onClose}
      testID="match-sheet-modal"
    >
      <View style={styles.root}>
        <Tap
          feedback="none"
          style={[StyleSheet.absoluteFill, { backgroundColor: sheetScrim(colors, scheme) }]}
          onPress={onClose}
          accessible={false}
          testID="match-sheet-scrim"
        />
        <View
          style={[styles.sheet, { backgroundColor: colors.bg, paddingBottom: 16 + insets.bottom }]}
          accessibilityViewIsModal
          onAccessibilityEscape={onClose}
          testID="match-sheet"
        >
          <View style={[styles.grabber, { backgroundColor: sheetGrabber(scheme) }]} />
          <ScrollView style={styles.scroll} bounces={false} testID="match-sheet-scroll">
            <Text style={[styles.title, { color: colors.text }]} accessibilityRole="header">
              {sheetTitle(holeNumber)}
            </Text>
            <Text style={[styles.subtitle, { color: colors.muted }]} testID="match-sheet-subtitle">
              {sheetSubtitle(matches.through)}
            </Text>
            <View style={[styles.card, { backgroundColor: colors.surface, borderColor: colors.border }]}>
              {matches.rows.map((row, i) => {
                const result = standingText(row.standing, row.side);
                const holes = capitalized(row.holes);
                return (
                  <View
                    key={row.match.id}
                    accessible
                    accessibilityLabel={[row.type, holes, row.against, result, row.strokes].join(', ')}
                    style={[styles.row, stacked && styles.stacked, i > 0 && [styles.ruled, { borderTopColor: colors.border }]]}
                    testID={`match-sheet-row-${row.match.id}`}
                  >
                    <View style={stacked ? null : styles.what}>
                      <Text style={[styles.type, { color: colors.text }]}>
                        {row.type}
                        <Text style={[styles.holes, { color: colors.muted }]}>{` · ${holes}`}</Text>
                      </Text>
                      <Text style={[styles.small, { color: colors.muted }]}>{row.against}</Text>
                      <Text style={[styles.strokes, { color: colors.primary }]}>{row.strokes}</Text>
                    </View>
                    <Text style={[styles.result, { color: colors.primary }]}>{result}</Text>
                  </View>
                );
              })}
            </View>
          </ScrollView>
          <Tap
            accessibilityRole="button"
            onPress={onClose}
            style={[styles.close, { borderColor: colors.primary }]}
            testID="match-sheet-close"
          >
            <Text style={[styles.closeText, { color: colors.primary }]}>{ROUND_MATCH_TEXT.sheetClose}</Text>
          </Tap>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, justifyContent: 'flex-end' },
  sheet: {
    maxHeight: '90%',
    borderTopLeftRadius: 22,
    borderTopRightRadius: 22,
    paddingTop: 10,
    paddingHorizontal: 16,
    gap: 12,
  },
  grabber: { alignSelf: 'center', width: 40, height: 4, borderRadius: 2 },
  scroll: { flexGrow: 0, flexShrink: 1 },
  title: fraunces(500, 22, 28, { multiline: true }),
  subtitle: { ...interLine(14, 20, { multiline: true }), fontFamily: FONTS.sans, marginTop: 2, marginBottom: 10 },
  card: { borderWidth: 1, borderRadius: 14 },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    columnGap: 10,
    minHeight: 72,
    paddingHorizontal: 12,
    paddingVertical: 6,
  },
  ruled: { borderTopWidth: 1 },
  // Med stor tekst går stillingen ned under navnene i stedet for å klemme dem.
  stacked: { flexDirection: 'column', alignItems: 'flex-start' },
  what: { flex: 1, minWidth: 0 },
  type: { ...interLine(14, 20, { multiline: true }), fontFamily: FONTS.sansSemiBold },
  holes: { fontFamily: FONTS.sans },
  small: { ...interLine(13, 18, { multiline: true }), fontFamily: FONTS.sans },
  strokes: { ...interLine(13, 18, { multiline: true }), fontFamily: FONTS.sansSemiBold },
  result: { ...fraunces(500, 18, 24) },
  close: {
    minHeight: Math.max(48, TAP),
    borderWidth: 1,
    borderRadius: PILL,
    paddingHorizontal: 16,
    paddingVertical: 8,
    alignItems: 'center',
    justifyContent: 'center',
  },
  closeText: { ...interLine(16, 20, { multiline: true }), fontFamily: FONTS.sansSemiBold, textAlign: 'center' },
});
