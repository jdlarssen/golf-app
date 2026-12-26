// #3174: «Føringslenker» (Type C). Hvilke lenker som virker, avgjør serveren. Her låses hva
// hver tilstand viser, hva knappene sender, og at lenken bare går til delingsarket.
/* eslint-disable @typescript-eslint/no-require-imports -- jest.mock-factories heises over importene og må bruke require */
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { Share } from 'react-native';
import type { ScoringLinkGroup } from '../../../../lib/scoringLink/linkGroup';
import { createScoringLink, fetchScoringLinks, turnOffScoringLink } from '../data/scoringLinks';
import type { ScreenProps } from '../navigation';
import { CupScoringLinks } from './CupScoringLinks';

jest.mock('react-native-safe-area-context', () => require('react-native-safe-area-context/jest/mock').default);
jest.mock('../lib/useOnResume', () => ({
  useOnResume: (callback: () => void) => {
    mockResume = callback;
  },
}));
jest.mock('../data/scoringLinks', () => ({
  fetchScoringLinks: jest.fn(),
  createScoringLink: jest.fn(async () => ({ ok: true })),
  turnOffScoringLink: jest.fn(async () => ({ ok: true })),
}));
jest.mock('@react-navigation/native', () => ({
  useFocusEffect: (callback: () => void) => require('react').useEffect(callback, [callback]),
}));

const URL = 'https://tornygolf.no/foring#nokkel';
const group = (over: Partial<ScoringLinkGroup> = {}): ScoringLinkGroup => ({
  gameId: 'g1',
  group: 'Gruppe 1',
  active: true,
  finished: false,
  canStart: true,
  players: ['Selma', 'Aksel', 'Tuva', 'Even'],
  link: { url: URL, createdAt: '2026-06-01T10:00:00Z' },
  hadLink: true,
  linkStrokes: [],
  nextHole: 11,
  ...over,
});
const OFF = { link: null };
let mockResume: () => void = () => {};

const answer = (...groups: ScoringLinkGroup[]) =>
  (fetchScoringLinks as jest.Mock).mockResolvedValue({ ok: true, groups });

async function renderLinks(draft = false) {
  const navigation = {
    navigate: jest.fn(),
    popTo: jest.fn(),
    setOptions: jest.fn(),
    getState: () => ({ index: 1, routes: [{ name: 'Cup', params: { cupId: 'c1' } }, { name: 'CupScoringLinks', params: { cupId: 'c1' } }] }),
  };
  await render(
    <CupScoringLinks
      {...({ navigation, route: { key: 'l', name: 'CupScoringLinks', params: { cupId: 'c1', cupName: 'Vårcupen', draft } } } as unknown as ScreenProps<'CupScoringLinks'>)}
    />,
  );
  return navigation;
}

beforeEach(() => {
  jest.clearAllMocks();
});

