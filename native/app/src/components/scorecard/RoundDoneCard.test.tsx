// RoundDoneCard (Type C, #2299): kortet tegner modellen fra `buildRoundDoneModel`
// og regner ingenting selv. Her låses seksjonene, at raden for den som mangler
// et hull åpner hullet, og at den faste linja (`RoundDoneBar`) sender begge
// trykkene videre. Tallene og tekstene er låst i `roundDone.test.ts` og
// `lib/scorecard/roundSummary.test.ts`.
import { fireEvent, render, screen, within } from '@testing-library/react-native';
import { StyleSheet } from 'react-native';
import type { RoundDoneModel } from '../../lib/roundDone';
import { TITLE_TEXT_CAP } from '../../theme';
import { RoundDoneBar, RoundDoneCard, roundDoneBarHeight } from './RoundDoneCard';

/* eslint-disable @typescript-eslint/no-require-imports -- jest.mock-factories heises over importene og må bruke require */
jest.mock('react-native-safe-area-context', () =>
  require('react-native-safe-area-context/jest/mock').default,
);
/* eslint-enable @typescript-eslint/no-require-imports */

const MODEL: RoundDoneModel = {
  lastHole: 18,
  greetingName: 'Sigrid',
  headline: { kind: 'points', value: 38 },
  birdies: 2,
  standing: { rank: 3, tied: false },
  best: { holeNumber: 7, strokes: 2, par: 3, term: 'birdie', holeInOne: false },
  worst: { holeNumber: 13, strokes: 7, par: 4, term: 'tripleBogey', holeInOne: false },
  flight: [
    { kind: 'complete', names: 'Marte og Tore' },
    { kind: 'missing', userId: 'jonas', name: 'Jonas', holes: [17], firstHole: 17 },
  ],
};

it('viser seksjonene, åpner hullet som mangler, har knappene i linja og ingen plass uten tavle', async () => {
  const onOpenHole = jest.fn();
  const onReview = jest.fn();
  const onBack = jest.fn();
  const { rerender } = await render(
    <>
      <RoundDoneCard model={MODEL} onOpenHole={onOpenHole} />
      <RoundDoneBar lastHole={18} onReview={onReview} onBack={onBack} />
    </>,
  );

  for (const id of [
    'round-done-card',
    'round-done-greeting',
    'round-done-headline',
    'round-done-birdies',
    'round-done-place',
    'round-done-best',
    'round-done-worst',
    'round-done-flight',
    'round-done-complete',
    'round-done-bar',
  ]) {
    expect(screen.getByTestId(id)).toBeTruthy();
  }
  // #3044: tre kolonner deler bredden. Uten tak ble «36» til «3» over «6» med stor skrift.
  const texts = within(screen.getByTestId('round-done-headline')).getAllByText(/./);
  expect(texts.map((t) => t.props.maxFontSizeMultiplier)).toEqual([TITLE_TEXT_CAP, TITLE_TEXT_CAP]);
  await fireEvent.press(screen.getByTestId('round-done-missing-jonas'));
  expect(onOpenHole).toHaveBeenCalledWith(17);
  await fireEvent.press(screen.getByTestId('round-done-review'));
  expect(onReview).toHaveBeenCalledTimes(1);
  await fireEvent.press(screen.getByTestId('round-done-back'));
  expect(onBack).toHaveBeenCalledTimes(1);
  // Skjermen gir innholdet like mye luft nederst som `roundDoneBarHeight` sier.
  // Endres linjas stil uten konstantene, stemmer ikke summen lenger.
  const bar = StyleSheet.flatten(screen.getByTestId('round-done-bar').props.style);
  const review = StyleSheet.flatten(screen.getByTestId('round-done-review').props.style);
  const back = StyleSheet.flatten(screen.getByTestId('round-done-back').props.style);
  expect(
    Number(bar.borderTopWidth) +
      Number(bar.paddingTop) +
      Number(review.minHeight) +
      Number(bar.gap) +
      Number(back.minHeight) +
      Number(bar.paddingBottom),
  ).toBe(roundDoneBarHeight(0));

  await rerender(
    <RoundDoneCard model={{ ...MODEL, standing: null, flight: null }} onOpenHole={onOpenHole} />,
  );
  expect(screen.queryByTestId('round-done-place')).toBeNull();
  expect(screen.queryByTestId('round-done-flight')).toBeNull();
});

it('poeng under null har det lange minustegnet (#3209)', async () => {
  await render(<RoundDoneCard model={{ ...MODEL, headline: { kind: 'points', value: -4 } }} onOpenHole={jest.fn()} />);
  expect(within(screen.getByTestId('round-done-headline')).getByText('−4')).toBeTruthy();
});
