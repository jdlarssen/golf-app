// #2752: avslutningen som skjerm (Type C). Kjernen regner alt; her låses det skjermen
// svarer for: hva som stenger knappen, «Avslutt likevel», hvor du havner, og at
// ingenting kan gjøres uten nett.
/* eslint-disable @typescript-eslint/no-require-imports -- jest.mock-factories heises over importene og må bruke require */
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react-native';
import { AccessibilityInfo } from 'react-native';
import type { AppCupManageView } from '../../../../lib/cup/appCupManageView';
import { fetchCupManage, finishCup, finishCupMatch } from '../data/cupManage';
import type { ScreenProps } from '../navigation';
import { mockQueueState, queuedStroke, resetQueue } from '../test/queueGateMock';
import { fireForeground } from '../test/syncTriggersMock';
import { CupFinish } from './CupFinish';

jest.mock('../supabase', () => require('../test/supabaseMock'));
jest.mock('../data/syncTriggers', () => require('../test/syncTriggersMock'));
jest.mock('../data/db', () => require('../test/queueGateMock').queueDbMock());
jest.mock('../data/syncWorker', () => require('../test/queueGateMock').drainMock());
jest.mock('../data/cupManage', () => ({
  fetchCupManage: jest.fn(async () => mockResults.shift() ?? mockLast),
  finishCup: jest.fn(async () => ({ ok: true, alreadyFinished: false })),
  finishCupMatch: jest.fn(async () => ({ ok: true, alreadyFinished: false })),
}));
jest.mock('react-native-safe-area-context', () => require('react-native-safe-area-context/jest/mock').default);
jest.mock('@react-navigation/native', () => ({
  useIsFocused: () => true,
  useFocusEffect: (callback: () => void) => {
    mockFocus = callback;
    require('react').useEffect(callback, [callback]);
  },
}));

type Load = { ok: true; view: AppCupManageView } | { ok: false; reason: string };
let mockFocus: () => void = () => {};
let mockResults: Load[] = [];
let mockLast: Load = { ok: false, reason: 'offline' };

function answer(...results: Load[]) {
  mockResults = [...results];
  mockLast = results[results.length - 1];
}

const levert = { gameId: 'levert', label: 'Singel 1', side1: 'Ola', side2: 'Kari', blocksFinish: false };
const mangler = { gameId: 'mangler', label: 'Singel 4', side1: 'Tapp', side2: 'Per', blocksFinish: true };

const room = (over: Partial<AppCupManageView['finish']> = {}, status: AppCupManageView['status'] = 'active'): AppCupManageView => ({
  id: 'cup-1',
  name: 'Klubbmesterskapet',
  status,
  team1Name: 'Team Nord',
  team2Name: 'Team Sør',
  players: [],
  matches: [],
  sideAwards: [],
  finish: { progress: { played: 3, total: 8 }, missingAwards: [], activeMatches: [], ...over },
});

function navigationStub() {
  return {
    navigate: jest.fn(),
    popTo: jest.fn(),
    replace: jest.fn(),
    reset: jest.fn(),
    setParams: jest.fn(),
    isFocused: jest.fn(() => true),
    addListener: jest.fn(() => () => {}),
    getState: () => ({
      index: 3,
      routes: [
        { name: 'Home' },
        { name: 'Cup', params: { cupId: 'cup-1' } },
        { name: 'CupManage', params: { cupId: 'cup-1' } },
        { name: 'CupFinish', params: { cupId: 'cup-1' } },
      ],
    }),
  };
}

async function renderFinish() {
  const navigation = navigationStub();
  await render(
    <CupFinish
      {...({
        navigation,
        route: { key: 'f', name: 'CupFinish', params: { cupId: 'cup-1' } },
      } as unknown as ScreenProps<'CupFinish'>)}
    />,
  );
  return navigation;
}

const refocus = async () => {
  await act(async () => {
    mockFocus();
  });
};

beforeEach(() => {
  jest.clearAllMocks();
});

