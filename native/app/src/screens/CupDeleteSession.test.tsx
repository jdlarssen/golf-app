// #2752: bekreftelsen før en økt i uttaket slettes (Type C).
/* eslint-disable @typescript-eslint/no-require-imports -- jest.mock-factories heises over importene og må bruke require */
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { AccessibilityInfo } from 'react-native';
import { deleteCupLineupSession, fetchCupLineup } from '../data/cupSetup';
import type { ScreenProps } from '../navigation';
import { noticeMovesPage } from '../test/noticeMovesPage';
import { fireForeground } from '../test/syncTriggersMock';
import { CupDeleteSession } from './CupDeleteSession';

jest.mock('../supabase', () => require('../test/supabaseMock'));
jest.mock('../data/syncTriggers', () => require('../test/syncTriggersMock'));
jest.mock('@react-navigation/native', () => ({
  useIsFocused: () => true,
  useFocusEffect: (callback: () => void) => require('react').useEffect(callback, [callback]),
}));
jest.mock('react-native-safe-area-context', () => require('react-native-safe-area-context/jest/mock').default);
jest.mock('../data/cupSetup', () => ({
  deleteCupLineupSession: jest.fn(async () => ({ ok: true })),
  fetchCupLineup: jest.fn(),
}));

/** Så mange lag har levert i økta, sier serveren. `null`: økta er borte. */
const server = (delivered: number | null) =>
  (fetchCupLineup as jest.Mock).mockResolvedValue({
    ok: true,
    view: {
      sessions:
        delivered === null
          ? []
          : [{ id: 'okt', teams: [1, 2].map((teamNumber) => ({ teamNumber, submittedAt: teamNumber <= delivered ? '2026-12-26T10:00:00Z' : null, slots: null })) }],
    },
  });

async function renderScreen(over: Record<string, unknown> = {}, focused = true) {
  const params = { cupId: 'cup-1', sessionId: 'okt', format: 'foursomes_matchplay', slotCount: 2, delivered: 2, ...over };
  const navigation = {
    navigate: jest.fn(),
    popTo: jest.fn(),
    replace: jest.fn(),
    isFocused: jest.fn(() => focused),
    getState: () => ({
      index: 2,
      routes: [{ name: 'Cup', params: { cupId: 'cup-1' } }, { name: 'CupLineup', params: { cupId: 'cup-1' } }, { name: 'CupDeleteSession', params }],
    }),
  };
  await render(
    <CupDeleteSession {...({ navigation, route: { key: 's', name: 'CupDeleteSession', params } } as unknown as ScreenProps<'CupDeleteSession'>)} />,
  );
  return navigation;
}

beforeEach(() => {
  jest.clearAllMocks();
  server(2);
});

const spoken = jest.spyOn(AccessibilityInfo, 'announceForAccessibility').mockImplementation(() => {});
const CHANGED = 'Antallet lag som har levert, er endret. Se over før du sletter økten.';

