// #3042 K16-3: hvor mange hull som ble birdie, par, bogey og dobbeltbogey eller
// verre, under kortet etter runden. Tallet står i formen gruppen har på kortet
// (`ScoreShape`, i kortets farger), så det er lett å se at tallene stemmer med
// hullene over. Eagle eller bedre står bare når runden har en.
import { StyleSheet, Text, View } from 'react-native';
import { cardStrokeGroups, type CardStrokeGroups } from '../../../../../lib/scorecard/cardStats';
import type { ScorecardGrid } from '../../../../../lib/scorecard/scorecardGrid';
import { CARD_STATS_TEXT, cardStatsSpoken } from '../../lib/cardStatsCopy';
import { FONTS, useTheme } from '../../theme';
import { ScoreShape } from './ScoreShape';

/** Slag mot par som gir gruppens form, på et par 4. */
const SHAPE_OF: Record<keyof CardStrokeGroups, number> = { eagle: -2, birdie: -1, par: 0, bogey: 1, double: 2 };
const PAR = 4;
const ORDER: readonly (keyof CardStrokeGroups)[] = ['eagle', 'birdie', 'par', 'bogey', 'double'];

export function CardStats({ grid, testID }: { grid: ScorecardGrid; testID: string }) {
  const { colors } = useTheme();
  if (grid.totals.played === 0) return null;
  const groups = cardStrokeGroups(grid);
  const shown = ORDER.filter((key) => key !== 'eagle' || groups.eagle > 0);
  return (
    <View style={styles.row} accessible accessibilityLabel={cardStatsSpoken(groups, shown)} testID={testID}>
      {shown.map((key) => (
        <View key={key} style={styles.item} testID={`${testID}-${key}`}>
          <ScoreShape strokes={PAR + SHAPE_OF[key]} par={PAR} display={groups[key]} size={30} toned tonedNumber />
          <Text style={[styles.label, { color: colors.muted }]} numberOfLines={2}>
            {CARD_STATS_TEXT.labels[key]}
          </Text>
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', paddingTop: 18, gap: 4 },
  item: { flex: 1, alignItems: 'center', gap: 6 },
  label: { fontSize: 12, lineHeight: 15, fontFamily: FONTS.sansMedium, textAlign: 'center' },
});
