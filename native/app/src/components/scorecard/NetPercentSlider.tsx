// #3042 K16-5 (tillegg 2): glidebryteren for nettoprosent, 0–100 % i steg på 5.
//
// Appen har ingen slider-pakke, og en ny native modul krever nytt bygg, så
// bryteren er en View med PanResponder. Fingeren eier posisjonen: tallet regnes
// fra `locationX` og sendes opp med `onChange`. Barna tar ikke imot trykk, så
// `locationX` er alltid målt fra sporets venstre kant. Skjermleseren får en
// justerbar kontroll med verdien og «øk»/«senk» i steg på 5.
import { useMemo, useState } from 'react';
import {
  PanResponder,
  StyleSheet,
  View,
  type AccessibilityActionEvent,
  type GestureResponderEvent,
  type LayoutChangeEvent,
} from 'react-native';
import {
  NET_PERCENT_MAX,
  NET_PERCENT_MIN,
  NET_PERCENT_STEP,
  snapNetPercent,
} from '../../../../../lib/scorecard/netPercent';
import { NET_PERCENT_TEXT } from '../../lib/netPercentCopy';
import { TAP, useTheme } from '../../theme';

const THUMB = 26;
const TRACK = 4;
const ACTIONS = [{ name: 'increment' as const }, { name: 'decrement' as const }];

export function NetPercentSlider({
  value,
  onChange,
  testID,
}: {
  value: number;
  onChange: (percent: number) => void;
  testID: string;
}) {
  const { colors } = useTheme();
  const [width, setWidth] = useState(0);
  // `pick` leser bare `locationX`, ikke gestens tilstand, så en ny responder
  // midt i et dra (ny bredde eller ny mottaker) fortsetter der fingeren er.
  const responder = useMemo(() => {
    const pick = (event: GestureResponderEvent) => {
      if (width <= THUMB) return;
      const x = event.nativeEvent.locationX - THUMB / 2;
      onChange(snapNetPercent((x / (width - THUMB)) * NET_PERCENT_MAX));
    };
    return PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onMoveShouldSetPanResponder: () => true,
      onPanResponderTerminationRequest: () => false,
      onPanResponderGrant: pick,
      onPanResponderMove: pick,
    });
  }, [width, onChange]);

  const onAction = (event: AccessibilityActionEvent) => {
    const step = event.nativeEvent.actionName === 'increment' ? NET_PERCENT_STEP : -NET_PERCENT_STEP;
    onChange(snapNetPercent(value + step));
  };

  const left = width > THUMB ? ((width - THUMB) * value) / NET_PERCENT_MAX : 0;
  return (
    <View
      style={styles.hit}
      onLayout={(event: LayoutChangeEvent) => setWidth(event.nativeEvent.layout.width)}
      accessible
      accessibilityRole="adjustable"
      accessibilityLabel={NET_PERCENT_TEXT.sliderLabel}
      accessibilityValue={{ min: NET_PERCENT_MIN, max: NET_PERCENT_MAX, now: value, text: `${value} %` }}
      accessibilityActions={ACTIONS}
      onAccessibilityAction={onAction}
      testID={testID}
      {...responder.panHandlers}
    >
      <View pointerEvents="none" style={[styles.track, { backgroundColor: colors.border }]}>
        <View style={[styles.fill, { width: left + THUMB / 2, backgroundColor: colors.primary }]} />
      </View>
      <View
        pointerEvents="none"
        style={[styles.thumb, { left, backgroundColor: colors.surface, borderColor: colors.primary }]}
        testID={`${testID}-thumb`}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  // Trykkflaten er 44 pt høy; sporet og knotten står midt i.
  hit: { height: TAP, justifyContent: 'center' },
  track: { height: TRACK, borderRadius: TRACK / 2, marginHorizontal: THUMB / 2, overflow: 'hidden' },
  fill: { height: TRACK, marginLeft: -THUMB / 2 },
  thumb: {
    position: 'absolute',
    top: (TAP - THUMB) / 2,
    width: THUMB,
    height: THUMB,
    borderRadius: THUMB / 2,
    borderWidth: 2,
  },
});
