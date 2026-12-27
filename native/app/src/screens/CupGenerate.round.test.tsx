// #3174: oppsettet av en cuprunde (Type C). Reglene er serverens (`lib/cup/roundBuild.test.ts`)
// og regnestykket er delt (`roundDraft.test.ts`, `roundLayout.test.ts`). Her låses hva skjermen
// sender, hva tilbake gjør, og at et tapt svar aldri gir to runder.
/* eslint-disable @typescript-eslint/no-require-imports -- jest.mock-factories heises over importene og må bruke require */
import { act, fireEvent, render, screen, within } from '@testing-library/react-native';
import type { AppCupGenerateView, CupRoundBody } from '../../../../lib/cup/appCupGenerateView';
import { validateRoundSetup } from '../../../../lib/cup/roundBuild';
import type { SavedRound } from '../../../../lib/cup/roundDraft';
import { fetchCupGenerate, saveCupRound } from '../data/cupSetup';
import type { ScreenProps } from '../navigation';
import { CupGenerate } from './CupGenerate';

jest.mock('../supabase', () => require('../test/supabaseMock'));
jest.mock('react-native-safe-area-context', () => require('react-native-safe-area-context/jest/mock').default);
jest.mock('../data/cupSetup', () => ({ fetchCupGenerate: jest.fn(), saveCupRound: jest.fn() }));

type Prevented = { data: { action: { type: string } } };
const mockFocus: { run: (() => void) | null } = { run: null };
const mockPrevent: { enabled: boolean; callback: ((event: Prevented) => void) | null } = { enabled: false, callback: null };
jest.mock('@react-navigation/native', () => ({
  useFocusEffect: (callback: () => void) => {
    mockFocus.run = callback;
    require('react').useEffect(callback, [callback]);
  },
  // Skjermen har to sperrer. Den siste som ble tegnet, er flyten sin.
  usePreventRemove: (enabled: boolean, callback: (event: Prevented) => void) => {
    mockPrevent.enabled = enabled;
    mockPrevent.callback = callback;
  },
}));

const P = (id: string, displayName: string, hcpIndex: number, teamNumber: 1 | 2 | null) => ({
  id,
  displayName,
  hcpIndex,
  teamNumber,
  gender: 'mens' as const,
});
const FOUR = [P('s', 'Selma', 5, 1), P('a', 'Aksel', 12, 1), P('e', 'Even', 3, 2), P('t', 'Tuva', 20, 2)];
const EIGHT = [...FOUR, P('o', 'Ola', 18, 1), P('k', 'Kari', 22, 1), P('p', 'Per', 24, 2), P('n', 'Anne', 30, 2)];

const view = (over: Partial<AppCupGenerateView> = {}): AppCupGenerateView => ({
  id: 'cup-1',
  name: 'Vårcupen',
  status: 'draft',
  team1Name: 'Skog',
  team2Name: 'Sjø',
  matchCap: 300,
  existingMatchCount: 0,
  plan: {
    courseName: 'Bjørkli',
    teeName: 'Gul',
    tee: { id: 'tee', name: 'Gul' },
    presetId: 'fourball-singler',
    customSessions: [],
    strategy: 'handicap',
    teeOffAt: '2027-05-08T10:00:00.000Z',
  },
  players: FOUR,
  sideAwards: [],
  round: null,
  ...over,
});
const answer = (value: AppCupGenerateView = view()) =>
  (fetchCupGenerate as jest.Mock).mockResolvedValue({ ok: true, view: value });

async function renderScreen() {
  const navigation = {
    navigate: jest.fn(),
    popTo: jest.fn(),
    replace: jest.fn(),
    dispatch: jest.fn(),
    setOptions: jest.fn(),
    setParams: jest.fn(),
    isFocused: jest.fn(() => true),
    getState: () => ({
      index: 2,
      routes: [{ name: 'Home' }, { name: 'Cup', params: { cupId: 'cup-1' } }, { name: 'CupGenerate', params: { cupId: 'cup-1' } }],
    }),
  };
  await render(
    <CupGenerate {...({ navigation, route: { key: 'g', name: 'CupGenerate', params: { cupId: 'cup-1' } } } as unknown as ScreenProps<'CupGenerate'>)} />,
  );
  return navigation;
}

const press = (testID: string) => fireEvent.press(screen.getByTestId(testID));
const text = (testID: string) => screen.getByTestId(testID);
const backAction = { type: 'GO_BACK' };
const back = () => act(async () => mockPrevent.callback?.({ data: { action: backAction } }));
const sent = (call = 0) => (saveCupRound as jest.Mock).mock.calls[call][1] as CupRoundBody;
const summary = (body: CupRoundBody) =>
  body.setup.matches.map((m) => `${m.type} ${m.holes.from}-${m.holes.to} ${m.winPoints}/${m.tiePoints} ${m.allowancePct}`);

