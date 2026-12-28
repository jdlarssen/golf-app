// #3199 (tegningen «Raden på Hjem»): ett sluttspill for åtte eller seksten på Hjem.
import { StyleSheet, Text, View } from 'react-native';
import type { MyKnockout } from '../../../../../lib/knockout/wire';
import { spokenText } from '../../../../../lib/leaderboard/miniCupText';
import { knockoutHomeRow } from '../../lib/knockoutHome';
import { useTheme } from '../../theme';
import { text } from '../cup/round/parts';
import { ChevronIcon } from '../icons/Icons';
import { Tap } from '../Tap';

/** Tak på den største teksten, så «åttedelsfinalen» får plass på én linje på en 375-telefon. */
const TITLE_CAP = 2.2;

export function KnockoutHomeRow({ knockout, onPress }: { knockout: MyKnockout; onPress: () => void }) {
  const { colors } = useTheme();
  const { title, sub } = knockoutHomeRow(knockout);
  return (
    <Tap
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={`${title}. ${spokenText(sub)}`}
      style={[styles.row, { backgroundColor: colors.surface, borderColor: colors.border }]}
      testID={`home-knockout-${knockout.id}`}
    >
      <View style={styles.grow}>
        <Text style={[text.t18, { color: colors.text }]} maxFontSizeMultiplier={TITLE_CAP}>
          {title}
        </Text>
        <Text style={[text.p13, { color: colors.muted }]}>{sub}</Text>
      </View>
      <ChevronIcon direction="right" color={colors.primary} size={16} strokeWidth={2} />
    </Tap>
  );
}

const styles = StyleSheet.create({
  row: {
    marginTop: 8,
    minHeight: 64,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    borderWidth: 1,
    borderRadius: 16,
    paddingVertical: 12,
    paddingHorizontal: 14,
  },
  grow: { flex: 1, minWidth: 0, gap: 2 },
});
