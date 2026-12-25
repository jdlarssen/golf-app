// #3174 (runde 6, «Før et bytte»): et hull har én type ball. Tar et spill hullene til andre
// matcher, viser arket hvilke som forsvinner, og «Behold matchene» er hovedknappen.
import { StyleSheet, Text, View } from 'react-native';
import { ROUND_TEXT, type SwapQuestion } from '../../../lib/roundSetupCopy';
import { FONTS, useTheme } from '../../../theme';
import { BottomSheet, Card, OutlinedButton, PrimaryButton, text } from './parts';

export function SwapSheet({
  question,
  onKeep,
  onConfirm,
}: {
  question: SwapQuestion;
  onKeep: () => void;
  onConfirm: () => void;
}) {
  const { colors } = useTheme();
  return (
    <BottomSheet title={question.title} onClose={onKeep} testID="round-swap-sheet">
      <Text style={[text.p14, styles.body, { color: colors.muted }]}>{question.body}</Text>
      <Card>
        {question.rows.map((row, i) => (
          <View
            key={row.id}
            accessible
            style={[styles.row, i > 0 && [styles.ruled, { borderTopColor: colors.divider }]]}
            testID={`round-swap-${row.id}`}
          >
            <View style={styles.grow}>
              <Text style={[text.p12, styles.semi, { color: colors.muted }]}>{row.head}</Text>
              {row.players.map(({ side1, side2 }) => (
                <Text key={side1} style={[text.t15, { color: colors.text }]}>
                  {side1}
                  <Text style={[styles.mot, { color: colors.muted }]}>{` ${ROUND_TEXT.mot} `}</Text>
                  {side2}
                </Text>
              ))}
              {row.count ? <Text style={[text.p14, { color: colors.text }]}>{row.count}</Text> : null}
            </View>
            <Text style={[text.p13, { color: colors.muted }]}>{row.points}</Text>
          </View>
        ))}
      </Card>
      {question.after ? (
        <Text style={[text.p13, styles.after, { color: colors.muted }]} testID="round-swap-after">
          {question.after}
        </Text>
      ) : null}
      <View style={styles.actions}>
        <PrimaryButton label={ROUND_TEXT.swapKeep} onPress={onKeep} testID="round-swap-keep" />
        <OutlinedButton label={question.confirm} onPress={onConfirm} danger testID="round-swap-confirm" />
      </View>
    </BottomSheet>
  );
}

const styles = StyleSheet.create({
  body: { marginTop: 4, marginBottom: 12 },
  row: { minHeight: 52, paddingVertical: 9, paddingHorizontal: 12, flexDirection: 'row', alignItems: 'center', gap: 10 },
  ruled: { borderTopWidth: 1 },
  grow: { flex: 1, minWidth: 0 },
  semi: { fontFamily: FONTS.sansSemiBold },
  mot: { fontSize: 12, fontFamily: FONTS.sans },
  after: { marginTop: 10 },
  actions: { marginTop: 14, gap: 8 },
});