beforeEach(() => {
  jest.clearAllMocks();
  (saveCupRound as jest.Mock).mockResolvedValue({ ok: true });
  answer();
});

describe('malvalget', () => {
  it('formatet fra oppsettet er valgt, og alle fem malene står, i rekkefølge', async () => {
    await renderScreen();
    expect(text('round-title')).toHaveTextContent('Hva skal dere spille?');
    expect(text('round-template-fourball-singler')).toBeSelected();
    expect(text('round-template-fourball-singler')).toHaveTextContent(/6 matcher · 6 poeng per gruppe/);
    expect(text('round-template-singler')).toHaveTextContent(/2 matcher · 4 poeng per gruppe/);
    expect(text('round-template-klassisk')).toHaveTextContent(/4 matcher · 4 poeng per gruppe/);
    expect(text('round-template-splittet-cup-dag')).toHaveTextContent(/4 matcher · 4 poeng per gruppe/);
    expect(screen.getAllByTestId(/^round-template-(?!next)/).map((row) => row.props.testID.replace('round-template-', ''))).toEqual([
      'fourball-singler',
      'singler',
      'klassisk',
      'splittet-cup-dag',
      'bygg-selv',
    ]);
  });

  it.each([
    ['fourball-singler', ['Best ball|Best ball', 'Singler|Singler']],
    ['klassisk', ['Foursomes|Best ball|Singler']],
    ['splittet-cup-dag', ['Greensome|Best ball', 'Singler']],
  ])('%s viser spill som ikke deler hull, på samme linje', async (presetId, lines) => {
    await renderScreen();
    const strips = within(text(`round-template-${presetId}`)).getAllByTestId('round-strip', { includeHiddenElements: true });
    expect(
      strips.map((strip) =>
        within(strip)
          .getAllByText(/./, { includeHiddenElements: true })
          .map((bar) => bar.props.children)
          .join('|'),
      ),
    ).toEqual(lines);
  });

  it.each([
    ['klassisk', ['foursomes_matchplay 1-6', 'fourball_matchplay 7-12', 'singles_matchplay 13-18', 'singles_matchplay 13-18']],
    ['splittet-cup-dag', ['greensome_matchplay 1-9', 'fourball_matchplay 10-18', 'singles_matchplay 10-18', 'singles_matchplay 10-18']],
  ])('%s er en gyldig runde slik den står', async (presetId, matches) => {
    answer(view({ plan: { ...view().plan!, presetId } }));
    await renderScreen();
    expect(text(`round-template-${presetId}`)).toBeSelected();
    await press('round-template-next');
    await press('round-save');
    expect(sent().setup.matches.map((m) => `${m.type} ${m.holes.from}-${m.holes.to}`)).toEqual(matches);
    expect(validateRoundSetup(sent().setup)).toEqual([]);
  });

  it('en mal kan brukes som den er: seks matcher som følger reglene', async () => {
    const navigation = await renderScreen();
    await press('round-template-next');
    expect(text('round-title')).toHaveTextContent('Oppsettet for runden');
    expect(text('round-subtitle')).toHaveTextContent(/8\. mai · Bjørkli · 1 gruppe$/);
    expect(text('round-totals')).toHaveTextContent('6 matcher og 6 poeng for hver gruppe.');
    await press('round-save');

    const body = sent();
    expect(body.replaces).toEqual([]);
    expect(summary(body)).toEqual([
      'fourball_matchplay 1-9 1/0.5 90',
      'fourball_matchplay 10-18 1/0.5 90',
      'singles_matchplay 1-9 1/0.5 100',
      'singles_matchplay 1-9 1/0.5 100',
      'singles_matchplay 10-18 1/0.5 100',
      'singles_matchplay 10-18 1/0.5 100',
    ]);
    expect(validateRoundSetup(body.setup)).toEqual([]);
    expect(navigation.popTo).toHaveBeenCalledWith('Cup', { cupId: 'cup-1', notice: 'matches_generated' });
  });

  it('samme mal på nytt beholder endringene, en annen mal bytter dem ut', async () => {
    await renderScreen();
    await press('round-template-next');
    await press('round-block-singler-1');
    await press('round-game-remove');
    await back();
    await press('round-template-next');
    expect(text('round-totals')).toHaveTextContent('2 matcher og 2 poeng for hver gruppe.');
    await back();
    await press('round-template-singler');
    await press('round-template-next');
    expect(text('round-totals')).toHaveTextContent('2 matcher og 4 poeng for hver gruppe.');
  });
});

