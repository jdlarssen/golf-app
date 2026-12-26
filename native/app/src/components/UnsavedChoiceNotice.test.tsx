// Type C: varselet når et valg på et hull ikke ble lagret og spilleren er på et
// annet hull. Lista selv er testet i `lib/choices/unsavedChoices.test.ts`, og
// plassen på hullsiden i `screens/Hole.test.tsx`.
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { AccessibilityInfo } from 'react-native';
import { clearUnsavedChoices, startChoiceSave } from '../../../../lib/choices/unsavedChoices';
import { setBingoBangoBongoHole } from '../data/choices';
import { BingoBangoBongoCard } from './hole/BingoBangoBongoCard';
import { UnsavedChoiceNotice } from './UnsavedChoiceNotice';

const mockFocus = { value: true };
jest.mock('@react-navigation/native', () => ({ useIsFocused: () => mockFocus.value }));
jest.mock('../data/choices', () => ({ setBingoBangoBongoHole: jest.fn() }));

type Answer = Awaited<ReturnType<typeof setBingoBangoBongoHole>>;
const save = setBingoBangoBongoHole as jest.MockedFunction<typeof setBingoBangoBongoHole>;
const PLAYERS = [
  { userId: 'nina', name: 'Nina' },
  { userId: 'ada', name: 'Ada' },
];
const onOpenHole = jest.fn();

/** Hullsiden i smått: varselet over kortet, og kortet byttes ut med hullet. */
function Round({ hole }: { hole: number }) {
  return (
    <>
      <UnsavedChoiceNotice gameId="g1" holeOnScreen={hole} onOpenHole={onOpenHole} />
      <BingoBangoBongoCard
        key={hole}
        gameId="g1"
        holeNumber={hole}
        gameStatus="active"
        players={PLAYERS}
        saved={null}
        loaded
        onSaved={async () => undefined}
      />
    </>
  );
}

beforeEach(() => {
  jest.clearAllMocks();
  mockFocus.value = true;
  clearUnsavedChoices();
});

describe('UnsavedChoiceNotice', () => {
  it('hull 7, lagringen venter, bytt til hull 8, og den feiler: varsel om hull 7, til valget er lagret', async () => {
    let answer!: (a: Answer) => void;
    save.mockReturnValueOnce(new Promise<Answer>((resolve) => (answer = resolve)));
    const view = await render(<Round hole={7} />);
    await fireEvent.press(screen.getByTestId('bbb-bingoUserId-nina'));
    await view.rerender(<Round hole={8} />);
    expect(screen.queryByTestId('unsaved-choices')).toBeNull();
    const announce = jest.spyOn(AccessibilityInfo, 'announceForAccessibility').mockImplementation(() => undefined);
    await act(async () => answer({ ok: false, error: 'db_error' }));

    expect(screen.getByText('Hull 7: Bingo til Nina ble ikke lagret.')).toBeTruthy();
    expect(announce).toHaveBeenCalledWith('Hull 7: Bingo til Nina ble ikke lagret.');
    announce.mockRestore();
    // Feilen hører til hull 7, ikke kortet på hull 8.
    expect(screen.queryByTestId('bbb-error')).toBeNull();
    await fireEvent.press(screen.getByTestId('unsaved-hole-7-open'));
    expect(onOpenHole).toHaveBeenCalledWith(7, 'g1');

    // På hull 7 viser bare kortet feilen.
    await view.rerender(<Round hole={7} />);
    expect(screen.queryByTestId('unsaved-choices')).toBeNull();
    expect(screen.getByTestId('bbb-error')).toBeTruthy();
    save.mockResolvedValueOnce({ ok: true });
    await fireEvent.press(screen.getByTestId('bbb-bingoUserId-nina'));
    await view.rerender(<Round hole={8} />);
    expect(screen.queryByTestId('unsaved-choices')).toBeNull();
  });

  it('en skjerm som ligger under en annen, leser ikke opp varselet', async () => {
    mockFocus.value = false;
    const announce = jest.spyOn(AccessibilityInfo, 'announceForAccessibility').mockImplementation(() => undefined);
    const running = startChoiceSave({ gameId: 'g1', holeNumber: 7, keys: ['wolf'], what: 'Wolf-valget' });
    await render(<UnsavedChoiceNotice gameId="g1" onOpenHole={onOpenHole} />);
    await act(async () => running.failed('nett'));
    expect(screen.getByText('Hull 7: Wolf-valget ble ikke lagret.')).toBeTruthy();
    expect(announce).not.toHaveBeenCalled();
    announce.mockRestore();
  });

  it('krysset lukker varselet for ett hull; andre hull og den andre halvdelen av dagen står', async () => {
    const fail = (gameId: string, holeNumber: number, key: string, what: string) =>
      startChoiceSave({ gameId, holeNumber, keys: [key], what }).failed('nett');
    fail('g1', 7, 'bingoUserId', 'Bingo til Nina');
    fail('g1', 7, 'closest_to_pin', 'Nærmest pinnen');
    fail('g2', 10, 'wolf', 'Wolf-valget');
    fail('g3', 2, 'wolf', 'Wolf-valget');
    await render(<UnsavedChoiceNotice gameId="g1" siblingGameId="g2" onOpenHole={onOpenHole} />);
    expect(screen.getByText('Hull 7: Nærmest pinnen ble ikke lagret.')).toBeTruthy();
    expect(screen.queryByTestId('unsaved-hole-2')).toBeNull();

    await fireEvent.press(screen.getByRole('button', { name: 'Lukk varselet om hull 7' }));
    expect(screen.queryByTestId('unsaved-hole-7')).toBeNull();
    await fireEvent.press(screen.getByTestId('unsaved-hole-10-open'));
    expect(onOpenHole).toHaveBeenCalledWith(10, 'g2');
  });
});
