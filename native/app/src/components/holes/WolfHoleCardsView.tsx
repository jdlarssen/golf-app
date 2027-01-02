// #2255 PR 3b: «Hull for hull» for Wolf, som på nettsiden.
//
// Ren presentasjon av `WolfHoleCards` (`lib/leaderboard/wolfHoles.ts`), den
// samme modellen webbens `WolfHolesView` tegner: ett kort per hull med
// innsatsen, hvem som var ulv, valget og utfallet, og så hver spiller med
// side, score og poeng. Ulvens side står først, i en svak gulltone som på
// webben (`border-accent/30 bg-accent/[0.05]`).
import { StyleSheet, Text, View } from 'react-native';
import type { WolfHoleCard, WolfHoleCards } from '../../../../../lib/leaderboard/wolfHoles';
import type { BundlePlayer } from '../../data/gameBundle';
import {
  HOLES_TEXT,
  WOLF_HOLES_TEXT,
  wolfBruttoLabel,
  wolfChoicePartner,
} from '../../lib/holesCopy';
import { FONTS, useTheme, type ThemeColors } from '../../theme';
import { LineText } from '../LineText';
import { RESULT_TEXT_CAP } from '../leaderboard/resultTextCap';
import {
  GoldChip,
  HoleHeader,
  HolesFooter,
  HolesTitle,
  goldEdge,
  goldWash,
  holesStyles,
  nameOf,
  useHolesRow,
} from './holesShared';

/** Tonen fra modellen (`wolfOutcomeTone`, samme regel som webben) som farge. */
function toneColor(tone: WolfHoleCard['outcomeTone'], colors: ThemeColors): string {
  if (tone === 'accent') return colors.accentText;
  if (tone === 'text') return colors.text;
  return colors.muted;
}

function choiceText(hole: WolfHoleCard, players: readonly BundlePlayer[]): string {
  if (hole.choiceKey === 'choicePartner') {
    // Webben: kjent partner med navn, ukjent id som «?».
    const partner = hole.partnerUserId ? nameOf(players, hole.partnerUserId, '?') : '?';
    return wolfChoicePartner(partner);
  }
  return WOLF_HOLES_TEXT[hole.choiceKey];
}

export function WolfHoleCardsView({
  cards,
  subtitle,
  players,
  finished,
}: {
  cards: WolfHoleCards;
  subtitle: string;
  players: readonly BundlePlayer[];
  /** Runden er ferdig: bunnteksten sier «Vel spilt». */
  finished: boolean;
}) {
  return (
    <View style={holesStyles.page} testID="hole-by-hole">
      <HolesTitle subtitle={subtitle} />
      {cards.holes.map((hole) => (
        <WolfHoleCardView key={hole.holeNumber} hole={hole} players={players} />
      ))}
      <HolesFooter finished={finished} />
    </View>
  );
}

function WolfHoleCardView({ hole, players }: { hole: WolfHoleCard; players: readonly BundlePlayer[] }) {
  const { colors, ui } = useTheme();
  const wrap = useHolesRow();
  return (
    <View style={ui.card} testID={`hole-by-hole-card-${hole.holeNumber}`}>
      <HoleHeader
        holeNumber={hole.holeNumber}
        par={hole.par}
        strokeIndex={hole.strokeIndex}
        right={
          hole.stake != null ? (
            <GoldChip text={`${hole.stake}x`} testID={`hole-by-hole-stake-${hole.holeNumber}`} />
          ) : null
        }
      />

      <View style={styles.wolfLine} testID={`hole-by-hole-wolf-${hole.holeNumber}`}>
        <Text maxFontSizeMultiplier={RESULT_TEXT_CAP} style={[holesStyles.small, { color: colors.muted }]}>
          {WOLF_HOLES_TEXT.wolfLabel}{' '}
          <Text style={{ color: colors.text }}>{nameOf(players, hole.wolfUserId, HOLES_TEXT.unknownPlayer)}</Text>
        </Text>
        <Text maxFontSizeMultiplier={RESULT_TEXT_CAP} style={[holesStyles.small, styles.dot, { color: colors.muted }]} accessibilityElementsHidden importantForAccessibility="no">
          ·
        </Text>
        <Text maxFontSizeMultiplier={RESULT_TEXT_CAP} style={[holesStyles.small, { color: colors.text }]}>{choiceText(hole, players)}</Text>
        <Text maxFontSizeMultiplier={RESULT_TEXT_CAP} style={[holesStyles.small, styles.dot, { color: colors.muted }]} accessibilityElementsHidden importantForAccessibility="no">
          ·
        </Text>
        <Text maxFontSizeMultiplier={RESULT_TEXT_CAP} style={[holesStyles.small, holesStyles.medium, { color: toneColor(hole.outcomeTone, colors) }]}>
          {WOLF_HOLES_TEXT[hole.outcomeKey]}
        </Text>
      </View>

      {hole.rows.map((row) => {
        const onWolfSide = row.side === 'wolf';
        return (
          <View
            key={row.userId}
            style={[
              holesStyles.row,
              wrap.row,
              onWolfSide
                ? { borderColor: goldEdge(colors.accent, '4D'), backgroundColor: goldWash(colors.accent, '0D') }
                : { borderColor: 'transparent' },
            ]}
            testID={`hole-by-hole-row-${hole.holeNumber}-${row.userId}`}
          >
            <View style={[holesStyles.rowName, wrap.name]}>
              {row.isContributor ? (
                <Text
                  maxFontSizeMultiplier={RESULT_TEXT_CAP}
                  style={[holesStyles.star, { color: onWolfSide ? colors.accent : colors.muted }]}
                  accessibilityElementsHidden
                  importantForAccessibility="no"
                >
                  ★
                </Text>
              ) : null}
              <LineText maxFontSizeMultiplier={RESULT_TEXT_CAP} style={[ui.body, holesStyles.shrink]}>
                {nameOf(players, row.userId, HOLES_TEXT.unknownPlayerFull)}
              </LineText>
              {row.side != null ? (
                <Text maxFontSizeMultiplier={RESULT_TEXT_CAP} style={[styles.side, { color: colors.muted }]}>
                  {onWolfSide ? WOLF_HOLES_TEXT.wolfSide : WOLF_HOLES_TEXT.andreSide}
                </Text>
              ) : null}
            </View>
            <View style={holesStyles.rowRight}>
              {row.pointsShown != null ? (
                <Text maxFontSizeMultiplier={RESULT_TEXT_CAP} style={[holesStyles.points, ui.num, { color: colors.accentText }]}>{`+${row.pointsShown}`}</Text>
              ) : null}
              {row.grossShown != null ? (
                <Text maxFontSizeMultiplier={RESULT_TEXT_CAP} style={[holesStyles.gross, ui.num, { color: colors.muted }]}>{wolfBruttoLabel(row.grossShown)}</Text>
              ) : null}
              <Text maxFontSizeMultiplier={RESULT_TEXT_CAP} style={[holesStyles.value, ui.num, { color: colors.text }]}>
                {row.effectiveScore ?? '–'}
              </Text>
            </View>
          </View>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  wolfLine: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'baseline', columnGap: 8, rowGap: 4 },
  dot: { opacity: 0.4 },
  side: { fontSize: 12, fontFamily: FONTS.sansSemiBold, flexShrink: 0 },
});
