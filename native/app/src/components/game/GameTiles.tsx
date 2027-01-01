// #2255: flisene under startbilletten — Tavla, Scorekort og Regler.
//
// De står bare når runden pågår eller er avsluttet; skjermen avgjør det. Tavla
// og Scorekort følger samme gate som føringen (`formatGate`): et format appen
// ikke fører, viser den heller ikke tall for, og da står bare Regler.
// Når runden er avsluttet og formatet har «Hull for hull» i appen
// (`lib/holeByHole.ts`), bytter den første flisa til den. Tavla er da
// fortsatt ett trykk unna, via «Se tavla →» i stubben.
//
// Drakten er designlerretets, identisk: et grønt linjeikon (22 pt, strek 1,8)
// over en etikett i blekk, hvit flis med tynn kant og ingen skygge. Ikonene
// er dekor; etiketten er knappens navn.
// Med stor tekst står de under hverandre, med ikonet til venstre (#3174): tre i
// bredden har ikke plass til ordene.
// «Hull for hull» har ingen tegning på lerretet; flagget sier «hull».
import type { ComponentType } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { Tap } from '../Tap';
import { HOLES_TEXT } from '../../lib/holesCopy';
import { TICKET_TEXT } from '../../lib/ticketCopy';
import { useStackedText } from '../../lib/useStackedText';
import { FONTS, TAP, useTheme } from '../../theme';
import { BegerIcon, DokumentIcon, FlaggIcon, InfoIcon, type IconProps } from '../icons/Icons';

/**
 * Flisenes høyde: designets `min-height: 84px` er innholdet, og kantene kommer
 * i tillegg (84 + 2 × 1), altså 86 pt her. Godt over `TAP`.
 */
const TILE_HEIGHT = 86;
/** Designets strek på flisikonene. */
const ICON_STROKE = 1.8;

export function GameTiles({
  supported,
  scorecard = true,
  holeByHole,
  onBoard,
  onHoleByHole,
  onScorecard,
  onRules,
}: {
  /** Appen fører formatet (`gateReason === null`). */
  supported: boolean;
  /** #2752: en avledet kamp har ingen slag selv, og dermed intet scorekort. */
  scorecard?: boolean;
  /** Første flis er «Hull for hull» i stedet for «Tavla». */
  holeByHole: boolean;
  onBoard: () => void;
  onHoleByHole: () => void;
  onScorecard: () => void;
  onRules: () => void;
}) {
  const stacked = useStackedText();
  const tiles = [
    ...(supported
      ? [
          holeByHole
            ? { label: HOLES_TEXT.heading, Icon: FlaggIcon, onPress: onHoleByHole, testID: 'open-hole-by-hole' }
            : { label: TICKET_TEXT.tileBoard, Icon: BegerIcon, onPress: onBoard, testID: 'open-leaderboard' },
          ...(scorecard
            ? [
                {
                  label: TICKET_TEXT.tileScorecard,
                  Icon: DokumentIcon,
                  onPress: onScorecard,
                  testID: 'open-scorecard',
                },
              ]
            : []),
        ]
      : []),
    { label: TICKET_TEXT.tileRules, Icon: InfoIcon, onPress: onRules, testID: 'open-rules' },
  ];

  return (
    <View
      accessibilityLabel={TICKET_TEXT.tilesLabel}
      style={[styles.tiles, stacked ? styles.column : styles.row]}
      testID="game-tiles"
    >
      {tiles.map((tile) => (
        <Tile key={tile.testID} {...tile} stacked={stacked} />
      ))}
    </View>
  );
}

function Tile({
  label,
  Icon,
  onPress,
  testID,
  stacked,
}: {
  label: string;
  Icon: ComponentType<IconProps>;
  onPress: () => void;
  testID: string;
  stacked: boolean;
}) {
  const { colors } = useTheme();
  return (
    <Tap
      accessibilityRole="button"
      onPress={onPress}
      style={[
        styles.tile,
        stacked ? styles.wide : styles.narrow,
        {
          backgroundColor: colors.surface,
          borderColor: colors.border,
        },
      ]}
      testID={testID}
    >
      <Icon color={colors.primary} size={22} strokeWidth={ICON_STROKE} />
      <Text style={[styles.label, stacked ? styles.labelWide : styles.labelNarrow, { color: colors.text }]}>{label}</Text>
    </Tap>
  );
}

const styles = StyleSheet.create({
  // 16 pt fra billetten, som i designet: skjermens mellomrom (8) og 8 til.
  tiles: { gap: 10, marginTop: 8 },
  row: { flexDirection: 'row' },
  column: { flexDirection: 'column' },
  tile: { borderWidth: 1, borderRadius: 16, alignItems: 'center' },
  narrow: { flex: 1, minHeight: TILE_HEIGHT, justifyContent: 'center', gap: 6, paddingHorizontal: 8 },
  wide: { flexDirection: 'row', minHeight: TAP, gap: 12, paddingHorizontal: 16, paddingVertical: 12 },
  label: { fontSize: 13, fontFamily: FONTS.sansSemiBold },
  labelNarrow: { textAlign: 'center' },
  labelWide: { flex: 1 },
});
