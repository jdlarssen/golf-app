// #2930: en rad som ruller sidelengs, med myke kanter der det er mer å se.
//
// Uten hint ser en rad som går ut av kanten ut som en feil, og den som har tre
// venneforslag tror to er alt. Her toner kanten mot flaten bak (`fadeColor`,
// standard `colors.bg`) der raden stopper. Høyre kant står når innholdet er
// bredere enn raden og raden ikke er rullet til enden; venstre kant står når
// raden er rullet. Får alt plass, tegnes ingenting, så samme komponent kan
// ligge på rader som sjelden ruller.
//
// `style` går til den ytre `View`; `contentContainerStyle`, `testID` og
// tilgjengelighets-props går til `ScrollView`, som før. Toningene tar aldri
// trykk og leses ikke opp.
import { useCallback, useId, useMemo, useState, type Ref } from 'react';
import {
  Animated,
  ScrollView,
  StyleSheet,
  View,
  type LayoutChangeEvent,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
  type ScrollViewProps,
} from 'react-native';
import Svg, { Defs, LinearGradient, Path, Rect, Stop } from 'react-native-svg';
import { useTheme } from '../theme';

/** Bredden på toningen i kanten. */
export const EDGE_FADE_WIDTH = 24;
/** Slingringsmonn i målingene, så en brøkdel av en piksel ikke tenner en kant. */
const EPSILON = 1;

type Props = Omit<ScrollViewProps, 'horizontal'> & {
  /** #3199: til `scrollTo` på raden. */
  ref?: Ref<ScrollView>;
  /** Flaten bak raden. Standard `colors.bg`; i et kort er det `colors.surface`. */
  fadeColor?: string;
  /**
   * #3042: et vannrett felt av raden med en annen flate bak, som din egen rad i
   * en tabell. Der toner kanten mot feltets farge i stedet for `fadeColor`.
   * `radius` runder feltets hjørner mot høyre kant.
   */
  fadeBand?: FadeBand;
  /**
   * #3199: bredden på hver toning ut fra hvor langt raden er rullet og hvor mye
   * som er igjen. Uten står begge på `EDGE_FADE_WIDTH`.
   */
  fadeWidth?: (offset: number, remaining: number) => { left: number; right: number };
  /** #3199: følger rullingen i den native tråden, for det som flytter seg med fingeren. */
  scrollX?: Animated.Value;
};

type FadeBand = { top: number; height: number; color: string; radius?: number };

export function EdgeFadeScrollView({
  fadeColor,
  fadeBand,
  fadeWidth,
  scrollX,
  style,
  onLayout,
  onContentSizeChange,
  onScroll,
  children,
  ...rest
}: Props) {
  const { colors } = useTheme();
  const color = fadeColor ?? colors.bg;
  const [width, setWidth] = useState(0);
  const [contentWidth, setContentWidth] = useState(0);
  const [offset, setOffset] = useState(0);

  const overflows = contentWidth > width + EPSILON;
  const showLeft = overflows && offset > EPSILON;
  const showRight = overflows && offset + width < contentWidth - EPSILON;

  const handleLayout = (e: LayoutChangeEvent) => {
    setWidth(e.nativeEvent.layout.width);
    onLayout?.(e);
  };
  const handleContentSize = (w: number, h: number) => {
    setContentWidth(w);
    onContentSizeChange?.(w, h);
  };
  const handleScroll = useCallback(
    (e: NativeSyntheticEvent<NativeScrollEvent>) => {
      setOffset(e.nativeEvent.contentOffset.x);
      onScroll?.(e);
    },
    [onScroll],
  );

  // Samme hendelse så lenge `onScroll` er den samme. En ny for hver tegning ville koblet
  // den native rullingen av og på mens fingeren drar.
  const followScroll = useMemo(
    () =>
      scrollX &&
      Animated.event<NativeScrollEvent>([{ nativeEvent: { contentOffset: { x: scrollX } } }], {
        useNativeDriver: true,
        listener: handleScroll,
      }),
    [scrollX, handleScroll],
  );

  const scrollProps = {
    ...rest,
    horizontal: true,
    onLayout: handleLayout,
    onContentSizeChange: handleContentSize,
    scrollEventThrottle: 16,
  };
  const widths = fadeWidth?.(offset, contentWidth - width - offset);

  return (
    <View style={style}>
      {followScroll ? (
        <Animated.ScrollView {...scrollProps} onScroll={followScroll}>
          {children}
        </Animated.ScrollView>
      ) : (
        <ScrollView {...scrollProps} onScroll={handleScroll}>
          {children}
        </ScrollView>
      )}
      {showLeft ? <Fade side="left" color={color} band={fadeBand} width={widths?.left} /> : null}
      {showRight ? <Fade side="right" color={color} band={fadeBand} width={widths?.right} /> : null}
    </View>
  );
}