describe('bygg selv', () => {
  const own = async () => {
    await renderScreen();
    await press('round-template-bygg-selv');
    await press('round-template-next');
  };

  it('starter tomt, og kan ikke lagres før det er en match', async () => {
    await own();
    expect(text('round-empty')).toBeTruthy();
    expect(text('round-save')).toBeDisabled();
  });

  it('lagball sier hva det stenger, og blir én match for laget', async () => {
    await own();
    await press('round-add-game');
    expect(screen.getByText('Laget deler én ball. Da kan dere ikke spille singler eller best ball på de samme hullene.')).toBeTruthy();
    await press('round-add-foursomes');
    expect(text('round-allowance')).toHaveTextContent('50\u00A0%');
    expect(text('round-team-ball-closes')).toHaveTextContent(/statistikken/);
    // Laget er det samme hele strekket, så det er ingen motstandere å velge.
    expect(screen.queryByTestId('round-opponents-new')).toBeNull();
    await press('round-game-save');
    expect(screen.queryByTestId('round-swap-sheet')).toBeNull();
    expect(text('round-block-spill-1-1')).toHaveTextContent(/lagball/);
    await press('round-save');
    expect(summary(sent())).toEqual(['foursomes_matchplay 1-9 1/0.5 50', 'foursomes_matchplay 10-18 1/0.5 50']);
  });

  it('singler hvert 6. hull med tre poeng og de samme motstanderne', async () => {
    await own();
    await press('round-add-game');
    await press('round-add-singles');
    await press('round-interval-6');
    expect(text('round-game-count')).toHaveTextContent('2 matcher på hver del, 6 matcher for hver gruppe.');
    await press('round-win-plus');
    await press('round-win-plus');
    expect(text('round-tie-line')).toHaveTextContent('Ved likt får hvert lag 1,5 poeng.');
    await press('round-opponents-same');
    await press('round-allowance-minus');
    await press('round-game-save');
    await press('round-save');
    const { setup } = sent();
    expect(summary(sent())).toEqual(
      ['1-6', '1-6', '7-12', '7-12', '13-18', '13-18'].map((holes) => `singles_matchplay ${holes} 3/1.5 95`),
    );
    const opponents = setup.matches.filter((m) => m.id.endsWith(':1')).map((m) => setup.groups[0].sides[m.id].side2[0]);
    expect(new Set(opponents).size).toBe(1);
  });

  it('best ball på færrest slag bytter til 85 %, og poengene kan settes for hvert strekk', async () => {
    await own();
    await press('round-add-game');
    await press('round-add-bestBall');
    expect(text('round-allowance')).toHaveTextContent('90\u00A0%');
    await press('round-scoring-strokes');
    expect(text('round-allowance')).toHaveTextContent('85\u00A0%');
    await press('round-more-points');
    await press('round-win-10-plus');
    await press('round-tie-10-minus');
    await press('round-game-save');
    await press('round-save');
    expect(summary(sent())).toEqual(['best_ball 1-9 1/0.5 85', 'best_ball 10-18 2/0.5 85']);
  });

  it('egne hull: første og siste, ett hull to ganger, og aldri to matcher på samme hull', async () => {
    await own();
    await press('round-add-game');
    await press('round-add-singles');
    await press('round-interval-own');
    expect(text('round-game-save')).toBeDisabled();
    // Siste hull først gir samme strekk.
    await press('round-hole-9');
    await press('round-hole-4');
    await press('round-hole-12');
    // Hull 12 mangler siste hull, så ingenting kan lagres og bli borte.
    expect(text('round-game-save')).toBeDisabled();
    await press('round-hole-12');
    expect(text('round-range-4')).toHaveTextContent('Hull 4–9');
    expect(text('round-range-12')).toHaveTextContent('Hull 12');
    await press('round-hole-6');
    expect(text('round-hole-taken')).toHaveTextContent(/^Hull 6 har allerede en match/);
    await press('round-range-remove-12');
    await press('round-game-save');
    await press('round-save');
    expect(summary(sent())).toEqual(Array(2).fill('singles_matchplay 4-9 1/0.5 100'));
  });

  it('mer enn fire spill på samme hull står som en liste', async () => {
    await own();
    for (let i = 0; i < 5; i++) {
      await press('round-add-game');
      await press('round-add-singles');
      await press('round-game-save');
    }
    expect(text('round-list')).toBeTruthy();
    expect(screen.queryByTestId('round-calendar')).toBeNull();
  });
});

