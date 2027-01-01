// #2385: hullstripa øverst på hullsiden, som på designlerretet (`Main`).
//
// Én rad: de ni hullene i halvdelen du står i, og en brikke for den andre
// halvdelen («10–18» eller «1–9») som bytter hvilke ni som vises. Hullet du
// står på er alltid synlig når siden åpnes. Spilte hull er kremfylte piller,
// hullet du står på er fylt skog, og de som gjenstår har bare kant.
//
// #2752: hullene kommer inn utenfra. På en delt cup-dag er de 18 hullene to spill,
// men stripa er den samme. Har spillet bare én halvdel, står ingen brikke.
//
// Trykkflatene er 44 pt høye og 34 pt brede. Ni hull på én rad gir ikke
// plass til 44 pt i bredden på en telefon. Brikkene er avlange (22 × 30), slik
// artboardet tegnes i nettleseren (eierens svar #2385).
//
// #2928: `hitSlop` lar flatene møtes, uten å endre det som tegnes. Hvert hull
// tar halve mellomrommet (2 pt) på hver side, det første går ut til kanten av
// skjermen, og det siste før brikka stopper der brikkas egen utvidelse begynner.
//
// #3042 K7-1: brikka står på én linje der den får plass, ellers på to. Regelen
// og tallene står i `holeStripLayout.ts`. Stripa måler sin egen bredde og
// brikkas tekst (usynlige kopier med samme skrift), og står som før til begge
// er målt.
//
// #3042 funn 2: stripa kan dras sidelengs. Halvdelene er to sider i en
// vannrett rullerad som låser seg på hele sider (`pagingEnabled`): dra mot
// venstre viser 10–18, dra mot høyre viser 1–9. Brikka ruller til den andre
// siden. Raden tar ikke et trykk når den rulles, så et drag velger aldri et hull.
// Med «Reduser bevegelse» glir ingenting: raden rulles ikke med fingeren, og et
// drag eller et trykk på brikka bytter side med en gang. Et spill med én halvdel
// har ingen rullerad. Hullsiden har ingen annen sidelengs bevegelse der stripa
// står (sveipet på hullnummeret finnes bare i sollys, og da står ingen stripe).
//
// #3042 K9-2: hullsiden nøkles på hullet, så stripa monteres på nytt ved hvert
// hullbytte. Målingene lever derfor i hullsiden, utenfor det nøklede treet:
// stripa melder dem med `onMeasure` og starter fra `initialMeasure`, så første
// bilde etter et bytte har rulleraden og brikka på én linje. Måler stripa noe
// nytt (iPaden snus, større tekst), gjelder den nye målingen og meldes igjen.
// Første hull i en økt måles som før.
import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AccessibilityInfo,
  PanResponder,
  ScrollView,
  StyleSheet,
  Text,
  View,
  type LayoutChangeEvent,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
} from 'react-native';
import { Tap } from '../Tap';
import { FONTS, fraunces, frauncesFamily, TAP, useTheme } from '../../theme';
import { HOLE_BOX_TEXT_CAP } from './holeTextCap';
import {
  CHIP_MARGIN,
  alignFits,
  chipFit,
  pageAfterDrag,
  pageForOffset,
  startPage,
  STRIP_EDGE,
  STRIP_GAP,
  STRIP_HOLE_W,
  stripHalves,
  type ChipFit,
} from './holeStripLayout';

export { STRIP_EDGE, STRIP_GAP } from './holeStripLayout';

/**
 * Skjermleserens tekst per hull, ordrett webbens `holes.entry.hullAriaLabel*`
 * (låst i testen mot messages/no.json).
 */
export const STRIP_LABELS = {
  plain: 'Hull {n}',
  done: 'Hull {n} – score ført',
  missing: 'Hull {n} – mangler score',
} as const;

function stripLabel(n: number, filled: boolean, passed: boolean): string {
  const key = filled ? 'done' : passed ? 'missing' : 'plain';
  return STRIP_LABELS[key].replace('{n}', String(n));
}

/**
 * Brikka: ut til hull 9 (mellomrommet og egen marg) og til kanten av skjermen.
 * `CHIP_SLOP` er slik det står før noe er målt (#3042).
 */
