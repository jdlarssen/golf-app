// native/app/src/components/LineText.tsx
// #3044: navn og titler på én linje ble «D…» med den største skriften.
import type { ReactNode } from 'react';
import { StyleSheet, Text, View, type TextProps } from 'react-native';
import { useStackedText } from '../lib/useStackedText';

/** Tekst på én linje, som tegnet. Med stor skrift går den på så mange linjer den trenger. */
export function LineText(props: Omit<TextProps, 'numberOfLines'>) {
  const stacked = useStackedText();
  return <Text {...props} numberOfLines={stacked ? undefined : 1} />;
}

/**
 * Det som står til høyre i raden, når det er mer enn én ting. Med stor skrift går hele
 * gruppa ned på neste linje, så «−» og «+» aldri havner på hver sin.
 */
export function RowEnd({ gap = 12, children }: { gap?: number; children: ReactNode }) {
  return <View style={[styles.end, { gap }]}>{children}</View>;
}

/**
 * Stilene for en rad med tekst til venstre og noe til høyre, med stor skrift. Teksten
 * får minst 70 % av bredden, og det til høyre går ned på neste linje når det ikke får
 * plass. Begge er tomme med vanlig skrift.
 *
 * Et navn får gå over flere linjer bare når det til høyre har fast størrelse, har tak på
 * skriften eller går samlet ned (`RowEnd`). Ellers tar naboen plassen, og navnet brytes
 * bokstav for bokstav: la det da stå på én linje.
 */
export function useWrappingRow() {
  const stacked = useStackedText();
  return { row: stacked ? styles.row : null, text: stacked ? styles.text : null };
}

const styles = StyleSheet.create({
  end: { flexDirection: 'row', alignItems: 'center', maxWidth: '100%' },
  row: { flexWrap: 'wrap' },
  // Må ikke kunne krympe: når bare ett barn i raden både vokser og krymper, regner Yoga det
  // fra 0 og ser bort fra de 70 prosentene. Da brytes raden aldri.
  text: { flexGrow: 1, flexShrink: 0, flexBasis: '70%' },
});
