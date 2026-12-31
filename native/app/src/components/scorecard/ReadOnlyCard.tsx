// #3113: kortet til en annen spiller, bare til lesing — tegnet ett sted.
//
// Overskriften («Kortet til …»), undertittelen, resultatlinja og det klassiske
// scorekortet under, slik Vinterliga-kortet tegnet dem (#2815). Både
// `LeagueCard.tsx` og `RoundCard.tsx` tegner kortet med denne komponenten, så
// de to ser like ut og ikke er to kopier. Tallene kommer ferdige inn.
//
// #3042 K16: tilleggene etter Kilde 16 er hver sin egenskap, så Vinterliga-
// kortet kan slå dem av hver for seg: brutto mot par (K16-1) og prikker for
// slagene på hullet (K16-2) og statistikken under kortet (K16-3). Bryteren for
// nettoprosent (K16-5) eies av kortet etter runden: det sender navnet på
// nettosummen, knappen og raden under summene inn (`net`).
import type { ReactNode } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { cardVsPar } from '../../../../../lib/scorecard/cardStats';
import type { ScorecardGrid as ScorecardGridModel } from '../../../../../lib/scorecard/scorecardGrid';
import { FONTS, fraunces, interLine, useTheme, TITLE_TEXT_CAP } from '../../theme';
import { CardStats } from './CardStats';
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
  showVsPar = false,
  strokeDots = false,
  net = null,
  showStats = false,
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
  /** K16-1: brutto mot par ved siden av bruttoen i summene. */
  showVsPar?: boolean;
  /** K16-2: prikker under par for slagene spilleren får på hullet. */
  strokeDots?: boolean;
  /** K16-5: nettosummen som knapp for bryteren. `null` = summene som før. */
  net?: { label: string; open: boolean; onToggle: () => void; panel: ReactNode } | null;
  /** K16-3: antall birdier, par, bogeyer og verre under kortet. */
  showStats?: boolean;
  /** Kortets testID; resultatlinja får `${testID}-result`. */
  testID: string;
}) {
  const { colors } = useTheme();
  return (
    <>
      <View style={styles.headingBlock}>
        <Text maxFontSizeMultiplier={TITLE_TEXT_CAP} style={[styles.heading, { color: colors.text }]} accessibilityRole="header">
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
          strokeDots={strokeDots}
          footer={
            <ScorecardTotals
              totals={grid.totals}
              showNet={showNet}
              showPoints={showPoints}
              vsPar={showVsPar ? cardVsPar(grid) : null}
              netLabel={net?.label}
              netToggle={net ? { open: net.open, onPress: net.onToggle } : null}
              netPanel={net?.panel}
            />
          }
        />
        {showStats ? <CardStats grid={grid} testID={`${testID}-stats`} /> : null}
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
