// #2752: registreringen av sidepoeng som skjerm (Type C). Reglene er på serveren; her
// låses valgene og hva som sendes, at 0 er et svar, og at en ferdig cup kan rettes.
// #2283 (V3): og at «Meldt inn fra matchene» bare er tekst under kåringene. Ordlyden og
// reglene i boksene er låst i `lib/cupSideReportsCopy.parity.test.ts`; her står at
// skjermen tegner dem på rett sted og lar valgene og tellerne stå tomme.
/* eslint-disable @typescript-eslint/no-require-imports -- jest.mock-factories heises over importene og må bruke require */
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { AccessibilityInfo, Keyboard } from 'react-native';
import type { AppCupManageView, AppCupSideAward } from '../../../../lib/cup/appCupManageView';
import { girReportsFor, slotReportsFor, type CupSideReportsResult } from '../../../../lib/cup/cupSideReports';
import { registerGirCounts, registerSideAwardWinner } from '../data/cupManage';
import type { ScreenProps } from '../navigation';
import { fireForeground } from '../test/syncTriggersMock';
import { CupSideAwards } from './CupSideAwards';

jest.mock('../supabase', () => require('../test/supabaseMock'));
jest.mock('../data/syncTriggers', () => require('../test/syncTriggersMock'));
jest.mock('../data/cupManage', () => ({
  fetchCupManage: jest.fn(async () => mockResults.shift() ?? mockLast),
  registerGirCounts: jest.fn(async () => ({ ok: true })),
  registerSideAwardWinner: jest.fn(async () => ({ ok: true })),
}));
// De ekte oppslagene, pakket inn så testen kan se at skjermen kaller dem (som `endGamePlan.test.ts`).
jest.mock('../../../../lib/cup/cupSideReports', () => {
  const actual = jest.requireActual('../../../../lib/cup/cupSideReports');
  return { ...actual, slotReportsFor: jest.fn(actual.slotReportsFor), girReportsFor: jest.fn(actual.girReportsFor) };
});
jest.mock('react-native-safe-area-context', () => require('react-native-safe-area-context/jest/mock').default);
let mockScheme: 'light' | 'dark' = 'light';
jest.mock('react-native/Libraries/Utilities/useColorScheme', () => ({
  __esModule: true,
  default: () => mockScheme,
}));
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

const ctp = (over: Partial<Extract<AppCupSideAward, { kind: 'ctp' | 'ld' }>> = {}): AppCupSideAward => ({
  id: 'ctp',
  kind: 'ctp',
  holeNumber: 7,
  points: 1,
  slot: 1,
  slotCount: 1,
  winnerUserId: null,
  noWinner: false,
  ...over,
});
const gir = (over: Partial<Extract<AppCupSideAward, { kind: 'gir' }>> = {}): AppCupSideAward => ({
  id: 'gir',
  kind: 'gir',
  holeNumber: 12,
  points: 1,
  maxPerTeam: 4,
  team1Count: null,
  team2Count: null,
  ...over,
});

const room = (
  sideAwards: AppCupSideAward[],
  status: AppCupManageView['status'] = 'active',
  sideReports?: CupSideReportsResult,
): AppCupManageView => ({
  id: 'cup-1',
  name: 'Klubbmesterskapet',
  status,
  team1Name: 'Team Nord',
  team2Name: 'Team Sør',
  players: [
    { userId: 'ola', name: 'Ola Kompis', team: 1, withdrawn: false, canAct: true },
    { userId: 'kari', name: 'Kari Arrangør', team: 2, withdrawn: false, canAct: true },
  ],
  matches: [],
  sideAwards,
  ...(sideReports === undefined ? {} : { sideReports }),
  finish: { progress: { played: 0, total: 1 }, missingAwards: [], activeMatches: [] },
});

async function renderAwards() {
  await render(
    <CupSideAwards
      {...({
        navigation: {},
        route: { key: 's', name: 'CupSideAwards', params: { cupId: 'cup-1' } },
      } as unknown as ScreenProps<'CupSideAwards'>)}
    />,
  );
}

const refocus = async () => {
  await act(async () => {
    mockFocus();
  });
};

beforeEach(() => {
  jest.clearAllMocks();
  mockScheme = 'light';
});

