// #2661: markørens skjerm i appen (Type C, én render-test).
//
// Porten og kortet er serverens (`markerReviewAccess`, låst i webbens tester);
// her låses det skjermen svarer for: kortet hentes fra ruta og vises med
// navnet og runden, «Godkjenn» går til scorekort-ruta, og etterpå står det
// serveren sier om kortet. Varselet om kortet er lest når skjermen er åpnet.
/* eslint-disable @typescript-eslint/no-require-imports -- jest.mock-factories heises over importene og må bruke require */
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react-native';
import { AccessibilityInfo, Dimensions, StyleSheet } from 'react-native';
import type { MarkerCardResponse } from '../../../../lib/league/appLeagueView';
import type { ScreenProps } from '../navigation';
import { useMarkVisitRead } from '../lib/useMarkVisitRead';
import { approveScorecard, rejectScorecard } from '../data/playerActions';
import { noticeMovesPage } from '../test/noticeMovesPage';
import { fireForeground } from '../test/syncTriggersMock';
import { CTA_TEXT_CAP } from '../theme';
import { MarkerApprove } from './MarkerApprove';

jest.mock('../supabase', () => require('../test/supabaseMock'));
jest.mock('../data/syncTriggers', () => require('../test/syncTriggersMock'));
let mockFocused = true;
jest.mock('@react-navigation/native', () => ({
  useIsFocused: () => mockFocused,
  useFocusEffect: (callback: () => (() => void) | void) => require('react').useEffect(callback, [callback]),
}));
jest.mock('react-native-safe-area-context', () => require('react-native-safe-area-context/jest/mock').default);
jest.mock('../lib/useMarkVisitRead');
jest.mock('../data/marker', () => ({
  fetchMarkerCard: jest.fn(async () => ({ ok: true, card: mockCards.shift() ?? mockLast })),
}));
jest.mock('../data/playerActions', () => ({
  approveScorecard: jest.fn(async () => ({ ok: true, alreadyDone: false })),
  rejectScorecard: jest.fn(async () => ({ ok: true, alreadyDone: false })),
}));

const card = (state: MarkerCardResponse['state']): MarkerCardResponse => ({
  leagueId: 'liga-vinter',
  leagueName: 'Vinterliga',
  roundLabel: 'Runde 3',
  gameId: 'g1',
  player: { userId: 'anders', name: 'Anders Berg' },
  role: 'marker',
  markerName: 'Mia',
  state,
  holes: [
    { number: 1, par: 4, strokeIndex: 1, strokes: 5 },
    { number: 2, par: 3, strokeIndex: 2, strokes: 3 },
  ],
});

const spoken = jest.spyOn(AccessibilityInfo, 'announceForAccessibility').mockImplementation(() => {});

// Navnene må starte med `mock`: jest.mock-factoryene heises over importene.
let mockCards: MarkerCardResponse[] = [];
let mockLast: MarkerCardResponse = card('pending');

it('viser kortet, godkjenner gjennom scorekort-ruta og viser hvor kortet står etterpå', async () => {
  // Ved åpning, rett før godkjenningen og etter den.
  mockCards = [card('pending'), card('pending'), card('approved')];
  mockLast = card('approved');
  const props = {
    navigation: { setOptions: jest.fn() },
    route: {
      key: 'marker',
      name: 'MarkerApprove',
      params: { leagueId: 'liga-vinter', gameId: 'g1', userId: 'anders' },
    },
  };
  await render(<MarkerApprove {...(props as unknown as ScreenProps<'MarkerApprove'>)} />);

  await waitFor(() => expect(screen.getByTestId('marker-screen')).toBeTruthy());
  expect(screen.getByText('Kortet til Anders Berg')).toBeTruthy();
  expect(screen.getByText('Runde 3 i Vinterliga')).toBeTruthy();
  expect(useMarkVisitRead).toHaveBeenCalledWith('leagueMarker', 'g1');

  await fireEvent.press(screen.getByTestId('marker-approve'));
  expect(approveScorecard).toHaveBeenCalledWith('g1', 'anders');
  await waitFor(() => expect(screen.getByTestId('marker-state-approved')).toBeTruthy());
  expect(screen.queryByTestId('marker-approve')).toBeNull();
});