export function chipSlop(fit: Pick<ChipFit, 'gap' | 'end'>): { left: number; right: number } {
  return { left: fit.gap + CHIP_MARGIN, right: fit.end };
}
export const CHIP_SLOP = chipSlop({ gap: STRIP_GAP, end: STRIP_EDGE });

/**
 * #2928: hvor langt trykkflaten til hull nummer `i` i raden går ut på hver side.
 * Uten brikke går det siste hullet ut til kanten, som det første. `gap` er
 * mellomrommet raden står med (#3042: smalere på 375 pt).
 */
export function stripSlop(
  i: number,
  count: number,
  chip: boolean,
  gap: number = STRIP_GAP,
): { left: number; right: number } {
  const half = gap / 2;
  const left = i === 0 ? STRIP_EDGE : half;
  // Brikkas `hitSlop.left` (6) dekker hele luften fram til den (4 + 2).
  const right = i < count - 1 ? half : chip ? 0 : STRIP_EDGE;
  return { left, right };
}

/** Brikkas tekst for halvdelen `holes`: «10–18» på én linje, «10–» over «18» på to. */
function chipText(holes: readonly number[], lines: 1 | 2): string {
  return `${holes[0]}–${lines === 2 ? '\n' : ''}${holes[holes.length - 1]}`;
}

/** «Reduser bevegelse» i telefonens innstillinger, som `ScoreRail`. */
function useReduceMotion(): boolean {
  const [reduceMotion, setReduceMotion] = useState(false);
  useEffect(() => {
    let alive = true;
    void AccessibilityInfo.isReduceMotionEnabled()
      .then((value) => {
        if (alive) setReduceMotion(value);
      })
      .catch(() => undefined);
    const sub = AccessibilityInfo.addEventListener('reduceMotionChanged', setReduceMotion);
    return () => {
      alive = false;
      sub.remove();
    };
  }, []);
  return reduceMotion;
}

/** Det stripa sist målte: bredden og brikketekstenes bredde (K9-2). */
export type StripMeasure = { width: number; measured: Record<string, number> };

