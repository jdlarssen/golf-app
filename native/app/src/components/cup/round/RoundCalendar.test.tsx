// Blokka klipper seg selv, så `Tap` rører ikke kantene på den. Da må kanten stå
// som 0 når spillet byttes fra lagball til egen ball. Uten den skjuler Android
// teksten i blokka (se `androidClip` i `Tap.tsx`).
import { render, screen } from '@testing-library/react-native';
import { StyleSheet } from 'react-native';
import { newGame, type DraftKind } from '../../../../../../lib/cup/roundDraft';
import { RoundCalendar } from './RoundCalendar';

// Jest har stor skrift som standard. Da vises en liste, ikke kalenderen.
jest.mock('../../../lib/useStackedText', () => ({ useStackedText: () => false }));

const calendar = (kind: DraftKind) => <RoundCalendar games={[newGame('g', kind, 9)]} fresh={null} onOpen={() => {}} />;
const borderWidth = () => StyleSheet.flatten(screen.getByTestId('round-block-g-1').props.style).borderWidth;

it('setter kanten på blokka til 0 når spillet går fra lagball til egen ball', async () => {
  const view = await render(calendar('foursomes'));
  expect(borderWidth()).toBe(1.5);
  await view.rerender(calendar('singles'));
  expect(borderWidth()).toBe(0);
});
