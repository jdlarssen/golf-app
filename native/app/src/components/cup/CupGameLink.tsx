// #2752: «Se cupen» på spillets side, som `CupStandingsLink` på nettet.
import { StyleSheet, Text } from 'react-native';
import { Tap } from '../Tap';
import { CUP_TEXT } from '../../lib/cupCopy';
import { FONTS, TAP, useTheme } from '../../theme';
import { ChevronIcon } from '../icons/Icons';

export function CupGameLink({
  onPress,
  label = CUP_TEXT.gameLink,
  testID = 'open-cup',
}: {
  onPress: () => void;
  /** #3174: samme rad for «Scorekort» på et rundekort. */
  label?: string;
  testID?: string;
}) {
  const { colors } = useTheme();
  return (
    <Tap
      onPress={onPress}
      accessibilityRole="button"
      style={[styles.row, { backgroundColor: colors.surface, borderColor: colors.border }]}
      testID={testID}
    >
      <Text style={[styles.text, { color: colors.text }]}>{label}</Text>
      <ChevronIcon direction="right" color={colors.primary} size={16} strokeWidth={2} />
    </Tap>
  );
}

const styles = StyleSheet.create({
  row: {
    minHeight: TAP,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingVertical: 10,
    paddingHorizontal: 12,
    borderRadius: 14,
    borderWidth: 1,
  },
  text: { flex: 1, fontSize: 14, fontFamily: FONTS.sansMedium },
});
