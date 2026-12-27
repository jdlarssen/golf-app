// #3019: den ene render-testen (type C) for arket «Rapporter eller blokker».
//
// Det som må holde, er det runde 3 fant og det Apple prøver:
//  - Rapporten når kallet med riktig mål, og kvitteringen kommer først etter svaret.
//  - Blokkering spør først, med arket skjult bak spørsmålet (tegning 4).
//  - Feiler «Blokker … også», sier kvitteringen det.
//  - En runde med mange spillere ruller: arket har en makshøyde under statuslinja.
/* eslint-disable @typescript-eslint/no-require-imports -- jest.mock-fabrikkene heises over importene og må bruke require */
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { Alert, StyleSheet, type AlertButton } from 'react-native';
import { blockUser } from '../../data/blocks';
import { sendReport } from '../../data/reports';
import { mockKeyboard } from '../../test/keyboardMock';
import { ReportOrBlockSheet, type ReportOrBlockStart } from './ReportOrBlockSheet';

jest.mock('react-native-safe-area-context', () => ({
  ...require('react-native-safe-area-context/jest/mock').default,
  useSafeAreaInsets: () => ({ top: 47, right: 0, bottom: 34, left: 0 }),
}));
jest.mock('../../data/blocks', () => ({ blockUser: jest.fn() }));
jest.mock('../../data/reports', () => ({
  ...jest.requireActual('../../../../../lib/moderation/reportInput'),
  sendReport: jest.fn(),
}));

const sendMock = sendReport as jest.Mock;
const blockMock = blockUser as jest.Mock;
const KRISTIAN = { userId: 'kristian', name: 'Kristian Holm' };
// #3030: arrangøren som ikke spiller: bare id-en er kjent.
const ARRANGOR = { userId: 'arrangor', name: null, organiser: true };

let alertSpy: jest.SpyInstance;

beforeEach(() => {
  jest.clearAllMocks();
  jest.useFakeTimers();
  sendMock.mockResolvedValue({ ok: true });
  blockMock.mockResolvedValue({ ok: true });
  alertSpy = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
});

afterEach(() => {
  jest.useRealTimers();
  jest.restoreAllMocks();
});

async function open(start: ReportOrBlockStart, onClose = jest.fn()) {
  await render(<ReportOrBlockSheet start={start} blockerId="me" onClose={onClose} />);
  return onClose;
}

/** Trykk på en knapp i telefonens spørsmål. */
async function answerAlert(text: string) {
  const buttons = alertSpy.mock.calls.at(-1)?.[2] as AlertButton[];
  await act(async () => {
    buttons.find((b) => b.text === text)?.onPress?.();
  });
}