it('godkjent, men kortet kunne ikke leses på nytt: kortet står med kvitteringen, ingen lastefeil', async () => {
  const { fetchMarkerCard } = jest.requireMock('../data/marker') as { fetchMarkerCard: jest.Mock };
  mockCards = [card('pending')];
  const props = {
    navigation: { setOptions: jest.fn() },
    route: { key: 'marker', name: 'MarkerApprove', params: { leagueId: 'liga-vinter', gameId: 'g1', userId: 'anders' } },
  };
  await render(<MarkerApprove {...(props as unknown as ScreenProps<'MarkerApprove'>)} />);
  await waitFor(() => expect(screen.getByTestId('marker-screen')).toBeTruthy());

  const readsBefore = fetchMarkerCard.mock.calls.length;
  fetchMarkerCard
    .mockResolvedValueOnce({ ok: true, card: card('pending') })
    .mockResolvedValueOnce({ ok: false, reason: 'network' });
  await fireEvent.press(screen.getByTestId('marker-approve'));

  await waitFor(() => expect(fetchMarkerCard).toHaveBeenCalledTimes(readsBefore + 2));
  expect(screen.getByTestId('marker-screen')).toBeTruthy();
  expect(screen.queryByTestId('marker-error')).toBeNull();
  expect(screen.queryByTestId('marker-approve')).toBeNull();
  expect(screen.getByText('Kortet er godkjent.')).toBeTruthy();
});

// Som på «Godkjenn»: side om side deles ordet på knappen midt i.
it.each([
  ['vanlig', 1, 'row', 1],
  ['stor', 3, 'column', undefined],
])('med %s skrift står knappene slik ordene får plass', async (_name, fontScale, flexDirection, flex) => {
  const before = Dimensions.get('window');
  mockCards = [card('pending')];
  const props = {
    navigation: { setOptions: jest.fn() },
    route: { key: 'marker', name: 'MarkerApprove', params: { leagueId: 'liga-vinter', gameId: 'g1', userId: 'anders' } },
  };
  try {
    await render(<MarkerApprove {...(props as unknown as ScreenProps<'MarkerApprove'>)} />);
    await act(async () => Dimensions.set({ window: { ...before, fontScale } }));
    expect(StyleSheet.flatten(screen.getByTestId('marker-actions').props.style)).toMatchObject({ flexDirection });
    for (const id of ['marker-approve', 'marker-reject']) {
      const style = StyleSheet.flatten(screen.getByTestId(id).props.style);
      expect([style.flex, style.minHeight]).toEqual([flex, 48]);
      expect(within(screen.getByTestId(id)).getByText(/./).props.maxFontSizeMultiplier).toBe(CTA_TEXT_CAP);
    }
  } finally {
    await act(async () => Dimensions.set({ window: before }));
  }
});