describe('et bytte som fjerner matcher', () => {
  // Malen har best ball og singler på begge nierne. Greensome tar bare den første.
  const greensomeOnFront = async () => {
    await renderScreen();
    await press('round-template-next');
    await press('round-add-game');
    await press('round-add-greensome');
    await press('round-interval-own');
    await press('round-hole-1');
    await press('round-hole-9');
    await press('round-game-save');
  };

  it('spør først, og viser matchene som forsvinner med navn', async () => {
    await greensomeOnFront();
    expect(text('round-swap-sheet')).toHaveTextContent(/^Greensome på hull 1–9 fjerner disse matchene/);
    expect(screen.getAllByTestId(/^round-swap-(best-ball|singler)/)).toHaveLength(3);
    expect(text('round-swap-best-ball-1')).toHaveTextContent(/Best ball · hull 1–9.*Selma \/ Aksel mot Even \/ Tuva/);
    expect(text('round-swap-singler-1-0')).toHaveTextContent(/Singel · hull 1–9Selma mot Even/);
    expect(text('round-swap-after')).toHaveTextContent('Matchene på hull 10–18 blir stående. Slagene på hull 1–9 teller ikke i statistikken til hver spiller.');
    expect(text('round-swap-keep')).toHaveTextContent('Behold matchene');
  });

  it('«Behold matchene» endrer ingenting', async () => {
    await greensomeOnFront();
    await press('round-swap-keep');
    expect(text('round-totals')).toHaveTextContent('6 matcher og 6 poeng for hver gruppe.');
    await press('round-save');
    expect(summary(sent()).some((line) => line.startsWith('greensome'))).toBe(false);
  });

  it('«Bytt» tar bare matchene på de hullene', async () => {
    await greensomeOnFront();
    await press('round-swap-confirm');
    await press('round-save');
    expect(summary(sent()).sort()).toEqual([
      'fourball_matchplay 10-18 1/0.5 90',
      'greensome_matchplay 1-9 1/0.5 100',
      'singles_matchplay 10-18 1/0.5 100',
      'singles_matchplay 10-18 1/0.5 100',
    ]);
    expect(validateRoundSetup(sent().setup)).toEqual([]);
  });

  it('gjelder begge veier: singler på hull der laget deler ball', async () => {
    answer(view({ plan: { ...view().plan!, presetId: 'splittet-cup-dag' } }));
    await renderScreen();
    await press('round-template-next');
    await press('round-add-game');
    await press('round-add-singles');
    await press('round-game-save');
    expect(text('round-swap-sheet')).toHaveTextContent(/Greensome · hull 1–9/);
    await press('round-swap-confirm');
    await press('round-save');
    expect(summary(sent()).some((line) => line.startsWith('greensome'))).toBe(false);
  });

  it('med flere grupper står antallet, ikke navnene', async () => {
    answer(view({ players: EIGHT }));
    await greensomeOnFront();
    expect(text('round-swap-singler-1')).toHaveTextContent(/2 matcher i hver gruppe/);
    expect(text('round-swap-sheet')).not.toHaveTextContent(/Selma/);
  });
});

describe('hvem mot hvem', () => {
  it('«Bytt» gir den andre motstanderen bare i den gruppa og på det strekket', async () => {
    answer(view({ players: EIGHT }));
    await renderScreen();
    await press('round-template-next');
    expect(text('round-open-pairing')).toHaveTextContent(/Appen har satt opp begge gruppene/);
    await press('round-open-pairing');
    expect(text('round-group-teams')).toHaveTextContent('Best ball: Selma / Aksel mot Even / Tuva på alle hullene.');
    expect(text('round-pair-singler-1')).toHaveTextContent(/Selma mot EvenAksel mot Tuva/);
    await press('round-group-2');
    await press('round-pair-singler-1-swap');
    expect(text('round-pair-singler-1')).toHaveTextContent(/Ola mot AnneKari mot Per/);
    await press('round-pairing-done');
    await press('round-save');
    const { groups } = sent().setup;
    expect(groups.map((g) => g.sides['singler:1-9:1'])).toEqual([
      { side1: ['s'], side2: ['e'] },
      { side1: ['o'], side2: ['n'] },
    ]);
  });

  it('«De samme hele runden» gjelder alle gruppene, også der du har byttet', async () => {
    answer(view({ players: EIGHT }));
    await renderScreen();
    await press('round-template-next');
    await press('round-open-pairing');
    await press('round-pair-singler-10-swap');
    await press('round-pairing-done');
    await press('round-block-singler-1');
    await press('round-opponents-same');
    await press('round-game-save');
    await press('round-save');
    const { groups } = sent().setup;
    expect(groups.map((g) => [g.sides['singler:1-9:1'].side2[0], g.sides['singler:10-18:1'].side2[0]])).toEqual([
      ['e', 'e'],
      ['p', 'p'],
    ]);
  });

  it('en annen mal starter uten byttene fra den forrige', async () => {
    await renderScreen();
    await press('round-template-next');
    await press('round-open-pairing');
    await press('round-pair-singler-1-swap');
    await press('round-pairing-done');
    await back();
    await press('round-template-singler');
    await press('round-template-next');
    await back();
    await press('round-template-fourball-singler');
    await press('round-template-next');
    await press('round-save');
    expect(sent().setup.groups[0].sides['singler:1-9:1']).toEqual({ side1: ['s'], side2: ['e'] });
  });

  it('to på samme lag kan bytte gruppe', async () => {
    answer(view({ players: EIGHT }));
    await renderScreen();
    await press('round-template-next');
    await press('round-open-pairing');
    await press('round-move-player');
    await press('round-move-s');
    // Bare lagkamerater i en annen gruppe.
    expect(screen.queryByTestId('round-move-p')).toBeNull();
    await press('round-move-o');
    expect(text('round-group-teams')).toHaveTextContent(/^Best ball: Ola \/ Aksel mot Even \/ Tuva/);
  });

  it('gruppene fra «Spillere» gjelder når runden lages', async () => {
    const numbers: Record<string, number> = { a: 1, o: 1, e: 1, n: 1, s: 2, k: 2, t: 2, p: 2 };
    answer(view({ players: EIGHT.map((p) => ({ ...p, groupNumber: numbers[p.id] })) }));
    await renderScreen();
    await press('round-template-next');
    await press('round-save');
    const members = sent().setup.groups.map((g) => g.players.map((p) => p.userId).sort().join(''));
    expect(members).toEqual(['aeno', 'kpst']);
  });

  it('den som ikke får plass, og den som mangler lag, står med navn', async () => {
    answer(view({ players: [...FOUR, P('o', 'Ola', 18, 1), P('x', 'Kari', 9, null)] }));
    await renderScreen();
    await press('round-template-next');
    expect(text('round-note-left')).toHaveTextContent(/ er ikke med i en gruppe\./);
    expect(text('round-note-no-team')).toHaveTextContent(/^Kari har ikke lag ennå\./);
  });

  it('uten to på hvert lag: en setning, og veien til spillerne', async () => {
    answer(view({ players: FOUR.slice(0, 3) }));
    const navigation = await renderScreen();
    expect(screen.queryByTestId('round-template-next')).toBeNull();
    await press('round-open-players');
    expect(navigation.navigate).toHaveBeenCalledWith('CupParticipants', { cupId: 'cup-1' });
  });
});