describe('ReportOrBlockSheet', () => {
  it('rapporterer en person: grunnen og teksten når kallet, så kommer kvitteringen', async () => {
    await open({ kind: 'person', person: KRISTIAN });
    expect(screen.getByText('Rapporter eller blokker')).toBeTruthy();
    expect(screen.getByText('Kristian kan ikke legge deg til i runder eller sende deg venneforespørsel.')).toBeTruthy();

    await fireEvent.press(screen.getByTestId('moderation-choose-report'));
    expect(screen.getByText('Rapporter Kristian Holm')).toBeTruthy();
    expect(screen.getByText('Kristian får ikke vite hvem som har rapportert.')).toBeTruthy();

    await fireEvent.press(screen.getByTestId('moderation-reason-harassment'));
    await fireEvent.changeText(screen.getByTestId('moderation-note'), 'Sender stygge meldinger.');
    await fireEvent.press(screen.getByTestId('moderation-send'));

    expect(sendMock).toHaveBeenCalledWith({
      target: { kind: 'user', userId: 'kristian' },
      reason: 'harassment',
      note: 'Sender stygge meldinger.',
    });
    expect(blockMock).not.toHaveBeenCalled();
    expect(screen.getByText('Takk, rapporten er sendt')).toBeTruthy();
    expect(screen.getByText('Vi ser på den innen 24 timer.')).toBeTruthy();
  });

  it('en rapport som feiler, står med linja, og ingen kvittering kommer', async () => {
    sendMock.mockResolvedValue({ ok: false, reason: 'db_error' });
    await open({ kind: 'person', person: KRISTIAN });
    await fireEvent.press(screen.getByTestId('moderation-choose-report'));
    await fireEvent.press(screen.getByTestId('moderation-send'));

    expect(screen.getByTestId('moderation-error')).toHaveTextContent('Rapporten ble ikke sendt. Prøv igjen.');
    expect(screen.queryByText('Takk, rapporten er sendt')).toBeNull();
  });

  it('blokkering: arket skjules, telefonen spør, og «Ferdig» melder hvem som ble blokkert', async () => {
    const onClose = await open({ kind: 'person', person: KRISTIAN });

    await fireEvent.press(screen.getByTestId('moderation-choose-block'));
    // Arket er borte bak spørsmålet (tegning 4).
    expect(screen.queryByTestId('moderation-sheet')).toBeNull();
    await act(async () => {
      jest.advanceTimersByTime(500);
    });
    expect(alertSpy).toHaveBeenCalledWith(
      'Blokker Kristian Holm?',
      'Da er dere ikke venner lenger, og Kristian kan ikke legge deg til i runder eller cuper. Kristian får ikke beskjed.',
      expect.any(Array),
      { cancelable: false },
    );

    await answerAlert('Blokker');
    expect(blockMock).toHaveBeenCalledWith('me', 'kristian');
    expect(screen.getByText('Kristian Holm er blokkert')).toBeTruthy();

    await fireEvent.press(screen.getByTestId('moderation-done'));
    expect(onClose).toHaveBeenCalledWith({ blocked: ['kristian'] });
  });

  it('#3030: arrangøren uten navn blokkeres på id-en, og hver tekst sier «arrangøren»', async () => {
    const onClose = await open({
      kind: 'game',
      round: { target: { kind: 'game', gameId: 'game-1' }, name: 'Lørdagsrunden' },
      players: [ARRANGOR],
    });

    await fireEvent.press(screen.getByTestId('moderation-pick-arrangor'));
    expect(screen.getByTestId('moderation-choose-block')).toHaveTextContent(/Blokker arrangøren/);
    expect(screen.getByTestId('moderation-choose-report')).toHaveTextContent(/Rapporter arrangøren/);

    await fireEvent.press(screen.getByTestId('moderation-choose-block'));
    await act(async () => {
      jest.advanceTimersByTime(500);
    });
    expect(alertSpy).toHaveBeenCalledWith(
      'Blokker arrangøren?',
      'Da er dere ikke venner lenger, og arrangøren kan ikke legge deg til i runder eller cuper. Arrangøren får ikke beskjed.',
      expect.any(Array),
      { cancelable: false },
    );

    await answerAlert('Blokker');
    expect(blockMock).toHaveBeenCalledWith('me', 'arrangor');
    expect(screen.getByText('Arrangøren er blokkert')).toBeTruthy();

    await fireEvent.press(screen.getByTestId('moderation-done'));
    expect(onClose).toHaveBeenCalledWith({ blocked: ['arrangor'] });
  });

  it('#3030: rapporten om arrangøren sier «arrangøren», og «Blokker … også» bruker rollen', async () => {
    await open({ kind: 'person', person: ARRANGOR });
    await fireEvent.press(screen.getByTestId('moderation-choose-report'));

    expect(screen.getByTestId('moderation-sheet-title')).toHaveTextContent(/^Rapporter arrangøren$/);
    expect(screen.getByText('Arrangøren får ikke vite hvem som har rapportert.')).toBeTruthy();
    expect(screen.getByText('Blokker arrangøren også')).toBeTruthy();

    await fireEvent.press(screen.getByTestId('moderation-block-also'));
    await fireEvent.press(screen.getByTestId('moderation-send'));
    expect(sendMock).toHaveBeenCalledWith(
      expect.objectContaining({ target: { kind: 'user', userId: 'arrangor' } }),
    );
    expect(blockMock).toHaveBeenCalledWith('me', 'arrangor');
  });

  it('«Avbryt» i spørsmålet tar deg tilbake til arket, uten blokkering', async () => {
    await open({ kind: 'person', person: KRISTIAN });
    await fireEvent.press(screen.getByTestId('moderation-choose-block'));
    await act(async () => {
      jest.advanceTimersByTime(500);
    });

    await answerAlert('Avbryt');
    expect(blockMock).not.toHaveBeenCalled();
    expect(screen.getByTestId('moderation-choose-block')).toBeTruthy();
  });

  it('feiler «Blokker … også», sier kvitteringen at blokkeringen ikke ble lagret', async () => {
    blockMock.mockResolvedValue({ ok: false, reason: 'db_error' });
    const onClose = await open({ kind: 'person', person: KRISTIAN });
    await fireEvent.press(screen.getByTestId('moderation-choose-report'));
    await fireEvent.press(screen.getByTestId('moderation-block-also'));
    await fireEvent.press(screen.getByTestId('moderation-send'));

    expect(blockMock).toHaveBeenCalledWith('me', 'kristian');
    expect(screen.getByText('Takk, rapporten er sendt')).toBeTruthy();
    expect(screen.getByTestId('moderation-block-also-failed')).toHaveTextContent(
      'Blokkeringen ble ikke lagret. Prøv igjen med «Blokker Kristian».',
    );
    await fireEvent.press(screen.getByTestId('moderation-done'));
    expect(onClose).toHaveBeenCalledWith({ blocked: [] });
  });

  it('en runde fra påmeldingen rapporteres på lenka, uten bryteren for blokkering', async () => {
    await open({ kind: 'round', round: { target: { kind: 'game_link', shortId: 'ab12cd34' }, name: 'Lørdagsrunden' } });
    expect(screen.getByText('Rapporter runden')).toBeTruthy();
    expect(screen.getByText('Lørdagsrunden')).toBeTruthy();
    expect(screen.getByText('Arrangøren får ikke vite hvem som har rapportert.')).toBeTruthy();
    expect(screen.queryByTestId('moderation-block-also')).toBeNull();

    await fireEvent.press(screen.getByTestId('moderation-send'));
    expect(sendMock).toHaveBeenCalledWith({
      target: { kind: 'game_link', shortId: 'ab12cd34' },
      reason: 'offensive',
      note: '',
    });
  });

  it('fra startbilletten: mange spillere ruller i et ark som aldri er høyere enn skjermen', async () => {
    const players = Array.from({ length: 20 }, (_, i) => ({ userId: `p${i}`, name: `Spiller ${i}` }));
    await open({
      kind: 'game',
      round: { target: { kind: 'game', gameId: 'g1' }, name: 'Lørdagsrunden' },
      players,
    });

    expect(screen.getByText('Hva vil du si fra om?')).toBeTruthy();
    expect(screen.getByText('En spiller')).toBeTruthy();
    expect(screen.getAllByTestId(/^moderation-pick-p\d+$/)).toHaveLength(20);
    const sheet = StyleSheet.flatten(screen.getByTestId('moderation-sheet').props.style);
    // Vinduet i testmiljøet er 1334 høyt; 47 er statuslinja og 12 luften over arket.
    expect(sheet.maxHeight).toBe(1334 - 47 - 12);
    expect(StyleSheet.flatten(screen.getByTestId('moderation-scroll').props.style)).toMatchObject({
      flexGrow: 0,
      flexShrink: 1,
    });

    await fireEvent.press(screen.getByTestId('moderation-pick-p3'));
    expect(screen.getByText('Rapporter Spiller')).toBeTruthy();
    expect(screen.getByText('Blokker Spiller')).toBeTruthy();
  });
});

