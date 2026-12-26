// #3209: «Velg hull» for en del av Byttelag. Et trykk på første og siste hull markerer
// strekket. Hull som alt har et spill, kan også velges: det nye gjelder.
import { AccessibilityInfo, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { MIXED_ROUND_HOLES } from '../../../../../lib/games/mixedRound';
import { markHole, type HoleMark } from '../../../../../lib/games/mixedRoundDraft';
import { WIZARD_TEXT } from '../../lib/formatPickCopy';
import { holesTitle, MIXED_SETUP_TEXT as TEXT } from '../../lib/mixedRoundSetupCopy';
import { fraunces, TAP, useTheme } from '../../theme';
import { Tap } from '../Tap';
import { PrimaryButton } from '../cup/round/parts';
import { MixedRoundPage } from './MixedRoundParts';

const PER_ROW = 6;
const ROWS = Array.from({ length: MIXED_ROUND_HOLES / PER_ROW }, (_, row) =>
  Array.from({ length: PER_ROW }, (_, i) => row * PER_ROW + i + 1),
);
/** Under denne bredden er rutene bare 44 brede med det smale mellomrommet. */
const NARROW = 360;

export function MixedRoundHolesPage({
  mark,
  onMark,
  onNext,
}: {
  mark: HoleMark | null;
  onMark: (mark: HoleMark) => void;
  onNext: () => void;
}) {
  const { colors } = useTheme();
  const gap = useWindowDimensions().width < NARROW ? 4 : 8;
  return (
    <MixedRoundPage
      title={TEXT.pickHoles}
      sub={TEXT.pickHolesSub}
      footer={<PrimaryButton label={WIZARD_TEXT.next} onPress={onNext} disabled={!mark} testID="mixed-next" />}
    >
      <View style={[styles.rows, { gap }]} testID="mixed-holes">
        {ROWS.map((holes) => (
          <View key={holes[0]} style={[styles.row, { gap }]}>
            {holes.map((hole) => {
              const on = mark !== null && mark.from <= hole && hole <= mark.to;
              return (
                <Tap
                  key={hole}
                  accessibilityRole="button"
                  accessibilityLabel={holesTitle({ from: hole, to: hole })}
                  accessibilityState={{ selected: on }}
                  onPress={() => {
                    const next = markHole(mark, hole);
                    onMark(next);
                    AccessibilityInfo.announceForAccessibility(holesTitle(next));
                  }}
                  style={[
                    styles.hole,
                    on
                      ? { backgroundColor: colors.primary }
                      : { backgroundColor: colors.surface, borderColor: colors.border, borderWidth: 1 },
                  ]}
                  testID={`mixed-hole-${hole}`}
                >
                  <Text style={[styles.number, { color: on ? colors.onPrimary : colors.text }]} maxFontSizeMultiplier={2}>
                    {hole}
                  </Text>
                </Tap>
              );
            })}
          </View>
        ))}
      </View>
    </MixedRoundPage>
  );
}

const styles = StyleSheet.create({
  rows: { marginTop: 14 },
  row: { flexDirection: 'row' },
  hole: { flex: 1, minHeight: TAP, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  number: fraunces(500, 18, 22),
});