export function HoleStrip({
  holeNumber,
  holes: allHoles,
  order = allHoles,
  filled,
  onGo,
  initialMeasure,
  onMeasure,
}: {
  holeNumber: number;
  /** Hullene i runden, stigende. */
  holes: readonly number[];
  /** De samme hullene i rekkefølgen gruppa går dem (`groupOrder`). Uten den: stigende. */
  order?: readonly number[];
  /** Hullene med score på raden du fører. */
  filled: readonly number[];
  onGo: (hole: number) => void;
  /** K9-2: målingene fra forrige hull, eid av hullsiden. Uten dem måles alt på nytt. */
  initialMeasure?: StripMeasure | null;
  /** K9-2: får hver ny måling, så hullsiden kan gi den til neste hull. */
  onMeasure?: (measure: StripMeasure) => void;
}) {
  const halves = stripHalves(allHoles);
  // #3174: hullene gruppa har gått forbi. Et tomt hull mangler score bare der.
  const passed = order.slice(0, Math.max(0, order.indexOf(holeNumber)));
  const [page, setPage] = useState(() => startPage(halves, holeNumber));
  // Stripas bredde, og hvor raden står rullet når bredden er ny (#3042).
  const [frame, setFrame] = useState(() => {
    const width = initialMeasure?.width ?? 0;
    return { width, x: startPage(halves, holeNumber) * width };
  });
  const [measured, setMeasured] = useState<Record<string, number>>(() => initialMeasure?.measured ?? {});
  useEffect(() => {
    if (frame.width > 0) onMeasure?.({ width: frame.width, measured });
  }, [onMeasure, frame.width, measured]);
  const reduceMotion = useReduceMotion();
  const pager = useRef<ScrollView>(null);
  const paged = halves.length > 1 && frame.width > 0;

  // Hvor raden skal rulles til, og om den glir dit. Rullingen skjer i en effekt,
  // så dragets handler slipper å lese `pager` (react-hooks/refs).
  const [jump, setJump] = useState<{ x: number; animated: boolean } | null>(null);
  useEffect(() => {
    if (jump) pager.current?.scrollTo({ x: jump.x, y: 0, animated: jump.animated });
  }, [jump]);
  const show = (next: number, animated: boolean) => {
    setPage(next);
    setJump({ x: next * frame.width, animated });
  };
  const onScroll = (event: NativeSyntheticEvent<NativeScrollEvent>) => {
    setPage(pageForOffset(event.nativeEvent.contentOffset.x, frame.width, halves.length));
  };
  // Med redusert bevegelse rulles ikke raden med fingeren; et drag sidelengs
  // bytter side med en gang. Terskelen er den samme som sveipet i sollys.
  const drag = useMemo(
    () =>
      PanResponder.create({
        onMoveShouldSetPanResponder: (_event, gesture) =>
          Math.abs(gesture.dx) > 12 && Math.abs(gesture.dx) > Math.abs(gesture.dy) * 1.5,
        onPanResponderRelease: (_event, gesture) => {
          const next = pageAfterDrag(page, gesture.dx, halves.length);
          if (next === page) return;
          setPage(next);
          setJump({ x: next * frame.width, animated: false });
        },
      }),
    [page, halves.length, frame.width],
  );
  const startOffset = useMemo(() => ({ x: frame.x, y: 0 }), [frame.x]);

  const measure = (text: string) => (event: LayoutChangeEvent) => {
    const w = event.nativeEvent.layout.width;
    setMeasured((prev) => (prev[text] === w ? prev : { ...prev, [text]: w }));
  };
  // Begge halvdelene får samme mellomrom, så hullene står stille når stripa dras.
  const fits = alignFits(
    halves.map((half, p) => {
      const other = halves.length > 1 ? halves[1 - p] : null;
      return chipFit({
        width: frame.width,
        count: half.length,
        oneLine: other ? (measured[chipText(other, 1)] ?? 0) : 0,
        twoLine: other ? (measured[chipText(other, 2)] ?? 0) : 0,
      });
    }),
  );
  const row = (p: number) => {
    const other = halves.length > 1 ? halves[1 - p] : null;
    return (
      <StripRow
        key={p}
        holes={halves[p]}
        other={other}
        holeNumber={holeNumber}
        filled={filled}
        passed={passed}
        onGo={onGo}
        onOther={() => show(1 - p, !reduceMotion)}
        fit={fits[p]}
        width={paged ? frame.width : undefined}
        hidden={paged && p !== page}
      />
    );
  };

  return (
    <View
      testID="hole-strip"
      onLayout={(event) => {
        const width = event.nativeEvent.layout.width;
        // Ny bredde (første måling, eller iPaden snus): siden du står på blir
        // stående.
        if (width === frame.width) return;
        setFrame({ width, x: page * width });
        setJump({ x: page * width, animated: false });
      }}
      {...(paged && reduceMotion ? drag.panHandlers : null)}
    >
      {paged ? (
        <ScrollView
          ref={pager}
          horizontal
          pagingEnabled
          scrollEnabled={!reduceMotion}
          showsHorizontalScrollIndicator={false}
          contentOffset={startOffset}
          onScroll={onScroll}
          scrollEventThrottle={16}
          testID="hole-strip-pager"
        >
          {halves.map((_half, p) => row(p))}
        </ScrollView>
      ) : (
        halves.length > 0 ? row(Math.min(page, halves.length - 1)) : null
      )}
      {halves.length > 1 ? (
        // Tar ikke trykk: ellers ville de usynlige tekstene stjele trykk fra hull 1.
        <View
          style={styles.measure}
          pointerEvents="none"
          accessibilityElementsHidden
          importantForAccessibility="no-hide-descendants"
        >
          {halves.flatMap((half) =>
            ([1, 2] as const).map((lines) => (
              <Text
                key={`${half[0]}-${lines}`}
                maxFontSizeMultiplier={HOLE_BOX_TEXT_CAP}
                onLayout={measure(chipText(half, lines))}
                style={styles.chipText}
                testID={`hole-strip-measure-${half[0]}-${lines}`}
              >
                {chipText(half, lines)}
              </Text>
            )),
          )}
        </View>
      ) : null}
    </View>
  );
}

