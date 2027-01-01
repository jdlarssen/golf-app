// #2254: «Forrige runde» — én rad med medaljong, spillnavn, plass og brutto.
//
// Plassen er den som ble lagret da runden ble avsluttet
// (`game_players.result_summary`), og teksten og gull-regelen er webbens:
// `finishedResultBadge` avgjør både ordlyden og om du vant. Gull brukes bare når
// du vant. Brutto er webbens «Runder»-tall (`computeRoundScore`), og står bare
// når tallet hører til nettopp denne runden.
//
// #2385 la raden på designlerretet (`Hjem-forslag`): 36 pt medaljong, navnet i
// 15 pt og en pil til høyre som sier at raden kan trykkes.
//
// Hjem v2 (#2385): medaljongen er designets hevede sølvskive (`MedalDisc`), og
// i formatene der tavla viser poeng står poengene dine i stedet for brutto,
// som «34 poeng» i designet. Poengene regnes på telefonen (`lastRoundPoints`).
import { StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { Tap } from '../Tap';
import { finishedResultBadge } from '../../../../../lib/games/finishedResultBadge';
import type { HomeCard, LastRoundScore } from '../../data/homeList';
import { ballTitle } from '../../lib/ballTitle';
import { MINI_CUP_TEXT } from '../../lib/miniCupCopy';
import { HOME_TEXT, bruttoText, finishedResultText, pointsText } from '../../lib/homeCopy';
import { DISC_TEXT_CAP, FONTS, fraunces, TAP, useTheme } from '../../theme';
import { ChevronIcon, MedalDisc, PokalIcon } from '../icons/Icons';

/** Tallet i medaljongen, eller `null` når runden ikke har en plass (matchplay). */
function medalRank(card: HomeCard): number | null {
  const summary = card.resultSummary;
  if (!summary || summary.kind === 'matchplay') return null;
  return summary.rank;
}

export function LastRoundCard({
  card,
  score,
  points,
  onPress,
}: {
  card: HomeCard;
  /** Brutto for forrige runde; tas bare med når `gameId` er dette spillet. */
  score: LastRoundScore | null;
  /** Poengene dine i runden når formatet teller poeng, ellers `null`. */
  points: number | null;
  onPress: () => void;
}) {
  const { colors, scheme } = useTheme();
  const { width, fontScale } = useWindowDimensions();
  const { bracket } = card;
  // #3199: runde 1 av et sluttspill gir ingen plass, og da er det ingen pokal å vise.
  const roundOne = bracket?.round === 1;
  const badge = card.resultSummary
    ? finishedResultBadge(card.resultSummary, { leagueFlight: card.leagueRoundId != null })
    : null;
  const win = badge?.isWin ?? false;
  // #2712: «Godkjent» er ingen plass, så medaljongen står uten tall.
  const rank = win ? 1 : badge?.key === 'result.approved' ? null : medalRank(card);
  const own = score && score.gameId === card.gameId ? score : null;

  const parts = [
    badge ? finishedResultText(badge) : roundOne ? MINI_CUP_TEXT.roundOneOfTwo : null,
    own?.teamBall ? HOME_TEXT.teamRound : null,
    points !== null
      ? pointsText(points)
      : own && !own.teamBall && own.brutto != null
        ? bruttoText(own.brutto)
        : null,
  ].filter((part): part is string => part != null);
  const line = parts.join(' · ');

  return (
    <Tap
      onPress={onPress}
      accessibilityRole="button"
      // Komma, ikke «·»: VoiceOver leser midtpunktet høyt.
      accessibilityLabel={[card.name, parts.join(', ')].filter(Boolean).join('. ')}
      style={[styles.row, { backgroundColor: colors.surface, borderColor: colors.border }]}
      testID={`home-last-round-${card.gameId}`}
    >
      {roundOne ? null : (
        <View
          style={[styles.medal, win ? { backgroundColor: colors.accent } : null]}
          accessibilityElementsHidden
          importantForAccessibility="no-hide-descendants"
          testID={win ? 'home-last-round-gold' : 'home-last-round-medal'}
        >
          {win ? null : (
            <MedalDisc
              // Lysest i midten, så skiva ser hevet ut: designets hvitt mot
              // #E5E0D3 (flaten og kanten). Designet har ingen mørk drakt; der er
              // kanten lysere enn flaten, så rekkefølgen snus.
              highlight={scheme === 'dark' ? colors.border : colors.surface}
              edge={scheme === 'dark' ? colors.surface : colors.border}
              ring={colors.scoreUnsetFg}
              size={MEDAL}
            />
          )}
          {rank !== null ? (
            <Text
              maxFontSizeMultiplier={DISC_TEXT_CAP}
              style={[styles.medalText, { color: win ? colors.onAccent : colors.text }]}
            >
              {rank}
            </Text>
          ) : (
            <PokalIcon color={colors.muted} size={20} />
          )}
        </View>
      )}
      <View style={styles.text}>
        <Text style={[styles.name, { color: colors.text }]} numberOfLines={bracket ? undefined : 2}>
          {bracket ? ballTitle(card.name, bracket, width - BESIDE_NAME, fontScale) : card.name}
        </Text>
        {line ? (
          <Text
            style={[styles.line, { color: colors.muted }]}
            testID={`home-last-round-line-${card.gameId}`}
          >
            {line}
          </Text>
        ) : null}
      </View>
      <ChevronIcon direction="right" color={colors.primary} size={16} strokeWidth={2} testID="home-last-round-arrow" />
    </Tap>
  );
}

const MEDAL = 36;
/** Alt på raden utenom navnet: skjermens kanter, kortets luft, medaljongen, pila og mellomrommene. */
const BESIDE_NAME = 32 + 28 + MEDAL + 12 + 12 + 16;

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    borderWidth: 1,
    borderRadius: 16,
    paddingVertical: 12,
    paddingHorizontal: 14,
    marginTop: 8,
    minHeight: Math.max(TAP, 64),
  },
  medal: {
    width: MEDAL,
    height: MEDAL,
    borderRadius: MEDAL / 2,
    alignItems: 'center',
    justifyContent: 'center',
  },
  medalText: { ...fraunces(600, 16) },
  text: { flex: 1 },
  name: { fontSize: 15, fontFamily: FONTS.sansSemiBold },
  line: { fontSize: 12, fontFamily: FONTS.sans },
});