describe('CupDeleteSession', () => {
  it('sier hvilken økt det gjelder, og sletter først på knappen', async () => {
    await renderScreen();
    expect(screen.getByTestId('cup-delete-session-what')).toHaveTextContent('Foursomes: 2 matcher');
    expect(deleteCupLineupSession).not.toHaveBeenCalled();
  });

  it.each([
    [0, 'Ingen lag har levert ennå.'],
    [1, 'Ett lag har levert. Uttaket blir borte.'],
    [2, 'Begge lag har levert. Uttakene blir borte.'],
  ])('%s lag har levert, sier serveren: det står, selv om tavla sa noe annet', async (delivered, text) => {
    server(delivered);
    await renderScreen({ delivered: delivered === 0 ? 2 : 0 });
    expect(screen.getByTestId('cup-delete-session-delivered')).toHaveTextContent(text);
  });

  it('sletter, og går tilbake til tavla', async () => {
    const navigation = await renderScreen();
    await fireEvent.press(screen.getByTestId('cup-delete-session-submit'));
    expect(deleteCupLineupSession).toHaveBeenCalledWith('cup-1', 'okt');
    expect(navigation.popTo).toHaveBeenCalledWith('CupLineup', { cupId: 'cup-1' });
  });

  it('to trykk før skjermen er tegnet på nytt: ett kall', async () => {
    let finish: (value: { ok: true }) => void = () => {};
    (deleteCupLineupSession as jest.Mock).mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          finish = resolve;
        }),
    );
    await renderScreen();
    const button = screen.getByTestId('cup-delete-session-submit');
    await act(async () => {
      button.props.onClick?.({ preventDefault() {} });
      button.props.onClick?.({ preventDefault() {} });
    });
    expect(deleteCupLineupSession).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId('cup-delete-session-submit')).toHaveTextContent('Sletter …');
    await act(async () => finish({ ok: true }));
  });

  it('avdekket imens: nettets setning, og du blir stående', async () => {
    (deleteCupLineupSession as jest.Mock).mockResolvedValueOnce({ ok: false, reason: 'lineup_revealed' });
    const navigation = await renderScreen();
    await fireEvent.press(screen.getByTestId('cup-delete-session-submit'));
    expect(screen.getByTestId('cup-delete-session-error')).toHaveTextContent('Økten er allerede avdekket.');
    expect(navigation.popTo).not.toHaveBeenCalled();
  });

  it('«Sjekk nettet» bare når det er nettet', async () => {
    (deleteCupLineupSession as jest.Mock).mockResolvedValueOnce({ ok: false, reason: 'network' });
    await renderScreen();
    await fireEvent.press(screen.getByTestId('cup-delete-session-submit'));
    expect(screen.getByTestId('cup-delete-session-error')).toHaveTextContent(/Sjekk nettet/);
  });

  it('har du gått tilbake mens svaret var på vei, står skjermen du er på i ro', async () => {
    const navigation = await renderScreen({}, false);
    await fireEvent.press(screen.getByTestId('cup-delete-session-submit'));
    expect(navigation.popTo).not.toHaveBeenCalled();
    // Økta er borte: knappen låses opp ikke igjen for noe som ikke finnes.
    expect(screen.getByTestId('cup-delete-session-submit')).toBeDisabled();
  });

  it('knappen venter på serverens svar', async () => {
    let answer: (value: unknown) => void = () => {};
    (fetchCupLineup as jest.Mock).mockImplementationOnce(() => new Promise((resolve) => (answer = resolve)));
    await renderScreen();
    expect(screen.getByTestId('cup-delete-session-submit')).toBeDisabled();
    await act(async () => answer({ ok: false, reason: 'network' }));
    // Uten svar står tallet fra tavla, og trykket spør igjen.
    expect(screen.getByTestId('cup-delete-session-submit')).toBeEnabled();
  });

  it('et lag leverer i det du trykker: det nye tallet står, og ingenting slettes før neste trykk', async () => {
    server(0);
    await renderScreen({ delivered: 0 });
    server(1);
    await fireEvent.press(screen.getByTestId('cup-delete-session-submit'));
    expect(deleteCupLineupSession).not.toHaveBeenCalled();
    expect(screen.getByTestId('cup-delete-session-delivered')).toHaveTextContent('Ett lag har levert. Uttaket blir borte.');
    expect(screen.getByTestId('cup-delete-session-error')).toHaveTextContent(CHANGED);
    await fireEvent.press(screen.getByTestId('cup-delete-session-submit'));
    expect(deleteCupLineupSession).toHaveBeenCalledTimes(1);
  });

  it('appen våkner: tallet hentes på nytt, og det står at det er endret', async () => {
    server(0);
    // Tavla sa noe annet. Det første svaret er ikke en endring.
    await renderScreen({ delivered: 2 });
    expect(screen.queryByTestId('cup-delete-session-error')).toBeNull();
    await act(async () => fireForeground());
    expect(screen.queryByTestId('cup-delete-session-error')).toBeNull();
    server(1);
    await act(async () => fireForeground());
    expect(screen.getByTestId('cup-delete-session-delivered')).toHaveTextContent('Ett lag har levert. Uttaket blir borte.');
    expect(screen.getByTestId('cup-delete-session-error')).toHaveTextContent(CHANGED);
    expect(spoken.mock.calls).toEqual([[CHANGED]]);
  });

  it('beskjeden står under knappene, så de ikke flytter seg under fingeren', async () => {
    await renderScreen();
    server(1);
    await act(async () => fireForeground());
    const order = screen.getAllByTestId(/^cup-delete-session-(submit|cancel|error)$/).map((node) => node.props.testID as string);
    expect(order).toEqual(['cup-delete-session-submit', 'cup-delete-session-cancel', 'cup-delete-session-error']);
  });

  // #3044: siden flytter seg bare etter et trykk. Ellers bytter knappene plass under fingeren.
  it('appen våkner med en beskjed: siden står i ro', async () => {
    await renderScreen();
    server(1);
    await act(async () => fireForeground());
    expect(await noticeMovesPage('cup-delete-session-screen', 'cup-delete-session-error')).toBe(false);
  });

  it('slettingen feiler etter trykket: siden går til beskjeden, også når en annen sto der', async () => {
    await renderScreen();
    server(1);
    await act(async () => fireForeground());
    (deleteCupLineupSession as jest.Mock).mockResolvedValueOnce({ ok: false, reason: 'network' });
    await fireEvent.press(screen.getByTestId('cup-delete-session-submit'));
    expect(await noticeMovesPage('cup-delete-session-screen', 'cup-delete-session-error')).toBe(true);
  });

  it('feiler lesingen ved trykket, slettes ingenting', async () => {
    const navigation = await renderScreen();
    (fetchCupLineup as jest.Mock).mockResolvedValue({ ok: false, reason: 'network' });
    await fireEvent.press(screen.getByTestId('cup-delete-session-submit'));
    expect(screen.getByTestId('cup-delete-session-error')).toHaveTextContent(/Sjekk nettet/);
    expect(deleteCupLineupSession).not.toHaveBeenCalled();
    expect(navigation.popTo).not.toHaveBeenCalled();
  });

  it('nettet er tilbake, og tallet er hentet på nytt: linja om nett er borte, en annen feil står', async () => {
    await renderScreen();
    (fetchCupLineup as jest.Mock).mockResolvedValueOnce({ ok: false, reason: 'network' });
    await fireEvent.press(screen.getByTestId('cup-delete-session-submit'));
    expect(screen.getByTestId('cup-delete-session-error')).toHaveTextContent(/Sjekk nettet/);
    await act(async () => fireForeground());
    expect(screen.queryByTestId('cup-delete-session-error')).toBeNull();
    (deleteCupLineupSession as jest.Mock).mockResolvedValueOnce({ ok: false, reason: 'lineup_revealed' });
    await fireEvent.press(screen.getByTestId('cup-delete-session-submit'));
    await act(async () => fireForeground());
    expect(screen.getByTestId('cup-delete-session-error')).toHaveTextContent('Økten er allerede avdekket.');
  });

  it('økta er alt borte: slettingen er det du ville, så den går', async () => {
    server(null);
    const navigation = await renderScreen();
    await fireEvent.press(screen.getByTestId('cup-delete-session-submit'));
    expect(navigation.popTo).toHaveBeenCalledWith('CupLineup', { cupId: 'cup-1' });
  });

  it('«Avbryt» går tilbake uten kall', async () => {
    const navigation = await renderScreen();
    await fireEvent.press(screen.getByTestId('cup-delete-session-cancel'));
    expect(navigation.popTo).toHaveBeenCalledWith('CupLineup', { cupId: 'cup-1' });
    expect(deleteCupLineupSession).not.toHaveBeenCalled();
  });
});
