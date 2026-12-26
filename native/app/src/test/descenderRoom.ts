// native/app/src/test/descenderRoom.ts
// #3044: har bokstavene plass under grunnlinja når teksten er stor på Android?
import { StyleSheet, type StyleProp, type TextStyle } from 'react-native';

/** Android 14, `FontScaleConverterFactory`: stor tekst vokser mindre enn liten. */
const FROM = [8, 10, 12, 14, 18, 20, 24, 30, 100];
const TO: Record<string, number[]> = {
  '1.15': [9.2, 11.5, 13.8, 16.4, 19.8, 21.8, 25.2, 30, 100],
  '1.3': [10.4, 13, 15.6, 18.8, 21.6, 23.6, 26.4, 30, 100],
  '1.5': [12, 15, 18, 22, 24, 26, 28, 30, 100],
  '1.8': [14.4, 18, 21.6, 24.4, 27.6, 30.8, 32.8, 34.8, 100],
  '2': [16, 20, 24, 26, 30, 34, 36, 38, 100],
};

function scaled(size: number, to: number[]): number {
  const i = Math.max(1, FROM.findIndex((from) => from >= size));
  return to[i - 1] + ((size - FROM[i - 1]) / (FROM[i] - FROM[i - 1])) * (to[i] - to[i - 1]);
}

/**
 * Linjehøyden regnes om som en større tekst, så linja kan bli lavere enn
 * bokstavene. React Native tar halvparten av det som mangler nederst, og Android
 * klipper teksten i kanten av boksen (Fraunces: ascent 0,978 og descent 0,255).
 */
function missing(style: TextStyle): number {
  const { fontSize = 0, lineHeight = 0 } = style;
  return Math.max(
    ...Object.values(TO).map((to) => (scaled(fontSize, to) * (0.978 + 0.255) - scaled(lineHeight, to)) / 2),
  );
}

/** Plassen under teksten dekker det som mangler, og flytter ikke det som står under. */
export function expectDescenderRoom(heading: { props: { style?: StyleProp<TextStyle> } }): void {
  const style = StyleSheet.flatten(heading.props.style);
  const need = missing(style);
  expect(need).toBeGreaterThan(0);
  expect(Number(style.paddingBottom ?? 0)).toBeGreaterThan(need);
  expect(Math.abs(Number(style.paddingBottom) + Number(style.marginBottom))).toBeLessThan(4);
}