describe('hele cupen', () => {
  it('uten noe i veien: «Avslutt cupen», og du havner i cup-rommet med kvitteringen', async () => {
    answer({ ok: true, view: room({ activeMatches: [levert] }) });
    const navigation = await renderFinish();

    expect(screen.getByTestId('cup-finish-progress')).toHaveTextContent('3 av 8 matcher spilt');
    expect(screen.getByTestId('cup-finish-submit')).toHaveTextContent('Avslutt cupen');
    expect(screen.queryByTestId('cup-finish-not-submitted')).toBeNull();

    await fireEvent.press(screen.getByTestId('cup-finish-submit'));

    expect(finishCup).toHaveBeenCalledWith('cup-1', false);
    expect(navigation.popTo).toHaveBeenCalledWith('Cup', { cupId: 'cup-1', notice: 'cup_finished' });
  });

  it('kamper uten levering: lista, og «Avslutt likevel» sender allowMissing', async () => {
    answer({ ok: true, view: room({ activeMatches: [levert, mangler] }) });
    await renderFinish();

    expect(screen.getByTestId('cup-finish-not-submitted')).toHaveTextContent(
      'Noen matcher mangler leverte scorekort: Singel 4. Du kan avslutte cupen likevel. Slagene til dem som ikke har levert, teller fortsatt.',
    );
    expect(screen.getByTestId('cup-finish-submit')).toHaveTextContent('Avslutt likevel');

    await fireEvent.press(screen.getByTestId('cup-finish-submit'));
    expect(finishCup).toHaveBeenCalledWith('cup-1', true);
  });

  it('#3174: kampene som ikke er startet, nevnes før du avslutter. En eldre server sier ingenting', async () => {
    answer({ ok: true, view: room({ activeMatches: [levert], unstarted: ['Singel 3'] }) });
    await renderFinish();
    expect(screen.getByTestId('cup-finish-unstarted')).toHaveTextContent('Ikke startet ennå: Singel 3.', { exact: false });
    await screen.unmount();

    answer({ ok: true, view: room({ activeMatches: [levert] }) });
    await renderFinish();
    expect(screen.queryByTestId('cup-finish-unstarted')).toBeNull();
    await fireEvent.press(screen.getByTestId('cup-finish-open-match-levert'));
    expect(screen.queryByTestId('cup-finish-match-matches')).toBeNull();
  });

  it('#3174: «Avslutt runden» på en runde sier hva som skjer med matchene', async () => {
    const card = { ...levert, matchesOnIt: { playing: 3, neverStarted: ['Singel 4'] } };
    answer({ ok: true, view: room({ activeMatches: [card] }) }, { ok: true, view: room() });
    await renderFinish();
    expect(screen.getByTestId('cup-finish-open-match-levert')).toHaveTextContent('Avslutt runden');
    expect(screen.getByLabelText('Avslutt runden: Singel 1')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('cup-finish-open-match-levert'));
    expect(screen.getByTestId('cup-finish-match-matches')).toHaveTextContent(
      'De 3 matchene på runden avsluttes samtidig. Denne matchen startet aldri og gir ingen poeng: Singel 4.',
      { exact: false },
    );
    expect(screen.getByTestId('cup-finish-match-submit')).toHaveTextContent('Avslutt runden');
    await fireEvent.press(screen.getByTestId('cup-finish-match-submit'));
    expect(screen.getByTestId('cup-finish-match-done')).toHaveTextContent('Runden er avsluttet.');
    await screen.unmount();

    answer({ ok: true, view: room({ activeMatches: [{ ...card, blocksFinish: true }] }) });
    await renderFinish();
    await fireEvent.press(screen.getByTestId('cup-finish-open-match-levert'));
    expect(screen.getByTestId('cup-finish-match-missing')).toHaveTextContent(
      'Noen har ikke levert scorekort i Singel 1. Du kan avslutte runden likevel. Slagene deres teller fortsatt.',
    );
  });

  it('#3174: matchene uten resultat nevnes for cupen og for den ene matchen. En eldre server sier ingenting', async () => {
    const undecided = [{ label: 'Singel 1', holes: [18], finished: false }];
    answer({ ok: true, view: room({ activeMatches: [{ ...levert, undecided }], undecided: [...undecided, { label: null, holes: [], finished: true }] }) });
    await renderFinish();
    const list = 'Ikke avgjort:\n• Singel 1 (hull 18 mangler slag)\n• Match\nAvslutter du nå, gir matchene ingen poeng.';
    expect(within(screen.getByTestId('cup-finish-undecided')).getByText(list, { exact: false, normalizer: (text) => text })).toBeTruthy();
    await fireEvent.press(screen.getByTestId('cup-finish-open-match-levert'));
    expect(screen.getByTestId('cup-finish-match-undecided')).toHaveTextContent(
      'Ikke avgjort: Singel 1 (hull 18 mangler slag). Avslutter du nå, gir matchen ingen poeng.',
      { exact: false },
    );
    await screen.unmount();

    answer({ ok: true, view: room({ activeMatches: [levert] }) });
    await renderFinish();
    expect(screen.queryByTestId('cup-finish-undecided')).toBeNull();
    await fireEvent.press(screen.getByTestId('cup-finish-open-match-levert'));
    expect(screen.queryByTestId('cup-finish-match-undecided')).toBeNull();
  });

  it('sidepoeng som mangler: knappen er stengt og sier hvorfor, med vei til registreringen', async () => {
    answer({ ok: true, view: room({ missingAwards: [{ kind: 'ctp', holeNumber: 7 }] }) });
    const navigation = await renderFinish();

    expect(screen.getByTestId('cup-finish-awards-hint')).toHaveTextContent(
      'Registrer alle sidepoeng før du kan avslutte cupen: Nærmest pinnen (hull 7)',
    );
    await fireEvent.press(screen.getByTestId('cup-finish-submit'));
    expect(finishCup).not.toHaveBeenCalled();

    await fireEvent.press(screen.getByTestId('cup-finish-open-awards'));
    expect(navigation.navigate).toHaveBeenCalledWith('CupSideAwards', { cupId: 'cup-1' });
  });

  it('en utdatert skjerm henter på nytt i stedet for å vise en feil', async () => {
    answer(
      { ok: true, view: room() },
      { ok: true, view: room({ activeMatches: [mangler] }) },
    );
    (finishCup as jest.Mock).mockResolvedValueOnce({ ok: false, reason: 'matches_not_submitted' });
    const navigation = await renderFinish();

    await fireEvent.press(screen.getByTestId('cup-finish-submit'));

    expect(screen.queryByTestId('cup-finish-error')).toBeNull();
    expect(screen.getByTestId('cup-finish-submit')).toHaveTextContent('Avslutt likevel');
    expect(navigation.popTo).not.toHaveBeenCalled();
  });

  it('en kamp som ikke lot seg avslutte: bare den navngis, og cupen står', async () => {
    const annen = { ...levert, gameId: 'annen', label: 'Singel 2' };
    answer(
      { ok: true, view: room({ activeMatches: [levert, annen] }) },
      { ok: true, view: room({ activeMatches: [annen] }) },
    );
    (finishCup as jest.Mock).mockResolvedValueOnce({ ok: false, reason: 'match_finish_failed' });
    const navigation = await renderFinish();

    await fireEvent.press(screen.getByTestId('cup-finish-submit'));

    expect(screen.getByTestId('cup-finish-error')).toHaveTextContent(/^Disse matchene lot seg ikke avslutte: Singel 2\./);
    expect(navigation.popTo).not.toHaveBeenCalled();
  });

  it('får den heller ikke hentet lista på nytt, navngis det skjermen hadde', async () => {
    answer({ ok: true, view: room({ activeMatches: [levert] }) }, { ok: false, reason: 'offline' });
    (finishCup as jest.Mock).mockResolvedValueOnce({ ok: false, reason: 'match_finish_failed' });
    await renderFinish();

    await fireEvent.press(screen.getByTestId('cup-finish-submit'));

    expect(screen.getByTestId('cup-finish-error')).toHaveTextContent(/^Disse matchene lot seg ikke avslutte: Singel 1\./);
  });

  it('en cup som allerede er avsluttet, har ingen knapp', async () => {
    answer({ ok: true, view: room({}, 'finished') });
    await renderFinish();
    expect(screen.getByTestId('cup-finish-already')).toHaveTextContent('Cupen er allerede avsluttet.');
    expect(screen.queryByTestId('cup-finish-submit')).toBeNull();
  });

  it('et utkast har ingen knapp', async () => {
    answer({ ok: true, view: room({}, 'draft') });
    await renderFinish();
    expect(screen.getByTestId('cup-finish-not-running')).toBeTruthy();
    expect(screen.queryByTestId('cup-finish-submit')).toBeNull();
  });
});

