// #2752: spillerlista som skjerm (Type C). Serveren avgjør hvem som kan legges til; her
// låses hva lista viser, hva knappene sender, og at en startet cup er låst.
/* eslint-disable @typescript-eslint/no-require-imports -- jest.mock-factories heises over importene og må bruke require */
import { act, fireEvent, render, screen, within } from '@testing-library/react-native';
import { AccessibilityInfo, Keyboard, Share } from 'react-native';
import type { AppCupParticipantsView } from '../../../../lib/cup/appCupSetupView';
import { addCupGuest, addCupParticipant, fetchCupParticipants, setCupParticipantRole } from '../data/cupSetup';
import { ROLE_TEXT } from '../lib/cupLineupCopy';
import type { ScreenProps } from '../navigation';
import { fireForeground } from '../test/syncTriggersMock';
import { CupParticipants } from './CupParticipants';

jest.mock('../supabase', () => require('../test/supabaseMock'));
jest.mock('../data/syncTriggers', () => require('../test/syncTriggersMock'));
jest.mock('react-native-safe-area-context', () => require('react-native-safe-area-context/jest/mock').default);
jest.mock('../lib/useMarkVisitRead', () => ({ useMarkVisitRead: (...args: unknown[]) => mockMarkRead(...args) }));
jest.mock('../lib/webLink', () => ({
  ...jest.requireActual('../lib/webLink'),
  webBaseUrl: () => 'https://tornygolf.no',
}));
jest.mock('../data/cupSetup', () => ({
  fetchCupParticipants: jest.fn(async () => mockResults.shift() ?? mockLast),
  addCupParticipant: jest.fn(async () => ({ ok: true })),
  addCupGuest: jest.fn(async () => ({ ok: true })),
  setCupParticipantRole: jest.fn(async () => ({ ok: true })),
}));
jest.mock('@react-navigation/native', () => ({
  useIsFocused: () => true,
  useFocusEffect: (callback: () => void) => {
    mockFocus = callback;
    require('react').useEffect(callback, [callback]);
  },
}));

jest.mock('../data/guests', () => ({ fetchEarlierGuests: async () => mockEarlier }));

type Load = { ok: true; view: AppCupParticipantsView } | { ok: false; reason: string };
const mockMarkRead = jest.fn();
let mockFocus: () => void = () => {};
let mockEarlier: { id: string; name: string; hcpIndex: number; tee: 'M' | 'D' | 'J' }[] = [];
let mockResults: Load[] = [];
let mockLast: Load = { ok: false, reason: 'offline' };

function answer(...results: Load[]) {
  mockResults = [...results];
  mockLast = results[results.length - 1];
}

const room = (over: Partial<AppCupParticipantsView> = {}): AppCupParticipantsView => ({
  id: 'cup-1',
  name: 'Klubbmesterskapet',
  status: 'draft',
  team1Name: 'Team Nord',
  team2Name: 'Team Sør',
  shortId: 'abcd2345',
  cap: 40,
  usesGroups: true,
  matchesMade: false,
  participants: [{ userId: 'ola', name: 'Ola Kompis', hcpIndex: 12.4, teamNumber: 1, isCaptain: true, groupNumber: 1, isGuest: false }],
  candidates: [
    { userId: 'per', name: 'Per Putter', hcpIndex: 20, pending: false },
    { userId: 'tapp', name: 'Testspiller Tapp', hcpIndex: 0, pending: true },
  ],
  ...over,
});

async function renderList(params: Record<string, unknown> = {}) {
  const navigation = {
    navigate: jest.fn(),
    popTo: jest.fn(),
    replace: jest.fn(),
    setParams: jest.fn(),
    getState: () => ({
      index: 2,
      routes: [{ name: 'Home' }, { name: 'Cup', params: { cupId: 'cup-1' } }, { name: 'CupParticipants', params: { cupId: 'cup-1' } }],
    }),
  };
  await render(
    <CupParticipants
      {...({
        navigation,
        route: { key: 'p', name: 'CupParticipants', params: { cupId: 'cup-1', ...params } },
      } as unknown as ScreenProps<'CupParticipants'>)}
    />,
  );
  return navigation;
}

beforeEach(() => {
  jest.clearAllMocks();
  mockEarlier = [];
});

/** Raden åpner arket med lag, gruppe og «Fjern». */
const openPlayer = (id = 'ola') => fireEvent.press(screen.getByTestId(`cup-player-${id}`));

