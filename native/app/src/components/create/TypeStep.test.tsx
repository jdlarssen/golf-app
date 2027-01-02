// native/app/src/components/create/TypeStep.test.tsx
// Type B (#3097 tillegg 5): steg 1 er ett kort med ei kompakt rad per type.
// Valgt og ikke valgt rad har samme høyde og skriftstørrelse; bare bakgrunnen og
// merket til høyre skifter.
import { act, fireEvent, render, screen, within } from '@testing-library/react-native';
import { Dimensions, StyleSheet } from 'react-native';
import { TypeStep } from './TypeStep';

const INTENTS = ['kompis', 'klubb', 'cup'] as const;

const styleOf = (testID: string) => StyleSheet.flatten(screen.getByTestId(testID).props.style);
const textStyle = (testID: string, text: RegExp) =>
  StyleSheet.flatten(within(screen.getByTestId(testID)).getByText(text).props.style);

describe('steg 1 «Hva slags arrangement?»', () => {
  it('viser navn og én linje forklaring per type, og trykket velger typen', async () => {
    const onSelect = jest.fn();
    await render(<TypeStep intents={INTENTS} selected={null} onSelect={onSelect} />);
    expect(within(screen.getByTestId('create-type-kompis')).getByText('Kompis-runde')).toBeTruthy();
    expect(within(screen.getByTestId('create-type-cup')).getByText(/To lag, flere matcher/)).toBeTruthy();
    await fireEvent.press(screen.getByTestId('create-type-klubb'));
    expect(onSelect).toHaveBeenCalledWith('klubb');
  });

  it('har lik høyde, ramme og skriftstørrelse valgt og ikke valgt', async () => {
    const { rerender } = await render(<TypeStep intents={INTENTS} selected="kompis" onSelect={jest.fn()} />);
    expect(screen.getByTestId('create-type-kompis').props.accessibilityState).toMatchObject({ selected: true });
    const check = () => {
      for (const id of ['create-type-kompis', 'create-type-klubb', 'create-type-cup']) {
        expect(styleOf(id).minHeight).toBe(styleOf('create-type-kompis').minHeight);
        expect(styleOf(id).borderWidth).toBe(styleOf('create-type-kompis').borderWidth);
      }
      expect(textStyle('create-type-kompis', /Kompis-runde/).fontSize).toBe(
        textStyle('create-type-klubb', /Klubb-turnering/).fontSize,
      );
      expect(textStyle('create-type-kompis', /Gjør runden/).fontSize).toBe(
        textStyle('create-type-klubb', /For klubben din/).fontSize,
      );
    };
    check();
    expect(styleOf('create-type-kompis').minHeight).toBeGreaterThan(0);
    // Bare den valgte raden har bakgrunn; alle tre har et merke til høyre.
    expect(styleOf('create-type-kompis').backgroundColor).toBeTruthy();
    expect(styleOf('create-type-klubb').backgroundColor).toBeUndefined();
    for (const intent of INTENTS) {
      expect(screen.getByTestId(`create-type-${intent}-mark`, { includeHiddenElements: true })).toBeTruthy();
    }
    await rerender(<TypeStep intents={INTENTS} selected="cup" onSelect={jest.fn()} />);
    expect(screen.getByTestId('create-type-cup').props.accessibilityState).toMatchObject({ selected: true });
    check();
    expect(styleOf('create-type-kompis').backgroundColor).toBeUndefined();
  });

  it('viser bare typene skjermen gir', async () => {
    await render(<TypeStep intents={['kompis', 'cup']} selected={null} onSelect={jest.fn()} />);
    expect(screen.queryByTestId('create-type-klubb')).toBeNull();
    expect(screen.getAllByRole('button')).toHaveLength(2);
  });

  // #3044: mellom ikonet og merket ble «spennende» delt midt i ordet.
  it.each([
    ['vanlig', 1, false],
    ['1,2', 1.2, false],
    ['stor', 1.3, true],
    ['største', 3.1, true],
  ] as const)('med %s skrift får navnet og forklaringen plass til hele ord', async (_name, fontScale, stacked) => {
    const before = Dimensions.get('window');
    try {
      Dimensions.set({ window: { ...before, fontScale } });
      await render(<TypeStep intents={INTENTS} selected="kompis" onSelect={jest.fn()} />);
      for (const intent of INTENTS) {
        const text = within(screen.getByTestId(`create-type-${intent}`)).getByTestId(`create-type-${intent}-text`);
        // En kolonne, ikke en prosentbredde: den regner med luften i raden og går ut av kortet.
        expect(StyleSheet.flatten(text.props.style).flex).toBe(stacked ? undefined : 1);
        expect(StyleSheet.flatten(text.props.style).flexBasis).toBeUndefined();
        expect(styleOf(`create-type-${intent}`)).toMatchObject(stacked ? { flexDirection: 'column', alignItems: 'stretch' } : { flexDirection: 'row' });
      }
    } finally {
      await act(async () => Dimensions.set({ window: before }));
    }
  });

  // #3192: med stor skrift brytes teksten midt i ordene når «Prøv igjen» står ved siden av.
  it.each([
    ['vanlig', 1, 'row'],
    ['stor', 1.3, 'column'],
    ['største', 3.1, 'column'],
  ])('med %s skrift får «Fikk ikke hentet klubbene» plass til hele ord', async (_name, fontScale, flexDirection) => {
    const before = Dimensions.get('window');
    try {
      await render(<TypeStep intents={['kompis', 'cup']} selected={null} onSelect={jest.fn()} onRetryClubs={jest.fn()} />);
      await act(async () => Dimensions.set({ window: { ...before, fontScale } }));
      expect(StyleSheet.flatten(screen.getByTestId('create-clubs-failed').parent!.props.style)).toMatchObject({ flexDirection });
    } finally {
      await act(async () => Dimensions.set({ window: before }));
    }
  });
});
