// How far each text on a drawn part of a screen grows with large text (#3044).
import { screen, within } from '@testing-library/react-native';

/** The texts under `testID` that grow further than `cap`, or have no limit at all. */
export function textsAbove(testID: string, cap: number): string[] {
  return within(screen.getByTestId(testID, { includeHiddenElements: true }))
    .queryAllByText(/./, { includeHiddenElements: true })
    // A text inside a text follows the one around it.
    .filter((text) => text.parent?.type !== text.type)
    .filter((text) => !(text.props.maxFontSizeMultiplier <= cap))
    .map((text) => JSON.stringify(text.props.children));
}