describe('lagringen', () => {
  const ready = async (over: Partial<AppCupGenerateView> = {}) => {
    answer(view(over));
    const navigation = await renderScreen();
    await press('round-template-next');
    return navigation;
  };

  it('to raske trykk sender én runde', async () => {
    let finish: (value: { ok: true }) => void = () => {};
    (saveCupRound as jest.Mock).mockReturnValue(new Promise((resolve) => (finish = resolve)));
    await ready();
    const button = text('round-save');
    await fireEvent.press(button);
    await fireEvent.press(button);
    await act(async () => finish({ ok: true }));
    expect(saveCupRound).toHaveBeenCalledTimes(1);
  });

  it('nettbrudd: det du satte opp står, og neste forsøk sender det samme', async () => {
    (saveCupRound as jest.Mock).mockResolvedValueOnce({ ok: false, reason: 'network' });
    await ready();
    await press('round-save');
    expect(text('round-error')).toHaveTextContent(/du får ikke to runder/);
    await press('round-save');
    expect(sent(1)).toEqual(sent(0));
  });

  it('nettbrudd, men runden kom fram: neste trykk sender ikke en til', async () => {
    (saveCupRound as jest.Mock).mockResolvedValueOnce({ ok: false, reason: 'network' });
    const navigation = await ready();
    await press('round-save');
    // En ny lesing viser runden. Skjermen later ikke som den så den.
    answer(view({ round: { cardIds: ['kort-1'], started: false, groups: [] } }));
    await act(async () => mockFocus.run?.());
    await press('round-save');
    expect(saveCupRound).toHaveBeenCalledTimes(1);
    expect(navigation.popTo).toHaveBeenCalledWith('Cup', { cupId: 'cup-1', notice: 'round_changed' });
  });

  // Serveren lagrer gruppene før matchene (`generateCupRoundCore`).
  it('matchene feilet, men gruppene ble lagret: neste trykk sender, for numrene er dine egne', async () => {
    (saveCupRound as jest.Mock).mockResolvedValueOnce({ ok: false, reason: 'insert_failed' });
    await ready();
    await press('round-save');
    const mine = view({ players: FOUR.map((p) => ({ ...p, groupNumber: 1 })) });
    answer(mine);
    await press('round-save');
    expect(saveCupRound).toHaveBeenCalledTimes(2);
  });

  const GROUPED = EIGHT.map((p) => ({ ...p, groupNumber: 'saet'.includes(p.id) ? 1 : 2 }));
  it.each([
    ['flyttet to spillere til en annen gruppe', GROUPED.map((p) => (p.id === 's' ? { ...p, groupNumber: 2 } : p.id === 'o' ? { ...p, groupNumber: 1 } : p))],
    ['fjernet en spiller', GROUPED.filter((p) => p.id !== 's')],
    ['byttet laget til en spiller', GROUPED.map((p) => (p.id === 's' ? { ...p, teamNumber: 2 as const, groupNumber: undefined } : p))],
  ])('en annen har %s: du blir på siden med spillene dine, og neste trykk sender det nye', async (_, theirs) => {
    const navigation = await ready({ players: GROUPED });
    answer(view({ players: theirs }));
    await press('round-save');
    expect(saveCupRound).not.toHaveBeenCalled();
    expect(navigation.popTo).not.toHaveBeenCalled();
    expect(text('round-error')).toHaveTextContent('Noen har endret spillerne eller gruppene. Se gjennom «Hvem mot hvem», og prøv igjen.');
    await press('round-save');
    expect(summary(sent())).toHaveLength(6);
    const seats = sent().setup.groups.map((g) => g.players.map((p) => p.userId));
    const [first] = theirs.filter((p) => p.id === 's' && p.groupNumber);
    if (first) expect(seats[1]).toContain('s');
    else expect(seats[0]).not.toContain('s');
  });

  describe('du har selv flyttet s og o mellom gruppene, uten å lagre', () => {
    const numbered = (one: string) => EIGHT.map((p) => ({ ...p, groupNumber: one.includes(p.id) ? 1 : 2 }));
    const traded = async () => {
      const navigation = await ready({ players: GROUPED });
      await press('round-open-pairing');
      await press('round-move-player');
      await press('round-move-s');
      await press('round-move-o');
      await press('round-pairing-done');
      return navigation;
    };
    const seats = () => sent().setup.groups.map((g) => g.players.map((p) => p.userId).sort().join(''));

    it('en annen flytter s og k: du ser gruppene deres, og neste trykk sender dem', async () => {
      await traded();
      answer(view({ players: numbered('aket') }));
      await press('round-save');
      await press('round-save');
      expect(saveCupRound).toHaveBeenCalledTimes(1);
      expect(seats()).toEqual(['aekt', 'nops']);
    });

    it('en annen flytter s og k mens du er innom «Spillere»: gruppene deres gjelder, og siden sier det', async () => {
      await traded();
      answer(view({ players: numbered('aket') }));
      await act(async () => mockFocus.run?.());
      expect(text('round-error')).toHaveTextContent(/Noen har endret spillerne eller gruppene/);
      await press('round-save');
      expect(seats()).toEqual(['aekt', 'nops']);
    });

    it('en annen tar ut en spiller og setter inn reserven: ingen havner et annet sted enn der de står', async () => {
      const jon = P('j', 'Jon', 11, 1);
      await ready({ players: [...GROUPED, jon] });
      await press('round-open-pairing');
      await press('round-group-2');
      await press('round-move-player');
      await press('round-move-k');
      await press('round-move-j');
      await press('round-pairing-done');
      answer(
        view({
          players: [
            ...GROUPED.map((p) => (p.id === 'a' ? { ...p, groupNumber: undefined } : p)),
            { ...jon, groupNumber: 1 },
          ],
        }),
      );
      await act(async () => mockFocus.run?.());
      expect(text('round-error')).toHaveTextContent(/Noen har endret spillerne eller gruppene/);
      await press('round-save');
      expect(seats()).toEqual(['ejst', 'knop']);
    });

    it('kommer endringen mens du står på «Hvem mot hvem», står beskjeden også etter et nytt bytte', async () => {
      await traded();
      await press('round-open-pairing');
      answer(view({ players: numbered('aket') }));
      await act(async () => mockFocus.run?.());
      await press('round-move-player');
      await press('round-move-a');
      await press('round-move-s');
      await press('round-pairing-done');
      expect(text('round-error')).toHaveTextContent(/Noen har endret spillerne eller gruppene/);
      await press('round-save');
      expect(seats()).toEqual(['ekst', 'anop']);
    });

    it('en eldre feil om nettet skjuler ikke at byttene dine er borte', async () => {
      await traded();
      (fetchCupGenerate as jest.Mock).mockResolvedValueOnce({ ok: false, reason: 'offline' });
      await press('round-save');
      expect(text('round-error')).not.toHaveTextContent(/Noen har endret/);
      answer(view({ players: numbered('aket') }));
      await act(async () => mockFocus.run?.());
      expect(text('round-error')).toHaveTextContent(/Noen har endret spillerne eller gruppene/);
    });

    it('en annen flytter to du ikke har rørt: begge flyttingene gjelder', async () => {
      await traded();
      answer(view({ players: numbered('sapt') }));
      await press('round-save');
      await press('round-save');
      expect(seats()).toEqual(['aopt', 'ekns']);
    });
  });

  it('kom ikke de nye gruppene fram etter en tur innom «Spillere», blir du på siden', async () => {
    const navigation = await ready({ players: GROUPED });
    (fetchCupGenerate as jest.Mock).mockResolvedValueOnce({ ok: false, reason: 'offline' });
    await act(async () => mockFocus.run?.());
    answer(view({ players: GROUPED.map((p) => (p.id === 's' ? { ...p, groupNumber: 2 } : p.id === 'o' ? { ...p, groupNumber: 1 } : p)) }));
    await press('round-save');
    expect(navigation.popTo).not.toHaveBeenCalled();
    expect(text('round-error')).toBeTruthy();
  });

  it('en egen tur innom «Spillere» stopper ikke lagringen', async () => {
    await ready();
    answer(view({ players: FOUR.map((p) => ({ ...p, groupNumber: 1 })) }));
    await act(async () => mockFocus.run?.());
    await press('round-save');
    expect(saveCupRound).toHaveBeenCalledTimes(1);
  });

  it('kan ikke cupen leses rett før lagring, sendes ingenting, og oppsettet står', async () => {
    await ready();
    (fetchCupGenerate as jest.Mock).mockResolvedValueOnce({ ok: false, reason: 'offline' });
    await press('round-save');
    expect(saveCupRound).not.toHaveBeenCalled();
    expect(text('round-error')).toBeTruthy();
    await press('round-save');
    expect(saveCupRound).toHaveBeenCalledTimes(1);
  });

  it('cupen har alt en runde: tilbake til cupen med en rolig beskjed', async () => {
    (saveCupRound as jest.Mock).mockResolvedValue({ ok: false, reason: 'round_changed' });
    const navigation = await ready();
    await press('round-save');
    expect(navigation.popTo).toHaveBeenCalledWith('Cup', { cupId: 'cup-1', notice: 'round_changed' });
  });

  it('serverens egen forklaring vises ordrett', async () => {
    const message = 'Alle i matchen må gå i samme gruppe, for de deler scorekort.';
    (saveCupRound as jest.Mock).mockResolvedValue({ ok: false, reason: 'invalid_round_setup', message });
    await ready();
    await press('round-save');
    expect(text('round-error')).toHaveTextContent(message);
  });

  it('over taket: hvorfor, og ingen lagring', async () => {
    await ready({ matchCap: 5 });
    expect(text('round-note-cap')).toHaveTextContent(/6 matcher til sammen\. En personlig cup tar maks 5\./);
    expect(text('round-save')).toBeDisabled();
  });

  it('«Sidepoeng» sier hvor mange som er lagt til, og åpner bare dem', async () => {
    const navigation = await ready({ sideAwards: [{ kind: 'ctp', points: 1 }, { kind: 'ld', points: 1 }] });
    expect(text('round-open-awards')).toHaveTextContent(/2 lagt til/);
    await press('round-open-awards');
    expect(navigation.navigate).toHaveBeenCalledWith('CreateCup', { cupId: 'cup-1', only: 'awards' });
  });
});