describe('én kamp', () => {
  it('spør først, avslutter, og står igjen på lista med kvitteringen', async () => {
    answer(
      { ok: true, view: room({ activeMatches: [levert] }) },
      { ok: true, view: room({ activeMatches: [] }) },
    );
    await renderFinish();

    expect(screen.getByTestId('cup-finish-open-match-levert')).toHaveTextContent('Avslutt matchen');
    await fireEvent.press(screen.getByTestId('cup-finish-open-match-levert'));
    expect(screen.getByTestId('cup-finish-match-title')).toHaveTextContent('Avslutt Singel 1?');
    expect(screen.getByTestId('cup-finish-match-submit')).toHaveTextContent('Avslutt matchen');
    expect(finishCupMatch).not.toHaveBeenCalled();

    await fireEvent.press(screen.getByTestId('cup-finish-match-submit'));

    expect(finishCupMatch).toHaveBeenCalledWith('cup-1', 'levert', false);
    expect(screen.getByTestId('cup-finish-screen')).toBeTruthy();
    expect(screen.getByTestId('cup-finish-match-done')).toHaveTextContent('Matchen er avsluttet.');
  });

  it('uten levering: sier hva det betyr, og «Avslutt likevel» sender allowMissing', async () => {
    answer({ ok: true, view: room({ activeMatches: [mangler] }) });
    await renderFinish();

    await fireEvent.press(screen.getByTestId('cup-finish-open-match-mangler'));
    expect(screen.getByTestId('cup-finish-match-missing')).toHaveTextContent(
      'Noen har ikke levert scorekort i Singel 4. Du kan avslutte matchen likevel. Slagene deres teller fortsatt.',
    );
    expect(screen.getByTestId('cup-finish-match-submit')).toHaveTextContent('Avslutt likevel');

    await fireEvent.press(screen.getByTestId('cup-finish-match-submit'));
    expect(finishCupMatch).toHaveBeenCalledWith('cup-1', 'mangler', true);
  });

  it('peer-godkjenning som mangler: serverens nei står, og ingenting er avsluttet', async () => {
    answer({ ok: true, view: room({ activeMatches: [levert] }) });
    (finishCupMatch as jest.Mock).mockResolvedValueOnce({ ok: false, reason: 'not_all_approved' });
    await renderFinish();

    await fireEvent.press(screen.getByTestId('cup-finish-open-match-levert'));
    await fireEvent.press(screen.getByTestId('cup-finish-match-submit'));

    expect(screen.getByTestId('cup-finish-error')).toHaveTextContent(/venter på godkjenning/);
    expect(screen.getByTestId('cup-finish-match-screen')).toBeTruthy();
  });

  it('noen trakk tilbake kortet: spørsmålet blir «Avslutt likevel», uten en feil', async () => {
    answer(
      { ok: true, view: room({ activeMatches: [levert] }) },
      { ok: true, view: room({ activeMatches: [{ ...levert, blocksFinish: true }] }) },
    );
    (finishCupMatch as jest.Mock).mockResolvedValueOnce({ ok: false, reason: 'not_all_submitted' });
    await renderFinish();

    await fireEvent.press(screen.getByTestId('cup-finish-open-match-levert'));
    await fireEvent.press(screen.getByTestId('cup-finish-match-submit'));

    expect(screen.queryByTestId('cup-finish-error')).toBeNull();
    expect(screen.getByTestId('cup-finish-match-submit')).toHaveTextContent('Avslutt likevel');
  });

  it('«Avbryt» går tilbake til lista', async () => {
    answer({ ok: true, view: room({ activeMatches: [levert] }) });
    await renderFinish();

    await fireEvent.press(screen.getByTestId('cup-finish-open-match-levert'));
    await fireEvent.press(screen.getByTestId('cup-finish-match-cancel'));

    expect(screen.getByTestId('cup-finish-screen')).toBeTruthy();
    expect(finishCupMatch).not.toHaveBeenCalled();
  });
});

