// #3199: hele sluttspillet som et tre (den bevegelige skissen). Kolonnen lengst til
// venstre presses sammen mens du drar, så alle matchene i den synes uten å dra
// nedover. Målene kommer fra `lib/knockout/treeLayout.ts` og navnene fra
// `treeText.ts`; her tegnes de.
//
// Alt mellom to stopp er en rett linje. Derfor flytter den native tråden kortene
// selv, og ingenting tegnes på nytt mens fingeren drar. Bare bredden på de to siste
// kortene før finalen kan ikke flyttes slik, så den følger med fra JavaScript.
import { useCallback, useMemo, useRef, useState } from 'react';
import {
  Animated,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
  type GestureResponderEvent,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
} from 'react-native';
import type { KnockoutListSide, MatchAt } from '../../../../../lib/knockout/listText';
import { stopAfter, TREE_CARD_WIDTH, TREE_LINE_GAP, treeLayout, type TreeLayout } from '../../../../../lib/knockout/treeLayout';
import type { KnockoutTreeColumn, KnockoutTreeMatch } from '../../../../../lib/knockout/treeText';
import { useStackedText } from '../../lib/useStackedText';
import { FONTS, fraunces, interLine, useTheme } from '../../theme';
import { EDGE_FADE_WIDTH, EdgeFadeScrollView } from '../EdgeFadeScrollView';
import { ChevronIcon } from '../icons/Icons';
import { Tap } from '../Tap';

const LINE = 20;
const HEADS = 22;
const STROKE = 2;
/** Kortet er 218 bredt. Med denne skriften får vanlige fornavn plass når resultatet står under dem. */
const TEXT_CAP = 2;
/** «Semifinaler» står over et smalt kort ved siden av «Finale», og skal ikke nå bort til den. */
const HEAD_CAP = 1.6;
/** «vinneren av ball C eller D» får plass på 15. «Anna eller vinneren av ball B» er lengre og står på 13. */
const LONG_NAME = 26;
/** Flytter fingeren seg lenger enn dette, er det et sveip og ikke et trykk. */
const SWIPE = 10;
/** Pila og luften foran den. De smale kortene ved siden av finalen har ikke plass til den. */
const ARROW = 26;
/** Så bredt kan et resultat bli med den største skriften. */
const RESULT = 110;