// Med tastaturet oppe lukker første trykk på bakteppet bare tastaturet, så teksten i
// rapporten ikke blir borte. «Avbryt» er et tydelig valg og lukker på første trykk.
describe('ReportOrBlockSheet med tastaturet oppe', () => {
  async function typing() {
    const keyboard = mockKeyboard();
    const onClose = await open({ kind: 'person', person: KRISTIAN });
    await fireEvent.press(screen.getByTestId('moderation-choose-report'));
    await keyboard.up();
    await fireEvent.changeText(screen.getByTestId('moderation-note'), 'Sender stygge meldinger.');
    return { keyboard, onClose };
  }

  it('bakteppet lar arket og teksten stå på første trykk, og lukker på det neste', async () => {
    const { keyboard, onClose } = await typing();
    await fireEvent.press(screen.getByTestId('moderation-backdrop'));
    expect(onClose).not.toHaveBeenCalled();
    expect(keyboard.dismiss).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId('moderation-note').props.value).toBe('Sender stygge meldinger.');

    await fireEvent.press(screen.getByTestId('moderation-backdrop'));
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('«Avbryt» lukker på første trykk, uten å sende', async () => {
    const { onClose } = await typing();
    await fireEvent.press(screen.getByTestId('moderation-cancel'));
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(sendMock).not.toHaveBeenCalled();
  });

  it('«Send» sender på første trykk', async () => {
    await typing();
    await fireEvent.press(screen.getByTestId('moderation-send'));
    expect(sendMock).toHaveBeenCalledTimes(1);
  });
});