describe('uten nett', () => {
  it('står det skjermen har, uten knapper som lover noe', async () => {
    answer({ ok: true, view: room({ activeMatches: [levert] }) }, { ok: false, reason: 'offline' });
    await renderFinish();
    await refocus();

    expect(screen.getByTestId('cup-finish-stale')).toBeTruthy();
    expect(screen.queryByTestId('cup-finish-open-match-levert')).toBeNull();
    await fireEvent.press(screen.getByTestId('cup-finish-submit'));
    expect(finishCup).not.toHaveBeenCalled();
  });

  it('uten noe hentet: feilen og «Prøv igjen»', async () => {
    answer({ ok: false, reason: 'offline' });
    await renderFinish();
    expect(screen.getByTestId('cup-finish-failed')).toBeTruthy();
    expect(screen.getByTestId('cup-finish-retry')).toBeTruthy();
  });

  it('den som ikke styrer cupen: ingen «Prøv igjen»', async () => {
    answer({ ok: false, reason: 'not_manager' });
    await renderFinish();
    expect(screen.getByTestId('cup-finish-failed')).toHaveTextContent('Det er arrangøren som styrer cupen.');
    expect(screen.queryByTestId('cup-finish-retry')).toBeNull();
  });
});

describe('eldre svar', () => {
  it('et eldre svar som kommer etter et nyere, overskriver ikke skjermen', async () => {
    let releaseOld: (load: Load) => void = () => {};
    const { fetchCupManage } = jest.requireMock('../data/cupManage') as { fetchCupManage: jest.Mock };
    fetchCupManage.mockImplementationOnce(() => new Promise((r) => (releaseOld = r)));
    answer({ ok: true, view: room({ progress: { played: 5, total: 8 }, activeMatches: [levert] }) });
    await renderFinish();
    await refocus();
    expect(screen.getByTestId('cup-finish-progress')).toHaveTextContent('5 av 8 matcher spilt');
    await act(async () => releaseOld({ ok: true, view: room({ progress: { played: 3, total: 8 }, activeMatches: [levert] }) }));
    expect(screen.getByTestId('cup-finish-progress')).toHaveTextContent('5 av 8 matcher spilt');
  });
});

