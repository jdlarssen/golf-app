// #3113: en rad på tavla som åpner kortet til spilleren etter runden.
//
// Tavlene tegner radene sine selv; denne innpakningen bestemmer bare om raden
// er en knapp. Med `onPress` er den én knapp, ellers en flate uten trykk. Begge
// er ett element for skjermleseren: radens linje er etiketten, og
// «Se kortet til …» er hintet, så plass og tall leses som før.
import type { ReactNode } from 'react';
import { StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';
import { ChevronIcon } from '../icons/Icons';
import { Tap } from '../Tap';

/**
 * Hvem av spillerne et kort åpner: den første som fortsatt er med
 * (`cardOwner`). En som har trukket seg, har ingen brikke på kortskjermen.
 * `null` når ingen er igjen, og da er raden ingen knapp.
 */
export type CardOwnerOf = (ids: readonly string[]) => string | null;

/** Uten spillet å slå opp i: den første. Testene som tegner en visning alene, bruker den. */
export const firstOf: CardOwnerOf = (ids) => ids[0] ?? null;

/** Pilas bredde ytterst på raden. */
export const CARD_CHEVRON_W = 14;

export function CardRow({
  onPress,
  hint,
  label,
  style,
  testID,
  children,
}: {
  /** Åpner kortet. Uten den er raden ingen knapp. */
  onPress?: () => void;
  /** «Se kortet til Kari», det knappen gjør. */
  hint: string;
  /** Radens linje for skjermleseren. */
  label: string;
  style: StyleProp<ViewStyle>;
  testID: string;
  children: ReactNode;
}) {
  if (!onPress) {
    return (
      <View style={style} accessible accessibilityLabel={label} testID={testID}>
        {children}
      </View>
    );
  }
  return (
    <Tap
      style={style}
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityHint={hint}
      testID={testID}
    >
      {children}
    </Tap>
  );
}

/** Pila ytterst på raden, tegnet på at raden åpner kortet. */
export function CardChevron({
  color,
  style,
  testID,
}: {
  color: string;
  style?: StyleProp<ViewStyle>;
  testID: string;
}) {
  return (
    <View style={[styles.chevron, style]} testID={testID}>
      <ChevronIcon direction="right" color={color} size={16} strokeWidth={2} />
    </View>
  );
}

const styles = StyleSheet.create({
  chevron: { width: CARD_CHEVRON_W, alignItems: 'center', justifyContent: 'center' },
});
