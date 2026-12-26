// #3199 (tegningen «Hullsiden»): linja under hullnummeret i en minicup. Til
// venstre hvem du møter og hvordan matchen står, til høyre hva som venter på
// hull 10, eller den andre matchen. Ordene velges i `lib/leaderboard/miniCupText.ts`.
// Byttelag (#3209) har den samme linja, med ordene fra `mixedRoundText.ts`.
import { StyleSheet, Text, View } from 'react-native';
import { spokenText, type MiniCupHoleLine } from '../../../../../lib/leaderboard/miniCupText';
import { useStackedText } from '../../lib/useStackedText';
import { FONTS, fraunces, interLine, useTheme } from '../../theme';
import { HOLE_TEXT_CAP } from './holeTextCap';

export function MiniCupLine({
  line,
  testID = 'mini-cup-line',
}: {
  line: MiniCupHoleLine;
  testID?: string;
}) {
  const { colors, hole } = useTheme();
  // Med stor tekst går høyre del ned på egen linje.
  const stacked = useStackedText();
  const muted = { color: colors.muted };
  return (
    <View
      accessible
      accessibilityLabel={[line.title, line.sub?.replace(/\.$/, '').replace('\n', ', '), line.side?.join(' ')]
        .filter((part) => part != null)
        .map(spokenText)
        .join('. ')}
      style={[
        styles.row,
        stacked && styles.stacked,
        { borderBottomWidth: hole.borderW, borderBottomColor: colors.border },
      ]}
      testID={testID}
    >
      <View style={stacked ? null : styles.main}>
        <Text maxFontSizeMultiplier={HOLE_TEXT_CAP} style={[styles.title, { color: colors.text }]}>
          {line.title}
        </Text>
        {line.sub ? (
          <Text maxFontSizeMultiplier={HOLE_TEXT_CAP} style={[styles.sub, muted]}>
            {line.sub}
          </Text>
        ) : null}
      </View>
      {line.side ? (
        <Text
          maxFontSizeMultiplier={HOLE_TEXT_CAP}
          style={[styles.side, muted, stacked ? styles.sideStacked : styles.sideBeside]}
          testID={`${testID}-side`}
        >
          {line.side.join(stacked ? ' ' : '\n')}
        </Text>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  row: {
    minHeight: 62,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingTop: 9,
    paddingHorizontal: 20,
    paddingBottom: 10,
  },
  stacked: { flexDirection: 'column', alignItems: 'stretch', gap: 4 },
  main: { flex: 1 },
  title: { ...fraunces(500, 20, 25, { multiline: true }) },
  sub: { ...interLine(13, 18, { multiline: true }), fontFamily: FONTS.sans },
  side: { ...interLine(12, 16, { multiline: true }), fontFamily: FONTS.sans, textAlign: 'right' },
  sideStacked: { textAlign: 'left' },
  // Lange navn brytes her, ikke i tittelen: `flexShrink` alene deler ikke bredden slik.
  sideBeside: { maxWidth: '45%' },
});