// K11-2a (#3042): avslutningen låser kortene i kampene. Et slag i telefonens kø
// for en av dem avvises etterpå og er tapt, så knappene venter til det er sendt.
describe('køsperren (K11-2a)', () => {
  afterEach(() => {
    resetQueue();
  });

  it('et slag i køen for en kamp i cupen sperrer «Avslutt cupen» og viser hvorfor', async () => {
    answer({ ok: true, view: room({ activeMatches: [levert] }) });
    mockQueueState.strokes = [queuedStroke('levert:spiller-1:7')];
    await renderFinish();

    await waitFor(() => expect(screen.getByTestId('cup-finish-queue-guard')).toBeTruthy());
    expect(screen.getByTestId('cup-finish-submit')).toBeDisabled();
    await fireEvent.press(screen.getByTestId('cup-finish-submit'));
    expect(finishCup).not.toHaveBeenCalled();
  });

  it('et slag som kommer i køen etter siste lesing, holder cupen igjen', async () => {
    answer({ ok: true, view: room({ activeMatches: [levert] }) });
    await renderFinish();
    await waitFor(() => expect(screen.getByTestId('cup-finish-submit')).toBeEnabled());

    mockQueueState.strokes = [queuedStroke('levert:spiller-1:7')];
    await fireEvent.press(screen.getByTestId('cup-finish-submit'));

    await waitFor(() => expect(screen.getByTestId('cup-finish-submit')).toBeDisabled());
    expect(finishCup).not.toHaveBeenCalled();
  });

  it('én kamp: et slag som kommer i køen etter siste lesing, holder kampen igjen', async () => {
    answer({ ok: true, view: room({ activeMatches: [levert] }) });
    await renderFinish();
    await fireEvent.press(screen.getByTestId('cup-finish-open-match-levert'));
    await waitFor(() => expect(screen.getByTestId('cup-finish-match-submit')).toBeEnabled());

    mockQueueState.strokes = [queuedStroke('levert:spiller-1:7')];
    await fireEvent.press(screen.getByTestId('cup-finish-match-submit'));

    await waitFor(() => expect(screen.getByTestId('cup-finish-match-submit')).toBeDisabled());
    expect(finishCupMatch).not.toHaveBeenCalled();
  });

  it('én kamp venter bare på sine egne slag', async () => {
    answer({ ok: true, view: room({ activeMatches: [levert, mangler] }) });
    mockQueueState.strokes = [queuedStroke('levert:spiller-1:7')];
    await renderFinish();

    await fireEvent.press(screen.getByTestId('cup-finish-open-match-levert'));
    await waitFor(() => expect(screen.getByTestId('cup-finish-match-submit')).toBeDisabled());
    await fireEvent.press(screen.getByTestId('cup-finish-match-submit'));
    expect(finishCupMatch).not.toHaveBeenCalled();

    await fireEvent.press(screen.getByTestId('cup-finish-match-cancel'));
    await fireEvent.press(screen.getByTestId('cup-finish-open-match-mangler'));
    await waitFor(() => expect(screen.getByTestId('cup-finish-match-submit')).toBeEnabled());
    await fireEvent.press(screen.getByTestId('cup-finish-match-submit'));
    await waitFor(() => expect(finishCupMatch).toHaveBeenCalledWith('cup-1', 'mangler', true));
  });
});