describe('CupParticipants', () => {
  it('å åpne lista merker varselet om påmeldingen som lest', async () => {
    answer({ ok: true, view: room() });
    await renderList();
    expect(mockMarkRead).toHaveBeenCalledWith('cupParticipants', 'cup-1');
  });

  it('viser påmeldte med handicap, hvem du kan legge til, og cupens navn i toppen', async () => {
    answer({ ok: true, view: room() });
    const navigation = await renderList();

    expect(navigation.setParams).toHaveBeenCalledWith({ cupName: room().name });
    expect(screen.getByTestId('cup-players-count')).toHaveTextContent('1 påmeldt');
    expect(screen.getByTestId('cup-player-ola')).toHaveTextContent(/HCP 12,4/);
    expect(screen.getByTestId('cup-candidate-per')).toHaveTextContent(/Per Putter/);
  });

  it('er matchene i runden laget, sier lista at de ikke følger med', async () => {
    answer({ ok: true, view: room({ matchesMade: true }) });
    await renderList();
    expect(screen.getByTestId('cup-players-matches-made')).toHaveTextContent(/lagre oppsettet på nytt/);
  });

  it.each([{ status: 'active' as const }, { usesGroups: false }])('ikke når rådet ikke gjelder: %o', async (over) => {
    answer({ ok: true, view: room({ matchesMade: true, ...over }) });
    await renderList();
    expect(screen.queryByTestId('cup-players-matches-made')).toBeNull();
  });

  it('taket står når det er nådd', async () => {
    answer({ ok: true, view: room({ cap: 1 }) });
    await renderList();
    expect(screen.getByTestId('cup-players-count')).toHaveTextContent('1 av 1 påmeldte');
  });

  it('«Legg til» sender spilleren, kvitterer og henter lista på nytt', async () => {
    answer({ ok: true, view: room() }, { ok: true, view: room({ candidates: [] }) });
    await renderList();

    await fireEvent.press(screen.getByTestId('cup-candidate-add-per'));

    expect(addCupParticipant).toHaveBeenCalledWith('cup-1', 'per');
    expect(screen.getByTestId('cup-players-notice')).toHaveTextContent('Spilleren er lagt til.');
    expect(screen.queryByTestId('cup-candidate-per')).toBeNull();
  });

  it('søket er tømt etter at du la til den du søkte etter', async () => {
    const many = Array.from({ length: 30 }, (_, i) => ({ userId: `p${i}`, name: `Spiller ${i}`, hcpIndex: 1, pending: false }));
    answer({ ok: true, view: room({ candidates: many }) });
    await renderList();

    await fireEvent.changeText(screen.getByTestId('cup-players-search'), 'Spiller 29');
    await fireEvent.press(screen.getByTestId('cup-candidate-add-p29'));

    expect(screen.getByTestId('cup-players-search').props.value).toBe('');
    expect(screen.queryByTestId('cup-players-no-match')).toBeNull();
  });

  it('kvitteringen for å legge til forsvinner når du går videre til å fjerne', async () => {
    answer({ ok: true, view: room() });
    await renderList({ notice: 'participant_removed' });
    await fireEvent.press(screen.getByTestId('cup-candidate-add-per'));
    expect(screen.getByTestId('cup-players-notice')).toHaveTextContent('Spilleren er lagt til.');

    await openPlayer();
    await fireEvent.press(screen.getByTestId('cup-player-remove'));

    expect(screen.getByTestId('cup-players-notice')).toHaveTextContent('Spilleren er fjernet.');
  });

  it('en venn uten profil står, men kan ikke legges til', async () => {
    answer({ ok: true, view: room() });
    await renderList();
    expect(screen.getByTestId('cup-candidate-tapp')).toHaveTextContent(/Venter på profil/);
    expect(screen.queryByTestId('cup-candidate-add-tapp')).toBeNull();
  });

  it('serverens nei står, med taket', async () => {
    answer({ ok: true, view: room() });
    (addCupParticipant as jest.Mock).mockResolvedValueOnce({ ok: false, reason: 'too_many_players' });
    await renderList();
    await fireEvent.press(screen.getByTestId('cup-candidate-add-per'));
    expect(screen.getByTestId('cup-players-error')).toHaveTextContent('Cupen er full. Den tar 40 spillere.');
  });

  it('«Fjern» åpner bekreftelsen med det den trenger', async () => {
    answer({ ok: true, view: room() });
    const navigation = await renderList();
    await openPlayer();
    await fireEvent.press(screen.getByTestId('cup-player-remove'));
    expect(navigation.navigate).toHaveBeenCalledWith('CupRemovePlayer', {
      cupId: 'cup-1',
      userId: 'ola',
      name: 'Ola Kompis',
      cupName: 'Klubbmesterskapet',
      captain: true,
      guest: false,
      returnTo: 'CupParticipants',
    });
    // Kvitteringen hører til forrige fjerning. Angrer du denne, skal den ikke stå der.
    expect(navigation.setParams).toHaveBeenCalledWith({ notice: undefined });
  });

  it('et nei på «Legg til»: feilen står alene, uten kvitteringen du kom tilbake med', async () => {
    answer({ ok: true, view: room() });
    (addCupParticipant as jest.Mock).mockResolvedValueOnce({ ok: false, reason: 'already_in_cup' });
    await renderList({ notice: 'participant_removed' });
    expect(screen.getByTestId('cup-players-notice')).toHaveTextContent('Spilleren er fjernet.');

    await fireEvent.press(screen.getByTestId('cup-candidate-add-per'));

    expect(screen.getByTestId('cup-players-error')).toBeTruthy();
    expect(screen.queryByTestId('cup-players-notice')).toBeNull();
  });

  it('kvitteringen etter en fjerning', async () => {
    answer({ ok: true, view: room() });
    await renderList({ notice: 'participant_removed' });
    expect(screen.getByTestId('cup-players-notice')).toHaveTextContent('Spilleren er fjernet.');
  });

  it('«Del lenken» deler cup-lenka', async () => {
    const share = jest.spyOn(Share, 'share').mockResolvedValue({ action: 'sharedAction' });
    answer({ ok: true, view: room() });
    await renderList();
    await fireEvent.press(screen.getByTestId('cup-share-button'));
    expect(share).toHaveBeenCalledWith({ message: 'https://tornygolf.no/cup/bli-med/abcd2345' });
    share.mockRestore();
  });

  it('en lang liste har søk', async () => {
    const many = Array.from({ length: 30 }, (_, i) => ({ userId: `p${i}`, name: `Spiller ${i}`, hcpIndex: 1, pending: false }));
    answer({ ok: true, view: room({ candidates: many }) });
    await renderList();
    expect(screen.queryByTestId('cup-candidate-p29')).toBeNull();
    await fireEvent.changeText(screen.getByTestId('cup-players-search'), 'Spiller 29');
    expect(screen.getByTestId('cup-candidate-p29')).toBeTruthy();
  });

  it('alle er med: det står', async () => {
    answer({ ok: true, view: room({ candidates: [] }) });
    await renderList();
    expect(screen.getByTestId('cup-players-no-candidates')).toHaveTextContent('Alle tilgjengelige spillere er påmeldt.');
  });

  it('ingen å legge til ennå: det står', async () => {
    answer({ ok: true, view: room({ candidates: [], participants: [] }) });
    await renderList();
    expect(screen.getByTestId('cup-players-empty')).toBeTruthy();
    expect(screen.getByTestId('cup-players-no-candidates')).toHaveTextContent(/Inviter spillere/);
  });

  it('en cup som har startet: lista står, uten knappene', async () => {
    answer({ ok: true, view: room({ status: 'active', candidates: [] }) });
    await renderList();
    expect(screen.getByTestId('cup-players-locked')).toBeTruthy();
    await openPlayer();
    expect(screen.queryByTestId('cup-player-sheet')).toBeNull();
    expect(screen.queryByTestId('cup-guest-form')).toBeNull();
    expect(screen.queryByTestId('cup-share')).toBeNull();
  });

  it('uten nett: det skjermen har, uten knappene', async () => {
    answer({ ok: true, view: room() }, { ok: false, reason: 'offline' });
    await renderList();
    await act(async () => {
      mockFocus();
    });
    expect(screen.getByTestId('cup-players-stale')).toBeTruthy();
    expect(screen.queryByTestId('cup-candidate-add-per')).toBeNull();
    await openPlayer();
    expect(screen.queryByTestId('cup-player-sheet')).toBeNull();
  });

  it('en feil hos serveren sier ikke at det er nettet ditt, og «Prøv igjen» henter lista', async () => {
    answer({ ok: true, view: room() }, { ok: false, reason: 'load_failed' }, { ok: true, view: room() });
    await renderList();
    await act(async () => {
      mockFocus();
    });
    expect(screen.getByTestId('cup-players-stale')).toHaveTextContent('Fikk ikke tak i cupen. Prøv igjen.');
    expect(screen.queryByTestId('cup-candidate-add-per')).toBeNull();

    await fireEvent.press(screen.getByTestId('cup-players-retry'));

    expect(screen.queryByTestId('cup-players-stale')).toBeNull();
    expect(screen.getByTestId('cup-candidate-add-per')).toBeTruthy();
  });

  describe('arket for en spiller', () => {
    const player = (userId: string, teamNumber: 1 | 2 | null, groupNumber: number | null) => ({
      userId,
      name: userId,
      hcpIndex: 10,
      teamNumber,
      isCaptain: false,
      groupNumber,
      isGuest: false,
    });

    it('«Lagre» er død til noe er endret, sender lag, kaptein og gruppe, og lukker arket', async () => {
      answer({ ok: true, view: room() });
      await renderList();
      await openPlayer();
      expect(screen.getByTestId('cup-player-save').props.accessibilityState.disabled).toBe(true);
      await fireEvent.press(screen.getByTestId('cup-player-team-2'));
      await fireEvent.press(screen.getByTestId('cup-player-save'));
      expect(setCupParticipantRole).toHaveBeenCalledWith('cup-1', 'ola', { teamNumber: 2, isCaptain: true, groupNumber: 1 });
      expect(screen.queryByTestId('cup-player-sheet')).toBeNull();
    });

    it('uten lag kan ingen være kaptein eller stå i en gruppe', async () => {
      answer({ ok: true, view: room() });
      await renderList();
      await openPlayer();
      expect(screen.getByTestId('cup-player-captain')).toBeTruthy();
      await fireEvent.press(screen.getByTestId('cup-player-team-0'));
      expect(screen.queryByTestId('cup-player-captain')).toBeNull();
      expect(screen.queryByTestId('cup-player-group')).toBeNull();
      await fireEvent.press(screen.getByTestId('cup-player-save'));
      expect(setCupParticipantRole).toHaveBeenCalledWith('cup-1', 'ola', { teamNumber: null, isCaptain: false, groupNumber: null });
    });

    it.each([
      ['en gjest', true, 'En gjest kan ikke logge inn. Du gjør uttaket for laget under «Uttak».'],
      ['en med konto', false, ROLE_TEXT.roleHelper],
    ])('kapteinen er %s: teksten sier hvem som gjør uttaket', async (_, isGuest, line) => {
      const [ola] = room().participants;
      answer({ ok: true, view: room({ participants: [{ ...ola!, isGuest, isCaptain: false }] }) });
      await renderList();
      await openPlayer();
      expect(screen.getByTestId('cup-player-captain-help')).toHaveTextContent(ROLE_TEXT.roleHelper);
      await fireEvent.press(screen.getByTestId('cup-player-captain'));
      expect(screen.getByTestId('cup-player-captain-help')).toHaveTextContent(line);
    });

    it('bytter du til et lag som fyller gruppa, faller gruppa', async () => {
      const [ola] = room().participants;
      answer({ ok: true, view: room({ participants: [ola!, player('b', 2, 1), player('c', 2, 1)] }) });
      await renderList();
      await openPlayer();
      await fireEvent.press(screen.getByTestId('cup-player-team-2'));
      expect(screen.getByTestId('cup-player-group')).toHaveTextContent('Ingen gruppe ennå');
      await fireEvent.press(screen.getByTestId('cup-player-group'));
      expect(screen.queryByTestId('cup-player-group-1')).toBeNull();
      await fireEvent.press(screen.getByTestId('cup-player-group-2'));
      expect(screen.getByTestId('cup-player-group')).toHaveTextContent('Gruppe 2, 0 av 4 plasser tatt');
    });

    it('et nei står i arket, og lista leses på nytt', async () => {
      answer({ ok: true, view: room() });
      (setCupParticipantRole as jest.Mock).mockResolvedValueOnce({ ok: false, reason: 'team_taken' });
      await renderList();
      await openPlayer();
      await fireEvent.press(screen.getByTestId('cup-player-team-2'));
      const reads = (fetchCupParticipants as jest.Mock).mock.calls.length;
      await fireEvent.press(screen.getByTestId('cup-player-save'));
      expect(screen.getByTestId('cup-player-error')).toHaveTextContent('Laget har allerede en kaptein.');
      expect(screen.queryByTestId('cup-players-error')).toBeNull();
      // Rett før lagringen og etterpå.
      expect((fetchCupParticipants as jest.Mock).mock.calls.length).toBe(reads + 2);
    });

    it.each([
      ['cupen er startet i mellomtiden', { ok: true, view: room({ status: 'active' }) } as const],
      ['spilleren er borte', { ok: true, view: room({ participants: [] }) } as const],
    ])('%s: arket er borte, så neiet står øverst', async (_when, next) => {
      answer({ ok: true, view: room() }, { ok: true, view: room() }, next);
      (setCupParticipantRole as jest.Mock).mockResolvedValueOnce({ ok: false, reason: 'team_taken' });
      await renderList();
      await openPlayer();
      await fireEvent.press(screen.getByTestId('cup-player-team-2'));
      await fireEvent.press(screen.getByTestId('cup-player-save'));
      expect(screen.queryByTestId('cup-player-sheet')).toBeNull();
      expect(screen.getByTestId('cup-players-error')).toHaveTextContent('Laget har allerede en kaptein.');
    });

    it('uten nett: arket står med valget og feilen, og et nytt trykk sender det samme', async () => {
      const read: Load = { ok: true, view: room() };
      answer(read, read, { ok: false, reason: 'offline' }, read);
      (setCupParticipantRole as jest.Mock).mockResolvedValueOnce({ ok: false, reason: 'network' });
      await renderList();
      await openPlayer();
      await fireEvent.press(screen.getByTestId('cup-player-team-2'));
      await fireEvent.press(screen.getByTestId('cup-player-save'));
      expect(screen.getByTestId('cup-player-error')).toBeTruthy();
      await fireEvent.press(screen.getByTestId('cup-player-save'));
      const sent = (setCupParticipantRole as jest.Mock).mock.calls;
      expect(sent).toHaveLength(2);
      expect(sent[1]).toEqual(sent[0]);
      expect(sent[1][2].teamNumber).toBe(2);
    });

    it('en cup uten grupper: verken raden eller arket nevner dem, og de sendes ikke', async () => {
      answer({ ok: true, view: room({ usesGroups: false }) });
      await renderList();
      expect(screen.getByTestId('cup-player-ola')).not.toHaveTextContent(/gruppe/);
      await openPlayer();
      expect(screen.queryByTestId('cup-player-group')).toBeNull();
      await fireEvent.press(screen.getByTestId('cup-player-team-2'));
      await fireEvent.press(screen.getByTestId('cup-player-save'));
      expect(setCupParticipantRole).toHaveBeenCalledWith('cup-1', 'ola', { teamNumber: 2, isCaptain: true });
    });
  });

  describe('arket når en annen endrer den samme spilleren', () => {
    const [ola] = room().participants;
    const row = (over: Partial<NonNullable<typeof ola>> = {}): Load => ({
      ok: true,
      view: room({ participants: [{ ...ola!, isCaptain: false, ...over }, { ...ola!, userId: 'kari', name: 'Kari', isCaptain: false }] }),
    });
    const save = () => fireEvent.press(screen.getByTestId('cup-player-save'));
    const pickGroup = async (group: number) => {
      await fireEvent.press(screen.getByTestId('cup-player-group'));
      await fireEvent.press(screen.getByTestId(`cup-player-group-${group}`));
    };

    it('flyttet til et annet lag imens: bare kapteinen er endret her, så det nye laget sendes', async () => {
      answer(row(), row({ teamNumber: 2 }));
      await renderList();
      await openPlayer();
      await fireEvent.press(screen.getByTestId('cup-player-captain'));
      await save();
      expect(setCupParticipantRole).toHaveBeenCalledWith('cup-1', 'ola', { teamNumber: 2, isCaptain: true, groupNumber: 1 });
      expect(screen.queryByTestId('cup-player-sheet')).toBeNull();
    });

    it('våkner telefonen med en endret rad, står gruppa du valgte, på det nye laget', async () => {
      answer(row(), row({ teamNumber: 2 }));
      await renderList();
      await openPlayer();
      await pickGroup(2);
      await act(async () => fireForeground());
      expect(screen.getByTestId('cup-player-group')).toHaveTextContent('Gruppe 2, 0 av 4 plasser tatt');
      await save();
      expect(setCupParticipantRole).toHaveBeenCalledWith('cup-1', 'ola', { teamNumber: 2, isCaptain: false, groupNumber: 2 });
    });

    it('samme felt endret av en annen: ingenting lagres før neste trykk, og beskjeden leses opp', async () => {
      const spoken = jest.spyOn(AccessibilityInfo, 'announceForAccessibility').mockImplementation(() => {});
      answer(row(), row({ teamNumber: null, groupNumber: null }));
      await renderList();
      await openPlayer();
      await fireEvent.press(screen.getByTestId('cup-player-team-2'));
      await save();
      expect(setCupParticipantRole).not.toHaveBeenCalled();
      const message =
        'En annen har endret spilleren. Nå står det: Uten lag. Valget ditt er ikke lagret ennå. Trykk «Lagre» igjen hvis du vil bruke det.';
      expect(screen.getByTestId('cup-player-error')).toHaveTextContent(message);
      expect(spoken).toHaveBeenCalledWith(message);
      await save();
      expect(setCupParticipantRole).toHaveBeenCalledWith('cup-1', 'ola', { teamNumber: 2, isCaptain: false, groupNumber: null });
      spoken.mockRestore();
    });

    it('beskjeden sier lag, kaptein og gruppe slik de står nå', async () => {
      answer(row(), row({ teamNumber: 2, isCaptain: true, groupNumber: 2 }));
      await renderList();
      await openPlayer();
      await fireEvent.press(screen.getByTestId('cup-player-team-0'));
      await save();
      expect(screen.getByTestId('cup-player-error')).toHaveTextContent(/Nå står det: Team Sør · kaptein · gruppe 2\./);
    });

    it('tatt av laget imens: kapteinen du valgte, kan ikke lagres uten lag', async () => {
      answer(row(), row({ teamNumber: null, groupNumber: null }));
      await renderList();
      await openPlayer();
      await fireEvent.press(screen.getByTestId('cup-player-captain'));
      await save();
      expect(setCupParticipantRole).not.toHaveBeenCalled();
      expect(screen.getByTestId('cup-player-error')).toHaveTextContent(
        'En annen har tatt spilleren av laget, og valget ditt er ikke lagret. Velg et lag først.',
      );
      expect(screen.getByTestId('cup-player-save')).toBeDisabled();
      await fireEvent.press(screen.getByTestId('cup-player-team-1'));
      expect(screen.queryByTestId('cup-player-error')).toBeNull();
    });

    it('«Fjern» etter et stopp: beskjeden om «Lagre» følger ikke med ut av arket', async () => {
      answer(row(), row({ teamNumber: null, groupNumber: null }));
      await renderList();
      await openPlayer();
      await fireEvent.press(screen.getByTestId('cup-player-team-2'));
      await save();
      expect(screen.getByTestId('cup-player-error')).toBeTruthy();
      await fireEvent.press(screen.getByTestId('cup-player-remove'));
      expect(screen.queryByTestId('cup-player-sheet')).toBeNull();
      expect(screen.queryByTestId('cup-players-error')).toBeNull();
    });

    it('mens «Lagre» sender, tar arket ikke imot nye valg, men kan lukkes', async () => {
      answer(row());
      await renderList();
      await openPlayer();
      await fireEvent.press(screen.getByTestId('cup-player-team-2'));
      let read: (result: Load) => void = () => {};
      (fetchCupParticipants as jest.Mock).mockImplementationOnce(() => new Promise((resolve) => (read = resolve)));
      await save();
      const chosen = (team: 0 | 1 | 2) => screen.getByTestId(`cup-player-team-${team}`).props.accessibilityState.selected;
      await fireEvent.press(screen.getByTestId('cup-player-team-0'));
      expect([chosen(2), chosen(0)]).toEqual([true, false]);
      await fireEvent.press(screen.getByTestId('cup-player-sheet-scrim', { includeHiddenElements: true }));
      expect(screen.queryByTestId('cup-player-sheet')).toBeNull();
      await act(async () => read(row()));
      expect(setCupParticipantRole).toHaveBeenCalledWith('cup-1', 'ola', { teamNumber: 2, isCaptain: false, groupNumber: 1 });
    });

    describe('mens «Lagre» sender', () => {
      const LOCKED = ['team-1', 'team-2', 'team-0', 'group', 'captain', 'remove'].map((id) => `cup-player-${id}`);
      const press = async () => {
        answer(row());
        const navigation = await renderList();
        await openPlayer();
        await fireEvent.press(screen.getByTestId('cup-player-team-2'));
        for (const id of LOCKED) expect(screen.getByTestId(id)).toBeEnabled();
        let read: (result: Load) => void = () => {};
        (fetchCupParticipants as jest.Mock).mockImplementationOnce(() => new Promise((resolve) => (read = resolve)));
        await save();
        return { navigation, release: (result: Load) => act(async () => read(result)) };
      };

      it('valgene og «Fjern» er sperret, og åpne igjen når lagringen har feilet', async () => {
        const { release } = await press();
        for (const id of LOCKED) expect(screen.getByTestId(id)).toBeDisabled();
        await release({ ok: false, reason: 'offline' });
        for (const id of LOCKED) expect(screen.getByTestId(id)).toBeEnabled();
      });

      it('er lagringen ferdig, er valgene åpne når arket åpnes igjen', async () => {
        const { release } = await press();
        expect(screen.getByTestId('cup-player-team-1')).toBeDisabled();
        await release(row());
        await openPlayer();
        for (const id of LOCKED) expect(screen.getByTestId(id)).toBeEnabled();
      });

      it('«Fjern» åpner ikke bekreftelsen', async () => {
        const { navigation, release } = await press();
        await fireEvent.press(screen.getByTestId('cup-player-remove'));
        expect(navigation.navigate).not.toHaveBeenCalled();
        expect(screen.getByTestId('cup-player-sheet')).toBeTruthy();
        await release(row());
      });

      it('en åpen gruppeliste tar ikke imot et trykk', async () => {
        answer(row());
        await renderList();
        await openPlayer();
        await fireEvent.press(screen.getByTestId('cup-player-captain'));
        await fireEvent.press(screen.getByTestId('cup-player-group'));
        let read: (result: Load) => void = () => {};
        (fetchCupParticipants as jest.Mock).mockImplementationOnce(() => new Promise((resolve) => (read = resolve)));
        await save();
        expect(screen.getByTestId('cup-player-group-2')).toBeDisabled();
        await fireEvent.press(screen.getByTestId('cup-player-group-2'));
        expect(screen.getByTestId('cup-player-group-2')).toBeTruthy();
        await act(async () => read(row()));
      });
    });

    it('cupen er startet i det «Lagre» trykkes: ingenting lagres, og det står øverst', async () => {
      answer(row(), { ok: true, view: room({ status: 'active' }) });
      await renderList();
      await openPlayer();
      await fireEvent.press(screen.getByTestId('cup-player-team-2'));
      await save();
      expect(setCupParticipantRole).not.toHaveBeenCalled();
      expect(screen.getByTestId('cup-players-error')).toHaveTextContent('Cupen har startet, så spillerlista er låst.');
    });

    it('din egen lagring uten svar er ikke en annens endring', async () => {
      answer(row(), row(), row({ teamNumber: 2 }));
      (setCupParticipantRole as jest.Mock).mockResolvedValueOnce({ ok: false, reason: 'network' });
      await renderList();
      await openPlayer();
      await fireEvent.press(screen.getByTestId('cup-player-team-2'));
      await save();
      await fireEvent.press(screen.getByTestId('cup-player-team-0'));
      await save();
      expect(setCupParticipantRole).toHaveBeenLastCalledWith('cup-1', 'ola', { teamNumber: null, isCaptain: false, groupNumber: null });
    });

    it('kan ikke lista leses rett før lagringen, lagres ingenting, og valget står', async () => {
      answer(row(), { ok: false, reason: 'offline' }, row());
      await renderList();
      await openPlayer();
      await fireEvent.press(screen.getByTestId('cup-player-team-2'));
      await save();
      expect(setCupParticipantRole).not.toHaveBeenCalled();
      expect(screen.getByTestId('cup-player-error')).toBeTruthy();
      await save();
      expect(setCupParticipantRole).toHaveBeenCalledWith('cup-1', 'ola', expect.objectContaining({ teamNumber: 2 }));
    });

    it('lukket uten å lagre: arket åpnes med det som gjelder', async () => {
      answer(row());
      await renderList();
      await openPlayer();
      await fireEvent.press(screen.getByTestId('cup-player-team-2'));
      await fireEvent.press(screen.getByTestId('cup-player-sheet-scrim', { includeHiddenElements: true }));
      await openPlayer();
      expect(screen.getByTestId('cup-player-save')).toBeDisabled();
    });

    it('spilleren er borte: ingenting lagres, og det står øverst', async () => {
      answer(row(), { ok: true, view: room({ participants: [] }) });
      await renderList();
      await openPlayer();
      await fireEvent.press(screen.getByTestId('cup-player-team-2'));
      await save();
      expect(setCupParticipantRole).not.toHaveBeenCalled();
      expect(screen.getByTestId('cup-players-error')).toHaveTextContent('Spilleren står ikke på deltakerlista.');
    });
  });

  // #3174, `11-gjester`.
  describe('gjest', () => {
    const fill = async (name = 'Even', hcp = '10,9') => {
      await fireEvent.changeText(screen.getByTestId('cup-guest-name'), name);
      await fireEvent.changeText(screen.getByTestId('cup-guest-hcp'), hcp);
    };

    it('raden sier hvem som er gjest, og hvor spilleren står', async () => {
      const guest = { userId: 'g', name: 'Even', hcpIndex: 10.9, teamNumber: 2 as const, isCaptain: false, groupNumber: 1, isGuest: true };
      answer({ ok: true, view: room({ participants: [...room().participants, guest] }) });
      await renderList();
      expect(screen.getByTestId('cup-player-g')).toHaveTextContent('EvenGjestHCP 10,9 · Team Sør · gruppe 1');
      expect(screen.getByTestId('cup-player-ola')).not.toHaveTextContent(/Gjest/);
    });

    it('foreslår laget som mangler en spiller og gruppa med plass, og kvitterer', async () => {
      answer({ ok: true, view: room() });
      await renderList();
      expect(screen.getByTestId('cup-guest-group')).toHaveTextContent('Gruppe 1, 1 av 4 plasser tatt');
      await fill();
      await fireEvent.press(screen.getByTestId('cup-guest-tee-J'));
      await fireEvent.press(screen.getByTestId('cup-guest-submit'));

      expect(addCupGuest).toHaveBeenCalledWith('cup-1', { name: 'Even', hcp: '10,9', tee: 'J', teamNumber: 2, groupNumber: 1 });
      expect(screen.getByTestId('cup-players-notice')).toHaveTextContent('Even er lagt til på Team Sør, i gruppe 1.');
      // Skjemaet er foldet bort til neste gjest, som da er tomt.
      expect(screen.queryByTestId('cup-guest-form')).toBeNull();
      await fireEvent.press(screen.getByTestId('cup-guest-again'));
      expect(screen.getByTestId('cup-guest-name').props.value).toBe('');
    });

    it('et handicap som ikke er et tall, stoppes før serveren', async () => {
      answer({ ok: true, view: room() });
      await renderList();
      await fill('Even', 'ti');
      await fireEvent.press(screen.getByTestId('cup-guest-submit'));
      expect(screen.getByTestId('cup-guest-error')).toHaveTextContent(/Skriv handicapet som et tall/);
      expect(addCupGuest).not.toHaveBeenCalled();
    });

    it('et navn som alt står på lista: skjemaet ber om etternavn, og gjesten kan legges til', async () => {
      answer({ ok: true, view: room() });
      await renderList();
      await fill('ola  kompis');
      expect(screen.getByTestId('cup-guest-same-name')).toHaveTextContent(
        'Det er alt en ola kompis her. Skriv navnet litt annerledes, så ser dere forskjell.',
      );
      expect(screen.getByTestId('cup-guest-submit')).toBeEnabled();
      await fill('Even');
      expect(screen.queryByTestId('cup-guest-same-name')).toBeNull();
    });

    it('serverens nei står i skjemaet, det du skrev står, og lista leses på nytt', async () => {
      answer({ ok: true, view: room() });
      (addCupGuest as jest.Mock).mockResolvedValueOnce({ ok: false, reason: 'group_full' });
      await renderList();
      await fill();
      const reads = (fetchCupParticipants as jest.Mock).mock.calls.length;
      await fireEvent.press(screen.getByTestId('cup-guest-submit'));
      expect(screen.getByTestId('cup-guest-error')).toHaveTextContent('Laget har allerede to spillere i den gruppa. Velg en annen gruppe.');
      expect(screen.getByTestId('cup-guest-name').props.value).toBe('Even');
      expect((fetchCupParticipants as jest.Mock).mock.calls.length).toBe(reads + 1);
    });

    it('kom svaret aldri, ber skjemaet deg sjekke lista før du prøver igjen', async () => {
      answer({ ok: true, view: room() });
      (addCupGuest as jest.Mock).mockResolvedValueOnce({ ok: false, reason: 'network' });
      await renderList();
      await fill();
      await fireEvent.press(screen.getByTestId('cup-guest-submit'));
      expect(screen.getByTestId('cup-guest-error')).toHaveTextContent(
        'Fikk ikke svar på om gjesten ble lagt til. Sjekk lista før du prøver igjen.',
      );
    });

    it('kom svaret aldri, men gjesten står på lista: skjemaet ber ikke om etternavn før feltene endres', async () => {
      const even = { userId: 'g', name: 'Even', hcpIndex: 10.9, teamNumber: 2 as const, isCaptain: false, groupNumber: 1, isGuest: true };
      answer({ ok: true, view: room() }, { ok: true, view: room({ participants: [...room().participants, even] }) });
      (addCupGuest as jest.Mock).mockResolvedValueOnce({ ok: false, reason: 'network' });
      await renderList();
      await fill();
      await fireEvent.press(screen.getByTestId('cup-guest-submit'));
      expect(screen.getByTestId('cup-player-g')).toBeOnTheScreen();
      expect(screen.getByTestId('cup-guest-error')).toHaveTextContent(/Sjekk lista før du prøver igjen/);
      expect(screen.queryByTestId('cup-guest-same-name')).toBeNull();
      await fill('Even', '12');
      expect(screen.getByTestId('cup-guest-same-name')).toBeOnTheScreen();
    });

    it('gjesten er lagt inn, og den samme skrives en gang til: da er det en til med navnet', async () => {
      // Flere fra før å tilby: skjemaet blir stående.
      mockEarlier = [{ id: 'bo', name: 'Bo', hcpIndex: 18, tee: 'M' }];
      const even = { userId: 'g', name: 'Even', hcpIndex: 10.9, teamNumber: 2 as const, isCaptain: false, groupNumber: 1, isGuest: true };
      answer({ ok: true, view: room() }, { ok: true, view: room({ participants: [...room().participants, even] }) });
      await renderList();
      await fill();
      await fireEvent.press(screen.getByTestId('cup-guest-submit'));
      expect(screen.getByTestId('cup-player-g')).toBeOnTheScreen();
      expect(screen.getByTestId('cup-guest-name').props.value).toBe('');
      await fill();
      expect(screen.getByTestId('cup-guest-same-name')).toBeOnTheScreen();
    });

    it('uten nett: det du skrev, står med feilen, og «Legg til gjest» venter til lista er hentet', async () => {
      answer({ ok: true, view: room() }, { ok: false, reason: 'offline' }, { ok: true, view: room() });
      (addCupGuest as jest.Mock).mockResolvedValueOnce({ ok: false, reason: 'network' });
      await renderList();
      await fill();
      await fireEvent.press(screen.getByTestId('cup-guest-submit'));
      expect(screen.getByTestId('cup-guest-name').props.value).toBe('Even');
      expect(screen.getByTestId('cup-guest-hcp').props.value).toBe('10,9');
      expect(screen.getByTestId('cup-guest-error')).toHaveTextContent(/Sjekk lista før du prøver igjen/);
      expect(screen.getByTestId('cup-guest-submit')).toBeDisabled();
      const form = within(screen.getByTestId('cup-guest-form'));
      expect(form.getByTestId('cup-guest-locked')).toHaveTextContent(/^Hent lista på nytt først\./);
      await fireEvent.press(form.getByTestId('cup-guest-retry'));
      expect(screen.queryByTestId('cup-guest-locked')).toBeNull();
      expect(screen.getByTestId('cup-guest-name').props.value).toBe('Even');
      expect(screen.getByTestId('cup-guest-submit')).toBeEnabled();
    });

    describe('fra før (#3174)', () => {
      const anna = { id: 'anna', name: 'Anna', hcpIndex: 24.6, tee: 'D' as const };
      const bo = { id: 'bo', name: 'Bo', hcpIndex: -2, tee: 'M' as const };
      const open = async () => {
        answer({ ok: true, view: room() });
        await renderList();
      };

      it('uendret: id-en følger med, og skjemaet står tomt til neste gjest', async () => {
        mockEarlier = [anna, bo];
        await open();
        await fireEvent.press(screen.getByTestId('cup-guest-earlier-bo'));
        expect(screen.getByTestId('cup-guest-hcp').props.value).toBe('+2,0');
        await fireEvent.press(screen.getByTestId('cup-guest-submit'));
        expect(addCupGuest).toHaveBeenCalledWith('cup-1', expect.objectContaining({ name: 'Bo', hcp: '+2,0', tee: 'M', guestId: 'bo' }));
        expect(screen.getByTestId('cup-guest-name').props.value).toBe('');
      });

      it('uten nett først: «Prøv igjen» henter gjestene også', async () => {
        mockEarlier = [];
        answer({ ok: false, reason: 'offline' }, { ok: true, view: room() });
        await renderList();
        mockEarlier = [anna];
        await fireEvent.press(screen.getByText('Prøv igjen'));
        expect(screen.getByTestId('cup-guest-earlier-anna')).toBeOnTheScreen();
      });

      it('sto gjesten på lista alt, sier kvitteringen laget og gruppa der', async () => {
        mockEarlier = [bo];
        (addCupGuest as jest.Mock).mockResolvedValueOnce({ ok: true, seat: { teamNumber: 1, groupNumber: 2 } });
        await open();
        await fireEvent.press(screen.getByTestId('cup-guest-earlier-bo'));
        await fireEvent.press(screen.getByTestId('cup-guest-team-2'));
        await fireEvent.press(screen.getByTestId('cup-guest-submit'));
        expect(screen.getByTestId('cup-players-notice')).toHaveTextContent('Bo er lagt til på Team Nord, i gruppe 2.');
      });

      it('endret handicap: uten id', async () => {
        mockEarlier = [anna];
        await open();
        await fireEvent.press(screen.getByTestId('cup-guest-earlier-anna'));
        await fireEvent.changeText(screen.getByTestId('cup-guest-hcp'), '23');
        await fireEvent.press(screen.getByTestId('cup-guest-submit'));
        expect((addCupGuest as jest.Mock).mock.calls[0][1]).not.toHaveProperty('guestId');
        // Den siste er lagt til, og skjemaet foldes bort som før.
        expect(screen.queryByTestId('cup-guest-form')).toBeNull();
      });

      it('en som alt er i cupen, tilbys ikke', async () => {
        mockEarlier = [{ ...anna, id: 'ola', name: 'Ola Kompis' }, bo];
        await open();
        expect(screen.queryByTestId('cup-guest-earlier-ola')).toBeNull();
        expect(screen.getByTestId('cup-guest-earlier-bo')).toBeOnTheScreen();
      });
    });

    it('en cup uten grupper: gjesten får lag, uten gruppe', async () => {
      answer({ ok: true, view: room({ usesGroups: false }) });
      await renderList();
      expect(screen.queryByTestId('cup-guest-group')).toBeNull();
      await fill();
      await fireEvent.press(screen.getByTestId('cup-guest-submit'));
      expect(addCupGuest).toHaveBeenCalledWith('cup-1', expect.objectContaining({ teamNumber: 2, groupNumber: null }));
      expect(screen.getByTestId('cup-players-notice')).toHaveTextContent('Even er lagt til på Team Sør.');
    });
  });

  it('den som ikke styrer cupen: en setning, uten «Prøv igjen»', async () => {
    answer({ ok: false, reason: 'not_manager' });
    await renderList();
    expect(screen.getByTestId('cup-players-failed')).toHaveTextContent('Det er arrangøren som setter opp cupen.');
    expect(screen.queryByTestId('cup-players-retry')).toBeNull();
  });

  it('et eldre svar som kommer etter et nyere, overskriver ikke lista', async () => {
    let releaseOld: (load: Load) => void = () => {};
    const old = new Promise<Load>((resolve) => {
      releaseOld = resolve;
    });
    (fetchCupParticipants as jest.Mock).mockImplementationOnce(() => old);
    mockResults = [];
    mockLast = { ok: true, view: room({ participants: [] }) };
    await renderList();
    // Et nytt fokus starter et nyere kall som svarer først.
    await act(async () => {
      mockFocus();
    });
    expect(screen.getByTestId('cup-players-empty')).toBeTruthy();
    expect(screen.queryByTestId('cup-players-count')).toBeNull();
    await act(async () => {
      releaseOld({ ok: true, view: room() });
    });
    expect(screen.getByTestId('cup-players-empty')).toBeTruthy();
    expect(screen.queryByTestId('cup-players-count')).toBeNull();
  });
});