function Fade({
  side,
  color,
  band,
  width,
}: {
  side: 'left' | 'right';
  color: string;
  band?: FadeBand;
  width?: number;
}) {
  // Hver rad har sin egen gradient-id, så to rader på samme skjerm ikke deler
  // definisjon.
  const id = `edge-fade-${useId().replace(/[^A-Za-z0-9_-]/g, '')}`;
  const left = side === 'left';
  const gradient = (gradientId: string, stopColor: string) => (
    <LinearGradient id={gradientId} x1="0" y1="0" x2="1" y2="0">
      <Stop offset="0" stopColor={stopColor} stopOpacity={left ? 1 : 0} />
      <Stop offset="1" stopColor={stopColor} stopOpacity={left ? 0 : 1} />
    </LinearGradient>
  );
  // Tegningen inni får ikke med seg en ny bredde. Den er derfor alltid like bred, og presses
  // sammen mot kanten den står ved.
  const squeezed = width !== undefined && {
    transform: [{ scaleX: width / EDGE_FADE_WIDTH }],
    transformOrigin: side,
  };
  return (
    <View
      pointerEvents="none"
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={[styles.fade, left ? styles.left : styles.right, squeezed]}
      testID={`edge-fade-${side}`}
    >
      <Svg width="100%" height="100%">
        <Defs>
          {gradient(id, color)}
          {band ? gradient(`${id}-band`, band.color) : null}
        </Defs>
        {band ? (
          <>
            <Rect width="100%" height={band.top} fill={`url(#${id})`} testID={`edge-fade-${side}-above`} />
            <Path
              d={bandPath(band, left ? 0 : (band.radius ?? 0))}
              fill={`url(#${id}-band)`}
              testID={`edge-fade-${side}-band`}
            />
            <Rect
              y={band.top + band.height}
              width="100%"
              height="100%"
              fill={`url(#${id})`}
              testID={`edge-fade-${side}-below`}
            />
          </>
        ) : (
          <Rect width="100%" height="100%" fill={`url(#${id})`} />
        )}
      </Svg>
    </View>
  );
}

/** Feltet i toningens bredde, med runde hjørner mot høyre når `radius` er over 0. */
function bandPath({ top, height }: FadeBand, radius: number): string {
  const bottom = top + height;
  if (radius === 0) return `M0 ${top}H${EDGE_FADE_WIDTH}V${bottom}H0Z`;
  const inner = EDGE_FADE_WIDTH - radius;
  const arc = `A${radius} ${radius} 0 0 1`;
  return `M0 ${top}H${inner}${arc} ${EDGE_FADE_WIDTH} ${top + radius}V${bottom - radius}${arc} ${inner} ${bottom}H0Z`;
}

const styles = StyleSheet.create({
  fade: { position: 'absolute', top: 0, bottom: 0, width: EDGE_FADE_WIDTH },
  left: { left: 0 },
  right: { right: 0 },
});