it('kampene som mangler kort, hentes på nytt når telefonen våkner', async () => {
  answer({ ok: true, view: room({ activeMatches: [mangler] }) }, { ok: true, view: room({ activeMatches: [levert] }) });
  await renderFinish();
  expect(screen.getByTestId('cup-finish-not-submitted')).toBeTruthy();
  await act(async () => fireForeground());
  expect(screen.queryByTestId('cup-finish-not-submitted')).toBeNull();
});

const spoken = jest.spyOn(AccessibilityInfo, 'announceForAccessibility').mockImplementation(() => {});

describe('kampen er borte fra lista mens spørsmålet om den står', () => {
  const openMatch = async (...next: Load[]) => {
    answer({ ok: true, view: room({ activeMatches: [levert] }) }, ...next);
    await renderFinish();
    await fireEvent.press(screen.getByTestId('cup-finish-open-match-levert'));
  };
  const expectOnlyTheWayBack = async () => {
    expect(screen.getByTestId('cup-finish-match-title')).toHaveTextContent('Avslutt Singel 1?');
    const gone = 'Matchen er ikke i gang lenger. Noen andre rakk kanskje å avslutte den.';
    expect(screen.getByTestId('cup-finish-match-gone')).toHaveTextContent(gone);
    expect(spoken.mock.calls).toEqual([[gone]]);
    expect(screen.queryByTestId('cup-finish-submit')).toBeNull();
    expect(screen.queryByTestId('cup-finish-match-submit')).toBeNull();
    expect(screen.queryByTestId('cup-finish-error')).toBeNull();

    expect(screen.getByTestId('cup-finish-match-cancel')).toHaveTextContent('Tilbake');
    await fireEvent.press(screen.getByTestId('cup-finish-match-cancel'));
    expect(screen.getByTestId('cup-finish-screen')).toBeTruthy();
    expect(screen.queryByTestId('cup-finish-error')).toBeNull();
  };

  it('svaret kom aldri, og hentingen etterpå har ikke kampen', async () => {
    await openMatch({ ok: true, view: room({ activeMatches: [] }) });
    (finishCupMatch as jest.Mock).mockResolvedValueOnce({ ok: false, reason: 'network' });
    await fireEvent.press(screen.getByTestId('cup-finish-match-submit'));
    await expectOnlyTheWayBack();
  });

  it('telefonen våkner, og kampen er avsluttet av en annen', async () => {
    await openMatch({ ok: true, view: room({ activeMatches: [] }) });
    await act(async () => fireForeground());
    await expectOnlyTheWayBack();
  });

  it('#3174: en runde som er borte, sier ikke lenger hva som skjer med matchene', async () => {
    const round = { ...levert, matchesOnIt: { playing: 3, neverStarted: [] }, undecided: [{ label: 'Singel 1', holes: [18], finished: false }] };
    answer({ ok: true, view: room({ activeMatches: [round] }) }, { ok: true, view: room({ activeMatches: [] }) });
    await renderFinish();
    await fireEvent.press(screen.getByTestId('cup-finish-open-match-levert'));
    expect(screen.getByTestId('cup-finish-match-matches')).toBeTruthy();
    expect(screen.getByTestId('cup-finish-match-undecided')).toBeTruthy();
    await act(async () => fireForeground());
    expect(screen.queryByTestId('cup-finish-match-matches')).toBeNull();
    expect(screen.queryByTestId('cup-finish-match-undecided')).toBeNull();
    await expectOnlyTheWayBack();
  });

  it('linja om nettet står etter trykket når kampen er i gang, og går ved neste henting', async () => {
    await openMatch();
    (finishCupMatch as jest.Mock).mockResolvedValueOnce({ ok: false, reason: 'network' });
    await fireEvent.press(screen.getByTestId('cup-finish-match-submit'));
    const line = 'Du trenger nett for å gjøre dette. Sjekk nettet og prøv igjen.';
    expect(screen.getByTestId('cup-finish-error')).toHaveTextContent(line);
    expect(spoken.mock.calls).toEqual([[line]]);
    await act(async () => fireForeground());
    expect(screen.queryByTestId('cup-finish-error')).toBeNull();
    expect(screen.getByTestId('cup-finish-match-submit')).toBeEnabled();
  });

  it('et nei som ikke handler om nettet, står også etter neste henting', async () => {
    await openMatch();
    (finishCupMatch as jest.Mock).mockResolvedValueOnce({ ok: false, reason: 'not_all_approved' });
    await fireEvent.press(screen.getByTestId('cup-finish-match-submit'));
    await act(async () => fireForeground());
    expect(screen.getByTestId('cup-finish-error')).toHaveTextContent(/venter på godkjenning/);
  });
});