describe('nærmest pinnen og lengste drive', () => {
  it('velg en spiller og registrer: serveren får vinneren, og det står at den er registrert', async () => {
    const open = { ok: true as const, view: room([ctp()]) };
    answer(open, open, { ok: true, view: room([ctp({ winnerUserId: 'ola' })]) });
    await renderAwards();

    expect(screen.getByText('Nærmest pinnen · hull 7')).toBeTruthy();
    expect(screen.getByText('Team Nord')).toBeTruthy();

    await fireEvent.press(screen.getByTestId('side-award-register-ctp'));
    expect(registerSideAwardWinner).not.toHaveBeenCalled();

    await fireEvent.press(screen.getByTestId('side-award-option-ctp-ola'));
    await fireEvent.press(screen.getByTestId('side-award-register-ctp'));

    expect(registerSideAwardWinner).toHaveBeenCalledWith('cup-1', 'ctp', 'ola');
    expect(screen.getByTestId('side-award-saved-ctp')).toHaveTextContent('Vinneren er registrert.');
  });

  it('«Ingen kvalifiserte» sendes som null', async () => {
    // Ved åpning, rett før lagringen og etter den.
    answer({ ok: true, view: room([ctp()]) }, { ok: true, view: room([ctp()]) }, { ok: true, view: room([ctp({ noWinner: true })]) });
    await renderAwards();

    await fireEvent.press(screen.getByTestId('side-award-option-ctp-none'));
    await fireEvent.press(screen.getByTestId('side-award-register-ctp'));

    expect(registerSideAwardWinner).toHaveBeenCalledWith('cup-1', 'ctp', null);
    expect(screen.getByTestId('side-award-saved-ctp')).toHaveTextContent('Registrert: ingen vant her.');
  });

  it('det som er registrert, står valgt', async () => {
    answer({ ok: true, view: room([ctp({ winnerUserId: 'kari' }), ctp({ id: 'ingen', noWinner: true })]) });
    await renderAwards();

    expect(screen.getByTestId('side-award-option-ctp-kari').props.accessibilityState.selected).toBe(true);
    expect(screen.getByTestId('side-award-option-ingen-none').props.accessibilityState.selected).toBe(true);
  });

  it('flere plasser på ett hull står med «(2 av 3)»', async () => {
    answer({ ok: true, view: room([ctp({ slot: 2, slotCount: 3 })]) });
    await renderAwards();
    expect(screen.getByText('Nærmest pinnen · hull 7 (2 av 3)')).toBeTruthy();
  });

  it('en spiller utenfor cupen: serverens ord', async () => {
    answer({ ok: true, view: room([ctp()]) });
    (registerSideAwardWinner as jest.Mock).mockResolvedValueOnce({ ok: false, reason: 'not_a_participant' });
    await renderAwards();

    await fireEvent.press(screen.getByTestId('side-award-option-ctp-ola'));
    await fireEvent.press(screen.getByTestId('side-award-register-ctp'));

    expect(screen.getByTestId('side-award-error-ctp')).toHaveTextContent('Spilleren er ikke med i cupens spillerliste.');
  });

  it('mange spillere: søket finner dem', async () => {
    const many = Array.from({ length: 30 }, (_, i) => ({
      userId: `p${i}`,
      name: `Spiller ${i}`,
      team: 1 as const,
      withdrawn: false,
      canAct: true,
    }));
    answer({ ok: true, view: { ...room([ctp()]), players: many } });
    await renderAwards();

    expect(screen.queryByTestId('side-award-option-ctp-p29')).toBeNull();
    await fireEvent.changeText(screen.getByTestId('side-award-search-ctp'), 'Spiller 29');
    expect(screen.getByTestId('side-award-option-ctp-p29')).toBeTruthy();
    expect(screen.getByTestId('side-award-option-ctp-none')).toBeTruthy();
  });
});

describe('GIR', () => {
  it('begge lag må fylles, og 0 er et svar', async () => {
    const open = { ok: true as const, view: room([gir()]) };
    answer(open, open, { ok: true, view: room([gir({ team1Count: 2, team2Count: 0 })]) });
    await renderAwards();

    expect(screen.getByText('Hvor mange GIR klarte Team Nord?')).toBeTruthy();
    expect(screen.getAllByText('av 4')).toHaveLength(2);

    await fireEvent.changeText(screen.getByTestId('gir-count-1-gir'), '2');
    await fireEvent.press(screen.getByTestId('side-award-register-gir'));
    expect(registerGirCounts).not.toHaveBeenCalled();

    await fireEvent.changeText(screen.getByTestId('gir-count-2-gir'), '0');
    await fireEvent.press(screen.getByTestId('side-award-register-gir'));

    expect(registerGirCounts).toHaveBeenCalledWith('cup-1', 'gir', 2, 0);
    expect(screen.getByTestId('side-award-saved-gir')).toHaveTextContent('GIR-tellingen er registrert.');
  });

  it('tegn som ikke er sifre, tas bort', async () => {
    answer({ ok: true, view: room([gir()]) });
    await renderAwards();
    await fireEvent.changeText(screen.getByTestId('gir-count-1-gir'), '2,5');
    expect(screen.getByTestId('gir-count-1-gir').props.value).toBe('25');
  });

  it('et tall utenfor grensen: serverens nei, med taket', async () => {
    answer({ ok: true, view: room([gir({ team1Count: 1, team2Count: 1 })]) });
    (registerGirCounts as jest.Mock).mockResolvedValueOnce({ ok: false, reason: 'invalid_counts' });
    await renderAwards();

    await fireEvent.press(screen.getByTestId('side-award-register-gir'));

    expect(screen.getByTestId('side-award-error-gir')).toHaveTextContent('Tallet må være mellom 0 og 4.');
  });
});

