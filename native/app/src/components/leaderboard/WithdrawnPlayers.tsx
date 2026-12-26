// «Trukne spillere» under tavla (#1954 A3), webbens `WithdrawnPlayersSection`
// i appens drakt: overskrift som liten etikett, et kort med én rad per spiller og
// merket «Trukket» uten plassering. Lista og regelen for hvilke formater som
// har den, kommer fra `lib/withdrawnBoard.ts`. Tom liste tegner ingenting.
import { StyleSheet, Text, View } from 'react-native';
import { WITHDRAWN_BOARD_TEXT } from '../../lib/boardCopy';
import type { WithdrawnOnBoard } from '../../lib/withdrawnBoard';
import { FONTS, fraunces, interLine, useTheme } from '../../theme';
import { LineText, RowEnd, useWrappingRow } from '../LineText';

/** #3209: i Byttelag står poengene som er vunnet, ved merket. `label` er hele raden. */
type Row = WithdrawnOnBoard & { points?: string; label?: string };

export function WithdrawnPlayers({ players }: { players: readonly Row[] }) {
  const { ui, colors } = useTheme();
  const wrap = useWrappingRow();
  if (players.length === 0) return null;
  return (
    <View style={styles.wrap} testID="withdrawn-players">
      <Text style={[ui.kicker, styles.kicker]}>{WITHDRAWN_BOARD_TEXT.sectionTitle}</Text>
      <View style={[ui.card, styles.card]}>
        {players.map((p, i) => (
          <View
            key={p.userId}
            style={[
              styles.row,
              wrap.row,
              i > 0 ? { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border } : null,
            ]}
            accessible={p.label !== undefined}
            accessibilityLabel={p.label && `${p.label}, ${WITHDRAWN_BOARD_TEXT.badge}`}
            testID={`withdrawn-player-${p.userId}`}
          >
            <LineText style={[ui.body, styles.name, p.points !== undefined && styles.nameWithPoints, wrap.text]}>
              {p.name}
            </LineText>
            <RowEnd gap={16}>
              <Text style={[ui.muted, styles.badge, { borderColor: colors.border }]}>
                {WITHDRAWN_BOARD_TEXT.badge}
              </Text>
              {p.points === undefined ? null : (
                <Text style={[styles.points, { color: colors.text }]}>{p.points}</Text>
              )}
            </RowEnd>
          </View>
        ))}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { marginTop: 16, gap: 8 },
  kicker: { paddingHorizontal: 4 },
  card: { padding: 0, gap: 0, overflow: 'hidden' },
  row: {
    minHeight: 44,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 16,
    paddingHorizontal: 16,
    paddingVertical: 10,
  },
  name: { flexShrink: 1, fontSize: 14 },
  nameWithPoints: { ...interLine(15, 20, { multiline: true }), fontFamily: FONTS.sansSemiBold },
  points: { ...fraunces(500, 22, 28) },
  badge: {
    fontSize: 12,
    borderWidth: 1,
    borderRadius: 999,
    paddingHorizontal: 10,
    paddingVertical: 2,
    overflow: 'hidden',
  },
});