describe('kampen går ut av lista mens ditt eget trykk er underveis', () => {
  const GONE = 'Matchen er ikke i gang lenger. Noen andre rakk kanskje å avslutte den.';
  const pressDuringWake = async () => {
    answer({ ok: true, view: room({ activeMatches: [levert] }) });
    await renderFinish();
    await fireEvent.press(screen.getByTestId('cup-finish-open-match-levert'));
    let read: (result: Load) => void = () => {};
    (fetchCupManage as jest.Mock).mockImplementationOnce(() => new Promise((resolve) => (read = resolve)));
    await act(async () => fireForeground());
    let finish: (result: { ok: true; alreadyFinished: boolean } | { ok: false; reason: string }) => void = () => {};
    (finishCupMatch as jest.Mock).mockImplementationOnce(() => new Promise((resolve) => (finish = resolve)));
    await fireEvent.press(screen.getByTestId('cup-finish-match-submit'));
    answer({ ok: true, view: room({ activeMatches: [] }) });
    await act(async () => read({ ok: true, view: room({ activeMatches: [] }) }));
    expect(screen.queryByTestId('cup-finish-match-gone')).toBeNull();
    expect(screen.getByTestId('cup-finish-match-submit')).toHaveTextContent('Avslutter …');
    expect(spoken).not.toHaveBeenCalled();
    return (result: Parameters<typeof finish>[0]) => act(async () => finish(result));
  };

  it('svaret er ja: «Matchen er avsluttet.», og ingenting om noen andre', async () => {
    const answered = await pressDuringWake();
    await answered({ ok: true, alreadyFinished: false });
    expect(screen.getByTestId('cup-finish-match-done')).toHaveTextContent('Matchen er avsluttet.');
    expect(spoken).not.toHaveBeenCalled();
  });

  it.each(['not_active', 'network'])('svaret er %s: da kommer beskjeden, og den leses opp', async (reason) => {
    const answered = await pressDuringWake();
    await answered({ ok: false, reason });
    expect(screen.getByTestId('cup-finish-match-gone')).toHaveTextContent(GONE);
    expect(spoken.mock.calls).toEqual([[GONE]]);
  });
});

it.each(['cup', 'match'] as const)('%s: er cupen borte når du trykker, leses ikke en feil som ikke står på skjermen', async (kind) => {
  answer({ ok: true, view: room({ activeMatches: [levert] }) }, { ok: false, reason: 'not_found' });
  await renderFinish();
  if (kind === 'match') await fireEvent.press(screen.getByTestId('cup-finish-open-match-levert'));
  ((kind === 'cup' ? finishCup : finishCupMatch) as jest.Mock).mockResolvedValueOnce({ ok: false, reason: 'not_found' });
  await fireEvent.press(screen.getByTestId(kind === 'cup' ? 'cup-finish-submit' : 'cup-finish-match-submit'));
  expect(screen.getByTestId('cup-finish-failed')).toHaveTextContent(/^Fant ikke cupen\./);
  expect(spoken).not.toHaveBeenCalled();
});

