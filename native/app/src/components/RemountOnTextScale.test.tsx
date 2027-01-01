// native/app/src/components/RemountOnTextScale.test.tsx
// #3199: skjermer med noe skrevet eller valgt beholder det når skriftstørrelsen endres. Type C.
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { useState } from 'react';
import { Dimensions, Text } from 'react-native';
import type { RootStackParamList } from '../navigation';
import { RemountOnTextScale } from './RemountOnTextScale';

const before = Dimensions.get('window');
beforeEach(() => Dimensions.set({ window: { ...before, fontScale: 1 } }));
afterAll(() => Dimensions.set({ window: before }));

function Choice() {
  const [chosen, setChosen] = useState(false);
  return <Text testID="choice" onPress={() => setChosen(true)}>{chosen ? 'valgt' : 'tomt'}</Text>;
}

it.each<[keyof RootStackParamList, string]>([
  ['RoundInvite', 'valgt'], // lagnavnet og vennene på laget
  ['EndGame', 'valgt'], // sidepremiene
  ['CupParticipants', 'valgt'], // gjesten som er skrevet, men ikke lagt til
  ['CupSideAwards', 'valgt'], // poengene som ikke er lagret
  ['CupWithdraw', 'valgt'], // om makkeren spiller videre
  ['Approve', 'valgt'], // grunnen som er skrevet
  ['MarkerApprove', 'valgt'],
  ['CupSwapPlayer', 'valgt'], // hvem som går ut, og hvem som går inn
  ['KnockoutDecide', 'valgt'], // vinneren som ikke er lagret
  ['TeamSlotPicker', 'valgt'], // vennen som er valgt til laget
  ['Friends', 'valgt'], // e-posten som er skrevet
  ['GameHome', 'tomt'], // åpnes på nytt, så teksten er hel
])('%s: valget er «%s» etter at skriftstørrelsen er endret', async (name, after) => {
  await render(<RemountOnTextScale screen={name}><Choice /></RemountOnTextScale>);
  await fireEvent.press(screen.getByTestId('choice'));
  await act(async () => Dimensions.set({ window: { ...before, fontScale: 1.35 } }));
  expect(screen.getByTestId('choice')).toHaveTextContent(after);
});