const spoken = jest.spyOn(AccessibilityInfo, 'announceForAccessibility').mockImplementation(() => {});

// Siden ligger levende i lomma mens en annen arrangør registrerer. Serveren skriver
// begge lagene, så et tall som ikke er rørt her, skal være det som står der nå.
describe('en annen arrangør har registrert imens', () => {
  const CHANGED =
    'En annen har endret sidepoenget, og valget ditt er ikke lagret. Gjør det på nytt hvis du vil bruke det.';
  const GIR_CHANGED =
    'En annen har endret GIR-tallene. Tallet ditt kan være byttet ut, og ingenting er lagret ennå. Se over tallene, og trykk «Registrer» igjen.';
  const wake = () => act(async () => fireForeground());
  const count = (team: 1 | 2) => screen.getByTestId(`gir-count-${team}-gir`).props.value as string;
  const selected = (id: string) => screen.getByTestId(`side-award-option-ctp-${id}`).props.accessibilityState.selected as boolean;
  const views = (...awards: AppCupSideAward[]) => answer(...awards.map((award) => ({ ok: true as const, view: room([award]) })));

  it('GIR: et urørt lag følger serveren når appen våkner, og det nye tallet sendes', async () => {
    views(gir({ team1Count: 4, team2Count: 5 }), gir({ team1Count: 4, team2Count: 7 }));
    await renderAwards();
    await wake();
    await fireEvent.changeText(screen.getByTestId('gir-count-1-gir'), '5');
    await fireEvent.press(screen.getByTestId('side-award-register-gir'));
    expect(registerGirCounts).toHaveBeenCalledWith('cup-1', 'gir', 5, 7);
  });

  it('GIR: endret i det «Registrer» trykkes: det nye tallet vises, og ingenting lagres før neste trykk', async () => {
    views(gir({ team1Count: 4, team2Count: 5 }), gir({ team1Count: 4, team2Count: 7 }));
    await renderAwards();
    await fireEvent.changeText(screen.getByTestId('gir-count-1-gir'), '5');
    await fireEvent.press(screen.getByTestId('side-award-register-gir'));
    expect(registerGirCounts).not.toHaveBeenCalled();
    expect([count(1), count(2)]).toEqual(['5', '7']);
    expect(screen.getByTestId('side-award-error-gir')).toHaveTextContent(GIR_CHANGED);
    expect(spoken.mock.calls).toEqual([[GIR_CHANGED]]);
    await fireEvent.press(screen.getByTestId('side-award-register-gir'));
    expect(screen.queryByTestId('side-award-error-gir')).toBeNull();
    expect(registerGirCounts).toHaveBeenCalledWith('cup-1', 'gir', 5, 7);
  });

  it('GIR: et stoppet trykk har ingen kvittering, heller ikke fra forrige gang', async () => {
    const first = gir({ team1Count: 4, team2Count: 5 });
    views(first, first, first, gir({ team1Count: 4, team2Count: 7 }));
    await renderAwards();
    await fireEvent.press(screen.getByTestId('side-award-register-gir'));
    expect(screen.getByTestId('side-award-saved-gir')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('side-award-register-gir'));
    expect(count(2)).toBe('7');
    expect(screen.queryByTestId('side-award-saved-gir')).toBeNull();
  });

  it('GIR: tallet du har skrevet, står når appen våkner', async () => {
    views(gir({ team1Count: 4, team2Count: 5 }), gir({ team1Count: 6, team2Count: 7 }));
    await renderAwards();
    await fireEvent.changeText(screen.getByTestId('gir-count-1-gir'), '3');
    await wake();
    expect([count(1), count(2)]).toEqual(['3', '7']);
  });

  it('GIR: kvitteringen står etter lagring, og feltet følger serveren igjen', async () => {
    views(gir({ team1Count: 4, team2Count: 5 }), gir({ team1Count: 4, team2Count: 5 }), gir({ team1Count: 6, team2Count: 5 }), gir({ team1Count: 8, team2Count: 5 }));
    await renderAwards();
    await fireEvent.changeText(screen.getByTestId('gir-count-1-gir'), '6');
    await fireEvent.press(screen.getByTestId('side-award-register-gir'));
    expect(screen.getByTestId('side-award-saved-gir')).toBeTruthy();
    await wake();
    expect(count(1)).toBe('8');
  });

  it('lagret, men hentingen etterpå feilet: det du valgte, står, ikke det gamle', async () => {
    const before = { ok: true as const, view: room([ctp({ winnerUserId: 'ola' })]) };
    answer(before, before, { ok: false, reason: 'offline' });
    await renderAwards();
    await fireEvent.press(screen.getByTestId('side-award-option-ctp-kari'));
    await fireEvent.press(screen.getByTestId('side-award-register-ctp'));
    expect(registerSideAwardWinner).toHaveBeenCalledWith('cup-1', 'ctp', 'kari');
    expect([selected('ola'), selected('kari')]).toEqual([false, true]);
  });

  it('GIR: lagret, men hentingen etterpå feilet: neste gang følger feltet serveren, og det du ikke har rørt, sendes ikke tilbake', async () => {
    const now = (one: number, two: number) => ({ ok: true as const, view: room([gir({ team1Count: one, team2Count: two })]) });
    answer(now(4, 5), now(4, 5), { ok: false, reason: 'network' }, now(6, 5));
    await renderAwards();
    await fireEvent.changeText(screen.getByTestId('gir-count-1-gir'), '5');
    await fireEvent.press(screen.getByTestId('side-award-register-gir'));
    expect([count(1), count(2)]).toEqual(['5', '5']);
    await wake();
    expect([count(1), count(2)]).toEqual(['6', '5']);
    await fireEvent.changeText(screen.getByTestId('gir-count-2-gir'), '7');
    await fireEvent.press(screen.getByTestId('side-award-register-gir'));
    expect(registerGirCounts).toHaveBeenLastCalledWith('cup-1', 'gir', 6, 7);
  });

  it('vinneren: lagret, men hentingen etterpå feilet: neste gang står den som er registrert nå', async () => {
    const now = (winnerUserId: string) => ({ ok: true as const, view: room([ctp({ winnerUserId })]) });
    answer(now('ola'), now('ola'), { ok: false, reason: 'network' }, now('ola'));
    await renderAwards();
    await fireEvent.press(screen.getByTestId('side-award-option-ctp-kari'));
    await fireEvent.press(screen.getByTestId('side-award-register-ctp'));
    expect(selected('kari')).toBe(true);
    await wake();
    expect(selected('ola')).toBe(true);
  });

  it('en henting som henger etter lagringen: det lagrede står, også når et annet kort leses imens', async () => {
    const before = { ok: true as const, view: room([ctp({ winnerUserId: 'ola' }), gir({ team1Count: 1, team2Count: 1 })]) };
    const after = { ok: true as const, view: room([ctp({ winnerUserId: 'kari' }), gir({ team1Count: 1, team2Count: 1 })]) };
    answer(before);
    await renderAwards();
    await fireEvent.press(screen.getByTestId('side-award-option-ctp-kari'));
    let arrive = (_: Load) => {};
    const fetchCupManage = (jest.requireMock('../data/cupManage') as { fetchCupManage: jest.Mock }).fetchCupManage;
    fetchCupManage.mockResolvedValueOnce(before).mockReturnValueOnce(new Promise((resolve) => (arrive = resolve)));
    await fireEvent.press(screen.getByTestId('side-award-register-ctp'));
    fetchCupManage.mockReturnValueOnce(new Promise(() => {}));
    await fireEvent.press(screen.getByTestId('side-award-register-gir'));
    await act(async () => arrive(after));
    expect(selected('kari')).toBe(true);
    expect(screen.getByTestId('side-award-saved-ctp')).toBeTruthy();
  });

  it('kvitteringen gjelder det du lagret, ikke det en annen har satt etterpå', async () => {
    views(ctp(), ctp(), ctp({ winnerUserId: 'kari' }), ctp({ winnerUserId: 'ola' }));
    await renderAwards();
    await fireEvent.press(screen.getByTestId('side-award-option-ctp-kari'));
    await fireEvent.press(screen.getByTestId('side-award-register-ctp'));
    expect(screen.getByTestId('side-award-saved-ctp')).toBeTruthy();
    await wake();
    expect(selected('ola')).toBe(true);
    expect(screen.queryByTestId('side-award-saved-ctp')).toBeNull();
  });

  it('en henting som feilet da appen våknet, stopper ikke neste trykk', async () => {
    const now = { ok: true as const, view: room([gir()]) };
    answer(now, { ok: false, reason: 'network' }, now);
    await renderAwards();
    await fireEvent.changeText(screen.getByTestId('gir-count-1-gir'), '6');
    await fireEvent.changeText(screen.getByTestId('gir-count-2-gir'), '5');
    await wake();
    expect(screen.getByTestId('cup-side-awards-stale')).toBeTruthy();
    (registerGirCounts as jest.Mock).mockReturnValueOnce(new Promise(() => {}));
    await fireEvent.press(screen.getByTestId('side-award-register-gir'));
    expect(registerGirCounts).toHaveBeenCalledWith('cup-1', 'gir', 6, 5);
    expect(screen.queryByTestId('cup-side-awards-stale')).toBeNull();
  });

  it('vinneren: den som er registrert nå, står valgt når appen våkner', async () => {
    views(ctp({ winnerUserId: 'ola' }), ctp({ winnerUserId: 'kari' }));
    await renderAwards();
    await wake();
    expect([selected('ola'), selected('kari')]).toEqual([false, true]);
  });

  it('vinneren: et urørt valg som er rettet av en annen, lagres ikke tilbake', async () => {
    views(ctp({ winnerUserId: 'ola' }), ctp({ winnerUserId: 'kari' }));
    await renderAwards();
    await fireEvent.press(screen.getByTestId('side-award-register-ctp'));
    expect(registerSideAwardWinner).not.toHaveBeenCalled();
    expect(selected('kari')).toBe(true);
    expect(screen.getByTestId('side-award-error-ctp')).toHaveTextContent(CHANGED);
    expect(spoken.mock.calls).toEqual([[CHANGED]]);
  });

  // Du valgte Kari, men trykket ikke «Registrer». Imens registrerte en annen Ola.
  describe('et valg som ikke er lagret', () => {
    const none = ctp();
    const ola = ctp({ winnerUserId: 'ola' });
    const register = (id: 'ctp' | 'gir') => fireEvent.press(screen.getByTestId(`side-award-register-${id}`));
    const pick = (id: string) => fireEvent.press(screen.getByTestId(`side-award-option-ctp-${id}`));

    it.each([false, true])('vinneren: stopper en gang og viser den andres (appen våknet først: %s)', async (woke) => {
      views(none, ola);
      await renderAwards();
      await pick('kari');
      if (woke) {
        await wake();
        expect(selected('kari')).toBe(true);
        await pick('kari');
      }
      await register('ctp');
      expect(registerSideAwardWinner).not.toHaveBeenCalled();
      expect(selected('ola')).toBe(true);
      expect(screen.getByTestId('side-award-error-ctp')).toHaveTextContent(CHANGED);
      await pick('kari');
      await register('ctp');
      expect(registerSideAwardWinner).toHaveBeenCalledWith('cup-1', 'ctp', 'kari');
    });

    it('vinneren: står det tekst i søket, vises den andres vinner likevel', async () => {
      const players = Array.from({ length: 30 }, (_, i) => ({
        userId: `p${i}`, name: `Spiller ${i}`, team: 1 as const, withdrawn: false, canAct: true,
      }));
      const now = (award: AppCupSideAward) => ({ ok: true as const, view: { ...room([award]), players } });
      answer(now(none), now(ctp({ winnerUserId: 'p20' })));
      await renderAwards();
      await fireEvent.changeText(screen.getByTestId('side-award-search-ctp'), 'Spiller 29');
      await pick('p29');
      await register('ctp');
      expect(registerSideAwardWinner).not.toHaveBeenCalled();
      expect(selected('p20')).toBe(true);
      expect(screen.getByTestId('side-award-search-ctp').props.value).toBe('');
    });

    it('vinneren: den andre valgte det samme, så det lagres', async () => {
      views(none, ola);
      await renderAwards();
      await pick('ola');
      await register('ctp');
      expect(registerSideAwardWinner).toHaveBeenCalledWith('cup-1', 'ctp', 'ola');
    });

    it('GIR: tallet en annen har rettet, vises, og tallet du skrev for det andre laget, står', async () => {
      views(gir({ team1Count: 4, team2Count: 5 }), gir({ team1Count: 6, team2Count: 5 }));
      await renderAwards();
      await fireEvent.changeText(screen.getByTestId('gir-count-1-gir'), '3');
      await fireEvent.changeText(screen.getByTestId('gir-count-2-gir'), '8');
      await register('gir');
      expect(registerGirCounts).not.toHaveBeenCalled();
      expect([count(1), count(2)]).toEqual(['6', '8']);
      expect(screen.getByTestId('side-award-error-gir')).toHaveTextContent(GIR_CHANGED);
      await register('gir');
      expect(registerGirCounts).toHaveBeenCalledWith('cup-1', 'gir', 6, 8);
    });

    it('din egen lagring uten svar er ikke en annens endring', async () => {
      const kari = ctp({ winnerUserId: 'kari' });
      views(none, none, kari);
      (registerSideAwardWinner as jest.Mock).mockResolvedValueOnce({ ok: false, reason: 'network' });
      await renderAwards();
      await pick('kari');
      await register('ctp');
      await pick('ola');
      await register('ctp');
      expect(registerSideAwardWinner).toHaveBeenLastCalledWith('cup-1', 'ctp', 'ola');
    });

    it('GIR: din egen lagring uten svar er ikke en annens endring', async () => {
      const before = gir({ team1Count: 4, team2Count: 5 });
      views(before, before, gir({ team1Count: 6, team2Count: 5 }));
      (registerGirCounts as jest.Mock).mockResolvedValueOnce({ ok: false, reason: 'network' });
      await renderAwards();
      await fireEvent.changeText(screen.getByTestId('gir-count-1-gir'), '06');
      await register('gir');
      await fireEvent.changeText(screen.getByTestId('gir-count-1-gir'), '7');
      await register('gir');
      expect(registerGirCounts).toHaveBeenLastCalledWith('cup-1', 'gir', 7, 5);
    });
  });

  it('uten nett til å lese: feilen står, og ingenting lagres', async () => {
    answer({ ok: true, view: room([ctp()]) }, { ok: false, reason: 'offline' });
    await renderAwards();
    await fireEvent.press(screen.getByTestId('side-award-option-ctp-ola'));
    await fireEvent.press(screen.getByTestId('side-award-register-ctp'));
    expect(registerSideAwardWinner).not.toHaveBeenCalled();
    expect(screen.getByTestId('side-award-error-ctp')).toBeTruthy();
  });
});

