// #2262: summene under scorekortet i store tall (BRUTTO · NETTO · POENG) og
// «14 av 18 hull» så lenge noe mangler. NETTO står også i stableford, som i
// designet (#2385), men aldri mens en reveal-runde pågår.
//
// #2385 la summene på designlerretet (`Scorekort-forslag`): de står nederst i
// det siste kortet (`ScorecardGrid` sin `footer`, under den tykke streken),
// BRUTTO og NETTO til venstre og POENG større og skoggrønt til høyre.
//
// #3042 K16-1: kortet etter runden har brutto mot par ved siden av bruttoen
// («86 +14», `vsPar`). Uten verdien står summene som før. #3042 K16-5: og
// netto med fullt handicap som en egen sum («Netto 100 %», `fullNet`), når
// runden ble spilt med mindre.
import { StyleSheet, Text, View } from 'react-native';
import { formatVsPar } from '../../../../../lib/leaderboard/vsPar';
import type { ScorecardGridTotals } from '../../../../../lib/scorecard/scorecardGrid';
import { vsParSpoken } from '../../lib/roundCardCopy';
import { FONTS, fraunces, useTheme } from '../../theme';

export const SCORECARD_TOTALS_TEXT = {
  /** K16-5: netto med fullt handicap, ved siden av rundens netto. */
  fullNet: 'Netto 100 %',
} as const;

export function ScorecardTotals({
  totals,
  showNet,
  showPoints,
  vsPar = null,
  fullNet = null,
}: {
  totals: ScorecardGridTotals;
  showNet: boolean;
  showPoints: boolean;
  /** Brutto mot par (`cardVsPar`). `null` = ingen verdi, og ingenting vises. */
  vsPar?: number | null;
  /** Netto med fullt handicap (`fullHandicapNet`). `null` = summen vises ikke. */
  fullNet?: number | null;
}) {
  const { colors, ui } = useTheme();
  const left: { key: string; label: string; value: number | null; vsPar?: number | null }[] = [
    { key: 'brutto', label: 'Brutto', value: totals.brutto, vsPar },
    ...(showNet ? [{ key: 'netto', label: 'Netto', value: totals.netto }] : []),
    ...(fullNet != null ? [{ key: 'netto-full', label: SCORECARD_TOTALS_TEXT.fullNet, value: fullNet }] : []),
  ];
  const label = [styles.label, { color: colors.muted }];

  return (
    <View style={styles.wrap} testID="scorecard-totals">
      <View style={styles.row}>
        <View style={styles.left}>
          {left.map((stat) => (
            <View
              key={stat.key}
              accessible
              accessibilityLabel={[
                `${stat.label} ${stat.value ?? 'ukjent'}`,
                ...(stat.vsPar != null ? [vsParSpoken(stat.vsPar)] : []),
              ].join(', ')}
            >
              <Text style={label}>{stat.label}</Text>
              <View style={styles.valueRow}>
                <Text style={[styles.value, ui.num, { color: colors.text }]} testID={`total-${stat.key}`}>
                  {stat.value ?? '—'}
                </Text>
                {stat.vsPar != null ? (
                  <Text style={[styles.vsPar, ui.num, { color: colors.muted }]} testID={`total-${stat.key}-vs-par`}>
                    {formatVsPar(stat.vsPar)}
                  </Text>
                ) : null}
              </View>
            </View>
          ))}
        </View>
        {showPoints ? (
          <View
            style={styles.right}
            accessible
            accessibilityLabel={`Poeng ${totals.points ?? 'ukjent'}`}
          >
            <Text style={[label, styles.rowLabel]}>Poeng</Text>
            <Text
              style={[styles.points, ui.num, { color: colors.primary }]}
              testID="total-poeng"
            >
              {totals.points ?? '—'}
            </Text>
          </View>
        ) : null}
      </View>
      {totals.played < totals.holeCount ? (
        <Text style={ui.muted} testID="totals-progress">
          {totals.played} av {totals.holeCount} hull
        </Text>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: 4 },
  row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  left: { flexDirection: 'row', gap: 16 },
  right: { alignItems: 'flex-end' },
  label: {
    fontSize: 12,
    fontFamily: FONTS.sansSemiBold,
  },
  // POENG-kolonnen er den høyeste og bestemmer raden: 12 + 30, som
  // nettleserens avrundede linjer. Etikettene til venstre har sin naturlige
  // høyde, og tallene nettleserens 28, så alt står på samme punkt som i
  // designet.
  // 12 pt setningsstil trenger 15 i linjehøyde, ellers klippes «g» (#2728).
  rowLabel: { lineHeight: 15 },
  value: { ...fraunces(600, 22, 28) },
  // K16-1: «+14» står på tallets grunnlinje, mindre og dempet.
  valueRow: { flexDirection: 'row', alignItems: 'baseline', gap: 5 },
  vsPar: { fontSize: 14, fontFamily: FONTS.sansSemiBold },
  // Designets `line-height: 1`, som nettleseren tegner den (#2385).
  points: { ...fraunces(600, 30, 30) },
});