describe('markøren kommer tilbake til kortet', () => {
  const { fetchMarkerCard } = jest.requireMock('../data/marker') as { fetchMarkerCard: jest.Mock };
  const element = (userId = 'anders') => {
    const props = {
      navigation: { setOptions: jest.fn() },
      route: { key: 'marker', name: 'MarkerApprove', params: { leagueId: 'liga-vinter', gameId: 'g1', userId } },
    };
    return <MarkerApprove {...(props as unknown as ScreenProps<'MarkerApprove'>)} />;
  };
  const withStrokes = (strokes: number): MarkerCardResponse => {
    const base = card('pending');
    return { ...base, holes: [{ ...base.holes[0]!, strokes }, base.holes[1]!] };
  };
  const CHANGED = 'Kortet er endret. Se gjennom det, og trykk «Godkjenn» igjen.';
  const wake = () => act(async () => fireForeground());

  it('kortet er levert på nytt etter «Send tilbake»: «Godkjenn» står der igjen', async () => {
    mockCards = [card('pending'), card('not_delivered'), card('pending')];
    await render(element());
    await fireEvent.press(await screen.findByTestId('marker-reject'));
    await fireEvent.press(screen.getByTestId('reject-submit'));
    expect(await screen.findByTestId('marker-state-not_delivered')).toBeTruthy();
    await wake();
    expect(screen.getByTestId('marker-approve')).toBeTruthy();
    expect(screen.queryByTestId('marker-action-error')).toBeNull();
  });

  it('sendt tilbake, og kortet kunne ikke leses: levert på nytt med andre slag er et nytt kort, ikke et endret', async () => {
    mockCards = [withStrokes(5)];
    await render(element());
    await fireEvent.press(await screen.findByTestId('marker-reject'));
    fetchMarkerCard.mockResolvedValueOnce({ ok: false, reason: 'network' });
    await fireEvent.press(screen.getByTestId('reject-submit'));
    mockCards = [withStrokes(9)];
    await wake();
    expect(screen.getByTestId('marker-approve')).toBeTruthy();
    expect(screen.queryByTestId('marker-action-error')).toBeNull();
  });

  it('slagene er rettet imens: de nye står før du godkjenner, og det står at kortet er endret', async () => {
    mockCards = [withStrokes(5), withStrokes(9), withStrokes(9)];
    await render(element());
    await screen.findByTestId('marker-screen');
    expect(screen.queryAllByText('9')).toHaveLength(0);
    expect(screen.queryByTestId('marker-action-error')).toBeNull();
    spoken.mockClear();
    await wake();
    expect(screen.queryAllByText('9').length).toBeGreaterThan(0);
    expect(screen.getByTestId('marker-action-error')).toHaveTextContent(CHANGED);
    expect(spoken.mock.calls).toEqual([[CHANGED]]);
    // Neste henting er lik. Beskjeden står til markøren har svart.
    await wake();
    expect(screen.getByTestId('marker-action-error')).toHaveTextContent(CHANGED);
  });

  // #3044: markøren leser kortet når appen våkner. Siden flytter seg bare etter et trykk.
  it('kortet er endret når appen våkner: siden står i ro. Etter et trykk går den til beskjeden', async () => {
    mockCards = [withStrokes(5), withStrokes(9), withStrokes(7)];
    await render(element());
    await screen.findByTestId('marker-screen');
    await wake();
    expect(await noticeMovesPage('marker-screen', 'marker-action-error')).toBe(false);
    await fireEvent.press(screen.getByTestId('marker-approve'));
    expect(screen.getByTestId('marker-action-error')).toHaveTextContent(CHANGED);
    expect(await noticeMovesPage('marker-screen', 'marker-action-error')).toBe(true);
  });

  // #3044: en lesing fra før trykket svarer ikke for det.
  it('«Send tilbake» feiler mens en lesing fra før er på vei: svaret på trykket står, og siden går til det', async () => {
    mockCards = [withStrokes(5)];
    await render(element());
    await screen.findByTestId('marker-screen');
    let answer: (value: unknown) => void = () => {};
    fetchMarkerCard.mockImplementationOnce(() => new Promise((resolve) => (answer = resolve)));
    await wake();
    (rejectScorecard as jest.Mock).mockResolvedValueOnce({ ok: false, reason: 'not-active' });
    await fireEvent.press(screen.getByTestId('marker-reject'));
    await fireEvent.press(screen.getByTestId('reject-submit'));
    await act(async () => answer({ ok: true, card: withStrokes(9) }));
    expect(screen.getByTestId('marker-action-error')).toHaveTextContent('Spillet er ikke aktivt lenger.');
    expect(await noticeMovesPage('marker-screen', 'marker-action-error')).toBe(true);
  });

  it('kortet er som før når markøren kommer tilbake: ingen beskjed', async () => {
    mockCards = [withStrokes(5), withStrokes(5)];
    await render(element());
    await screen.findByTestId('marker-screen');
    await wake();
    expect(screen.queryByTestId('marker-action-error')).toBeNull();
  });

  it('slagene er rettet mens kortet sto åpent: «Godkjenn» viser de nye, og godkjenner først på neste trykk', async () => {
    (approveScorecard as jest.Mock).mockClear();
    mockCards = [withStrokes(5), withStrokes(9), withStrokes(9), card('approved')];
    await render(element());
    await screen.findByTestId('marker-screen');
    spoken.mockClear();
    await fireEvent.press(screen.getByTestId('marker-approve'));
    expect(screen.queryAllByText('9').length).toBeGreaterThan(0);
    expect(approveScorecard).not.toHaveBeenCalled();
    expect(screen.getByTestId('marker-action-error')).toHaveTextContent(CHANGED);
    expect(spoken.mock.calls).toEqual([[CHANGED]]);
    await fireEvent.press(screen.getByTestId('marker-approve'));
    expect(approveScorecard).toHaveBeenCalledTimes(1);
    expect(screen.queryByTestId('marker-action-error')).toBeNull();
    expect(await screen.findByTestId('marker-state-approved')).toBeTruthy();
  });

  it('kortet venter ikke lenger når markøren kommer tilbake: linja om å godkjenne igjen er borte', async () => {
    mockCards = [withStrokes(5), withStrokes(9), card('not_delivered')];
    await render(element());
    await fireEvent.press(await screen.findByTestId('marker-approve'));
    expect(screen.getByTestId('marker-action-error')).toHaveTextContent(CHANGED);
    await wake();
    expect(screen.getByTestId('marker-state-not_delivered')).toBeTruthy();
    expect(screen.queryByTestId('marker-action-error')).toBeNull();
  });

  it('en annen har godkjent imens: det står, og ingenting sendes', async () => {
    (approveScorecard as jest.Mock).mockClear();
    mockCards = [card('pending'), card('approved')];
    await render(element());
    await fireEvent.press(await screen.findByTestId('marker-approve'));
    expect(screen.getByTestId('marker-state-approved')).toBeTruthy();
    expect(screen.queryByTestId('marker-action-error')).toBeNull();
    expect(approveScorecard).not.toHaveBeenCalled();
  });

  it('kortet kan ikke leses før «Godkjenn»: feilen står, og ingenting godkjennes', async () => {
    (approveScorecard as jest.Mock).mockClear();
    mockCards = [card('pending')];
    await render(element());
    await screen.findByTestId('marker-screen');
    fetchMarkerCard.mockResolvedValueOnce({ ok: false, reason: 'network' });
    await fireEvent.press(screen.getByTestId('marker-approve'));
    expect(screen.getByTestId('marker-action-error')).toHaveTextContent('Du er uten nett. Prøv igjen når nettet er tilbake.');
    expect(approveScorecard).not.toHaveBeenCalled();
    expect(screen.getByTestId('marker-approve')).toBeEnabled();
  });

  it('nettet er tilbake, og kortet er hentet på nytt: linja om nett er borte, en annen feil står', async () => {
    mockCards = [card('pending')];
    await render(element());
    await screen.findByTestId('marker-screen');
    for (const reason of ['network', 'server']) {
      fetchMarkerCard.mockResolvedValueOnce({ ok: false, reason });
      await fireEvent.press(screen.getByTestId('marker-approve'));
      expect(screen.getByTestId('marker-action-error')).toBeTruthy();
      mockLast = card('pending');
      await wake();
      expect(screen.queryByTestId('marker-action-error')).toBeNull();
    }
    (approveScorecard as jest.Mock).mockResolvedValueOnce({ ok: false, reason: 'not-active' });
    await fireEvent.press(screen.getByTestId('marker-approve'));
    await wake();
    expect(screen.getByTestId('marker-action-error')).toHaveTextContent('Spillet er ikke aktivt lenger.');
  });

  it('en annen skjerm ligger oppå når svaret kommer: beskjeden leses opp når markøren er tilbake, ikke før', async () => {
    mockCards = [withStrokes(5), withStrokes(9)];
    mockLast = withStrokes(9);
    const view = await render(element());
    await screen.findByTestId('marker-screen');
    spoken.mockClear();
    mockFocused = false;
    await fireEvent.press(screen.getByTestId('marker-approve'));
    mockFocused = true;
    expect(screen.getByTestId('marker-action-error')).toHaveTextContent(CHANGED);
    expect(spoken).not.toHaveBeenCalled();
    await view.rerender(element());
    expect(spoken.mock.calls).toEqual([[CHANGED]]);
  });

  it('sendt tilbake, men kortet kunne ikke leses på nytt: kvitteringen står', async () => {
    mockCards = [card('pending')];
    await render(element());
    await fireEvent.press(await screen.findByTestId('marker-reject'));
    fetchMarkerCard.mockResolvedValueOnce({ ok: false, reason: 'network' });
    await fireEvent.press(screen.getByTestId('reject-submit'));
    expect(await screen.findByText('Kortet er sendt tilbake. Spilleren får beskjed med grunnen.')).toBeTruthy();
    expect(screen.queryByTestId('marker-approve')).toBeNull();
  });

  it('hentingen feiler: kortet står', async () => {
    mockCards = [card('pending')];
    await render(element());
    await screen.findByTestId('marker-screen');
    fetchMarkerCard.mockResolvedValueOnce({ ok: false, reason: 'network' });
    const before = fetchMarkerCard.mock.calls.length;
    await wake();
    expect(fetchMarkerCard).toHaveBeenCalledTimes(before + 1);
    expect(screen.getByTestId('marker-approve')).toBeTruthy();
  });

  it('et varsel om en annen spiller i runden: det forrige kortet står ikke mens det nye hentes', async () => {
    mockCards = [card('pending')];
    const view = await render(element());
    await screen.findByTestId('marker-screen');
    fetchMarkerCard.mockImplementationOnce(() => new Promise(() => {}));
    await view.rerender(element('nina'));
    expect(screen.queryByText('Kortet til Anders Berg')).toBeNull();
    expect(screen.getByTestId('marker-loading')).toBeTruthy();
  });
});