describe('rommet', () => {
  it('en ferdig cup sier at vinneren regnes på nytt, og kan rettes', async () => {
    answer({ ok: true, view: room([ctp({ winnerUserId: 'ola' })], 'finished') });
    await renderAwards();

    expect(screen.getByTestId('cup-side-awards-finished')).toHaveTextContent(
      'Cupen er avsluttet. Retter du et sidepoeng, regnes vinneren på nytt.',
    );
    await fireEvent.press(screen.getByTestId('side-award-register-ctp'));
    expect(registerSideAwardWinner).toHaveBeenCalledWith('cup-1', 'ctp', 'ola');
  });

  it('uten sidepoeng: det står', async () => {
    answer({ ok: true, view: room([]) });
    await renderAwards();
    expect(screen.getByTestId('cup-side-awards-empty')).toBeTruthy();
  });

  it('uten nett: registreringen står, men sender ingenting', async () => {
    answer({ ok: true, view: room([ctp({ winnerUserId: 'ola' })]) }, { ok: false, reason: 'offline' });
    await renderAwards();
    await refocus();

    expect(screen.getByTestId('cup-side-awards-stale')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('side-award-register-ctp'));
    expect(registerSideAwardWinner).not.toHaveBeenCalled();
  });

  it('uten noe hentet: feilen og «Prøv igjen»', async () => {
    answer({ ok: false, reason: 'offline' });
    await renderAwards();
    expect(screen.getByTestId('cup-side-awards-retry')).toBeTruthy();
  });
});