/** Én halvdel: ni hull og brikka for den andre halvdelen. */
function StripRow({
  holes,
  other,
  holeNumber,
  filled,
  passed,
  onGo,
  onOther,
  fit,
  width,
  hidden,
}: {
  holes: readonly number[];
  /** Den andre halvdelen, eller `null` når spillet bare har én. */
  other: readonly number[] | null;
  holeNumber: number;
  filled: readonly number[];
  passed: readonly number[];
  onGo: (hole: number) => void;
  onOther: () => void;
  fit: ChipFit;
  /** Sidens bredde i rulleraden; uten rullerad fyller raden stripa. */
  width: number | undefined;
  /** Siden som er rullet ut av syne, skjules for skjermleseren. */
  hidden: boolean;
}) {
  const { colors, hole, scheme } = useTheme();
  // Kremen på skogen i lys drakt; i mørk er skogen salvie, og tallet følger
  // `onPrimary`.
  const onCurrent = scheme === 'dark' ? colors.onPrimary : colors.onStrong;
  return (
    <View
      style={[styles.row, { gap: fit.gap, paddingRight: other ? fit.end : STRIP_EDGE }, width ? { width } : null]}
      accessibilityElementsHidden={hidden}
      importantForAccessibility={hidden ? 'no-hide-descendants' : 'auto'}
      testID={`hole-strip-row-${holes[0]}`}
    >
      {holes.map((n, i) => {
        const isCurrent = n === holeNumber;
        const isFilled = filled.includes(n);
        return (
          <Tap
            key={n}
            onPress={() => onGo(n)}
            hitSlop={stripSlop(i, holes.length, other !== null, fit.gap)}
            style={styles.hit}
            testID={`hole-strip-${n}`}
            accessibilityRole="button"
            accessibilityState={{ selected: isCurrent }}
            accessibilityLabel={stripLabel(n, isFilled, passed.includes(n))}
          >
            <View
              testID={`hole-strip-${n}-pill`}
              style={[
                styles.pill,
                isCurrent
                  ? { backgroundColor: colors.primary }
                  : isFilled
                    ? { backgroundColor: colors.trackBg }
                    : { borderWidth: hole.borderW, borderColor: colors.border },
              ]}
            >
              <Text maxFontSizeMultiplier={HOLE_BOX_TEXT_CAP}
                style={[
                  styles.number,
                  isCurrent
                    ? { color: onCurrent, fontFamily: frauncesFamily(600, 14) }
                    : { color: colors.muted },
                ]}
              >
                {n}
              </Text>
            </View>
          </Tap>
        );
      })}
      {other ? (
        <Tap
          onPress={onOther}
          // Brikka er smal i designet; trykkflaten går ut til hull 9 og til
          // kanten av skjermen.
          hitSlop={chipSlop(fit)}
          style={styles.chip}
          testID="hole-strip-other-half"
          accessibilityRole="button"
          accessibilityLabel={`Vis hull ${chipText(other, 1)}`}
        >
          {/* #3042 K7-1 (eierens svar: «Ja, én linje»): «10–18» på én linje der
              den får plass når mellomrommene mellom hullene gir etter ned til
              `MIN_GAP` (393 pt). Ellers to linjer, «10–» over «18», som designet
              (#2385). Regelen er `chipFit`. */}
          <Text
            maxFontSizeMultiplier={HOLE_BOX_TEXT_CAP}
            style={[styles.chipText, { color: colors.muted }]}
            testID="hole-strip-other-half-text"
          >
            {chipText(other, fit.lines)}
          </Text>
        </Tap>
      ) : null}
    </View>
  );
}

// Designets mål (`Main`, slik nettleseren tegner det): knapper på 34 pt med
// 4 pt mellom fra 16 pt inn, og brikker på 22 × 30 pt med helt runde ender.
const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: STRIP_GAP, paddingTop: 6, paddingHorizontal: STRIP_EDGE },
  hit: { width: STRIP_HOLE_W, height: TAP, alignItems: 'center', justifyContent: 'center' },
  pill: {
    width: 22,
    height: 30,
    borderRadius: 11,
    alignItems: 'center',
    justifyContent: 'center',
  },
  number: { ...fraunces(500, 14) },
  chip: { minHeight: TAP, marginLeft: CHIP_MARGIN, justifyContent: 'center' },
  chipText: { fontSize: 11, fontFamily: FONTS.sans },
  // Usynlige kopier av brikkas tekst, bare for å måle dem. Står utenfor raden;
  // `flex-start` gir hver tekst sin egen bredde.
  measure: { position: 'absolute', top: 0, left: 0, opacity: 0, alignItems: 'flex-start' },
});
