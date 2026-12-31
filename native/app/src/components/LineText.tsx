// native/app/src/components/LineText.tsx
// #3044: navn og titler på én linje ble «D…» med den største skriften.
import { StyleSheet, Text, type TextProps } from 'react-native';
import { useStackedText } from '../lib/useStackedText';

/** Tekst på én linje, som tegnet. Med stor skrift går den på så mange linjer den trenger. */
export function LineText(props: Omit<TextProps, 'numberOfLines'>) {
  const stacked = useStackedText();
  return <Text {...props} numberOfLines={stacked ? undefined : 1} />;
}

/**
 * Stilene for en rad med tekst til venstre og noe til høyre, med stor skrift. Teksten
 * får minst 70 % av bredden, og det til høyre går ned på neste linje når det ikke får
 * plass. Begge er tomme med vanlig skrift.
 */
export function useWrappingRow() {
  const stacked = useStackedText();
  return { row: stacked ? styles.row : null, text: stacked ? styles.text : null };
}

const styles = StyleSheet.create({
  row: { flexWrap: 'wrap' },
  text: { flexGrow: 1, flexShrink: 1, flexBasis: '70%' },
});
