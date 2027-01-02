// native/app/src/components/create/FormatStep.test.tsx
// Type C (#3044): med stor skrift står knappene og navnet i steg 2 under hverandre,
// så «Velg best ball» og svarene kan leses og trykkes. Vanlig skrift er som tegnet.
// Valg, forslag og rekkefølge har sine tester i `CreateGame.test.tsx`.
/* eslint-disable @typescript-eslint/no-require-imports -- jest.mock-fabrikken heises over importene */
import { fireEvent, render, screen, within } from '@testing-library/react-native';
import { Dimensions, StyleSheet } from 'react-native';
import { LEVELS } from '../../../../../lib/formats/recommendFormat';
import { CTA_TEXT_CAP } from '../../theme';
import { FormatStep } from './FormatStep';

jest.mock('../../supabase', () => require('../../test/supabaseMock'));

const WINDOW = Dimensions.get('window');
afterEach(() => Dimensions.set({ window: WINDOW }));

const entry = (slug: 'best_ball' | 'stableford', label: string) => ({
  slug,
  label,
  iconKey: '',
  isPrimary: true,
  sortOrder: 0,
});

async function renderStep(fontScale: number, selected: 'best_ball' | 'stableford' | null = null) {
  Dimensions.set({ window: { ...WINDOW, fontScale } });
  await render(
    <FormatStep
      entries={[entry('best_ball', 'Best ball'), entry('stableford', 'Stableford')]}
      failed={false}
      selected={selected}
      onSelect={jest.fn()}
      onRetry={jest.fn()}
      playerCount={4}
      onPlayerCount={jest.fn()}
      teamSize={2}
      setup={null}
    />,
  );
}

const styleOf = (testID: string) => StyleSheet.flatten(screen.getByTestId(testID).props.style);
const parentStyle = (testID: string) => StyleSheet.flatten(screen.getByTestId(testID, { includeHiddenElements: true }).parent!.props.style);

describe.each([
  ['vanlig', 1, false],
  ['1,2', 1.2, false],
  ['stor', 1.3, true],
  ['største', 3.1, true],
] as const)('med %s skrift', (_name, fontScale, stacked) => {
  it(`står «Velg best ball» og «Reglene» ${stacked ? 'under hverandre' : 'på én rad'}`, async () => {
    await renderStep(fontScale);
    expect(parentStyle('create-format-best_ball').flexDirection).toBe(stacked ? 'column' : 'row');
    expect(styleOf('create-format-best_ball').flex).toBe(stacked ? undefined : 1);
    expect(parentStyle('create-format-lineup').flexDirection).toBe(stacked ? 'column' : 'row');
  });

  it(`står det valgte formatet i lista ${stacked ? 'over' : 'ved siden av'} «Reglene»`, async () => {
    await renderStep(fontScale, 'stableford');
    await fireEvent.press(screen.getByTestId('create-format-change'));
    expect(parentStyle('create-format-stableford').flexDirection).toBe(stacked ? 'column' : 'row');
    expect(styleOf('create-format-stableford').flex).toBe(stacked ? undefined : 1);
  });

  it(`står svarene i «To spørsmål» ${stacked ? 'under hverandre i full størrelse' : 'på én rad'}`, async () => {
    await renderStep(fontScale);
    await fireEvent.press(screen.getByTestId('create-format-questions-line'));
    const answer = screen.getByTestId(`create-format-level-${LEVELS[0]}`);
    expect(parentStyle(`create-format-level-${LEVELS[0]}`).flexDirection).toBe(stacked ? 'column' : 'row');
    expect(StyleSheet.flatten(answer.props.style).flex).toBe(stacked ? undefined : 1);
    const text = within(answer).getByText(/./).props;
    expect([text.numberOfLines, text.adjustsFontSizeToFit]).toEqual(stacked ? [undefined, false] : [1, true]);
    // «Konkurranse» får plass på én linje på den smaleste telefonen.
    expect(text.maxFontSizeMultiplier).toBe(CTA_TEXT_CAP);
  });
});