describe('telefonen våkner mens trykket sendes, og svaret kommer aldri', () => {
  const loseAnswer = async (kind: 'cup' | 'match', ...next: Load[]) => {
    answer({ ok: true, view: room({ activeMatches: [levert] }) }, ...next);
    await renderFinish();
    if (kind === 'match') await fireEvent.press(screen.getByTestId('cup-finish-open-match-levert'));
    let lose: (result: { ok: false; reason: string }) => void = () => {};
    ((kind === 'cup' ? finishCup : finishCupMatch) as jest.Mock).mockImplementationOnce(
      () => new Promise((resolve) => (lose = resolve)),
    );
    await fireEvent.press(screen.getByTestId(kind === 'cup' ? 'cup-finish-submit' : 'cup-finish-match-submit'));
    await act(async () => fireForeground());
    await act(async () => lose({ ok: false, reason: 'network' }));
    // Åpningen, hentingen etter trykket og den som ventet.
    expect(fetchCupManage).toHaveBeenCalledTimes(3);
  };

  it.each(['match', 'cup'] as const)('%s: fortsatt i gang, så linja om nettet står til neste henting', async (kind) => {
    await loseAnswer(kind);
    expect(screen.getByTestId('cup-finish-error')).toBeTruthy();
    await act(async () => fireForeground());
    expect(screen.queryByTestId('cup-finish-error')).toBeNull();
  });

  it('cup: den siste hentingen sier at cupen er avsluttet, så linja er borte', async () => {
    const running: Load = { ok: true, view: room({ activeMatches: [levert] }) };
    await loseAnswer('cup', running, { ok: true, view: room({}, 'finished') });
    expect(screen.getByTestId('cup-finish-already')).toBeTruthy();
    expect(screen.queryByTestId('cup-finish-error')).toBeNull();
  });
});

it('hele cupen: svaret kom aldri, men cupen er avsluttet, så linja om nettet er borte', async () => {
  answer({ ok: true, view: room({ activeMatches: [levert] }) }, { ok: true, view: room({}, 'finished') });
  (finishCup as jest.Mock).mockResolvedValueOnce({ ok: false, reason: 'network' });
  await renderFinish();
  await fireEvent.press(screen.getByTestId('cup-finish-submit'));
  expect(screen.getByTestId('cup-finish-already')).toBeTruthy();
  expect(screen.queryByTestId('cup-finish-error')).toBeNull();
});

it.each([
  ['hele cupen', 'cup-finish-submit'],
  ['én kamp', 'cup-finish-match-submit'],
])('våkner telefonen uten svar, kan %s fortsatt avsluttes', async (what, button) => {
  answer({ ok: true, view: room({ activeMatches: [levert] }) }, { ok: false, reason: 'load_failed' });
  await renderFinish();
  if (what === 'én kamp') await fireEvent.press(screen.getByTestId('cup-finish-open-match-levert'));
  await act(async () => fireForeground());
  expect(screen.queryByTestId('cup-finish-stale')).toBeNull();
  expect(screen.getByTestId(button)).toBeEnabled();
});

describe('telefonen våkner mens lista hentes etter et trykk', () => {
  const wake = async (kind: 'cup' | 'match', held: Load, next: Load) => {
    answer({ ok: true, view: room({ activeMatches: [levert] }) });
    await renderFinish();
    if (kind === 'match') await fireEvent.press(screen.getByTestId('cup-finish-open-match-levert'));
    (kind === 'cup' ? (finishCup as jest.Mock) : (finishCupMatch as jest.Mock)).mockResolvedValueOnce({
      ok: false,
      reason: kind === 'cup' ? 'matches_not_submitted' : 'not_all_submitted',
    });
    let release: (result: Load) => void = () => {};
    (fetchCupManage as jest.Mock).mockImplementationOnce(() => new Promise((resolve) => (release = resolve)));
    await fireEvent.press(screen.getByTestId(kind === 'cup' ? 'cup-finish-submit' : 'cup-finish-match-submit'));
    answer(next);
    await act(async () => fireForeground());
    await act(async () => release(held));
  };
  const missing: Load = { ok: true, view: room({ activeMatches: [{ ...levert, blocksFinish: true }] }) };
  const failed: Load = { ok: false, reason: 'load_failed' };

  it.each([
    ['cup', 'cup-finish-not-submitted'],
    ['match', 'cup-finish-match-missing'],
  ] as const)('%s: svaret etter trykket vises, også når hentingen ved oppvåkning feiler', async (kind, warning) => {
    await wake(kind, missing, failed);
    expect(screen.getByTestId(warning)).toBeTruthy();
  });

  it.each([
    ['cup', 'cup-finish-submit'],
    ['match', 'cup-finish-match-submit'],
  ] as const)('%s: feilet svaret etter trykket, låser hentingen ved oppvåkning opp', async (kind, button) => {
    await wake(kind, failed, missing);
    expect(screen.getByTestId(button)).toBeEnabled();
  });
});
