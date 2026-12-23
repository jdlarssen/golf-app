import { useWindowDimensions } from 'react-native';

/** Fra denne tekststørrelsen går det som står til høyre i en rad, ned på egen linje. */
const STACK_FROM = 1.2;

/** #3174: med stor tekst brytes navn midt i ordet når tallet til høyre tar plassen. */
export function useStackedText(): boolean {
  return useWindowDimensions().fontScale > STACK_FROM;
}
