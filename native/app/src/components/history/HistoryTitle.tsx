// #2265: tittelen øverst i Rundedagboka og statistikken, som designlerretet
// (`Historikk-forslag`): Fraunces 30/500 med undertittelen i Inter 13 og 2 pt
// luft, blokka 6 pt under toppen og 20 pt fra kanten.
//
// Ikke `PageTitle`: den har faste linjehøyder målt mot andre artboard. Her
// står linjene i nettleserens `normal`, som designet: Fraunces 30/500 i sitt
// eget snitt (`fraunces`, 37 pt) og Inter 13 i 16 pt (`interLine`).
import { StyleSheet, Text, View } from 'react-native';
import { FONTS, fraunces, interLine, useTheme } from '../../theme';

export function HistoryTitle({
  title,
  subtitle,
  subtitleTestID,
}: {
  title: string;
  /** `' '` holder plassen mens tallet lastes. */
  subtitle?: string;
  subtitleTestID?: string;
}) {
  const { colors } = useTheme();
  return (
    <View style={styles.block}>
      <Text maxFontSizeMultiplier={DIARY_TEXT_CAP} accessibilityRole="header" style={[styles.title, { color: colors.text }]}>
        {title}
      </Text>
      {subtitle ? (
        <Text style={[styles.subtitle, { color: colors.muted }]} testID={subtitleTestID}>
          {subtitle}
        </Text>
      ) : null}
    </View>
  );
}

/** «Rundedagboka» er 213 pt bred ved 30 pt, og en liten iPhone har 335: lavere tak enn `TITLE_TEXT_CAP`. */
const DIARY_TEXT_CAP = 1.55;

const SUBTITLE_LINE = interLine(13, 16);

const styles = StyleSheet.create({
  block: { paddingTop: 6, paddingHorizontal: 20 },
  title: fraunces(500, 30),
  // Linjeboksen bruker margin over; designets 2 pt legges oppå.
  subtitle: { ...SUBTITLE_LINE, fontFamily: FONTS.sans, marginTop: SUBTITLE_LINE.marginTop + 2 },
});