it('en spiller en annen har flyttet, står på det nye laget når telefonen våkner, og lagres der', async () => {
  const [ola] = room().participants;
  answer({ ok: true, view: room() }, { ok: true, view: room({ participants: [{ ...ola!, teamNumber: 2, isCaptain: false }] }) });
  await renderList();
  await act(async () => fireForeground());
  expect(screen.getByTestId('cup-player-ola')).toHaveTextContent(/Team Sør/);
  await openPlayer();
  await fireEvent.press(screen.getByTestId('cup-player-captain'));
  await fireEvent.press(screen.getByTestId('cup-player-save'));
  expect(setCupParticipantRole).toHaveBeenCalledWith('cup-1', 'ola', expect.objectContaining({ teamNumber: 2 }));
});

it('våkner telefonen uten nett, står det arrangøren har skrevet om en gjest', async () => {
  answer({ ok: true, view: room() });
  await renderList();
  await fireEvent.changeText(screen.getByTestId('cup-guest-name'), 'Gjest Hansen');
  answer({ ok: false, reason: 'offline' });
  await act(async () => fireForeground());
  expect(screen.getByTestId('cup-guest-name').props.value).toBe('Gjest Hansen');
  // Skjermen står som før: ingen linje om nettet, og knappene virker.
  expect(screen.queryByTestId('cup-players-stale')).toBeNull();
  expect(screen.getByTestId('cup-candidate-add-per')).toBeTruthy();
});

