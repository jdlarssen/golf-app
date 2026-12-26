// #2661: markørens skjerm i appen (Type C, én render-test).
//
// Porten og kortet er serverens (`markerReviewAccess`, låst i webbens tester);
// her låses det skjermen svarer for: kortet hentes fra ruta og vises med
// navnet og runden, «Godkjenn» går til scorekort-ruta, og etterpå står det
// serveren sier om kortet. Varselet om kortet er lest når skjermen er åpnet.
/* eslint-disable @typescript-eslint/no-require-imports -- jest.mock-factories heises over importene og må bruke require */
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import type { MarkerCardResponse } from '../../../../lib/league/appLeagueView';
import type { ScreenProps } from '../navigation';
import { useMarkVisitRead } from '../lib/useMarkVisitRead';
import { approveScorecard, rejectScorecard } from '../data/playerActions';
import { fireForeground } from '../test/syncTriggersMock';
import { MarkerApprove } from './MarkerApprove';

jest.mock('../supabase', () => require('../test/supabaseMock'));
jest.mock('../data/syncTriggers', () => require('../test/syncTriggersMock'));
jest.mock('@react-navigation/native', () => ({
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
    mockCards = [card('pending'), card('pending'), card('not_delivered'), card('pending')];
    await render(element());
    await fireEvent.press(await screen.findByTestId('marker-reject'));
    await fireEvent.press(screen.getByTestId('reject-submit'));
    expect(await screen.findByTestId('marker-state-not_delivered')).toBeTruthy();
    await wake();
    expect(screen.getByTestId('marker-approve')).toBeTruthy();
  });

  it('slagene er rettet imens: de nye står før du godkjenner', async () => {
    mockCards = [withStrokes(5), withStrokes(9)];
    await render(element());
    await screen.findByTestId('marker-screen');
    expect(screen.queryAllByText('9')).toHaveLength(0);
    await wake();
    expect(screen.queryAllByText('9').length).toBeGreaterThan(0);
  });

  it('slagene er rettet mens kortet sto åpent: «Godkjenn» viser de nye, og godkjenner først på neste trykk', async () => {
    (approveScorecard as jest.Mock).mockClear();
    mockCards = [withStrokes(5), withStrokes(9), withStrokes(9), card('approved')];
    await render(element());
    await fireEvent.press(await screen.findByTestId('marker-approve'));
    expect(screen.queryAllByText('9').length).toBeGreaterThan(0);
    expect(approveScorecard).not.toHaveBeenCalled();
    expect(screen.getByTestId('marker-action-error')).toHaveTextContent(CHANGED);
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

  describe('«Send tilbake» leser kortet på nytt først', () => {
    const sendBack = async () => {
      await fireEvent.press(await screen.findByTestId('marker-reject'));
      await fireEvent.press(screen.getByTestId('reject-submit'));
    };
    beforeEach(() => (rejectScorecard as jest.Mock).mockClear());

    it('en annen har godkjent imens: det står, arket er lukket, og ingenting sendes', async () => {
      mockCards = [card('pending'), card('approved')];
      await render(element());
      await sendBack();
      expect(screen.getByTestId('marker-state-approved')).toBeTruthy();
      expect(screen.queryByTestId('reject-submit')).toBeNull();
      expect(rejectScorecard).not.toHaveBeenCalled();
    });

    it('slagene er rettet imens: de nye står, og kortet sendes først på neste trykk', async () => {
      mockCards = [withStrokes(5), withStrokes(9), withStrokes(9), card('not_delivered')];
      await render(element());
      await sendBack();
      expect(screen.queryAllByText('9').length).toBeGreaterThan(0);
      expect(screen.getByTestId('marker-action-error')).toHaveTextContent('Kortet er endret. Se gjennom det før du sender det tilbake.');
      expect(rejectScorecard).not.toHaveBeenCalled();
      await sendBack();
      expect(rejectScorecard).toHaveBeenCalledTimes(1);
      expect(await screen.findByTestId('marker-state-not_delivered')).toBeTruthy();
    });

    it('godkjent mellom lesingen og svaret: serveren sier nei, og skjermen viser at kortet er godkjent', async () => {
      mockCards = [card('pending'), card('pending'), card('approved')];
      await render(element());
      (rejectScorecard as jest.Mock).mockResolvedValueOnce({ ok: false, reason: 'no-rows' });
      await sendBack();
      expect(await screen.findByTestId('marker-state-approved')).toBeTruthy();
      expect(screen.queryByTestId('marker-action-error')).toBeNull();
    });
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

  it('sendt tilbake, men kortet kunne ikke leses på nytt: kvitteringen står', async () => {
    mockCards = [card('pending')];
    await render(element());
    await fireEvent.press(await screen.findByTestId('marker-reject'));
    fetchMarkerCard
      .mockResolvedValueOnce({ ok: true, card: card('pending') })
      .mockResolvedValueOnce({ ok: false, reason: 'network' });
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
