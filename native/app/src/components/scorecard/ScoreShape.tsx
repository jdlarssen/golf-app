// #2262: formene fra hullsiden på scorekortet — sirkel under par, firkant over,
// og to ringer for eagle eller bedre og dobbel bogey eller verre (maks to,
// #2635). Hvilken form et slag får, bestemmer den delte `scoreShape`
// (`lib/scoring/scoreShape.ts`), samme regel som webben.
//
// Tegnet med nestede `View`-er og kantlinjer, ikke SVG: en ring er bare en
// kant, og nesting holder tallet midt i den innerste ringen uten å regne.
//
// Uten `toned` er ringene i blekk. «Hull for hull» (#2255) farger ringene
// etter scoretonen, som webbens visning gjør (`toned`), med den delte
// `scoreTone`. Scorekortet (#2385, designlerretet `Scorekort-forslag`) farger
// også tallet (`tonedNumber`): under par grønt, +1 amber, +2 og verre
// murstein, par mørkt uten form.
//
// #2385 la tegningen på designlerretet for alle som bruker formen: tallet
// står i Fraunces, firkantene har skarpe hjørner, streken er 1,5, og en dobbel
// form har tydelig luft mellom ringene.
import type { ReactNode } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { scoreShape, type ScoreShape as ShapeKind } from '../../../../../lib/scoring/scoreShape';
import { scoreTone } from '../../../../../lib/scoring/scoreTone';
import { scoreToneColor } from '../../lib/scoreToneColor';
import { fraunces, useTheme } from '../../theme';
import { CARD_NUMBER_TEXT_CAP } from './cardTextCap';

/** Streken i ringene, som designets 1,5 px. */
const RING_W = 1.5;

/** Luft mellom to ringer, som designets doble former. */
const RING_SPACE = 2;

/** Så langt ut over ringen kan tallet gå, på hver side. */
const ROOM = 20;

/** Tallet krymper med ringene rundt; uten form står det litt større. */
const NUMBER_SIZE = [15, 14, 14] as const;

const RINGS: Record<ShapeKind, { count: number; round: boolean }> = {
  none: { count: 0, round: false },
  circle: { count: 1, round: true },
  'double-circle': { count: 2, round: true },
  square: { count: 1, round: false },
  'double-square': { count: 2, round: false },
};

/** Hvor mange ringer slaget får mot par (0 for par). */
export function scoreShapeRings(strokes: number, par: number): number {
  return RINGS[scoreShape(strokes, par)].count;
}

/** Slaget på ett hull, i formen det har mot par. */
export function ScoreShape({
  strokes,
  par,
  size = 26,
  toned = false,
  tonedNumber = false,
  display,
}: {
  strokes: number;
  par: number;
  /**
   * #3042 K16-3: tallet i formen, når det ikke er slagene: statistikken under
   * kortet tegner antall hull i formen gruppen har på kortet.
   */
  display?: number;
  size?: number;
  /** Ringene i scoretonen (webbens «Hull for hull»), ellers i blekk. */
  toned?: boolean;
  /** Tallet i scoretonen også (scorekortet); par står alltid i blekk. */
  tonedNumber?: boolean;
}) {
  const { colors, ui } = useTheme();
  const { count, round } = RINGS[scoreShape(strokes, par)];
  const tone = scoreTone(strokes, par);
  const toneColor = tone === 'par' ? colors.text : scoreToneColor(tone, colors);
  const ringColor = toned ? toneColor : colors.text;
  const numberColor = tonedNumber ? toneColor : colors.text;
  const step = RING_W + RING_SPACE;

  const line = fraunces(600, NUMBER_SIZE[count]);
  // Uten dette får tallet bare plassen inni den innerste ringen. Den er 14 pt i en form på
  // 24, og linja er 17,3, så tallet ble kuttet nederst (#3199). Med like mye på hver side
  // står tallet der det sto.
  const room = { marginTop: line.marginTop - ROOM, marginBottom: line.marginBottom - ROOM, marginHorizontal: -ROOM };

  let content: ReactNode = (
    <Text
      maxFontSizeMultiplier={CARD_NUMBER_TEXT_CAP}
      style={[styles.number, ui.num, line, room, { color: numberColor }]}
      testID="score-shape-number"
    >
      {display ?? strokes}
    </Text>
  );
  // Innerst først: hver ring legger seg rundt den forrige.
  for (let ring = count - 1; ring >= 0; ring--) {
    const side = size - ring * 2 * step;
    content = (
      <View
        style={[
          styles.ring,
          {
            width: side,
            height: side,
            borderRadius: round ? side / 2 : 0,
            borderColor: ringColor,
          },
        ]}
      >
        {content}
      </View>
    );
  }

  return (
    <View style={[styles.box, { width: size, height: size }]} testID={`shape-${scoreShape(strokes, par)}`}>
      {content}
    </View>
  );
}

const styles = StyleSheet.create({
  box: { alignItems: 'center', justifyContent: 'center' },
  ring: { borderWidth: RING_W, alignItems: 'center', justifyContent: 'center' },
  number: { textAlign: 'center' },
});