it('våkner telefonen mens en spiller legges til, hentes lista bare etterpå', async () => {
  answer({ ok: true, view: room() });
  await renderList();
  let added: (result: { ok: true }) => void = () => {};
  (addCupParticipant as jest.Mock).mockImplementationOnce(() => new Promise((resolve) => (added = resolve)));
  await fireEvent.press(screen.getByTestId('cup-candidate-add-per'));
  (fetchCupParticipants as jest.Mock).mockClear();
  await act(async () => fireForeground());
  expect(fetchCupParticipants).not.toHaveBeenCalled();
  await act(async () => added({ ok: true }));
  expect(fetchCupParticipants).toHaveBeenCalledTimes(1);
});

// Et ark som åpnes mens tastaturet er oppe, løftes ikke over det.
it('et trykk på en påmeldt spiller lukker tastaturet før arket åpnes', async () => {
  answer({ ok: true, view: room() });
  const dismiss = jest.spyOn(Keyboard, 'dismiss').mockImplementation(() => undefined);
  try {
    await renderList();
    await openPlayer();
    expect(dismiss).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId('cup-player-remove')).toBeTruthy();
  } finally {
    dismiss.mockRestore();
  }
});

it('to raske trykk på «Legg til» sender spilleren én gang, og et nytt trykk etterpå virker', async () => {
  answer({ ok: true, view: room() });
  await renderList();
  const button = screen.getByTestId('cup-candidate-add-per');
  await act(async () => {
    fireEvent.press(button);
    fireEvent.press(button);
  });
  expect(addCupParticipant).toHaveBeenCalledTimes(1);
  await fireEvent.press(screen.getByTestId('cup-candidate-add-per'));
  expect(addCupParticipant).toHaveBeenCalledTimes(2);
});

it('to spillere trykket raskt etter hverandre blir lagt til begge to', async () => {
  const [per] = room().candidates;
  answer({ ok: true, view: room({ candidates: [per, { ...per, userId: 'kari', name: 'Kari Kølle' }] }) });
  await renderList();
  const adds = ['per', 'kari'].map((id) => screen.getByTestId(`cup-candidate-add-${id}`));
  await act(async () => {
    for (const add of adds) fireEvent.press(add);
  });
  expect(addCupParticipant).toHaveBeenCalledTimes(2);
});