describe('en runde som er laget før', () => {
  const round = (over: Partial<SavedRound> = {}): SavedRound => ({
    cardIds: ['kort-1'],
    started: false,
    groups: [
      {
        team1: ['a', 's'],
        team2: ['e', 't'],
        matches: [
          { type: 'fourball_matchplay', holes: { from: 1, to: 18 }, winPoints: 3, tiePoints: 1, allowancePct: 90, side1: ['s', 'a'], side2: ['e', 't'] },
          { type: 'singles_matchplay', holes: { from: 1, to: 9 }, winPoints: 1, tiePoints: 0.5, allowancePct: 100, side1: ['s'], side2: ['t'] },
          { type: 'singles_matchplay', holes: { from: 1, to: 9 }, winPoints: 1, tiePoints: 0.5, allowancePct: 100, side1: ['a'], side2: ['e'] },
        ],
      },
    ],
    ...over,
  });

  it('åpner rett i oppsettet, og lagres med det den erstatter', async () => {
    answer(view({ round: round() }));
    await renderScreen();
    expect(text('round-title')).toHaveTextContent('Oppsettet for runden');
    expect(text('round-save')).toHaveTextContent('Lagre oppsettet');
    expect(mockPrevent.enabled).toBe(false);
    await press('round-save');
    expect(sent().replaces).toEqual(['kort-1']);
    expect(summary(sent())).toEqual([
      'fourball_matchplay 1-18 3/1 90',
      'singles_matchplay 1-9 1/0.5 100',
      'singles_matchplay 1-9 1/0.5 100',
    ]);
    const { matches, groups } = sent().setup;
    expect(matches.filter((m) => m.type === 'singles_matchplay').map((m) => groups[0].sides[m.id])).toEqual([
      { side1: ['s'], side2: ['t'] },
      { side1: ['a'], side2: ['e'] },
    ]);
  });

  const swapped = round();
  swapped.groups = [{ ...swapped.groups[0], team1: ['a', 'o'] }];
  it('en annen har byttet en spiller på samme kort etter at skjermen ble åpnet: ingenting sendes', async () => {
    answer(view({ round: round() }));
    const navigation = await renderScreen();
    answer(view({ round: swapped }));
    await press('round-save');
    expect(saveCupRound).not.toHaveBeenCalled();
    expect(navigation.popTo).toHaveBeenCalledWith('Cup', { cupId: 'cup-1', notice: 'round_changed' });
  });

  it('en annen har flyttet en spiller til en annen gruppe: du blir på siden, og neste trykk erstatter runden', async () => {
    answer(view({ round: round() }));
    const navigation = await renderScreen();
    answer(view({ round: round(), players: FOUR.map((p) => (p.id === 's' ? { ...p, groupNumber: 2 } : p)) }));
    await press('round-save');
    expect(saveCupRound).not.toHaveBeenCalled();
    expect(navigation.popTo).not.toHaveBeenCalled();
    expect(text('round-error')).toBeTruthy();
    await press('round-save');
    expect(sent().replaces).toEqual(['kort-1']);
  });

  it('en lenke som er slått av, står i kvitteringen (#3174)', async () => {
    answer(view({ round: round() }));
    (saveCupRound as jest.Mock).mockResolvedValueOnce({ ok: true, linksOff: 1 });
    const navigation = await renderScreen();
    await press('round-save');
    expect(navigation.popTo).toHaveBeenCalledWith('Cup', { cupId: 'cup-1', notice: 'links_off' });
  });

  it.each([
    [3, null],
    [4, /^Cupen har også 1 match utenom denne runden\. Lagrer du her, kommer runden i tillegg\.$/],
  ])('runden har 3 matcher og cupen %i: sier fra bare om dem utenom (#3174)', async (existingMatchCount, line) => {
    answer(view({ round: round(), existingMatchCount }));
    await renderScreen();
    if (line) expect(text('round-note-beside')).toHaveTextContent(line);
    else expect(screen.queryByTestId('round-note-beside')).toBeNull();
  });

  it('en runde som har startet, er låst', async () => {
    answer(view({ round: round({ started: true }) }));
    await renderScreen();
    expect(text('cup-generate-locked')).toHaveTextContent('Runden har startet, så oppsettet kan ikke endres.');
  });
});

