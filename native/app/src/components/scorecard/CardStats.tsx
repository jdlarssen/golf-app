// #3042 K16-3: hvor mange hull som ble birdie, par, bogey og dobbeltbogey eller
// verre, under kortet etter runden. Tallet står i formen gruppen har på kortet
// (`ScoreShape`, i kortets farger), så det er lett å se at tallene stemmer med
// hullene over. Eagle eller bedre står bare når runden har en.
import { StyleSheet, Text, View } from 'react-native';
import { cardStrokeGroups, type CardStrokeGroups } from '../../../../../lib/scorecard/cardStats';
import type { ScorecardGrid } from '../../../../../lib/scorecard/scorecardGrid';
import { CARD_STATS_TEXT, cardStatsSpoken } from '../../lib/cardStatsCopy';
import { useStackedText } from '../../lib/useStackedText';
import { FONTS, useTheme } from '../../theme';
import { ScoreShape } from './ScoreShape';

/** Slag mot par som gir gruppens form, på et par 4. */
const SHAPE_OF: Record<keyof CardStrokeGroups, number> = { eagle: -2, birdie: -1, par: 0, bogey: 1, double: 2 };
const PAR = 4;
const ORDER: readonly (keyof CardStrokeGroups)[] = ['eagle', 'birdie', 'par', 'bogey', 'double'];

export function CardStats({ grid, testID }: { grid: ScorecardGrid; testID: string }) {
  const { colors } = useTheme();
  // Med fem grupper er hver bare 50–60 pt bred, og med stor skrift deles ordene midt i.
  const stacked = useStackedText();
  if (grid.totals.played === 0) return null;
  const groups = cardStrokeGroups(grid);
  const shown = ORDER.filter((key) => key !== 'eagle' || groups.eagle > 0);
  return (
    <View style={stacked ? styles.list : styles.row} accessible accessibilityLabel={cardStatsSpoken(groups, shown)} testID={testID}>
      {shown.map((key) => (
        <View key={key} style={stacked ? styles.line : styles.item} testID={`${testID}-${key}`}>
          <ScoreShape strokes={PAR + SHAPE_OF[key]} par={PAR} display={groups[key]} size={30} toned tonedNumber />
          <Text style={[styles.label, stacked && styles.beside, { color: colors.muted }]}>{CARD_STATS_TEXT.shown[key]}</Text>
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', paddingTop: 18, gap: 4 },
  item: { flex: 1, alignItems: 'center', gap: 6 },
  list: { flexDirection: 'column', paddingTop: 18, gap: 8 },
  line: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  label: { fontSize: 12, lineHeight: 15, fontFamily: FONTS.sansMedium, textAlign: 'center' },
  beside: { flexShrink: 1, textAlign: 'left' },
});