/** Kolonnenavnene over treet, i den skriften telefonen har. */
export const treeHeadsHeight = (fontScale: number) => HEADS + 16 * (Math.min(fontScale, HEAD_CAP) - 1);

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
  // Alle kortene er like høye, så ett resultat under navnene gir en tredje linje i alle.
  const stacked = useStackedText() && columns.some((column) => column.matches.some((match) => match.result));
  const textHeight = (stacked ? 3 : 2) * Math.ceil(LINE * Math.min(fontScale, TEXT_CAP));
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
  const scroll = useRef<ScrollView>(null);
  const at = useRef(0);
  const onScroll = useCallback(
    (e: NativeSyntheticEvent<NativeScrollEvent>) => {
      at.current = e.nativeEvent.contentOffset.x;
      scrollXForWidth.setValue(at.current);
    },
    [scrollXForWidth],
  );
  // Et sveip skal bare nå til neste kolonne, som i skissen. På Android gjør
  // `disableIntervalMomentum` det. iPhone leser den ikke sammen med `snapToOffsets`, og
  // regner fra der sveipet ville ha endt. Da sendes treet til det neste stoppet i stedet.
  const onLetGo = ({ nativeEvent }: NativeSyntheticEvent<NativeScrollEvent>) => {
    const { contentOffset, targetContentOffset, velocity } = nativeEvent;
    const x = stopAfter(stops, contentOffset.x, velocity?.x ?? 0);
    if (targetContentOffset && Math.abs(targetContentOffset.x - x) > 1) scroll.current?.scrollTo({ x, animated: true });
  };
  // Et trykk mens treet glir, stanser det der det er. Da går det til den nærmeste kolonnen.
  const isDragged = useRef(false);
  const onTouchEnd = () => {
    const x = stopAfter(stops, at.current, 0);
    if (!isDragged.current && Math.abs(at.current - x) > 1) scroll.current?.scrollTo({ x, animated: true });
  };
  // Et raskt sveip kan rekke å bli et trykk på kortet det startet på, før appen vet at treet
  // ruller. Skjermleseren trykker uten en finger, og da er det ingen steder å måle fra.
  const touchX = useRef(0);
  const isSwipe = (e: GestureResponderEvent) => Math.abs(e.nativeEvent.pageX - touchX.current) > SWIPE;
  // Bare den native tråden flytter kortene. Når treet står stille, tegnes det en gang til fra
  // der det er. Ellers tror appen at kortene står på veien dit, og et trykk der fingeren
  // rører litt på seg, blir borte.
  const [, drawAgain] = useState(0);
  const onSettled = (e: NativeSyntheticEvent<NativeScrollEvent>) => {
    onScroll(e);
    scrollX.setValue(at.current);
    drawAgain((times) => times + 1);
  };

  return (
    <EdgeFadeScrollView
      ref={scroll}
      scrollX={scrollX}
      onScroll={onScroll}
      onScrollEndDrag={Platform.OS === 'ios' ? onLetGo : undefined}
      onTouchStart={(e) => {
        touchX.current = e.nativeEvent.pageX;
        isDragged.current = false;
      }}
      onScrollBeginDrag={() => {
        isDragged.current = true;
      }}
      onTouchEnd={onTouchEnd}
      onMomentumScrollEnd={onSettled}
      fadeWidth={fadeWidth}
      showsHorizontalScrollIndicator={false}
      snapToOffsets={stops}
      disableIntervalMomentum
      decelerationRate="fast"
      testID="knockout-tree"
    >
      {/* Med nye mål tegnes treet på nytt. Den native tråden flytter ellers bare noe av det. */}
      <View key={`${viewWidth}-${height}-${cardHeight}`} style={{ width: stops[stops.length - 1] + viewWidth, height: headsHeight + height }}>
        {columns.map((column, c) => (
          <Animated.View key={column.key} style={[styles.head, { transform: [{ translateX: follow(leftOf(layout, c)) }] }]}>
            <Text accessibilityRole="header" style={[styles.headText, { color: colors.muted }]} maxFontSizeMultiplier={HEAD_CAP}>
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
            const wide = (value: number) => width.map((w) => (w < TREE_CARD_WIDTH ? 0 : value));
            // Kortene i en kolonne ligger sammen, så skjermleseren leser kolonne for kolonne.
            return (
              <View key={column.key} pointerEvents="box-none" collapsable={false} style={StyleSheet.absoluteFill}>
                {column.matches.map((match, i) => (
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
                        textHeight={textHeight}
                        stacked={stacked}
                        arrow={narrows ? followWidth(wide(ARROW)) : ARROW}
                        room={narrows ? { maxWidth: followWidth(wide(RESULT)), opacity: followWidth(wide(1)) } : null}
                        onOpen={onOpen}
                        onDecide={onDecide}
                        isSwipe={isSwipe}
                      />
                    </Animated.View>
                  </Animated.View>
                ))}
              </View>
            );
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
  textHeight,
  stacked,
  arrow,
  room,
  onOpen,
  onDecide,
  isSwipe,
}: {
  match: KnockoutTreeMatch;
  height: number;
  /** Linjene med tekst. */
  textHeight: number;
  /** Resultatet står under navnene, ikke ved siden av. */
  stacked: boolean;
  arrow: number | Animated.AnimatedInterpolation<number>;
  /** Plassen til resultatet i et kort som blir smalt. Navnene går foran. */
  room: Record<'maxWidth' | 'opacity', Animated.AnimatedInterpolation<number>> | null;
  onOpen: (match: MatchAt) => void;
  onDecide: (match: MatchAt) => void;
  isSwipe: (e: GestureResponderEvent) => boolean;
}) {
  const { colors } = useTheme();
  const { sides, note, result, open, decide, label } = match;
  const press = open ? () => onOpen(open) : decide ? () => onDecide(decide) : null;
  // Luften mellom navnene i skissen, etter hvor høyt kortet er. Stor skrift tar av den.
  const gap = Math.min(height >= 62 ? 8 : height >= 58 ? 4 : 0, height - 4 - textHeight);
  const box = [styles.card, { height, backgroundColor: colors.surface, borderColor: colors.border }];
  const testID = `knockout-tree-${match.key}`;
  const both = (
    <>
      <View style={[styles.names, stacked && styles.under, { gap }]} testID="knockout-tree-names">
        {sides ? (
          sides.map((side, i) => <Name key={i} side={side} />)
        ) : (
          <Text style={[styles.name, { color: colors.muted }]} numberOfLines={1} maxFontSizeMultiplier={TEXT_CAP}>
            {note}
          </Text>
        )}
      </View>
      {result ? (
        <Animated.View style={[styles.names, styles.results, stacked && styles.resultUnder, { gap }, room]} testID="knockout-tree-result">
          <Text style={[styles.result, !stacked && styles.besideName, { color: colors.primary }]} numberOfLines={1} ellipsizeMode="clip" maxFontSizeMultiplier={TEXT_CAP}>
            {result}
          </Text>
          {stacked ? null : (
            <Text style={styles.name} maxFontSizeMultiplier={TEXT_CAP}>
              {' '}
            </Text>
          )}
        </Animated.View>
      ) : null}
    </>
  );
  const words = stacked ? <View style={styles.stack}>{both}</View> : both;
  if (!press) {
    return (
      <View accessible accessibilityLabel={label} style={box} testID={testID}>
        {words}
      </View>
    );
  }
  return (
    <Tap accessibilityRole="button" accessibilityLabel={label} onPress={(e) => (isSwipe(e) ? undefined : press())} style={box} testID={testID}>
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
      style={[styles.name, side.won && styles.won, !side.isPlayer && side.name.length > LONG_NAME && styles.long, { color: side.isPlayer ? colors.text : colors.muted }]}
      numberOfLines={1}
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
  results: { flex: 0, alignItems: 'flex-end', overflow: 'hidden' },
  stack: { flex: 1, minWidth: 0, flexDirection: 'column' },
  under: { flex: 0 },
  resultUnder: { alignItems: 'flex-start' },
  name: { ...interLine(15, LINE), fontFamily: FONTS.sans },
  won: { fontFamily: FONTS.sansSemiBold },
  long: { fontSize: 13 },
  result: fraunces(500, 17, LINE),
  besideName: { marginLeft: 8 },
  arrow: { alignItems: 'flex-end', overflow: 'hidden' },
  line: { position: 'absolute', top: 0, height: STROKE },
  // Én høy og én bred, så skaleringen er lengden.
  upright: { position: 'absolute', top: 0, width: STROKE, height: 1, transformOrigin: '50% 0%' },
  across: { width: 1, transformOrigin: '0% 50%' },
});