describe('tilbake', () => {
  it('fra malvalget uten endringer slipper du rett ut', async () => {
    await renderScreen();
    expect(mockPrevent.enabled).toBe(false);
  });

  it('fra et spill med endringer spør skjermen først', async () => {
    await renderScreen();
    await press('round-template-next');
    await press('round-block-singler-1');
    await press('round-win-plus');
    await back();
    expect(text('round-discard-sheet')).toBeTruthy();
    await press('round-discard-keep');
    expect(text('round-win')).toHaveTextContent('2');
    await back();
    await press('round-discard-confirm');
    expect(text('round-totals')).toHaveTextContent('6 matcher og 6 poeng for hver gruppe.');
  });

  it('ut av skjermen med endringer spør skjermen først, og går bare når du sier ja', async () => {
    const navigation = await renderScreen();
    await press('round-template-next');
    await press('round-block-singler-1');
    await press('round-game-remove');
    await back();
    expect(text('round-title')).toHaveTextContent('Hva skal dere spille?');
    await back();
    expect(navigation.dispatch).not.toHaveBeenCalled();
    await press('round-discard-confirm');
    expect(navigation.dispatch).toHaveBeenCalledWith(backAction);
  });

  it('en ny runde er lagret mens en annen skjerm ligger øverst: «Til Hjem» derfra virker', async () => {
    const navigation = await renderScreen();
    await press('round-template-next');
    await press('round-block-singler-1');
    await press('round-game-remove');
    navigation.isFocused.mockReturnValue(false);
    await press('round-save');
    expect(saveCupRound).toHaveBeenCalledTimes(1);
    expect(navigation.popTo).not.toHaveBeenCalled();

    const home = { type: 'POP_TO_TOP' };
    await act(async () => mockPrevent.callback?.({ data: { action: home } }));
    expect(navigation.dispatch).toHaveBeenCalledWith(home);
    expect(text('round-title')).toHaveTextContent('Oppsettet for runden');
  });

  it('midt i lagringen skjer ingenting', async () => {
    (saveCupRound as jest.Mock).mockReturnValue(new Promise(() => {}));
    const navigation = await renderScreen();
    await press('round-template-next');
    await press('round-save');
    expect(mockPrevent.enabled).toBe(true);
    await back();
    expect(text('round-title')).toHaveTextContent('Oppsettet for runden');
    expect(navigation.dispatch).not.toHaveBeenCalled();
  });
});
