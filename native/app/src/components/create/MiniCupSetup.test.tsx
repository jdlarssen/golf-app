// native/app/src/components/create/MiniCupSetup.test.tsx
// Type C (#3199): oppsettet av semifinalene etter `oppsettet.png`. At valgene
// lagres på plassene som står på raden, er dekket i `CreateGame.test.tsx`.
/* eslint-disable @typescript-eslint/no-require-imports -- jest.mock-fabrikken heises over importene og må bruke require */
import { fireEvent, render, screen } from '@testing-library/react-native';
import { shortDisplayNames } from '../../lib/display';
import { expectTouchTarget } from '../../test/touchTarget';
import { MiniCupSetup } from './MiniCupSetup';

jest.mock('react-native-safe-area-context', () => require('../../test/safeAreaMock').safeAreaMock());

const onPairing = jest.fn();
const onTie = jest.fn();
const setup = (names: readonly string[]) =>
  render(<MiniCupSetup names={names} pairing="12-34" tie="last_hole_won" onPairing={onPairing} onTie={onTie} />);

describe('MiniCupSetup', () => {
  it('har tegningens tekster og de to forslagene valgt', async () => {
    await setup(['Selma', 'Aksel', 'Tuva', 'Even']);
    for (const text of [
      'Hull 1–9: to semifinaler. Hull 10–18: vinnerne spiller finale, og de to andre bronsefinale.',
      'Hvem møter hvem i semifinalene?',
      'Selma mot Aksel, Tuva mot Even',
      'Selma mot Tuva, Aksel mot Even',
      'Selma mot Even, Aksel mot Tuva',
      'Hva skjer når en match ender likt?',
      'Sist vunnet hull',
      'Den som vant et hull sist, vinner matchen.',
      'Færrest slag',
      'Den med færrest slag netto på matchens hull vinner.',
      'Regelen gjelder alle fire matchene.',
    ]) {
      expect(screen.getByText(text)).toBeTruthy();
    }
    expect(screen.getAllByRole('radio', { checked: true })).toHaveLength(2);
    const chosen = screen.getAllByRole('radio').filter((row) => row.props.accessibilityState.selected);
    expect(chosen.map((row) => row.props.testID)).toEqual(['mini-cup-pairing-12-34', 'mini-cup-tie-last_hole_won']);
    expectTouchTarget(screen.getByTestId('mini-cup-pairing-13-24').props);
  });

  it('melder fra om begge valgene', async () => {
    await setup(['Selma', 'Aksel', 'Tuva', 'Even']);
    await fireEvent.press(screen.getByTestId('mini-cup-pairing-13-24'));
    await fireEvent.press(screen.getByTestId('mini-cup-tie-fewest_strokes'));
    expect(onPairing).toHaveBeenCalledWith('13-24');
    expect(onTie).toHaveBeenCalledWith('fewest_strokes');
  });

  it('to som heter det samme, står med fullt navn, og navnet kuttes ikke', async () => {
    await setup(shortDisplayNames(['Ola Nes', 'Ola Vik', 'Tuva Li', 'Even Bø'].map((name) => ({ name, nickname: null }))));
    const line = screen.getByText('Ola Nes mot Ola Vik, Tuva mot Even');
    expect(line.props.numberOfLines).toBeUndefined();
  });

  it('færre enn fire: ingen par å velge, men regelen ved likt står', async () => {
    await setup(['Selma', 'Aksel']);
    expect(
      screen.getByText(
        'Dere er ikke fire ennå. Nummer 1 møter nummer 2, og nummer 3 møter nummer 4. De som kommer til, får plass i den rekkefølgen de bekrefter.',
      ),
    ).toBeTruthy();
    expect(screen.queryByTestId('mini-cup-pairing-12-34')).toBeNull();
    expect(screen.getByTestId('mini-cup-tie-last_hole_won')).toBeTruthy();
  });
});
