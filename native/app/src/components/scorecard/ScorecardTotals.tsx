// #2262: summene under scorekortet i store tall (BRUTTO · NETTO · POENG) og
// «14 av 18 hull» så lenge noe mangler. NETTO står også i stableford, som i
// designet (#2385), men aldri mens en reveal-runde pågår.
//
// #2385 la summene på designlerretet (`Scorekort-forslag`): de står nederst i
// det siste kortet (`ScorecardGrid` sin `footer`, under den tykke streken),
// BRUTTO og NETTO til venstre og POENG større og skoggrønt til høyre.
//
// #3042 K16-1: kortet etter runden har brutto mot par ved siden av bruttoen
// («86 +14», `vsPar`). Uten verdien står summene som før. #3042 K16-5
// (tillegg 2): på kortet etter runden er «Netto …» en knapp med en pil ned
// (eierens valg «a»). Den viser og skjuler bryteren for nettoprosent
// (`netPanel`) under summene, og pila snur opp mens den er åpen.
import type { ReactNode } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { formatSignedPoints, formatVsPar } from '../../../../../lib/leaderboard/vsPar';
import type { ScorecardGridTotals } from '../../../../../lib/scorecard/scorecardGrid';
import { NET_PERCENT_TEXT } from '../../lib/netPercentCopy';
import { vsParSpoken } from '../../lib/roundCardCopy';
import { FONTS, TAP, fraunces, useTheme } from '../../theme';
import { ChevronIcon } from '../icons/Icons';
import { Tap } from '../Tap';

export function ScorecardTotals({
  totals,
  showNet,
  showPoints,
  vsPar = null,
  netLabel = NET_PERCENT_TEXT.net,
  netToggle = null,
  netPanel = null,
}: {
  totals: ScorecardGridTotals;
  showNet: boolean;
  showPoints: boolean;
  /** Brutto mot par (`cardVsPar`). `null` = ingen verdi, og ingenting vises. */
  vsPar?: number | null;
  /** Navnet på nettosummen (`netLabel`): «Netto» eller «Netto 85 %». */
  netLabel?: string;
  /** Gjør nettosummen til en knapp som viser og skjuler `netPanel`. */
  netToggle?: { open: boolean; onPress: () => void } | null;
  /** Raden under summene mens `netToggle` er åpen. */
  netPanel?: ReactNode;
}) {
  const { colors, ui } = useTheme();
  const left: { key: string; label: string; value: number | null; vsPar?: number | null }[] = [
    { key: 'brutto', label: 'Brutto', value: totals.brutto, vsPar },
    ...(showNet ? [{ key: 'netto', label: netLabel, value: totals.netto }] : []),
  ];
  const label = [styles.label, { color: colors.muted }];

  return (
    <View style={styles.wrap} testID="scorecard-totals">
      <View style={styles.row} testID="scorecard-totals-row">
        <View style={styles.left}>
          {left.map((stat) => {
            const spoken = [
              `${stat.label} ${stat.value ?? 'ukjent'}`,
              ...(stat.vsPar != null ? [vsParSpoken(stat.vsPar)] : []),
            ].join(', ');
            const toggle = stat.key === 'netto' ? netToggle : null;
            const body = (
              <>
                <View style={styles.labelRow}>
                  <Text style={label}>{stat.label}</Text>
                  {toggle ? <ChevronIcon color={colors.muted} size={12} strokeWidth={2} up={toggle.open} /> : null}
                </View>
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
              </>
            );
            return toggle ? (
              <Tap
                key={stat.key}
                onPress={toggle.onPress}
                accessibilityRole="button"
                accessibilityLabel={spoken}
                accessibilityHint={toggle.open ? NET_PERCENT_TEXT.closeHint : NET_PERCENT_TEXT.openHint}
                accessibilityState={{ expanded: toggle.open }}
                hitSlop={{ top: 6, bottom: 6, left: 8, right: 8 }}
                style={styles.toggle}
                testID="total-netto-toggle"
              >
                {body}
              </Tap>
            ) : (
              <View key={stat.key} accessible accessibilityLabel={spoken}>
                {body}
              </View>
            );
          })}
        </View>
        {showPoints ? (
          <View
            style={styles.right}
            accessible
            accessibilityLabel={`Poeng ${totals.points === null ? 'ukjent' : formatSignedPoints(totals.points)}`}
          >
            <Text style={[label, styles.rowLabel]}>Poeng</Text>
            <Text
              style={[styles.points, ui.num, { color: colors.primary }]}
              testID="total-poeng"
            >
              {totals.points === null ? '—' : formatSignedPoints(totals.points)}
            </Text>
          </View>
        ) : null}
      </View>
      {netToggle?.open && netPanel ? <View testID="net-percent-panel">{netPanel}</View> : null}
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
  // #3044: får summene ikke plass ved siden av hverandre, går de på flere linjer.
  row: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 4 },
  left: { flexDirection: 'row', flexWrap: 'wrap', gap: 16, rowGap: 4, flexShrink: 1 },
  // `auto`: poengene står til høyre også alene på en linje.
  right: { alignItems: 'flex-end', marginLeft: 'auto' },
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
  labelRow: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  // K16-5: knappen er minst 44 pt høy, og hitSlop gir den luft til sidene.
  toggle: { minHeight: TAP },
  vsPar: { fontSize: 14, fontFamily: FONTS.sansSemiBold },
  // Designets `line-height: 1`, som nettleseren tegner den (#2385).
  points: { ...fraunces(600, 30, 30) },
});
