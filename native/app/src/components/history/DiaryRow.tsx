// #2265: én runde i Rundedagboka, som designlerretet (`Historikk-forslag`)
// tegner den: datoen til venstre (dagen i Fraunces over ukedagen), navnet og
// «Bane · Format · resultat» i midten, og plassen til høyre. Raden er minst
// 64 pt høy og åpner resultatlista.
//
// Skjermleseren leser hele raden som én setning (`diaryRowLabel`), så dato,
// tall og medaljong er skjult hver for seg.
import { StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { Tap } from '../Tap';
import { ballTitle } from '../../lib/ballTitle';
import { diaryResult, diaryRowLabel, diarySubline } from '../../lib/roundDiary';
import { formatDiaryDay } from '../../lib/homeDates';
import type { HistoryRound } from '../../lib/roundHistory';
import { FONTS, TITLE_TEXT_CAP, fraunces, interLine, useTheme } from '../../theme';
import { useStackedText } from '../../lib/useStackedText';
import { RESULT_TEXT_CAP } from '../leaderboard/resultTextCap';
import { DiaryMedallion } from './DiaryMedallion';

export function DiaryRow({
  round,
  points,
  divider,
  onPress,
}: {
  round: HistoryRound;
  /** Poengene dine når formatet teller poeng; `undefined` til de er regnet. */
  points: number | null | undefined;
  /**
   * Skillelinja under raden, inne i de 64 punktene (designets
   * `border-bottom`). Ingen under siste rad i måneden.
   */
  divider: boolean;
  onPress: () => void;
}) {
  const { colors } = useTheme();
  const { width, fontScale } = useWindowDimensions();
  const stacked = useStackedText();
  const { bracket } = round;
  const date = round.date ? new Date(round.date) : null;
  const day = date ? formatDiaryDay(date) : null;
  const result = diaryResult(round.resultSummary, round);
  const medallion = result ? <DiaryMedallion result={result} testID={`diary-result-${round.gameId}`} /> : null;

  return (
    <Tap
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={diaryRowLabel(round, points)}
      style={[
        styles.row,
        divider ? [styles.divider, { borderBottomColor: colors.divider }] : null,
      ]}
      testID={`diary-row-${round.gameId}`}
    >
      <View style={styles.date} testID={`diary-date-${round.gameId}`}>
        {day ? (
          <>
            <Text maxFontSizeMultiplier={RESULT_TEXT_CAP} style={[styles.day, { color: colors.text }]}>{day.day}</Text>
            <Text maxFontSizeMultiplier={RESULT_TEXT_CAP} style={[styles.weekday, { color: colors.muted }]}>{day.weekday}</Text>
          </>
        ) : null}
      </View>
      <View style={styles.middle} testID={`diary-text-${round.gameId}`}>
        <Text
          maxFontSizeMultiplier={TITLE_TEXT_CAP}
          style={[styles.name, { color: colors.text }]}
          numberOfLines={bracket || stacked ? undefined : 1}
        >
          {!bracket ? round.name : stacked ? round.name.replace(/ (\S+)$/, '\u00A0$1') : ballTitle(round.name, bracket, width - BESIDE_NAME, fontScale)}
        </Text>
        <Text
          style={[styles.subline, { color: colors.muted }]}
          numberOfLines={stacked ? undefined : 1}
          testID={`diary-row-line-${round.gameId}`}
        >
          {diarySubline(round, points)}
        </Text>
        {/* Ved siden av navnet tok «Du tapte 3&2» nesten hele linja med stor skrift. */}
        {stacked && medallion ? <View style={styles.below}>{medallion}</View> : null}
      </View>
      {stacked ? null : medallion}
    </Tap>
  );
}

/** Alt på raden utenom navnet: skjermens kanter, radens luft, datoen, mellomrommene og «Runde 1 av 2». */
const BESIDE_NAME = 32 + 28 + 40 + 24 + 85;

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingVertical: 10,
    paddingHorizontal: 14,
    minHeight: 64,
  },
  divider: { borderBottomWidth: 1 },
  date: { width: 40, flexShrink: 0, alignItems: 'center' },
  // Designet: Fraunces 20/600 med `line-height: 1`, som nettleseren tegner den.
  day: fraunces(600, 20, 20),
  // Inter i nettleserens `normal`: 15 = 19 pt og 12 = 15 pt.
  weekday: { ...interLine(12, 15), fontFamily: FONTS.sansSemiBold },
  middle: { flex: 1, minWidth: 0 },
  below: { marginTop: 4 },
  name: { ...interLine(15, 19), fontFamily: FONTS.sansSemiBold },
  subline: { ...interLine(12, 15), fontFamily: FONTS.sans },
});
