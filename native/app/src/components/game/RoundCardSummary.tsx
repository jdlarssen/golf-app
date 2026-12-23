// #3174 (tegning 6, `3174-runde7`): toppen på spillets side når spilleren har
// mange matcher. Et enkelt kort i stedet for billetten, så matchene får plassen.
import type { ReactNode } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { holesPlayedLine } from '../../lib/roundMatchesCopy';
import { FONTS, fraunces, interLine, useTheme } from '../../theme';

export function RoundCardSummary({
  title,
  played,
  total,
  strokes,
  children,
}: {
  title: string;
  played: number;
  total: number;
  strokes: number;
  /** Knappen videre. */
  children: ReactNode;
}) {
  const { colors } = useTheme();
  return (
    <View
      style={[styles.card, { backgroundColor: colors.surface, borderColor: colors.border }]}
      testID="round-card-summary"
    >
      <View style={styles.top}>
        <View style={styles.where}>
          <Text accessibilityRole="header" style={[styles.title, { color: colors.text }]}>
            {title}
          </Text>
          <Text style={[styles.played, { color: colors.muted }]}>{holesPlayedLine(played, total)}</Text>
        </View>
        <Text style={[styles.title, { color: colors.text }]}>{`${strokes} slag`}</Text>
      </View>
      {children}
    </View>
  );
}

const styles = StyleSheet.create({
  card: { borderWidth: 1, borderRadius: 14, padding: 14, gap: 8 },
  top: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'baseline', columnGap: 12 },
  where: { flexGrow: 1, flexShrink: 1, flexBasis: 160 },
  title: { ...fraunces(500, 22, 28, { multiline: true }), fontVariant: ['tabular-nums'] },
  played: { ...interLine(13, 18, { multiline: true }), fontFamily: FONTS.sans },
});
