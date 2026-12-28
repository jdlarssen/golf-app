// #3199 (tegning A): én match hull for hull. Ordene, stillingen og hvilke hull som
// ikke teller, kommer fra `lib/knockout/matchSheet.ts`, så lista og arket sier det
// samme. Målene er tegningens.
import { ScrollView, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import type { MatchAt } from '../../../../../lib/knockout/listText';
import type { MatchSheet, MatchSheetRow } from '../../../../../lib/knockout/matchSheet';
import { spokenText } from '../../../../../lib/leaderboard/miniCupText';
import { MINI_CUP_TEXT } from '../../lib/miniCupCopy';
import { FONTS, fraunces, interLine, useTheme } from '../../theme';
import { BottomSheet, Card, PrimaryButton, text } from '../cup/round/parts';
import { keepRanges, MATCH_TITLE_CAP } from './parts';

/** Fem kolonner i bredden: med større skrift blir «Hanne 1 opp» klippet. */
const TABLE_CAP = 1.4;
/** Høyden på vinduet delt på tekststørrelsen. Under dette ruller hele arket, ikke bare hullene. */
const ROOM_FOR_FIXED = 500;

const COPY = MINI_CUP_TEXT.sheet;
const HIDDEN = { accessibilityElementsHidden: true, importantForAccessibility: 'no-hide-descendants' } as const;

export function MatchHolesSheet({
  sheet,
  onClose,
  onDecide,
}: {
  sheet: MatchSheet;
  onClose: () => void;
  onDecide: (match: MatchAt) => void;
}) {
  const { colors } = useTheme();
  const { height, fontScale } = useWindowDimensions();
  const isFixed = height / fontScale >= ROOM_FOR_FIXED;
  const { table, decide } = sheet;
  const muted = { color: colors.muted };
  return (
    <BottomSheet title={sheet.title} onClose={onClose} closeButton scrolls={!isFixed} testID="knockout-sheet">
      <Text style={[text.p13, styles.about, muted]} accessibilityLabel={spokenText(sheet.about)}>
        {keepRanges(sheet.about)}
      </Text>
      <Text style={[text.t18, styles.result, { color: colors.primary }]} maxFontSizeMultiplier={MATCH_TITLE_CAP}>
        {sheet.result}
      </Text>
      {sheet.why ? <Text style={[text.p14, styles.why, { color: colors.text }]}>{sheet.why}</Text> : null}
      {sheet.corrected ? <Text style={[text.p13, styles.why, muted]}>{sheet.corrected}</Text> : null}
      {table ? <HoleTable table={table} isFixed={isFixed} /> : null}
      {table ? (
        // Skjermleseren får det samme i hver rad.
        <View style={styles.legend} testID="knockout-sheet-legend" {...HIDDEN}>
          <View style={styles.legendItem}>
            <View style={[styles.legendCoin, { backgroundColor: colors.primary }]} />
            <Text style={[text.p12, muted]}>{COPY.won}</Text>
          </View>
          {table.gets.map(({ n, text: words }) => (
            <View key={n} style={styles.legendItem}>
              <Dots n={n} />
              <Text style={[text.p12, muted]}>{words}</Text>
            </View>
          ))}
        </View>
      ) : null}
      {decide ? (
        <View style={styles.action}>
          <PrimaryButton label={decide.text} onPress={() => onDecide(decide)} testID="knockout-sheet-decide" />
        </View>
      ) : null}
    </BottomSheet>
  );
}

function HoleTable({ table, isFixed }: { table: NonNullable<MatchSheet['table']>; isFixed: boolean }) {
  const { colors } = useTheme();
  const { rows, names, after } = table;
  const isTight = rows.length > 9;
  const head = [styles.headText, { color: colors.muted }];
  const holes = rows.map((row, i) => (
    <View key={row.hole}>
      {row.hole === after?.from ? (
        <View style={[styles.cut, { borderTopColor: colors.fieldBorder, backgroundColor: colors.surface2 }]}>
          <Text style={[styles.cutText, { color: colors.muted }]}>{keepRanges(after.text)}</Text>
        </View>
      ) : null}
      <HoleRow
        row={row}
        isTight={isTight}
        // Linja over hull 10 deler runden i to, og under «Avgjort på hull 8.» står det ingen.
        rule={i === 0 || row.hole === after?.from ? null : isTight && row.hole === 10 ? colors.fieldBorder : colors.divider}
      />
    </View>
  ));
  return (
    <Card style={styles.card}>
      <View style={[styles.row, styles.headRow, { borderBottomColor: colors.divider }]} {...HIDDEN}>
        <Text style={[head, styles.hole]} maxFontSizeMultiplier={TABLE_CAP}>{COPY.hole}</Text>
        <Text style={[head, styles.par]} maxFontSizeMultiplier={TABLE_CAP}>{COPY.par}</Text>
        {names.map((name, i) => (
          <Text key={i} style={[head, styles.player, { color: colors.text }]} numberOfLines={1} maxFontSizeMultiplier={TABLE_CAP}>
            {name}
          </Text>
        ))}
        <Text style={[head, styles.standing]} numberOfLines={1} maxFontSizeMultiplier={TABLE_CAP}>{COPY.standing}</Text>
      </View>
      {isFixed ? (
        <ScrollView style={styles.scroll} bounces={false} testID="knockout-sheet-holes">
          {holes}
        </ScrollView>
      ) : (
        holes
      )}
    </Card>
  );
}

function HoleRow({ row, isTight, rule }: { row: MatchSheetRow; isTight: boolean; rule: string | null }) {
  const { colors } = useTheme();
  const muted = { color: colors.muted };
  return (
    <View
      accessible
      accessibilityLabel={row.label}
      style={[
        styles.row,
        isTight ? styles.tightRow : styles.holeRow,
        rule !== null && { borderTopWidth: 1, borderTopColor: rule },
        row.isAfter && { backgroundColor: colors.surface2 },
      ]}
      testID={`knockout-hole-${row.hole}`}
    >
      <Text
        style={[styles.holeText, styles.hole, row.isAfter ? [styles.regular, muted] : { color: colors.text }]}
        maxFontSizeMultiplier={TABLE_CAP}
      >
        {row.hole}
      </Text>
      <Text style={[styles.parText, styles.par, muted]} maxFontSizeMultiplier={TABLE_CAP}>{row.par}</Text>
      {row.strokes.map((strokes, i) => (
        <Score key={i} strokes={strokes} gets={row.gets[i]} hasWon={row.won === i} isAfter={row.isAfter} size={isTight ? 24 : 26} testID={`knockout-gets-${row.hole}-${i}`} />
      ))}
      <View style={[styles.standing, styles.standingRow]}>
        {row.standing?.name ? (
          <Text style={[styles.standingText, styles.shrink, { color: colors.text }]} numberOfLines={1} maxFontSizeMultiplier={TABLE_CAP}>
            {row.standing.name}
          </Text>
        ) : null}
        {row.standing ? (
          <Text
            style={[styles.standingText, row.standing.name ? [styles.up, { color: colors.text }] : muted]}
            maxFontSizeMultiplier={TABLE_CAP}
          >
            {row.standing.text}
          </Text>
        ) : null}
      </View>
    </View>
  );
}

function Score({
  strokes,
  gets,
  hasWon,
  isAfter,
  size,
  testID,
}: {
  strokes: number | null;
  gets: number;
  hasWon: boolean;
  isAfter: boolean;
  size: number;
  /** På prikkene ved siden av tallet. */
  testID: string;
}) {
  const { colors, scheme } = useTheme();
  const { fontScale } = useWindowDimensions();
  const coin = Math.round(size * Math.min(Math.max(fontScale, 1), TABLE_CAP));
  const color = hasWon
    ? scheme === 'dark' ? colors.onPrimary : colors.onStrongWarm
    : strokes === null ? colors.scoreUnsetFg : isAfter ? colors.muted : colors.text;
  return (
    <View style={styles.player}>
      <View
        style={[styles.coin, { width: coin, height: coin, borderRadius: coin / 2 }, hasWon && { backgroundColor: colors.primary }]}
      >
        <Text style={[styles.score, { color }]} maxFontSizeMultiplier={TABLE_CAP}>{strokes ?? '—'}</Text>
      </View>
      {gets > 0 ? (
        <View style={[styles.gets, { top: coin / 2 - 8, left: PLAYER / 2 + coin / 2 + 3 }]} testID={testID}>
          <Dots n={gets} />
        </View>
      ) : null}
    </View>
  );
}

/** Ett punkt per slag spilleren får på hullet. */
function Dots({ n }: { n: number }) {
  const { colors } = useTheme();
  return (
    <View style={styles.dots}>
      {Array.from({ length: n }, (_, i) => (
        <View key={i} style={[styles.dot, { backgroundColor: colors.muted }]} />
      ))}
    </View>
  );
}

/** Bredden på kolonnen til en spiller. */
const PLAYER = 64;
const TABULAR = { fontVariant: ['tabular-nums' as const] };
const styles = StyleSheet.create({
  about: { marginTop: 2 },
  result: { marginTop: 10 },
  why: { marginTop: 2 },
  shrink: { flexShrink: 1 },
  scroll: { flexGrow: 0, flexShrink: 1 },
  card: { marginTop: 12, flexShrink: 1 },
  row: { flexDirection: 'row', alignItems: 'center', paddingLeft: 6, paddingRight: 12 },
  headRow: { minHeight: 32, borderBottomWidth: 1 },
  holeRow: { minHeight: 36, paddingVertical: 1 },
  tightRow: { minHeight: 28, paddingVertical: 1 },
  hole: { width: 42, textAlign: 'center' },
  par: { width: 34, textAlign: 'center' },
  player: { width: PLAYER, alignItems: 'center', justifyContent: 'center', textAlign: 'center' },
  standing: { flex: 1, minWidth: 0, paddingLeft: 14 },
  standingRow: { flexDirection: 'row' },
  headText: { ...interLine(12, 16), fontFamily: FONTS.sansSemiBold },
  holeText: { ...interLine(14, 20), ...TABULAR, fontFamily: FONTS.sansMedium },
  regular: { fontFamily: FONTS.sans },
  parText: { ...interLine(13, 20), ...TABULAR, fontFamily: FONTS.sans },
  standingText: { ...interLine(14, 20), ...TABULAR, fontFamily: FONTS.sans },
  up: { fontFamily: FONTS.sansSemiBold, marginLeft: 4 },
  coin: { alignItems: 'center', justifyContent: 'center' },
  score: { ...fraunces(600, 16, 22), ...TABULAR },
  gets: { position: 'absolute' },
  dots: { flexDirection: 'row', gap: 2 },
  dot: { width: 4, height: 4, borderRadius: 2 },
  cut: { minHeight: 32, paddingVertical: 6, paddingLeft: 18, paddingRight: 12, borderTopWidth: 1, justifyContent: 'center' },
  cutText: { ...interLine(12, 16, { multiline: true }), fontFamily: FONTS.sansSemiBold },
  legend: { flexDirection: 'row', flexWrap: 'wrap', columnGap: 18, rowGap: 4, marginTop: 10 },
  legendItem: { flexDirection: 'row', alignItems: 'center', gap: 7 },
  legendCoin: { width: 14, height: 14, borderRadius: 7 },
  action: { marginTop: 14 },
});
