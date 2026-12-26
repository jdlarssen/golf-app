// #3044: ett spørsmål med faste svar, som ruter: en skala med et ord i hver
// ende, eller noen få valg. Samme rutenett som nettets `SurveyTiles`: fem i
// raden, seks når skalaen er lengre, tre valg ved siden av hverandre, og
// plattformene under hverandre fordi navnene er lange.
import { StyleSheet, Text, View } from 'react-native';
import type { LEAGUE_SURVEY } from '../../../../../lib/league/survey';
import { surveyEnds, surveyOptionLabel } from '../../lib/surveyCopy';
import { FONTS, TAP, interLine, useTheme } from '../../theme';
import { Tap } from '../Tap';

type TileQuestion = Exclude<(typeof LEAGUE_SURVEY.questions)[number], { kind: 'text' }>;
type Value = number | string;

function perRow(question: TileQuestion): number {
  if (question.kind === 'choice') return question.key === 'platform' ? 1 : 3;
  return question.max - question.min + 1 > 5 ? 6 : 5;
}

export function SurveyTiles({
  question,
  label,
  value,
  narrow,
  onChange,
}: {
  question: TileQuestion;
  /** Spørsmålet, som navn på gruppa. */
  label: string;
  value: Value | undefined;
  /** Smal telefon: seks i raden står tettere, så hver er minst 44 pt bred. */
  narrow: boolean;
  onChange: (value: Value) => void;
}) {
  const { colors } = useTheme();
  const isScale = question.kind === 'scale';
  const values: readonly Value[] = isScale
    ? Array.from({ length: question.max - question.min + 1 }, (_, i) => question.min + i)
    : question.options;
  const optOut = isScale ? question.optOut : undefined;
  const ends = isScale ? surveyEnds(question.key) : undefined;
  const width = perRow(question);
  const rows = Array.from({ length: Math.ceil(values.length / width) }, (_, i) =>
    values.slice(i * width, (i + 1) * width),
  );

  const tile = (option: Value) => {
    const chosen = value === option;
    // Et tall alene sier ikke hvilken vei skalaen går. Endene får ordet med.
    const end = option === values[0] ? ends?.low : option === values.at(-1) ? ends?.high : undefined;
    const text = surveyOptionLabel(option);
    return (
      // Bredden ligger på cella: rutas luft og kant ville ellers telt med, og
      // naboene flyttet seg når kanten på den valgte ble tykkere.
      <View key={option} style={styles.cell}>
        <Tap
          accessibilityRole="radio"
          accessibilityState={{ selected: chosen, checked: chosen }}
          accessibilityLabel={end ? `${text}, ${end}` : text}
          onPress={() => onChange(option)}
          style={[
            styles.tile,
            chosen
              ? { borderWidth: 2, borderColor: colors.primary, backgroundColor: colors.primarySoft }
              : { borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface },
          ]}
          testID={`survey-option-${option}`}
        >
          {/* Stor tekst krymper i ruta: et tall eller et ord deles aldri. */}
          <Text
            numberOfLines={1}
            adjustsFontSizeToFit
            style={[styles.text, chosen ? styles.chosen : null, { color: chosen ? colors.text : colors.muted }]}
          >
            {text}
          </Text>
        </Tap>
      </View>
    );
  };

  return (
    <View accessibilityRole="radiogroup" accessibilityLabel={label} testID="survey-tiles">
      <View style={styles.rows}>
        {rows.map((row, i) => (
          <View key={i} style={[styles.row, narrow && width === 6 ? styles.tight : null]}>
            {row.map(tile)}
            {/* Den siste raden fylles ut, så rutene er like brede som over. */}
            {Array.from({ length: width - row.length }, (_, j) => (
              <View key={`empty-${j}`} style={styles.cell} />
            ))}
          </View>
        ))}
      </View>
      {ends ? (
        <View style={styles.ends} importantForAccessibility="no-hide-descendants" accessibilityElementsHidden>
          <Text style={[styles.end, { color: colors.muted }]}>{ends.low}</Text>
          <Text style={[styles.end, styles.endHigh, { color: colors.muted }]}>{ends.high}</Text>
        </View>
      ) : null}
      {optOut === undefined ? null : <View style={[styles.row, styles.optOut]}>{tile(optOut)}</View>}
    </View>
  );
}

const styles = StyleSheet.create({
  rows: { gap: 8 },
  row: { flexDirection: 'row', gap: 8 },
  tight: { gap: 4 },
  cell: { flex: 1 },
  tile: {
    flexGrow: 1,
    minHeight: TAP,
    borderRadius: 12,
    paddingHorizontal: 4,
    paddingVertical: 6,
    alignItems: 'center',
    justifyContent: 'center',
  },
  text: { fontSize: 15, fontFamily: FONTS.sans, fontVariant: ['tabular-nums'], textAlign: 'center' },
  chosen: { fontFamily: FONTS.sansSemiBold },
  ends: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', columnGap: 12, marginTop: 6 },
  end: { ...interLine(12, 16, { multiline: true }), fontFamily: FONTS.sans, flexShrink: 1 },
  endHigh: { textAlign: 'right', marginLeft: 'auto' },
  optOut: { marginTop: 10 },
});
