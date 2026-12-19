// #3097 tillegg 5, punkt 11: en trykkflate er minst 44 pt høy. Android måler
// selve flaten, ikke `hitSlop`, så målet gjelder høyden i stilen (`height` eller
// `minHeight`), og bredden når den er satt.
import { StyleSheet, type StyleProp, type ViewStyle } from 'react-native';
import { TAP } from '../theme';

export function expectTouchTarget(props: { style?: StyleProp<ViewStyle> }): void {
  const flat = StyleSheet.flatten(props.style) ?? {};
  const height = Math.max(Number(flat.height ?? 0), Number(flat.minHeight ?? 0));
  expect(height).toBeGreaterThanOrEqual(TAP);
  const width = Math.max(Number(flat.width ?? 0), Number(flat.minWidth ?? 0));
  if (width > 0) expect(width).toBeGreaterThanOrEqual(TAP);
}
