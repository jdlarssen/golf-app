// native/app/src/components/create/TeeDot.tsx
// Prikken foran en tee: på tee-knappene i «Hvor og når?» og på tee-tegnet per
// spiller (#3097 tillegg 3). Uten kjent farge får den nettets nøytrale
// `--tee-none`.
import { StyleSheet, View } from 'react-native';
import type { TeeColor } from '../../../../../lib/courses/teeColors';
import { TEE_DOT_COLORS, TEE_DOT_NONE, useTheme } from '../../theme';

export function TeeDot({ color }: { color: TeeColor | null }) {
  const { scheme } = useTheme();
  return (
    <View
      style={[styles.dot, { backgroundColor: color ? TEE_DOT_COLORS[color] : TEE_DOT_NONE[scheme] }]}
      testID={`tee-dot-${color ?? 'none'}`}
    />
  );
}

const styles = StyleSheet.create({
  dot: { width: 12, height: 12, borderRadius: 6, borderWidth: 1, borderColor: 'rgba(0, 0, 0, 0.25)' },
});
