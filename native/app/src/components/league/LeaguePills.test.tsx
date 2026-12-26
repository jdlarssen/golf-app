// Pillene vokser med skriften (Type B): en fast høyde klipper «Pågår» med stor skrift.
import { render, screen } from '@testing-library/react-native';
import { StyleSheet } from 'react-native';
import { PlayedPill, StatusPill, WindowChip } from './LeaguePills';

it('ingen av pillene har fast høyde, og de er som tegnet med vanlig skrift', async () => {
  await render(
    <>
      <StatusPill label="Pågår" live />
      <PlayedPill state="delivered" testID="played" />
      <WindowChip window="open" testID="chip" />
    </>,
  );
  const box = (id: string) => StyleSheet.flatten(screen.getByTestId(id).props.style);
  for (const [id, minHeight] of [['league-status', 24], ['played', 26], ['chip', 20]] as const) {
    expect(box(id)).toMatchObject({ minHeight });
    expect(box(id).height).toBeUndefined();
  }
});
