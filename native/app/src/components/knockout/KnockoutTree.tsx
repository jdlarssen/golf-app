// #3199: hele sluttspillet som et tre (den bevegelige skissen). Kolonnen lengst til
// venstre presses sammen mens du drar, så alle matchene i den synes uten å dra
// nedover. Målene kommer fra `lib/knockout/treeLayout.ts` og navnene fra
// `treeText.ts`; her tegnes de.
//
// Alt mellom to stopp er en rett linje. Derfor flytter den native tråden kortene
// selv, og ingenting tegnes på nytt mens fingeren drar. Bare bredden på de to siste
// kortene før finalen kan ikke flyttes slik, så den følger med fra JavaScript.
import { useMemo, useState } from 'react';
import { Animated, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import type { KnockoutListSide, MatchAt } from '../../../../../lib/knockout/listText';
import { TREE_CARD_WIDTH, TREE_LINE_GAP, treeLayout, type TreeLayout } from '../../../../../lib/knockout/treeLayout';
import type { KnockoutTreeColumn, KnockoutTreeMatch } from '../../../../../lib/knockout/treeText';
import { FONTS, fraunces, interLine, useTheme } from '../../theme';
import { EDGE_FADE_WIDTH, EdgeFadeScrollView } from '../EdgeFadeScrollView';
import { ChevronIcon } from '../icons/Icons';
import { Tap } from '../Tap';

const LINE = 20;
const HEADS = 22;
const STROKE = 2;
/** Kortet er 218 bredt. Med større skrift enn dette er det bare noen få bokstaver igjen av navnet. */
const TEXT_CAP = 2;
/** «Anna eller vinneren av ball B» får plass på 14. Under 13 kortes den i stedet. */
const SMALLEST = 13 / 15;
/** Pila og luften foran den. De smale kortene ved siden av finalen har ikke plass til den. */
const ARROW = 26;

/** Kolonnenavnene over treet, i den skriften telefonen har. */
export const treeHeadsHeight = (fontScale: number) => HEADS + 16 * (Math.min(fontScale, TEXT_CAP) - 1);

/** Skissen: 24 til høyre, som forsvinner mot enden, og 12 til venstre. */
const fadeWidth = (offset: number, remaining: number) => ({
  left: Math.min(12, offset / 6),
  right: Math.min(EDGE_FADE_WIDTH, (EDGE_FADE_WIDTH * remaining) / 60),
});

type Follow = (at: readonly number[]) => Animated.AnimatedInterpolation<number>;

export function KnockoutTree({
  columns,
  available,
  onOpen,
  onDecide,
}: {
  columns: KnockoutTreeColumn[];
  /** Høyden treet har på skjermen, uten kolonnenavnene. */
  available: number;
  /** Viser matchen hull for hull. */
  onOpen: (match: MatchAt) => void;
  onDecide: (match: MatchAt) => void;
}) {
  const { colors } = useTheme();
  const { width: viewWidth, fontScale } = useWindowDimensions();
  const [scrollX] = useState(() => new Animated.Value(0));
  const [scrollXForWidth] = useState(() => new Animated.Value(0));
  const counts = columns.map((column) => column.matches.length).join(' ');
  const textHeight = 2 * Math.ceil(LINE * Math.min(fontScale, TEXT_CAP));
  const layout = useMemo(
    () => treeLayout({ counts: counts.split(' ').map(Number), viewWidth, available, textHeight }),
    [counts, viewWidth, available, textHeight],
  );
  const { stops, height, cardHeight } = layout;
  const along =
    (value: Animated.Value): Follow =>
    (at) =>
      value.interpolate({ inputRange: stops, outputRange: [...at], extrapolate: 'clamp' });
  const follow = along(scrollX);
  const followWidth = along(scrollXForWidth);
  const headsHeight = treeHeadsHeight(fontScale);

  return (
    <EdgeFadeScrollView
      scrollX={scrollX}
      onScroll={(e) => scrollXForWidth.setValue(e.nativeEvent.contentOffset.x)}
      fadeWidth={fadeWidth}
      showsHorizontalScrollIndicator={false}
      snapToOffsets={stops}
      disableIntervalMomentum
      decelerationRate="fast"
      testID="knockout-tree"
    >
      <View style={{ width: stops[stops.length - 1] + viewWidth, height: headsHeight + height }}>
        {columns.map((column, c) => (
          <Animated.View key={column.key} style={[styles.head, { transform: [{ translateX: follow(leftOf(layout, c)) }] }]}>
            <Text accessibilityRole="header" style={[styles.headText, { color: colors.muted }]} maxFontSizeMultiplier={TEXT_CAP}>
              {column.title}
            </Text>
          </Animated.View>
        ))}
        <View style={{ height, marginTop: headsHeight }} testID="knockout-tree-field">
          {columns.slice(1).map((column, c) =>
            column.matches.map((match, i) => (
              <Lines key={match.key} layout={layout} column={c + 1} card={i} follow={follow} color={colors.fieldBorder} />
            )),
          )}
          {columns.map((column, c) => {
            const { right, scale, width, cards } = layout.columns[c];
            const narrows = Math.min(...width) < TREE_CARD_WIDTH;
            return column.matches.map((match, i) => (
              <Animated.View
                key={match.key}
                pointerEvents="box-none"
                style={[
                  styles.place,
                  {
                    left: right - TREE_CARD_WIDTH,
                    height: cardHeight,
                    transform: [{ translateY: follow(cards[i].y.map((y) => y - cardHeight / 2)) }, { scale: follow(scale) }],
                  },
                ]}
              >
                <Animated.View style={{ width: narrows ? followWidth(width) : TREE_CARD_WIDTH }}>
                  <MatchCard
                    match={match}
                    height={cardHeight}
                    arrow={narrows ? followWidth(width.map((w) => (w < TREE_CARD_WIDTH ? 0 : ARROW))) : ARROW}
                    onOpen={onOpen}
                    onDecide={onDecide}
                  />
                </Animated.View>
              </Animated.View>
            ));
          })}
        </View>
      </View>
    </EdgeFadeScrollView>
  );
}

/** Venstre side av kortene i en kolonne ved hvert stopp. De krymper mot høyre. */
const leftOf = ({ columns }: TreeLayout, c: number) =>
  columns[c].width.map((width, stop) => columns[c].right - width * columns[c].scale[stop]);

function MatchCard({
  match,
  height,
  arrow,
  onOpen,
  onDecide,
}: {
  match: KnockoutTreeMatch;
  height: number;
  arrow: number | Animated.AnimatedInterpolation<number>;
  onOpen: (match: MatchAt) => void;
  onDecide: (match: MatchAt) => void;
}) {
  const { colors } = useTheme();
  const { sides, note, result, open, decide, label } = match;
  const press = open ? () => onOpen(open) : decide ? () => onDecide(decide) : null;
  // Luften mellom navnene i skissen, etter hvor høyt kortet er.
  const gap = height >= 62 ? 8 : height >= 58 ? 4 : 0;
  const box = [styles.card, { height, backgroundColor: colors.surface, borderColor: colors.border }];
  const testID = `knockout-tree-${match.key}`;
  const words = (
    <>
      <View style={[styles.names, { gap }]}>
        {sides ? (
          sides.map((side, i) => <Name key={i} side={side} />)
        ) : (
          <Text style={[styles.name, { color: colors.muted }]} numberOfLines={1} maxFontSizeMultiplier={TEXT_CAP}>
            {note}
          </Text>
        )}
      </View>
      {result ? (
        <View style={[styles.names, styles.results, { gap }]}>
          <Text style={[styles.result, { color: colors.primary }]} maxFontSizeMultiplier={TEXT_CAP}>
            {result}
          </Text>
          <Text style={styles.name} maxFontSizeMultiplier={TEXT_CAP}>
            {' '}
          </Text>
        </View>
      ) : null}
    </>
  );
  if (!press) {
    return (
      <View accessible accessibilityLabel={label} style={box} testID={testID}>
        {words}
      </View>
    );
  }
  return (
    <Tap accessibilityRole="button" accessibilityLabel={label} onPress={press} style={box} testID={testID}>
      {words}
      <Animated.View style={[styles.arrow, { width: arrow }]}>
        <ChevronIcon direction="right" color={colors.primary} size={18} strokeWidth={2} />
      </Animated.View>
    </Tap>
  );
}

function Name({ side }: { side: KnockoutListSide }) {
  const { colors } = useTheme();
  return (
    <Text
      style={[styles.name, side.won && styles.won, { color: side.isPlayer ? colors.text : colors.muted }]}
      numberOfLines={1}
      // Et navn kortes som ellers i appen. Bare «Anna eller vinneren av ball B» krymper først.
      adjustsFontSizeToFit={!side.isPlayer}
      minimumFontScale={SMALLEST}
      maxFontSizeMultiplier={TEXT_CAP}
    >
      {side.name}
    </Text>
  );
}

/** Fra de to kortene før, sammen, og bort til kortet. */
function Lines({
  layout,
  column,
  card,
  follow,
  color,
}: {
  layout: TreeLayout;
  column: number;
  card: number;
  follow: Follow;
  color: string;
}) {
  const from = layout.columns[column - 1];
  const [above, below] = [from.cards[2 * card].y, from.cards[2 * card + 1].y];
  const { y } = layout.columns[column].cards[card];
  const middle = from.right + TREE_LINE_GAP;
  const reach = leftOf(layout, column).map((left) => left - middle);
  const top = (at: readonly number[]) => follow(at.map((v) => v - STROKE / 2));
  const line = { backgroundColor: color };
  return (
    <View
      pointerEvents="none"
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={StyleSheet.absoluteFill}
    >
      {[above, below].map((at, i) => (
        <Animated.View
          key={i}
          style={[styles.line, line, { left: from.right, width: TREE_LINE_GAP + STROKE / 2, transform: [{ translateY: top(at) }] }]}
        />
      ))}
      <Animated.View
        style={[
          styles.upright,
          line,
          {
            left: middle - STROKE / 2,
            transform: [{ translateY: top(above) }, { scaleY: follow(above.map((v, i) => below[i] - v + STROKE)) }],
          },
        ]}
      />
      <Animated.View
        style={[
          styles.line,
          styles.across,
          line,
          { left: middle, transform: [{ translateY: top(y) }, { scaleX: follow(reach) }] },
        ]}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  head: { position: 'absolute', left: 0, top: 0 },
  headText: { ...interLine(12, 16), fontFamily: FONTS.sansSemiBold },
  place: { position: 'absolute', top: 0, width: TREE_CARD_WIDTH, alignItems: 'flex-end', transformOrigin: '100% 50%' },
  card: { width: '100%', borderWidth: 1, borderRadius: 14, paddingHorizontal: 12, flexDirection: 'row', alignItems: 'center' },
  names: { flex: 1, minWidth: 0, justifyContent: 'center' },
  results: { flex: 0, marginLeft: 8, alignItems: 'flex-end' },
  name: { ...interLine(15, LINE), fontFamily: FONTS.sans },
  won: { fontFamily: FONTS.sansSemiBold },
  result: fraunces(500, 17, LINE),
  arrow: { alignItems: 'flex-end', overflow: 'hidden' },
  line: { position: 'absolute', top: 0, height: STROKE },
  // Én høy og én bred, så skaleringen er lengden.
  upright: { position: 'absolute', top: 0, width: STROKE, height: 1, transformOrigin: '50% 0%' },
  across: { width: 1, transformOrigin: '0% 50%' },
});
