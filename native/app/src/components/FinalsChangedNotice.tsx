// #3199: finalistene i en minicup regnes av kortet hver gang, så en retting på
// hull 1–9 kan bytte dem midt i finalen. Varselet sier det, i samme drakt som
// konfliktvarselet i `SyncBanner`, til spilleren lukker det.
//
// Er ingen slag ført i finalene ennå, er byttet ikke noe å si fra om. Er en
// semifinale åpen igjen, venter varselet til begge finalene er kjent.
//
// Bare skjermen øverst sier fra og lagrer. Skjermene leser slagene hver for seg, og to
// som var uenige et øyeblikk, lagret over hverandre til React Native kastet.
import { useIsFocused } from '@react-navigation/native';
import { useEffect, useMemo } from 'react';
import { StyleSheet, Text, View, type TextStyle } from 'react-native';
import type { LocalScore } from '../data/db';
import type { GameBundle } from '../data/gameBundle';
import { shortNameLookup } from '../lib/leaderboardModel';
import { FINALS_CHANGED_TEXT } from '../lib/miniCupCopy';
import { miniCupResultFor } from '../lib/miniCupGame';
import { rememberFinals, useSeenFinals } from '../lib/seenFinals';
import { FONTS, TAP, useTheme } from '../theme';
import { Tap } from './Tap';

/** `textCap`: taket på tekststørrelsen, på skjermene som har et. */
type Props = { bundle: GameBundle; scores: readonly LocalScore[]; textCap?: number };

export function FinalsChangedNotice(props: Props) {
  const { gameMode, status } = props.bundle.game;
  return gameMode === 'mini_cup' && status === 'active' ? <Notice {...props} /> : null;
}

/**
 * De fire, finalen først, og om noen har ført slag i finalene. `null` til begge
 * er kjent, og i en ball med to matcher over 18 hull: der er de satt fra start.
 */
function finalsOf(bundle: GameBundle, scores: readonly LocalScore[]) {
  const result = miniCupResultFor(bundle, scores);
  const finals = result?.matches.filter((m) => m.id === 'final' || m.id === 'bronze') ?? [];
  const ids = finals.flatMap((m) => m.sides).filter((id) => id !== null);
  if (ids.length !== 4 || finals.length === result?.matches.length) return null;
  // Har arrangøren avgjort en av matchene før, er det ikke sikkert at et tall er endret.
  const byOrganiser = result?.matches.some((m) => !finals.includes(m) && m.decision?.by === 'organiser') ?? false;
  return { ids, byOrganiser, bracket: result?.bracket, started: scores.some((s) => s.strokes !== null && s.holeNumber >= finals[0].from) };
}

function Notice({ bundle, scores, textCap }: Props) {
  const { colors, hole } = useTheme();
  const gameId = bundle.game.id;
  const seen = useSeenFinals(gameId);
  const focused = useIsFocused();
  const finals = useMemo(() => finalsOf(bundle, scores), [bundle, scores]);
  const now = finals?.ids.join(',');
  const changed = focused && now !== undefined && seen !== undefined && seen !== now;
  const tell = changed && seen !== null && finals?.started === true;

  useEffect(() => {
    if (changed && !tell) rememberFinals(gameId, now);
  }, [changed, tell, gameId, now]);

  if (!tell || !finals) return null;
  const edge = { borderWidth: hole.borderW };
  const line = (style: TextStyle, color: string) => ({ maxFontSizeMultiplier: textCap, style: [style, { color }] });
  return (
    <View
      accessibilityRole="alert"
      style={[styles.row, styles.box, edge, { borderColor: colors.border, backgroundColor: colors.surface }]}
      testID="finals-changed"
    >
      <View style={styles.text}>
        <Text {...line(styles.message, colors.text)}>
          {FINALS_CHANGED_TEXT.changed(finals.ids.map(shortNameLookup(bundle.players)), finals.bracket)}
        </Text>
        {finals.byOrganiser ? null : <Text {...line(styles.hint, colors.muted)}>{FINALS_CHANGED_TEXT.why}</Text>}
      </View>
      <Tap
        accessibilityRole="button"
        onPress={() => rememberFinals(gameId, now)}
        style={[styles.action, edge, { borderColor: colors.text }]}
        testID="finals-changed-dismiss"
      >
        <Text {...line(styles.actionText, colors.text)}>{FINALS_CHANGED_TEXT.dismiss}</Text>
      </Tap>
    </View>
  );
}

// Målene er `SyncBanner` sine.
const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 8 },
  box: { borderRadius: 12, paddingHorizontal: 12, paddingVertical: 8 },
  text: { flex: 1, gap: 4 },
  message: { fontSize: 14, fontFamily: FONTS.sansMedium },
  hint: { fontSize: 12, fontFamily: FONTS.sans },
  action: { minHeight: TAP, borderRadius: 6, paddingHorizontal: 12, justifyContent: 'center' },
  actionText: { fontSize: 12, fontFamily: FONTS.sansSemiBold, textAlign: 'center' },
});