describe('det kampene har meldt inn (#2283, V3)', () => {
  const reports: CupSideReportsResult = {
    slots: [
      {
        kind: 'ctp',
        holeNumber: 7,
        lines: [
          { gameId: 'g2', matchLabel: 'Four-ball 2', name: 'Kristian', distanceM: 1.8 },
          { gameId: 'g1', matchLabel: 'Four-ball 1', name: 'Marte', distanceM: 2.4 },
        ],
        missing: [{ gameId: 'g3', matchLabel: 'Four-ball 3' }],
      },
      {
        kind: 'ld',
        holeNumber: 9,
        lines: [
          { gameId: 'g1', matchLabel: 'Four-ball 1', name: 'Jonas', distanceM: null },
          { gameId: 'g2', matchLabel: 'Four-ball 2', name: null, distanceM: null },
        ],
        missing: [],
      },
    ],
    gir: [
      {
        holeNumber: 12,
        maxPerTeam: 2,
        team1: { count: 3, names: ['Jonas', 'Marte', 'Sigrid'], overMax: true },
        team2: { count: 1, names: ['Tore'], overMax: false },
        reportedMatches: 2,
        missing: [],
      },
    ],
  };
  const awards = [ctp(), ctp({ id: 'ld', kind: 'ld', holeNumber: 9 }), gir()];

  it('en boks per kåring: kampen som avsender, vinneren, avstanden, «Ingen på fairway» og kampen som mangler', async () => {
    answer({ ok: true, view: room(awards, 'active', reports) });
    await renderAwards();

    const ctpBox = screen.getByTestId('side-reports-ctp');
    expect(screen.getAllByText('Meldt inn fra matchene')).toHaveLength(3);
    expect(screen.getByTestId('side-reports-line-ctp-g2')).toHaveTextContent('Four-ball 2Kristian1,8 m');
    expect(screen.getByTestId('side-reports-line-ctp-g1')).toHaveTextContent('Four-ball 1Marte2,4 m');
    expect(screen.getByTestId('side-reports-missing-ctp-g3')).toHaveTextContent('Four-ball 3 har ikke meldt inn');
    // Boksen står inne i kåringens kort, over «Registrer».
    expect(screen.getByTestId('side-award-ctp')).toContainElement(ctpBox);

    expect(screen.getByTestId('side-reports-line-ld-g1')).toHaveTextContent('Four-ball 1Jonas');
    expect(screen.getByTestId('side-reports-line-ld-g2')).toHaveTextContent('Four-ball 2Ingen på fairway');
  });

  it('GIR: én boks under begge tellerne, ett lag per linje, og over maks i advarselsfargen', async () => {
    answer({ ok: true, view: room(awards, 'active', reports) });
    await renderAwards();

    expect(screen.getAllByTestId('side-reports-gir')).toHaveLength(1);
    const red = screen.getByTestId('side-reports-team1-gir');
    expect(red).toHaveTextContent('Team Nord: 3 (Jonas, Marte, Sigrid) · maks 2 GIR');
    expect(red).toHaveStyle({ color: '#7A5410' });
    const blue = screen.getByTestId('side-reports-team2-gir');
    expect(blue).toHaveTextContent('Team Sør: 1 (Tore)');
    expect(blue).not.toHaveTextContent('maks');
    expect(blue).toHaveStyle({ color: '#4A3F30' });
  });

  it('natt: boksen står på nattens bakgrunn og advarselen i nattens farge', async () => {
    mockScheme = 'dark';
    answer({ ok: true, view: room(awards, 'active', reports) });
    await renderAwards();

    expect(screen.getByTestId('side-reports-ctp')).toHaveStyle({ backgroundColor: '#14201A' });
    expect(screen.getByTestId('side-reports-team1-gir')).toHaveStyle({ color: '#E5B26F' });
  });

  it('valgene og tellerne står tomme, og registreringen virker som før', async () => {
    answer({ ok: true, view: room(awards, 'active', reports) });
    await renderAwards();

    expect(screen.getByTestId('side-award-option-ctp-ola').props.accessibilityState.selected).toBe(false);
    expect(screen.getByTestId('side-award-option-ctp-none').props.accessibilityState.selected).toBe(false);
    expect(screen.getByTestId('gir-count-1-gir').props.value).toBe('');
    expect(screen.getByTestId('gir-count-2-gir').props.value).toBe('');

    await fireEvent.press(screen.getByTestId('side-award-option-ctp-ola'));
    await fireEvent.press(screen.getByTestId('side-award-register-ctp'));
    expect(registerSideAwardWinner).toHaveBeenCalledWith('cup-1', 'ctp', 'ola');

    await fireEvent.changeText(screen.getByTestId('gir-count-1-gir'), '2');
    await fireEvent.changeText(screen.getByTestId('gir-count-2-gir'), '1');
    await fireEvent.press(screen.getByTestId('side-award-register-gir'));
    expect(registerGirCounts).toHaveBeenCalledWith('cup-1', 'gir', 2, 1);
  });

  it('ingen har meldt inn: én setning i hver boks, og kampene nevnes ikke', async () => {
    answer({
      ok: true,
      view: room(awards, 'active', {
        slots: [
          { kind: 'ctp', holeNumber: 7, lines: [], missing: [{ gameId: 'g1', matchLabel: 'Four-ball 1' }] },
          { kind: 'ld', holeNumber: 9, lines: [], missing: [{ gameId: 'g1', matchLabel: 'Four-ball 1' }] },
        ],
        gir: [
          {
            holeNumber: 12,
            maxPerTeam: 2,
            team1: { count: 0, names: [], overMax: false },
            team2: { count: 0, names: [], overMax: false },
            reportedMatches: 0,
            missing: [{ gameId: 'g1', matchLabel: 'Four-ball 1' }],
          },
        ],
      }),
    });
    await renderAwards();

    for (const id of ['ctp', 'ld', 'gir']) {
      expect(screen.getByTestId(`side-reports-empty-${id}`)).toHaveTextContent('Ingen matcher har meldt inn ennå.');
    }
    expect(screen.queryByText(/har ikke meldt inn$/)).toBeNull();
  });

  it('en kamp uten navn heter «Match», og en kamp som mangler på GIR står under lagene', async () => {
    answer({
      ok: true,
      view: room([ctp(), gir()], 'active', {
        slots: [
          {
            kind: 'ctp',
            holeNumber: 7,
            lines: [{ gameId: 'g1', matchLabel: null, name: 'Marte', distanceM: 2 }],
            missing: [{ gameId: 'g2', matchLabel: null }],
          },
        ],
        gir: [
          {
            holeNumber: 12,
            maxPerTeam: 4,
            team1: { count: 1, names: ['Jonas'], overMax: false },
            team2: { count: 0, names: [], overMax: false },
            reportedMatches: 1,
            missing: [{ gameId: 'g2', matchLabel: 'Four-ball 2' }],
          },
        ],
      }),
    });
    await renderAwards();

    expect(screen.getByTestId('side-reports-line-ctp-g1')).toHaveTextContent('MatchMarte2,0 m');
    expect(screen.getByTestId('side-reports-missing-ctp-g2')).toHaveTextContent('Match har ikke meldt inn');
    expect(screen.getByTestId('side-reports-team2-gir')).toHaveTextContent(/^Team Sør: 0$/);
    expect(screen.getByTestId('side-reports-missing-gir-g2')).toHaveTextContent('Four-ball 2 har ikke meldt inn');
  });

  it('lesingen feilet: boksen sier det, og registreringen står som før', async () => {
    answer({ ok: true, view: room(awards, 'active', 'failed') });
    await renderAwards();

    for (const id of ['ctp', 'ld', 'gir']) {
      expect(screen.getByTestId(`side-reports-empty-${id}`)).toHaveTextContent(
        'Fikk ikke hentet det matchene har meldt inn.',
      );
    }
    await fireEvent.press(screen.getByTestId('side-award-option-ctp-none'));
    await fireEvent.press(screen.getByTestId('side-award-register-ctp'));
    expect(registerSideAwardWinner).toHaveBeenCalledWith('cup-1', 'ctp', null);
  });

  it('en tjener uten rapporten (eller en cup uten noe å melde): ingen bokser, ingenting velter', async () => {
    answer({ ok: true, view: room(awards) });
    await renderAwards();
    expect(screen.getByTestId('side-award-ctp')).toBeTruthy();
    expect(screen.queryByText('Meldt inn fra matchene')).toBeNull();

    answer({ ok: true, view: room(awards, 'active', null) });
    await refocus();
    expect(screen.queryByText('Meldt inn fra matchene')).toBeNull();
  });

  it('skjermen bruker de delte oppslagene: kåringens type og hull slås opp, og svaret er det boksen viser', async () => {
    const actual = jest.requireActual('../../../../lib/cup/cupSideReports') as typeof import('../../../../lib/cup/cupSideReports');
    // Nærmest pinnen svarer «feilet» selv om rapporten har linjer: boksen følger oppslaget.
    jest
      .mocked(slotReportsFor)
      .mockImplementation((result, kind, hole) => (kind === 'ctp' ? 'failed' : actual.slotReportsFor(result, kind, hole)));
    try {
      answer({ ok: true, view: room(awards, 'active', reports) });
      await renderAwards();

      expect(slotReportsFor).toHaveBeenCalledWith(reports, 'ctp', 7);
      expect(slotReportsFor).toHaveBeenCalledWith(reports, 'ld', 9);
      expect(girReportsFor).toHaveBeenCalledWith(reports, 12);
      expect(screen.getByTestId('side-reports-empty-ctp')).toHaveTextContent('Fikk ikke hentet det matchene har meldt inn.');
      expect(screen.queryByTestId('side-reports-line-ctp-g2')).toBeNull();
      // De to andre går gjennom den ekte funksjonen.
      expect(screen.getByTestId('side-reports-line-ld-g1')).toHaveTextContent('Four-ball 1Jonas');
      expect(screen.getByTestId('side-reports-team1-gir')).toHaveTextContent(/^Team Nord: 3/);
    } finally {
      jest.mocked(slotReportsFor).mockImplementation(actual.slotReportsFor);
    }
  });

  it('et hull som ikke står i rapporten, får ingen boks', async () => {
    answer({ ok: true, view: room([ctp({ holeNumber: 3 })], 'active', { slots: [], gir: [] }) });
    await renderAwards();
    expect(screen.queryByTestId('side-reports-ctp')).toBeNull();
  });
});

// Kvitteringen og feilen står under knappen, der tastaturet ville dekket dem.
describe('tastaturet lukkes når noe registreres', () => {
  let dismiss: jest.SpyInstance;
  beforeEach(() => {
    dismiss = jest.spyOn(Keyboard, 'dismiss').mockImplementation(() => undefined);
  });
  afterEach(() => dismiss.mockRestore());

  it('en vinner', async () => {
    answer({ ok: true, view: room([ctp()]) });
    await renderAwards();
    await fireEvent.press(screen.getByTestId('side-award-option-ctp-ola'));
    expect(dismiss).not.toHaveBeenCalled();
    await fireEvent.press(screen.getByTestId('side-award-register-ctp'));
    expect(dismiss).toHaveBeenCalledTimes(1);
  });

  it('GIR', async () => {
    answer({ ok: true, view: room([gir()]) });
    await renderAwards();
    await fireEvent.changeText(screen.getByTestId('gir-count-1-gir'), '2');
    await fireEvent.changeText(screen.getByTestId('gir-count-2-gir'), '0');
    await fireEvent.press(screen.getByTestId('side-award-register-gir'));
    expect(dismiss).toHaveBeenCalledTimes(1);
  });
});
