// #3113: kortet til en annen spiller, bare til lesing — tegnet ett sted.
//
// Overskriften («Kortet til …»), undertittelen, resultatlinja og det klassiske
// scorekortet under, slik Vinterliga-kortet tegnet dem (#2815). Både
// `LeagueCard.tsx` og `RoundCard.tsx` tegner kortet med denne komponenten, så
// de to ser like ut og ikke er to kopier. Tallene kommer ferdige inn.
import { StyleSheet, Text, View } from 'react-native';
import type { ScorecardGrid as ScorecardGridModel } from '../../../../../lib/scorecard/scorecardGrid';
import { FONTS, fraunces, interLine, useTheme } from '../../theme';
import { ScorecardGrid, type ScorecardRowKind } from './ScorecardGrid';
import { ScorecardTotals } from './ScorecardTotals';

export function ReadOnlyCard({
  heading,
  subtitle,
  resultLine,
  grid,
  rows,
  showNet,
  showPoints,
  testID,
}: {
  heading: string;
  subtitle: string | null;
  resultLine: string | null;
  grid: ScorecardGridModel;
  rows: ScorecardRowKind[];
  /** NETTO i summene (`showsNetTotal`). */
  showNet: boolean;
  /** POENG i summene. */
  showPoints: boolean;
  /** Kortets testID; resultatlinja får `${testID}-result`. */
  testID: string;
}) {
  const { colors } = useTheme();
  return (
    <>
      <View style={styles.headingBlock}>
        <Text style={[styles.heading, { color: colors.text }]} accessibilityRole="header">
          {heading}
        </Text>
        {subtitle ? <Text style={[styles.intro, { color: colors.muted }]}>{subtitle}</Text> : null}
        {resultLine ? (
          <Text style={[styles.intro, { color: colors.text }]} testID={`${testID}-result`}>
            {resultLine}
          </Text>
        ) : null}
      </View>

      <View style={styles.cardWrap} testID={testID}>
        <ScorecardGrid
          grid={grid}
          rows={rows}
          footer={<ScorecardTotals totals={grid.totals} showNet={showNet} showPoints={showPoints} />}
        />
      </View>
    </>
  );
}

const INTRO_LINE = interLine(14, 20.3, { multiline: true });

const styles = StyleSheet.create({
  headingBlock: { paddingTop: 4, paddingHorizontal: 20, paddingBottom: 14, gap: 4 },
  heading: { ...fraunces(500, 26, 31.2, { multiline: true }) },
  intro: { ...INTRO_LINE, fontFamily: FONTS.sans, marginTop: INTRO_LINE.marginTop + 4 },
  cardWrap: { paddingHorizontal: 20 },
});