describe('CupScoringLinks', () => {
  it('en lenke som virker: del, slå av og lag ny', async () => {
    const share = jest.spyOn(Share, 'share').mockResolvedValue({ action: 'sharedAction' });
    answer(group());
    await renderLinks();
    expect(screen.getByTestId('cup-link-state-g1')).toHaveTextContent('På');
    expect(screen.getByTestId('cup-link-group-g1')).toHaveTextContent(/Selma, Aksel, Tuva og Even/);
    expect(screen.getByTestId('cup-link-before-g1')).toBeTruthy();

    await fireEvent.press(screen.getByTestId('cup-link-share-g1'));
    expect(share).toHaveBeenCalledWith({ message: URL });
    await fireEvent.press(screen.getByTestId('cup-link-replace-g1'));
    expect(createScoringLink).toHaveBeenCalledWith('c1', 'g1', true);
    await fireEvent.press(screen.getByTestId('cup-link-off-g1'));
    expect(turnOffScoringLink).toHaveBeenCalledWith('c1', 'g1');
    share.mockRestore();
  });

  it('lenkene og tallene leses på nytt når appen kommer fram igjen', async () => {
    answer(group());
    await renderLinks();
    const stroke = { userId: 'u', hole: 11, clientUpdatedAt: 'x' };
    answer(group({ linkStrokes: [stroke] }));
    await act(async () => mockResume());
    expect(screen.getByTestId('cup-link-card-g1')).toHaveTextContent('Scorekortet til gruppe 11 slag er ført via lenken');
  });

  it('nøkkelen står aldri på skjermen', async () => {
    answer(group());
    await renderLinks();
    expect(screen.queryByText(/nokkel/)).toBeNull();
    expect(screen.queryByLabelText(/nokkel/)).toBeNull();
  });

  it('avslått: det står hva som skjer med slagene, og en ny lenke erstatter ingen', async () => {
    answer(group(OFF));
    await renderLinks();
    expect(screen.getByTestId('cup-link-state-g1')).toHaveTextContent('Av');
    expect(screen.getByTestId('cup-link-group-g1')).toHaveTextContent(/Slagene som er ført, blir stående/);
    expect(screen.queryByTestId('cup-link-before-g1')).toBeNull();
    await fireEvent.press(screen.getByTestId('cup-link-make-g1'));
    expect(createScoringLink).toHaveBeenCalledWith('c1', 'g1', false);
  });

  it('aldri laget og avsluttet har hver sin tekst', async () => {
    answer(group({ ...OFF, hadLink: false }), group({ ...OFF, gameId: 'g2', group: 'Gruppe 2', active: false, finished: true }));
    await renderLinks();
    expect(screen.getByTestId('cup-link-make-g1')).toHaveTextContent('Lag lenke');
    expect(screen.queryByTestId('cup-link-make-g2')).toBeNull();
    expect(screen.queryByTestId('cup-link-score-g2')).toBeNull();
    expect(screen.getByTestId('cup-link-card-g2')).toBeTruthy();
  });

  it('dørene: føring på neste hull, og scorekortet med antall slag fra lenken', async () => {
    const stroke = { userId: 'u', hole: 11, clientUpdatedAt: 'x' };
    answer(group({ linkStrokes: [stroke, { ...stroke, hole: 12 }] }));
    const navigation = await renderLinks();
    await fireEvent.press(screen.getByTestId('cup-link-score-g1'));
    expect(navigation.navigate).toHaveBeenCalledWith('Hole', {
      gameId: 'g1',
      holeNumber: 11,
      scribe: { cupId: 'c1', cupName: 'Vårcupen', group: 'Gruppe 1' },
    });
    expect(screen.getByTestId('cup-link-card-g1')).toHaveTextContent('Scorekortet til gruppe 12 slag er ført via lenken');
    await fireEvent.press(screen.getByTestId('cup-link-card-g1'));
    expect(navigation.navigate).toHaveBeenCalledWith('CupGroupCard', { cupId: 'c1', cupName: 'Vårcupen', gameId: 'g1', group: 'Gruppe 1' });
  });

  it('runden er ikke startet: døra går til siden der den startes', async () => {
    answer(group({ active: false }));
    const navigation = await renderLinks();
    const door = screen.getByTestId('cup-link-score-g1');
    expect(door).toHaveTextContent('Før slag for gruppe 1Start runden først');
    await fireEvent.press(door);
    expect(navigation.navigate).toHaveBeenCalledWith('GameHome', { gameId: 'g1' });
  });

  it('den som ikke kan starte runden, får en linje og ikke en dør', async () => {
    answer(group({ active: false, canStart: false }));
    const navigation = await renderLinks();
    const line = screen.getByTestId('cup-link-score-g1');
    expect(line).toHaveTextContent('Før slag for gruppe 1Runden er ikke startet ennå');
    expect(screen.queryByRole('button', { name: /Før slag for gruppe 1/ })).toBeNull();
    await fireEvent.press(line);
    expect(navigation.navigate).not.toHaveBeenCalled();
  });

  it('runden er i gang: også den som ikke startet den, fører', async () => {
    answer(group({ canStart: false }));
    const navigation = await renderLinks();
    await fireEvent.press(screen.getByTestId('cup-link-score-g1'));
    expect(navigation.navigate).toHaveBeenCalledWith('Hole', expect.objectContaining({ gameId: 'g1' }));
  });

  it('ingen føringsdør når runden er ferdig, eller cupen er et utkast', async () => {
    answer(group({ active: false, finished: true }));
    await renderLinks();
    expect(screen.queryByTestId('cup-link-score-g1')).toBeNull();
    await screen.unmount();
    answer(group({ active: false }));
    await renderLinks(true);
    expect(screen.getByTestId('cup-link-card-g1')).toBeTruthy();
    expect(screen.queryByTestId('cup-link-score-g1')).toBeNull();
  });

  it('et nei står ved gruppa, og lenkene leses på nytt', async () => {
    answer(group(), group({ gameId: 'g2' }));
    (turnOffScoringLink as jest.Mock).mockResolvedValueOnce({ ok: false, reason: 'offline' });
    await renderLinks();
    await fireEvent.press(screen.getByTestId('cup-link-off-g2'));
    expect(screen.getByTestId('cup-link-error-g2')).toHaveTextContent(/Du trenger nett/);
    expect(screen.queryByTestId('cup-link-error-g1')).toBeNull();
    expect(fetchScoringLinks).toHaveBeenCalledTimes(2);
  });

  it('runden er lagret på nytt i mellomtiden: beskjeden står øverst, for gruppa har et nytt kort', async () => {
    answer(group());
    (turnOffScoringLink as jest.Mock).mockResolvedValueOnce({ ok: false, reason: 'not_found' });
    await renderLinks();
    expect(screen.queryByTestId('cup-links-saved-again')).toBeNull();
    answer(group({ gameId: 'g9' }));
    await fireEvent.press(screen.getByTestId('cup-link-off-g1'));
    expect(screen.getByTestId('cup-links-saved-again')).toHaveTextContent('Runden er lagret på nytt. Se over lenkene, og prøv igjen.');
    expect(screen.queryByTestId('cup-link-error-g9')).toBeNull();
  });

  it('er lesingen etterpå borte, deles ikke lenken fra før', async () => {
    const share = jest.spyOn(Share, 'share').mockResolvedValue({ action: 'sharedAction' });
    answer(group());
    await renderLinks();
    (fetchScoringLinks as jest.Mock).mockResolvedValue({ ok: false, reason: 'offline' });
    await fireEvent.press(screen.getByTestId('cup-link-replace-g1'));
    expect(screen.getByTestId('cup-links-stale')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('cup-link-share-g1'));
    expect(share).not.toHaveBeenCalled();
    share.mockRestore();
  });

  it('den som ikke styrer cupen: en setning, uten «Prøv igjen»', async () => {
    (fetchScoringLinks as jest.Mock).mockResolvedValue({ ok: false, reason: 'not_manager' });
    await renderLinks();
    expect(screen.getByTestId('cup-links-failed')).toHaveTextContent('Det er arrangøren som deler lenkene.');
    expect(screen.queryByTestId('cup-links-retry')).toBeNull();
  });
});
