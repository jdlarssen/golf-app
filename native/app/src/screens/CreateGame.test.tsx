// native/app/src/screens/CreateGame.test.tsx
// Native N6a (#1854): den ene render-testen (Type C) for opprett-veiviseren.
//
// Alle reglene er dekket andre steder: payload-fasongen i
// `wizardPayload.test.ts`, spillertaket i `rosterLimits.test.ts`, feilcopyen i
// `createGameCopy.test.ts`, skrivingen i `createGame.test.ts`. Det som står
// igjen — og som ingen ren funksjon kan svare på — er KOBLINGEN gjennom fem
// steg:
//
//  1. Havner valgene arrangøren gjør faktisk i utkastet som sendes? Et
//     format valgt i steg 1 og en sideturnering slått på i steg 2 skal fortsatt
//     være der i steg 5. Utkastet lever i minnet, så en feil her er stille:
//     runden opprettes, bare ikke den runden arrangøren satte opp.
//  2. Blir knappene STÅENDE etter en feilet publisering? En veiviser som låser
//     seg etter en nettverksfeil er verre enn en som feiler — arrangøren har
//     fylt ut fem steg og har ingen vei videre.
//  3. Går en vellykket publisering til kvitteringen med `replace` og ikke
//     `navigate` (#3097 PR 6)? Med `navigate` ville «tilbake» fra kvitteringen
//     ført rett inn i en ferdig veiviser.
/* eslint-disable @typescript-eslint/no-require-imports -- jest.mock-factories heises over importene og må bruke require */
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react-native';
import { FONTS } from '../theme';
import { AccessibilityInfo, Keyboard, Platform, ScrollView, StyleSheet } from 'react-native';
import { fetchCourses, fetchRosterCandidates, publishGame } from '../data/createGame';
import { addTeeToCourse } from '../data/courseChange';
import { fetchClubOptions } from '../data/clubOptions';
import { fetchFormatCatalog } from '../data/formatCatalog';
import { createKnockout } from '../data/knockout';
import { fetchOwnProfile } from '../data/profile';
import { ALLOWANCE_TEXT } from '../lib/allowanceCopy';
import { TEAM_HANDICAP_TEXT } from '../lib/formatSetupCopy';
import type { ScreenProps } from '../navigation';
import { SessionProvider } from '../session';
import { setBottomInset, bottomPadding } from '../test/safeAreaMock';
import { fireForeground } from '../test/syncTriggersMock';
import { buildDraftPayload } from '../lib/wizardPayload';
import { blockedWordLine } from '../lib/moderationCopy';
import { CreateGame, blockedWordInDraft, readySettings } from './CreateGame';
import { MIXED_SETUP_TEXT } from '../lib/mixedRoundSetupCopy';
import { READY_TEXT } from '../lib/readyCopy';
import { guestGroupsNote, GUESTS_ONLY_NOTE } from '../lib/guestCopy';
import { CAP_START } from '../../../../lib/wizard/seatsAndDeadlineRules';
import { expectBarFollowsTheRule } from '../test/fixedBar';

// Den ekte `supabase.ts` kaster uten EXPO_PUBLIC_-variablene og kobler seg på
// AppState ved import. `formatCatalog` hentes med `requireActual` under, så
// den må stå her selv om ingen spørring kjøres i denne testen.
jest.mock('../supabase', () => require('../test/supabaseMock'));
// #3097 PR 4: «Sist brukt» leses under RLS. Uten egen mock ville lesingen feilet
// mot supabase-mocken og logget; kortene testes for seg (CourseStep.test.tsx).
jest.mock('../data/recentCourses', () => ({
  ...jest.requireActual('../data/recentCourses'),
  fetchRecentCourses: jest.fn(async () => []),
}));
// Et trykk i testen kommer med en gang. Låsen mot dobbelttrykk er derfor av, unntatt i
// testen som handler om den.
const mockFastTaps = { on: false };
jest.mock('../lib/pageLock', () => {
  const { useMemo } = require('react') as typeof import('react');
  const actual = jest.requireActual<typeof import('../lib/pageLock')>('../lib/pageLock');
  return {
    usePageLock: () => {
      const lock = actual.usePageLock();
      return useMemo(() => ({ opened: lock.opened, isNew: () => mockFastTaps.on && lock.isNew() }), [lock]);
    },
  };
});
/** Låsen på og klokka stille: bare `wait` flytter den. */
async function withFastTaps(run: (wait: (ms: number) => void) => Promise<void>) {
  let now = Date.now();
  const clock = jest.spyOn(Date, 'now').mockImplementation(() => now);
  mockFastTaps.on = true;
  try {
    await run((ms) => {
      now += ms;
    });
  } finally {
    mockFastTaps.on = false;
    clock.mockRestore();
  }
}
// #2746: sperra som gjør pila, sveipet og Android-tilbake til ett steg tilbake.
// Testen holder på det siste skjermen meldte, og trykker «tilbake» ved å kalle
// tilbakekallet slik navigatoren gjør når skjermen er i ferd med å fjernes.
const mockPreventRemove: {
  enabled: boolean;
  callback: ((event: { data: { action: { type: string } } }) => void) | null;
} = { enabled: false, callback: null };
jest.mock('@react-navigation/native', () => ({
  usePreventRemove: (
    enabled: boolean,
    callback: (event: { data: { action: { type: string } } }) => void,
  ) => {
    mockPreventRemove.enabled = enabled;
    mockPreventRemove.callback = callback;
  },
  useIsFocused: () => true,
  useFocusEffect: (callback: () => void) => require('react').useEffect(callback, [callback]),
}));
jest.mock('react-native-safe-area-context', () => require('../test/safeAreaMock').safeAreaMock());

// #2561: oppgjørsbryteren (rot-`lib/launchRules.ts`), styrt per test.
const mockSettlement = { on: false };
jest.mock('../../../../lib/launchRules', () => ({
  get SHOW_SETTLEMENT_IN_APP() {
    return mockSettlement.on;
  },
}));
beforeEach(() => {
  mockSettlement.on = false;
});

jest.mock('../data/syncTriggers', () => require('../test/syncTriggersMock'));

jest.mock('../data/formatCatalog', () => ({
  ...jest.requireActual('../data/formatCatalog'),
  fetchFormatCatalog: jest.fn(async () => [
    {
      slug: 'stableford',
      label: 'Stableford',
      iconKey: 'flag',
      isPrimary: true,
      sortOrder: 1,
    },
    {
      slug: 'wolf',
      label: 'Wolf',
      iconKey: 'wolf',
      isPrimary: false,
      sortOrder: 2,
    },
  ]),
}));

// #2753: klubbvalget fra ruta. Uten klubbrolle står ikke flisen, som før.
const NO_CLUB = { canCreateClubGame: false, clubs: [], membersByClub: {} };
const mockClubOptions: { value: unknown } = { value: NO_CLUB };
// #3097 PR 2: «Legg til gjest» uten nett. Gjesten kommer tilbake som fra ruta.
jest.mock('../data/guests', () => ({
  createGuest: jest.fn(async (raw: { name: string }) => ({
    ok: true,
    guest: { id: 'guest-1', name: raw.name, hcpIndex: 20, tee: 'M', gender: 'mens', level: 'normal' },
  })),
  addGuestRows: jest.fn(),
  fetchEarlierGuests: jest.fn(async () => []),
}));

// #3199: størrelsene serveren tillater, styrt per test. Uten dem er det bare fire.
const mockSizes: { allowed: number[]; ok: boolean } = { allowed: [], ok: true };
jest.mock('../data/knockout', () => ({
  fetchMyKnockouts: jest.fn(async () => ({ ok: mockSizes.ok, knockouts: [], sizes: mockSizes.allowed })),
  createKnockout: jest.fn(),
}));
beforeEach(() => {
  mockSizes.allowed = [];
  mockSizes.ok = true;
});

jest.mock('../data/clubOptions', () => ({
  fetchClubOptions: jest.fn(async () => mockClubOptions.value),
}));
beforeEach(() => {
  mockClubOptions.value = NO_CLUB;
});

const member = (id: string, name: string) => ({
  id,
  name,
  nickname: null,
  hcpIndex: 14.2,
  gender: 'mens' as const,
  level: 'normal' as const,
  pending: false,
});
const CLUB_A = { id: 'club-a', name: 'Byneset GK', role: 'admin' as const, memberCount: 2 };
const CLUB_B = { id: 'club-b', name: 'Trondheim GK', role: 'member' as const, memberCount: 1 };
const ONE_CLUB = {
  canCreateClubGame: true,
  clubs: [CLUB_A],
  membersByClub: { 'club-a': [member('p5', 'Bente Birdie'), member('me', 'Jørgen Arrangør')] },
};
const TWO_CLUBS = {
  canCreateClubGame: true,
  clubs: [CLUB_A, CLUB_B],
  membersByClub: {
    ...ONE_CLUB.membersByClub,
    'club-b': [member('p6', 'Trine Tee')],
  },
};

// #1934: veiviseren leser egen profilrad for admin-flagget, og (#2441) for om
// din egen profil er fullført. Stubbet som de andre hentingene, så lesingen
// faktisk lykkes i riggen i stedet for å ende i en avvist promise som
// `useRemote` svelger stille.
const mockProfile = {
  name: 'Jørgen Arrangør',
  nickname: null,
  hcpIndex: 12.4,
  handicapUpdatedAt: null,
  gender: 'mens',
  level: null,
  isAdmin: false,
  profileCompletedAt: '2026-01-01T10:00:00.000Z',
  createdAt: '2026-01-01T09:00:00.000Z',
};

jest.mock('../data/profile', () => ({
  fetchOwnProfile: jest.fn(async () => mockProfile),
}));

// `roster_candidates` gir aldri kalleren tilbake (`u.id <> ctx.uid`), så lista
// har bare de andre. Du er «Deg» i veiviseren.
const mockCandidates = [
  {
    id: 'p2',
    name: 'Ada Aas',
    nickname: null,
    hcpIndex: 8.1,
    gender: 'ladies',
    level: 'normal',
    pending: false,
  },
  {
    id: 'p3',
    name: 'Ola Olsen',
    nickname: null,
    hcpIndex: 21.7,
    gender: 'mens',
    level: 'normal',
    pending: false,
  },
];

// #3104 19.12: «Legg til tee» går gjennom ruta; testen styrer svaret.
jest.mock('../data/courseChange', () => ({
  addTeeToCourse: jest.fn(),
  fetchPendingProposalSince: jest.fn(async () => null),
}));

// Navnet må starte med `mock`: jest.mock-fabrikkene heises over importene.
let mockIdCount = 0;
jest.mock('../data/createGame', () => ({
  fetchCourses: jest.fn(async () => [
    {
      id: 'course-1',
      name: 'Losby Golfklubb',
      tees: [
        // Gul rater alle tre: uten dame-rating ville #1859-klemmen flyttet Ada
        // til herre, og «tee-settet følger profilen» hadde ikke vært testbart
        // i det hele tatt. Hvit mangler dame med vilje — den er den eneste
        // måten å se at et sett teen ikke rater faktisk er avslått, og at en
        // profilverdi teen ikke rater klemmes til noe den har.
        { id: 'tee-1', name: 'Gul', hasMens: true, hasLadies: true, hasJuniors: true },
        { id: 'tee-2', name: 'Hvit', hasMens: true, hasLadies: false, hasJuniors: true },
      ],
    },
  ]),
  fetchRosterCandidates: jest.fn(async () => mockCandidates),
  publishGame: jest.fn(),
  // En ny id per kall: lagde skjermen id-en per trykk, ville forsøkene fått hver sin.
  newGameId: jest.fn(() => `wizard-game-id-${++mockIdCount}`),
}));

const publishGameMock = publishGame as jest.MockedFunction<typeof publishGame>;
const fetchOwnProfileMock = fetchOwnProfile as jest.MockedFunction<typeof fetchOwnProfile>;
const fetchRosterCandidatesMock = fetchRosterCandidates as jest.MockedFunction<
  typeof fetchRosterCandidates
>;

/**
 * Veiviseren rendret. Uten `atType` er Kompis-runde valgt i steg 1, så testen
 * står på formatsteget som før #2753.
 */
async function renderWizard({ atType = false }: { atType?: boolean } = {}) {
  const navigation = {
    // `openOrReturn` leser stakken (#2753). Tom stakk: Cup åpnes på vanlig måte.
    getState: jest.fn(() => undefined),
    replace: jest.fn(),
    goBack: jest.fn(),
    navigate: jest.fn(),
    dispatch: jest.fn(),
    setParams: jest.fn(),
    // #3097 PR 3: toppen («Nytt spill · Steg N av 5») settes per steg.
    setOptions: jest.fn(),
    isFocused: jest.fn(() => true),
    // Veiviseren henter profilen på nytt når den får fokus igjen (#2441).
    addListener: jest.fn(() => jest.fn()),
  } as unknown as ScreenProps<'CreateGame'>['navigation'];

  const view = await render(
    <SessionProvider value={{ userId: 'me', email: 'admin@example.test' }}>
      <CreateGame
        navigation={navigation}
        route={{ key: 'CreateGame-1', name: 'CreateGame' }}
      />
    </SessionProvider>,
  );

  /** Fokus-lytteren skjermen meldte på, som om arrangøren kom tilbake hit. */
  const focusListener = () => {
    const calls = (navigation.addListener as unknown as jest.Mock).mock.calls as [
      string,
      () => void,
    ][];
    const call = calls.find(([event]) => event === 'focus');
    if (!call) throw new Error('skjermen meldte ikke på noen fokus-lytter');
    return call[1];
  };

  // #3097 PR 3: et trykk på flisen går rett til steg 2, som på nettet.
  if (!atType) await fireEvent.press(await screen.findByTestId('create-type-kompis'));

  return { ...view, navigation, focusListener };
}

/**
 * #3097 PR 3: tilbake, som pila i toppen, sveipet og Android-tilbake. Sperra
 * (`usePreventRemove`) tar dem alle; på første steg står den av, og skjermen
 * ville lukkes.
 */
async function pressBack() {
  if (!mockPreventRemove.enabled) throw new Error('første steg: tilbake lukker veiviseren');
  await act(async () => {
    mockPreventRemove.callback!({ data: { action: { type: 'GO_BACK' } } });
  });
}

/** «Dere er − N + spillere» til `n`. */
async function setCount(n: number) {
  const value = () => Number(screen.getByTestId('create-count-value').props.children);
  while (value() < n) await fireEvent.press(screen.getByTestId('create-count-more'));
  while (value() > n) await fireEvent.press(screen.getByTestId('create-count-less'));
}

/** Teksten som en del av radens tekst (statusmerket og «Endre» står rundt). */
const textPart = (text: string) => new RegExp(text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));

/** En rad på «Klar?»: etiketten til venstre og verdien til høyre, uten skilletegn mellom. */
const rowPart = (label: string, value: string) => textPart(`${label}${value}`);

/** #3097 tillegg 5: de avanserte feltene står bak «Vis avanserte innstillinger». Åpne raden om den er lukket. */
async function openAdvanced() {
  const toggle = screen.getByTestId('create-advanced-toggle');
  if (!toggle.props.accessibilityState?.expanded) await fireEvent.press(toggle);
}

/**
 * #3097 PR 2: fram til «Klar?» med `slug`, bane, tee og Ada. Texas får to
 * og to på lag. Handicap, kontingent, «Under runden» og sideturneringen står
 * i arkene der.
 */
/** #3097 PR 5: lagene fordeles på lagskjermen. «Neste: lagene» åpner den. */
async function openTeamsScreen() {
  if (!screen.queryByTestId('create-step-teams')) await fireEvent.press(screen.getByTestId('create-next'));
}

/** Trykk spilleren, så laget (`TeamsStep`). */
async function assignTeam(id: string, team: number) {
  await openTeamsScreen();
  await fireEvent.press(screen.getByTestId(`create-team-tile-${id}`));
  await fireEvent.press(screen.getByTestId(`create-team-move-${team}`));
}

async function goToReady(slug: string) {
  await fireEvent.press(await screen.findByTestId(`create-format-${slug}`));
  await fireEvent.press(screen.getByTestId('create-next'));
  await fireEvent.press(await screen.findByTestId('create-course-course-1'));
  await fireEvent.press(screen.getByTestId('create-tee-tee-1'));
  await fireEvent.press(screen.getByTestId('create-next'));
  await fireEvent.press(await screen.findByTestId('create-player-p2'));
  if (slug === 'texas_scramble') {
    await assignTeam('me', 1);
    await assignTeam('p2', 1);
  }
  await fireEvent.press(screen.getByTestId('create-next'));
}

/**
 * #3097 tillegg 5: påmeldingen er en sammenfoldet linje. Åpne den om kortene ikke
 * står, og velg så kortet. (Skifter påmeldingen plass i steget, åpnes linja på nytt.)
 */
async function pickRegistration(mode: 'invite_only' | 'manual_approval' | 'open') {
  if (!screen.queryByTestId(`create-registration-${mode}`)) {
    await fireEvent.press(screen.getByTestId('create-registration-line'));
  }
  await fireEvent.press(screen.getByTestId(`create-registration-${mode}`));
}

/**
 * #3097 tillegg 5: valgene i oppsettet på steg 2 står bak sammenfoldede linjer. Åpne
 * linja `id` om valgkortet `optionTestID` ikke står. (Bare én linje er åpen om gangen.)
 */
async function openSetupLine(id: string, optionTestID: string) {
  if (!screen.queryByTestId(optionTestID)) await fireEvent.press(screen.getByTestId(`create-setup-line-${id}`));
}

/** #3097 tillegg 5: «Usikker? To spørsmål» er en sammenfoldet linje over formatlista. */
async function openFormatQuestions() {
  if (!screen.queryByTestId('create-format-level-even')) {
    await fireEvent.press(screen.getByTestId('create-format-questions-line'));
  }
}

async function goToCourseStep() {
  await fireEvent.press(await screen.findByTestId('create-format-stableford'));
  await fireEvent.press(screen.getByTestId('create-next'));
}

describe('CreateGame: hva slags arrangement (#2753)', () => {
  it('starter med Kompis-runde og Cup, uten Klubb-turnering og «Solo / test»', async () => {
    await renderWizard({ atType: true });
    expect(await screen.findByTestId('create-step-type')).toBeTruthy();
    // #3097 PR 3: tittelen står i rammen; kickeren og stripen i toppen (navigator-testen).
    expect(screen.getByTestId('create-step-title').props.children).toBe('Hva slags arrangement?');
    expect(screen.getByTestId('create-type-kompis')).toBeTruthy();
    expect(screen.getByTestId('create-type-cup')).toBeTruthy();
    // Vent til klubbvalget er hentet, så fravær av flisen betyr noe.
    await waitFor(() => expect(fetchClubOptions).toHaveBeenCalled());
    await act(async () => {});
    expect(screen.queryByTestId('create-type-klubb')).toBeNull();
    expect(screen.queryByTestId('create-type-solo')).toBeNull();
    expect(screen.queryByText('Solo / test')).toBeNull();

    // Ingen flis er valgt fra start, og «Neste» venter på et valg, som på nettet.
    expect(screen.getByTestId('create-next').props.accessibilityState).toMatchObject({ disabled: true });
    expect(screen.getByTestId('create-next-hint').props.children).toBe('Velg hva slags arrangement først');
  });

  // #3192: uten svar vet vi ikke om du har en klubb. Linja står der flisen ville stått.
  it('klubbene kan ikke hentes: det står, og «Prøv igjen» henter flisen', async () => {
    (fetchClubOptions as jest.Mock).mockRejectedValueOnce(new Error('offline'));
    mockClubOptions.value = ONE_CLUB;
    await renderWizard({ atType: true });
    expect(await screen.findByTestId('create-clubs-failed')).toHaveTextContent('Fikk ikke hentet klubbene');
    expect(screen.queryByTestId('create-type-klubb')).toBeNull();
    expect(screen.getByTestId('create-type-kompis')).toBeTruthy();
    expect(screen.getByTestId('create-type-cup')).toBeTruthy();

    await fireEvent.press(screen.getByTestId('create-clubs-retry'));
    expect(await screen.findByTestId('create-type-klubb')).toBeTruthy();
    expect(screen.queryByTestId('create-clubs-failed')).toBeNull();
  });

  it('et trykk på Kompis-runde går rett til formatene for kompis', async () => {
    (fetchFormatCatalog as jest.Mock).mockClear();
    await renderWizard();
    expect(await screen.findByTestId('create-step-format')).toBeTruthy();
    expect(screen.getByTestId('create-step-title').props.children).toBe('Hva skal dere spille?');
    expect(fetchFormatCatalog).toHaveBeenCalledWith('kompis');
    expect(screen.getByTestId('create-format-stableford')).toBeTruthy();
    expect(screen.getByTestId('create-format-wolf')).toBeTruthy();
  });

  it('Cup åpner cup-veiviseren og blir stående på typevalget', async () => {
    const { navigation } = await renderWizard({ atType: true });
    // #3097 PR 3: trykket på flisen åpner cup-veiviseren med én gang.
    await fireEvent.press(await screen.findByTestId('create-type-cup'));
    expect(navigation.navigate).toHaveBeenCalledWith('CreateCup', undefined);
    expect(screen.getByTestId('create-type-cup').props.accessibilityState).toMatchObject({ selected: true });
    expect(screen.getByTestId('create-step-type')).toBeTruthy();
    expect(screen.queryByTestId('create-step-format')).toBeNull();

    // Tilbake fra cupen står Cup valgt, og «Neste» åpner den igjen.
    await fireEvent.press(screen.getByTestId('create-next'));
    expect(navigation.navigate).toHaveBeenCalledTimes(2);
  });
});

/** En katalograd i riggen. Rekkefølgen i lista er rekkefølgen her. */
const entry = (slug: string, label: string, isPrimary = false) => ({
  slug,
  label,
  iconKey: slug,
  isPrimary,
  sortOrder: 1,
});

describe('CreateGame: steg 2, «Hva skal dere spille?» (#3097 PR 3)', () => {
  it('«Dere er 4»: det første som passer er det store kortet, tre til under, og resten bak «Se alle»', async () => {
    (fetchFormatCatalog as jest.Mock).mockResolvedValueOnce([
      entry('stableford', 'Stableford', true),
      entry('modified_stableford', 'Modifisert Stableford'),
      entry('best_ball', 'Best ball'),
      entry('wolf', 'Wolf'),
      entry('skins', 'Skins'),
      entry('nassau', 'Nassau'),
      // Matchplay spilles bare med to: står ikke for fire.
      entry('singles_matchplay', 'Matchplay'),
    ]);
    await renderWizard();
    expect(await screen.findByTestId('create-count-value')).toHaveTextContent('4');
    expect(screen.getByTestId('create-count')).toHaveTextContent(textPart('Dere er'));
    expect(screen.getByText('Anbefalt for 4 spillere')).toBeTruthy();
    const card = screen.getByTestId('create-format-recommended');
    expect(card).toHaveTextContent(textPart('Stableford'));
    expect(screen.getByTestId('create-format-recommended-meta')).toHaveTextContent('Solo eller lag · 4 spillere');
    expect(within(card).getByText('Velg stableford')).toBeTruthy();
    expect(screen.getByText('Andre som passer')).toBeTruthy();
    for (const slug of ['modified_stableford', 'best_ball', 'wolf']) {
      expect(screen.getByTestId(`create-format-${slug}`)).toBeTruthy();
    }
    expect(screen.queryByTestId('create-format-skins')).toBeNull();
    expect(screen.queryByTestId('create-format-singles_matchplay')).toBeNull();
    // Ingen «Neste» før et format er valgt, som på nettet.
    expect(screen.queryByTestId('create-next')).toBeNull();

    await fireEvent.press(screen.getByTestId('create-format-see-all'));
    expect(screen.getByTestId('create-format-skins')).toBeTruthy();
    expect(screen.getByTestId('create-format-nassau')).toBeTruthy();
    expect(screen.queryByTestId('create-format-see-all')).toBeNull();
  });

  it('linja «Se alle N» teller alle som passer', async () => {
    (fetchFormatCatalog as jest.Mock).mockResolvedValueOnce([
      entry('stableford', 'Stableford', true),
      entry('modified_stableford', 'Modifisert Stableford'),
      entry('best_ball', 'Best ball'),
      entry('wolf', 'Wolf'),
      entry('skins', 'Skins'),
    ]);
    await renderWizard();
    expect(await screen.findByTestId('create-format-see-all')).toHaveTextContent('Se alle 5 som passer');
  });

  it('antallet styrer lista, og et format som ikke går opp lenger, blir tatt bort', async () => {
    (fetchFormatCatalog as jest.Mock).mockResolvedValueOnce([
      entry('stableford', 'Stableford', true),
      entry('wolf', 'Wolf'),
      entry('singles_matchplay', 'Matchplay'),
    ]);
    await renderWizard();
    await fireEvent.press(await screen.findByTestId('create-format-wolf'));
    // Valgt: én linje med «Bytt», oppsettet under, og «Neste».
    expect(screen.getByTestId('create-format-chosen')).toHaveTextContent(textPart('Wolf'));
    expect(screen.getByTestId('create-format-chosen')).toHaveTextContent(textPart('Ulven velger partner på hvert hull'));
    expect(screen.getByLabelText('Valgt')).toBeTruthy();
    expect(screen.getByTestId('create-format-change').props.accessibilityLabel).toBe('Bytt spillform. Valgt: Wolf');
    expect(screen.getByText('Wolf-oppsett')).toBeTruthy();
    expect(screen.getByTestId('create-next')).toBeTruthy();

    // Wolf er for tre til fem. Med to går valget bort, og lista åpnes igjen.
    await setCount(2);
    expect(screen.queryByTestId('create-format-chosen')).toBeNull();
    expect(screen.queryByText('Wolf-oppsett')).toBeNull();
    expect(screen.queryByTestId('create-next')).toBeNull();
    expect(screen.queryByTestId('create-format-wolf')).toBeNull();
    expect(screen.getByTestId('create-format-singles_matchplay')).toBeTruthy();
    expect(screen.getByText('Anbefalt for 2 spillere')).toBeTruthy();
  });

  it('telleren stopper på 1 og på spillertaket', async () => {
    await renderWizard();
    await screen.findByTestId('create-count');
    await setCount(1);
    expect(screen.getByTestId('create-count-less').props.accessibilityState).toMatchObject({ disabled: true });
    expect(screen.getByTestId('create-count')).toHaveTextContent(textPart('spiller'));
    expect(screen.getByTestId('create-count-value').props.accessibilityLabel).toBe('1 spiller');
    await setCount(40);
    expect(screen.getByTestId('create-count-more').props.accessibilityState).toMatchObject({ disabled: true });
  });

  it('lagstørrelsen følger antallet: stableford i par med én spiller blir alene', async () => {
    await renderWizard();
    await fireEvent.press(await screen.findByTestId('create-format-stableford'));
    await fireEvent.press(screen.getByTestId('create-team-size-2'));
    await setCount(1);
    expect(screen.getByTestId('create-format-chosen')).toBeTruthy();
    expect(screen.getByTestId('create-team-size-1').props.accessibilityState).toMatchObject({ selected: true });
  });

  it('«Usikker? To spørsmål» gir forslaget fra nettets regel, med setningen fra /spillformater', async () => {
    (fetchFormatCatalog as jest.Mock).mockResolvedValueOnce([
      entry('stableford', 'Stableford', true),
      entry('solo_strokeplay', 'Slagspill'),
      entry('singles_matchplay', 'Matchplay'),
    ]);
    await renderWizard();
    await screen.findByTestId('create-format-questions');
    await setCount(2);
    expect(screen.getByTestId('create-format-recommended')).toHaveTextContent(textPart('Stableford'));
    await openFormatQuestions();
    await fireEvent.press(screen.getByTestId('create-format-level-even'));
    await fireEvent.press(screen.getByTestId('create-format-goal-compete'));

    expect(screen.getByText('Dere bør prøve')).toBeTruthy();
    const card = screen.getByTestId('create-format-recommended');
    expect(card).toHaveTextContent(textPart('Matchplay'));
    expect(card).toHaveTextContent(
      textPart('Én mot én, hull for hull. Når dere er like gode, blir det jevnt helt inn på siste green.'),
    );
    // Stableford står først blant de andre.
    expect(screen.getByTestId('create-format-stableford')).toBeTruthy();
  });

  it('et forslag antallet tar bort, står som en linje på kortet', async () => {
    (fetchFormatCatalog as jest.Mock).mockResolvedValueOnce([
      entry('stableford', 'Stableford', true),
      entry('best_ball', 'Best ball'),
      entry('texas_scramble', 'Texas scramble'),
    ]);
    await renderWizard();
    await screen.findByTestId('create-format-questions');
    await setCount(7);
    await openFormatQuestions();
    await fireEvent.press(screen.getByTestId('create-format-level-even'));
    await fireEvent.press(screen.getByTestId('create-format-goal-team'));
    expect(screen.getByTestId('create-format-recommended')).toHaveTextContent(textPart('Texas scramble'));
    expect(screen.getByTestId('create-format-recommended-note')).toHaveTextContent(
      'Best ball går ikke opp med 7 spillere.',
    );
  });

  // #3097 tillegg 5: formatet er én linje i kortet «Spillform». Den viser valgt format,
  // lista åpnes på stedet, og «Usikker? To spørsmål» er en linje over lista som viser
  // svarene. Svarknappene er like store valgt og ikke valgt.
  it('formatet og spørsmålene er sammenfoldede linjer som viser valgt verdi', async () => {
    (fetchFormatCatalog as jest.Mock).mockResolvedValueOnce([
      entry('stableford', 'Stableford', true),
      entry('wolf', 'Wolf'),
      entry('singles_matchplay', 'Matchplay'),
    ]);
    await renderWizard();
    await screen.findByTestId('create-format-questions');
    // Ingenting valgt: linja har plassholder og lista står åpen.
    expect(screen.getByTestId('create-format-value')).toHaveTextContent('Velg spillform');
    expect(screen.getByTestId('create-format-questions-value')).toHaveTextContent('Svar for å få et forslag');
    expect(screen.queryByTestId('create-format-level-even')).toBeNull();

    await fireEvent.press(screen.getByTestId('create-format-questions-line'));
    const fontSizeOf = (testID: string) =>
      StyleSheet.flatten(within(screen.getByTestId(testID)).getByText(/./).props.style).fontSize;
    const heightOf = (testID: string) => StyleSheet.flatten(screen.getByTestId(testID).props.style).minHeight;
    const sameSize = (a: string, b: string) => {
      expect(fontSizeOf(a)).toBeGreaterThan(0);
      expect(fontSizeOf(a)).toBe(fontSizeOf(b));
      expect(heightOf(a)).toBe(heightOf(b));
    };
    sameSize('create-format-level-even', 'create-format-level-uneven');
    await fireEvent.press(screen.getByTestId('create-format-level-even'));
    sameSize('create-format-level-even', 'create-format-level-uneven');
    await fireEvent.press(screen.getByTestId('create-format-goal-compete'));
    await fireEvent.press(screen.getByTestId('create-format-questions-line'));
    expect(screen.getByTestId('create-format-questions-value')).toHaveTextContent('Ganske like · Konkurranse');
    expect(screen.queryByTestId('create-format-level-even')).toBeNull();

    // Valgt format: linja viser navnet, lista er borte, og et trykk åpner den på stedet.
    await fireEvent.press(await screen.findByTestId('create-format-wolf'));
    expect(screen.getByTestId('create-format-value')).toHaveTextContent('Wolf');
    expect(screen.queryByTestId('create-format-singles_matchplay')).toBeNull();
    expect(screen.queryByTestId('create-format-questions')).toBeNull();
    await fireEvent.press(screen.getByTestId('create-format-change'));
    expect(screen.getByTestId('create-format-wolf').props.accessibilityState).toMatchObject({ selected: true });
    expect(screen.getByTestId('create-format-questions')).toBeTruthy();
  });

  it('«Reglene» åpner forklaringen av formatet', async () => {
    await renderWizard();
    await fireEvent.press(await screen.findByTestId('create-format-rules-stableford'));
    const sheet = screen.getByTestId('create-format-rules-sheet');
    expect(sheet).toHaveTextContent(textPart('Du spiller for deg selv og samler poeng på hvert hull.'));
    await fireEvent.press(screen.getByTestId('create-format-rules-sheet-done'));
    expect(screen.queryByTestId('create-format-rules-sheet')).toBeNull();
  });

  // Fire alene; best ball med fire er to mot to med «mot» mellom; ulven mot
  // tre; potten i skins.
  it.each([
    ['stableford', 'Stableford', { dots: 4, versus: false, pill: false }],
    ['best_ball', 'Best ball', { dots: 4, versus: true, pill: false }],
    ['wolf', 'Wolf', { dots: 4, versus: true, pill: false }],
    ['skins', 'Skins', { dots: 4, versus: false, pill: true }],
  ])('prikkfiguren for %s med fire følger nettets regel', async (slug, label, expected) => {
    (fetchFormatCatalog as jest.Mock).mockResolvedValueOnce([entry(slug, label, true)]);
    await renderWizard();
    const card = await screen.findByTestId('create-format-recommended');
    // Figuren er pynt og skjult for skjermleseren, så spørringen tar med det skjulte.
    const hidden = { includeHiddenElements: true };
    expect({
      dots: within(card).queryAllByTestId('create-format-lineup-dot', hidden).length,
      versus: within(card).queryByTestId('create-format-lineup-versus', hidden) !== null,
      pill: within(card).queryByTestId('create-format-lineup-pill', hidden) !== null,
    }).toEqual(expected);
  });

  it('en lagstørrelse som ikke går opp med antallet, er grå og sier hvorfor', async () => {
    (fetchFormatCatalog as jest.Mock).mockResolvedValueOnce([
      entry('stableford', 'Stableford', true),
      entry('texas_scramble', 'Texas scramble'),
    ]);
    await renderWizard();
    await fireEvent.press(await screen.findByTestId('create-format-texas_scramble'));
    // Fire spillere: lag på fire trenger sju (4 og 3).
    await openSetupLine('team-size', 'create-team-size-4');
    const four = screen.getByTestId('create-team-size-4');
    expect(four.props.accessibilityState).toMatchObject({ disabled: true, selected: false });
    expect(screen.getByTestId('create-team-size-4-reason')).toHaveTextContent('trenger 7');
    expect(screen.queryByTestId('create-team-size-2-reason')).toBeNull();
    await fireEvent.press(four);
    expect(screen.getByTestId('create-team-size-4').props.accessibilityState).toMatchObject({ selected: false });

    // Med åtte går alle opp, og hintene er de vanlige.
    await setCount(8);
    expect(screen.queryByTestId('create-team-size-4-reason')).toBeNull();
    expect(screen.getByTestId('create-team-size-4')).toHaveTextContent(textPart('4 spillere'));
  });

  it('stableford i par går ikke opp med tre, og «Par» er grå med grunnen', async () => {
    await renderWizard();
    await screen.findByTestId('create-count');
    await setCount(3);
    await fireEvent.press(await screen.findByTestId('create-format-stableford'));
    expect(screen.getByTestId('create-team-size-2').props.accessibilityState).toMatchObject({ disabled: true });
    expect(screen.getByTestId('create-team-size-2-reason')).toHaveTextContent('Par: går ikke opp med 3');
    await setCount(4);
    expect(screen.queryByTestId('create-team-size-2-reason')).toBeNull();
  });

  it('en klubbturnering har ingen teller, og formatene står under «Vanligst» og «Flere muligheter»', async () => {
    mockClubOptions.value = ONE_CLUB;
    await renderWizard({ atType: true });
    await fireEvent.press(await screen.findByTestId('create-type-klubb'));
    expect(await screen.findByTestId('create-format-stableford')).toBeTruthy();
    expect(screen.queryByTestId('create-count')).toBeNull();
    expect(screen.queryByTestId('create-format-questions')).toBeNull();
    expect(screen.queryByTestId('create-format-recommended')).toBeNull();
    expect(screen.getByText('Vanligst')).toBeTruthy();
    expect(screen.getByText('Flere muligheter')).toBeTruthy();
    expect(screen.getByTestId('create-format-wolf')).toBeTruthy();
  });
});

describe('CreateGame: klubbturnering (#2753)', () => {
  it('en klubbadmin ser Kompis-runde, Klubb-turnering og Cup', async () => {
    mockClubOptions.value = ONE_CLUB;
    await renderWizard({ atType: true });
    expect(await screen.findByTestId('create-type-klubb')).toBeTruthy();
    expect(screen.getByTestId('create-type-kompis')).toBeTruthy();
    expect(screen.getByTestId('create-type-cup')).toBeTruthy();
  });

  it('med én klubb er den valgt, lista er medlemmene, og runden publiseres uten spillere', async () => {
    mockClubOptions.value = ONE_CLUB;
    (fetchFormatCatalog as jest.Mock).mockClear();
    publishGameMock.mockResolvedValueOnce({ ok: true, gameId: 'club-game' });
    const { navigation } = await renderWizard({ atType: true });

    await fireEvent.press(await screen.findByTestId('create-type-klubb'));
    expect(fetchFormatCatalog).toHaveBeenLastCalledWith('klubb');
    expect(screen.getByTestId('create-club-club-a').props.accessibilityState).toMatchObject({ selected: true });

    await fireEvent.press(await screen.findByTestId('create-format-stableford'));
    await fireEvent.press(screen.getByTestId('create-next'));
    await fireEvent.press(await screen.findByTestId('create-course-course-1'));
    await fireEvent.press(screen.getByTestId('create-tee-tee-1'));
    await fireEvent.press(screen.getByTestId('create-next'));

    // Spillersteget: medlemmene, du med, ingen valgt, og ingen fast rad for deg.
    expect(screen.getByTestId('create-roster-club')).toBeTruthy();
    expect(screen.getByTestId('create-player-p5').props.accessibilityState).toMatchObject({ selected: false });
    expect(screen.getByTestId('create-player-me').props.accessibilityState).toMatchObject({ selected: false });
    expect(screen.queryByText('Du er alltid med')).toBeNull();
    expect(screen.queryByTestId('create-player-p2')).toBeNull();
    expect(screen.queryByTestId('create-roster-fit')).toBeNull();
    // #2840 del 4: klubbturneringen har ikke påmeldingsvalget (#643).
    expect(screen.queryByTestId('create-registration')).toBeNull();

    await fireEvent.press(screen.getByTestId('create-next'));
    // #3097 PR 2: Spillere-raden på «Klar?». En klubbturnering har ikke
    // påmeldingsvalget, så raden sier bare antallet, som på nettet.
    expect(screen.getByTestId('ready-row-players')).toHaveTextContent(rowPart('Spillere', '0 spillere'));
    expect(screen.getByTestId('ready-row-players')).not.toHaveTextContent(textPart('Privat'));
    // #2460: en klubbturnering gjentas aldri (canRepeatWeekly).
    expect(screen.queryByTestId('create-repeat-weekly')).toBeNull();
    await fireEvent.press(screen.getByTestId('create-publish'));

    const [draft] = publishGameMock.mock.calls.at(-1)!;
    expect(draft.groupId).toBe('club-a');
    expect(draft.players).toEqual([]);
    expect(navigation.replace).toHaveBeenCalledWith('GameReady', { gameId: 'club-game' });
    // Kallene lekker ellers til neste test, som teller dem.
    publishGameMock.mockClear();
  });

  it('en arrangør som ikke spiller, får ingen merknad om egen profil', async () => {
    mockClubOptions.value = ONE_CLUB;
    fetchOwnProfileMock.mockResolvedValue({ ...mockProfile, profileCompletedAt: null });
    try {
      await renderWizard({ atType: true });
      await fireEvent.press(await screen.findByTestId('create-type-klubb'));
      await fireEvent.press(await screen.findByTestId('create-format-stableford'));
      await fireEvent.press(screen.getByTestId('create-next'));
      await fireEvent.press(await screen.findByTestId('create-course-course-1'));
      await fireEvent.press(screen.getByTestId('create-tee-tee-1'));
      await fireEvent.press(screen.getByTestId('create-next'));
      await fireEvent.press(screen.getByTestId('create-next'));
      expect(screen.getByTestId('ready-row-players')).not.toHaveTextContent(textPart('venter på profil'));
      expect(screen.queryByTestId('create-warning-profile')).toBeNull();

      // Velger arrangøren seg selv, gjelder sperren, og merknaden står.
      await pressBack();
      await fireEvent.press(screen.getByTestId('create-player-me'));
      await fireEvent.press(screen.getByTestId('create-next'));
      // Nettets «1 venter på profil» (`wizard.ready.checklist.pendingProfiles`).
      expect(screen.getByTestId('ready-row-players')).toHaveTextContent(rowPart('Spillere', '1 spiller · 1 venter på profil'));
      expect(screen.getByTestId('create-warning-profile')).toBeTruthy();
    } finally {
      fetchOwnProfileMock.mockResolvedValue(mockProfile);
    }
  });

  it('med flere klubber venter «Neste» på et valg, og lista følger klubben', async () => {
    mockClubOptions.value = TWO_CLUBS;
    await renderWizard({ atType: true });
    await fireEvent.press(await screen.findByTestId('create-type-klubb'));
    await fireEvent.press(await screen.findByTestId('create-format-stableford'));

    expect(screen.getByTestId('create-next').props.accessibilityState).toMatchObject({ disabled: true });
    expect(screen.getByTestId('create-next-hint').props.children).toBe('Velg klubben først');

    await fireEvent.press(screen.getByTestId('create-club-club-b'));
    expect(screen.getByTestId('create-next').props.accessibilityState).toMatchObject({ disabled: false });
    await fireEvent.press(screen.getByTestId('create-next'));
    await fireEvent.press(await screen.findByTestId('create-course-course-1'));
    await fireEvent.press(screen.getByTestId('create-tee-tee-1'));
    await fireEvent.press(screen.getByTestId('create-next'));
    expect(screen.getByTestId('create-player-p6')).toBeTruthy();
    expect(screen.queryByTestId('create-player-p5')).toBeNull();
  });

  it('typebytte nullstiller formatet og spillerlista, navnet står', async () => {
    mockClubOptions.value = ONE_CLUB;
    await renderWizard({ atType: true });
    await fireEvent.press(await screen.findByTestId('create-type-kompis'));
    await goToReady('stableford');
    // #3097 PR 2: navnet står på invitasjonskortet på «Klar?».
    await fireEvent.changeText(screen.getByTestId('create-name'), 'Klubbkvelden');

    for (let i = 0; i < 4; i++) await pressBack();
    await fireEvent.press(screen.getByTestId('create-type-klubb'));

    // Formatet er nullstilt: lista står åpen, uten noe valgt og uten «Neste».
    expect(screen.queryByTestId('create-format-chosen')).toBeNull();
    expect(screen.queryByTestId('create-next')).toBeNull();
    expect(screen.getByTestId('create-format-stableford').props.accessibilityState).toMatchObject({ selected: false });
    await fireEvent.press(screen.getByTestId('create-format-stableford'));
    // Bane (står), spillere (klubbens lista kan stå tom), «Klar?».
    for (let i = 0; i < 3; i++) await fireEvent.press(screen.getByTestId('create-next'));
    expect(screen.getByTestId('create-name').props.value).toBe('Klubbkvelden');
  });
});

describe('CreateGame: de nye formatene (#2753 D3)', () => {
  it('Patsome viser segmentene, tar tellemåten og fordeler i lag', async () => {
    (fetchFormatCatalog as jest.Mock).mockResolvedValueOnce([
      { slug: 'patsome', label: 'Patsome', iconKey: 'patsome', isPrimary: false, sortOrder: 50 },
    ]);
    publishGameMock.mockResolvedValueOnce({ ok: true, gameId: 'patsome-game' });
    // #3097 PR 5: steg 4 sperrer under fire (nettets `patsomeUnderMin`), så lista får to til.
    fetchRosterCandidatesMock.mockResolvedValueOnce([
      ...mockCandidates,
      { id: 'p4', name: 'Per Pe', nickname: null, hcpIndex: 15, gender: 'mens', level: 'normal', pending: false },
    ]);
    await renderWizard();
    await fireEvent.press(await screen.findByTestId('create-format-patsome'));

    // #3097 PR 3: oppsettet står på steg 2, under det valgte formatet.
    expect(screen.getByTestId('create-patsome-Hull 1–6')).toBeTruthy();
    await openSetupLine('patsome-scoring', 'create-patsome-net');
    expect(screen.getByTestId('create-patsome-net').props.accessibilityState).toMatchObject({ selected: true });
    await fireEvent.press(screen.getByTestId('create-patsome-gross'));

    await fireEvent.press(screen.getByTestId('create-next'));
    await fireEvent.press(await screen.findByTestId('create-course-course-1'));
    await fireEvent.press(screen.getByTestId('create-tee-tee-1'));
    await fireEvent.press(screen.getByTestId('create-next'));

    // To er for få: brettet går til lagene, men «Neste» der er grå med nettets linje.
    await fireEvent.press(await screen.findByTestId('create-player-p2'));
    await assignTeam('me', 1);
    await assignTeam('p2', 1);
    expect(screen.getByTestId('create-next').props.accessibilityState).toMatchObject({ disabled: true });
    expect(screen.getByTestId('create-next-hint')).toHaveTextContent('Mangler: minst 2 spillere til');
    await pressBack();
    await fireEvent.press(screen.getByTestId('create-player-p3'));
    await fireEvent.press(screen.getByTestId('create-player-p4'));
    await assignTeam('p3', 2);
    await assignTeam('p4', 2);
    await fireEvent.press(screen.getByTestId('create-next'));
    await fireEvent.press(screen.getByTestId('create-publish'));

    const [draft] = publishGameMock.mock.calls.at(-1)!;
    expect(draft.gameMode).toBe('patsome');
    expect(draft.setup).toMatchObject({ patsomeScoring: 'gross' });
    expect(draft.players.map((p: { teamNumber: number | null }) => p.teamNumber)).toEqual([1, 1, 2, 2]);
    publishGameMock.mockClear();
  });
});

describe('CreateGame: scramble og shamble (#2753 D3b)', () => {
  it('Texas: lagstørrelse, lag-handicap i snitt-prosent, og lagene', async () => {
    (fetchFormatCatalog as jest.Mock).mockResolvedValueOnce([
      { slug: 'texas_scramble', label: 'Texas scramble', iconKey: 't', isPrimary: false, sortOrder: 10 },
    ]);
    publishGameMock.mockResolvedValueOnce({ ok: true, gameId: 'texas-game' });
    await renderWizard();
    // Åtte går opp i lag på fire, så nettets standard står.
    await screen.findByTestId('create-count');
    await setCount(8);
    await fireEvent.press(await screen.findByTestId('create-format-texas_scramble'));

    // Nettets standard: firemannslag, 40 av snittet = 10 % av summen.
    expect(screen.getByTestId('create-setup-value-team-size')).toHaveTextContent('4-mann');
    await openSetupLine('team-size', 'create-team-size-4');
    expect(screen.getByTestId('create-team-size-4').props.accessibilityState).toMatchObject({ selected: true });
    // Artboardets 10 pt luft på sidene, så «Tremannslag» står på én linje.
    expect(StyleSheet.flatten(screen.getByTestId('create-team-size-3').props.style)).toMatchObject({
      paddingHorizontal: 10,
    });
    // iOS tegner Fraunces bredere enn tegningen: tittelen krymper heller enn å dele ordet.
    expect(screen.getByText('Tremannslag').props).toMatchObject({ numberOfLines: 1, adjustsFontSizeToFit: true });
    // #3097 PR 2: lag-handicapet står i Handicap-arket på «Klar?».
    expect(screen.queryByTestId('create-team-hcp-ngf')).toBeNull();
    await fireEvent.press(screen.getByTestId('create-team-size-2'));

    await fireEvent.press(screen.getByTestId('create-next'));
    await fireEvent.press(await screen.findByTestId('create-course-course-1'));
    await fireEvent.press(screen.getByTestId('create-tee-tee-1'));
    await fireEvent.press(screen.getByTestId('create-next'));
    await fireEvent.press(await screen.findByTestId('create-player-p2'));
    await assignTeam('me', 1);
    await assignTeam('p2', 1);
    // Laget er fullt med to: lag 1 tar ikke en tredje.
    await pressBack();
    await fireEvent.press(screen.getByTestId('create-player-p3'));
    await openTeamsScreen();
    await fireEvent.press(screen.getByTestId('create-team-tile-p3'));
    expect(screen.queryByTestId('create-team-move-1')).toBeNull();
    expect(screen.getByTestId('create-team-move-2')).toBeTruthy();
    await pressBack();
    await fireEvent.press(screen.getByTestId('create-player-p3'));
    await openTeamsScreen();
    await fireEvent.press(screen.getByTestId('create-next'));

    // #3002 (F23): Texas starter på Netto og «Standard», uten tallfelt.
    // #3097 tillegg 5: feltene står bak «Vis avanserte innstillinger», ikke i et ark.
    await openAdvanced();
    expect(screen.getByTestId('create-team-hcp-ngf').props.accessibilityState).toMatchObject({ selected: true });
    expect(screen.queryByTestId('create-team-hcp')).toBeNull();
    await fireEvent.press(screen.getByTestId('create-team-hcp-pct'));
    expect(screen.getByTestId('create-team-hcp').props.placeholder).toBe('50');
    await fireEvent.changeText(screen.getByTestId('create-team-hcp'), '60');
    expect(screen.getByTestId('create-team-hcp-sum').props.children).toBe(
      'Valget ditt tilsvarer 30\u00a0% av summen av banehandicapene.',
    );
    // «60 % av lagets snitt»: «Egen prosent» er valgt og feltet har 60.
    expect(screen.getByTestId('create-team-hcp-pct').props.accessibilityState).toMatchObject({ selected: true });
    expect(screen.getByTestId('create-team-hcp').props.value).toBe('60');
    await fireEvent.press(screen.getByTestId('create-publish'));

    const [draft] = publishGameMock.mock.calls.at(-1)!;
    expect(draft.gameMode).toBe('texas_scramble');
    expect(draft.setup).toMatchObject({ teamSize: 2, teamHandicapSumPct: 30, teamHandicapRule: 'pct' });
    publishGameMock.mockClear();
  });

  // #2479: navnefeltet på lagkortet. Et navn på to tegn holder «Neste» grått med
  // nettets linje; et godt navn går med i utkastet.
  it('#2479: lagnavnet på kortet sjekkes før «Neste» og går med til publiseringen', async () => {
    (fetchFormatCatalog as jest.Mock).mockResolvedValueOnce([
      { slug: 'texas_scramble', label: 'Texas scramble', iconKey: 't', isPrimary: false, sortOrder: 10 },
    ]);
    publishGameMock.mockResolvedValueOnce({ ok: true, gameId: 'texas-game' });
    await renderWizard();
    await screen.findByTestId('create-count');
    await setCount(8);
    await fireEvent.press(await screen.findByTestId('create-format-texas_scramble'));
    await openSetupLine('team-size', 'create-team-size-2');
    await fireEvent.press(screen.getByTestId('create-team-size-2'));
    await fireEvent.press(screen.getByTestId('create-next'));
    await fireEvent.press(await screen.findByTestId('create-course-course-1'));
    await fireEvent.press(screen.getByTestId('create-tee-tee-1'));
    await fireEvent.press(screen.getByTestId('create-next'));
    await fireEvent.press(await screen.findByTestId('create-player-p2'));
    await assignTeam('me', 1);
    await assignTeam('p2', 1);

    await fireEvent.changeText(screen.getByTestId('create-team-name-1'), 'Ab');
    expect(screen.getByTestId('create-next-hint')).toHaveTextContent('Et lagnavn må ha minst 3 tegn.');
    expect(screen.getByTestId('create-next').props.accessibilityState).toMatchObject({ disabled: true });
    // Et navn på et lag uten spillere stopper ingenting.
    await fireEvent.changeText(screen.getByTestId('create-team-name-1'), 'Slicerne');
    await fireEvent.changeText(screen.getByTestId('create-team-name-2'), 'X');
    expect(screen.queryByTestId('create-next-hint')).toBeNull();

    await fireEvent.press(screen.getByTestId('create-next'));
    await fireEvent.press(screen.getByTestId('create-publish'));
    const [draft] = publishGameMock.mock.calls.at(-1)!;
    expect(draft.teamNames).toEqual({ 1: 'Slicerne', 2: 'X' });
    publishGameMock.mockClear();
  });

  // #2479 (evaluator): the names belong to the teams. When the format or the
  // team size resets the teams, the names go too, so an old name never blocks
  // «Neste» or lands on a team in another format (singles has no field at all).
  it('#2479: et nytt format nullstiller lagnavnene sammen med lagene', async () => {
    (fetchFormatCatalog as jest.Mock).mockResolvedValueOnce([
      { slug: 'texas_scramble', label: 'Texas scramble', iconKey: 't', isPrimary: false, sortOrder: 10 },
      { slug: 'best_ball', label: 'Best ball', iconKey: 'b', isPrimary: false, sortOrder: 20 },
    ]);
    await renderWizard();
    await screen.findByTestId('create-count');
    await setCount(8);
    await fireEvent.press(await screen.findByTestId('create-format-texas_scramble'));
    await openSetupLine('team-size', 'create-team-size-2');
    await fireEvent.press(screen.getByTestId('create-team-size-2'));
    await fireEvent.press(screen.getByTestId('create-next'));
    await fireEvent.press(await screen.findByTestId('create-course-course-1'));
    await fireEvent.press(screen.getByTestId('create-tee-tee-1'));
    await fireEvent.press(screen.getByTestId('create-next'));
    await fireEvent.press(await screen.findByTestId('create-player-p2'));
    await assignTeam('me', 1);
    await assignTeam('p2', 1);
    await fireEvent.changeText(screen.getByTestId('create-team-name-1'), 'Ab');
    expect(screen.getByTestId('create-next-hint')).toHaveTextContent('Et lagnavn må ha minst 3 tegn.');

    // Tilbake til formatet (lagskjermen, velgeren, banen), og best ball i stedet.
    await pressBack();
    await pressBack();
    await pressBack();
    await fireEvent.press(screen.getByTestId('create-format-change'));
    await fireEvent.press(await screen.findByTestId('create-format-best_ball'));
    await fireEvent.press(screen.getByTestId('create-next'));
    await fireEvent.press(screen.getByTestId('create-next'));
    await assignTeam('me', 1);
    await assignTeam('p2', 1);
    expect(screen.getByTestId('create-team-name-1').props.value).toBe('');
    expect(screen.queryByTestId('create-next-hint')).toBeNull();
  });

  it('Texas: ny lagstørrelse nullstiller lagene, spillerne står', async () => {
    (fetchFormatCatalog as jest.Mock).mockResolvedValueOnce([
      { slug: 'texas_scramble', label: 'Texas scramble', iconKey: 't', isPrimary: false, sortOrder: 10 },
    ]);
    await renderWizard();
    await screen.findByTestId('create-count');
    await setCount(8);
    await fireEvent.press(await screen.findByTestId('create-format-texas_scramble'));
    await openSetupLine('team-size', 'create-team-size-2');
    await fireEvent.press(screen.getByTestId('create-team-size-2'));
    await fireEvent.press(screen.getByTestId('create-next'));
    await fireEvent.press(await screen.findByTestId('create-course-course-1'));
    await fireEvent.press(screen.getByTestId('create-tee-tee-1'));
    await fireEvent.press(screen.getByTestId('create-next'));
    await fireEvent.press(await screen.findByTestId('create-player-p2'));
    await assignTeam('me', 1);
    await assignTeam('p2', 1);
    expect(screen.getByTestId('create-team-card-1')).toHaveTextContent(/Ada/);

    // Tilbake til steg 2 (lagskjermen, velgeren, banen): firemannslag i stedet for par.
    await pressBack();
    await pressBack();
    await pressBack();
    await openSetupLine('team-size', 'create-team-size-4');
    await fireEvent.press(screen.getByTestId('create-team-size-4'));
    await fireEvent.press(screen.getByTestId('create-next'));
    await fireEvent.press(screen.getByTestId('create-next'));

    // Spillerne står, uten lag.
    expect((await screen.findByTestId('create-player-p2')).props.accessibilityState).toMatchObject({ checked: true });
    expect(screen.getByTestId('create-next')).toHaveTextContent('Neste: lagene');
    // To spillere fyller ikke et firemannslag: lagskjermen har bare tee per spiller.
    await openTeamsScreen();
    expect(screen.queryByTestId('create-team-card-1')).toBeNull();
    expect(screen.getByTestId('create-tee-per-player')).toBeTruthy();
  });

  it('Shamble: champagne viser antallet, brutto skjuler andelen', async () => {
    (fetchFormatCatalog as jest.Mock).mockResolvedValueOnce([
      { slug: 'shamble', label: 'Shamble / Champagne Scramble', iconKey: 's', isPrimary: false, sortOrder: 20 },
    ]);
    await renderWizard();
    // Shamble går ikke opp med fire (to lag på minst tre).
    await screen.findByTestId('create-count');
    await setCount(8);
    await fireEvent.press(await screen.findByTestId('create-format-shamble'));

    await openSetupLine('shamble-size', 'create-shamble-size-4');
    expect(screen.getByTestId('create-shamble-size-4').props.accessibilityState).toMatchObject({ selected: true });
    expect(screen.queryByTestId('create-shamble-count-3')).toBeNull();
    expect(screen.getByTestId('create-shamble-allowance')).toBeTruthy();
    await openSetupLine('shamble-variant', 'create-shamble-variant-champagne');
    await fireEvent.press(screen.getByTestId('create-shamble-variant-champagne'));
    await openSetupLine('shamble-count', 'create-shamble-count-3');
    await fireEvent.press(screen.getByTestId('create-shamble-count-3'));
    expect(screen.getByTestId('create-shamble-count-3').props.accessibilityState).toMatchObject({ selected: true });
    await openSetupLine('shamble-scoring', 'create-shamble-gross');
    await fireEvent.press(screen.getByTestId('create-shamble-gross'));
    expect(screen.queryByTestId('create-shamble-allowance')).toBeNull();
  });
});

const TEXAS_AND_STABLEFORD = [
  { slug: 'texas_scramble', label: 'Texas scramble', iconKey: 't', isPrimary: false, sortOrder: 1 },
  { slug: 'stableford', label: 'Stableford', iconKey: 'flag', isPrimary: true, sortOrder: 2 },
];

/** Fra formatsteget til spillersteget. Første gang velges bane og tee; de står etterpå. */
async function formatToPlayers(slug: string, { pickCourse = true }: { pickCourse?: boolean } = {}) {
  await fireEvent.press(await screen.findByTestId(`create-format-${slug}`));
  await fireEvent.press(screen.getByTestId('create-next'));
  if (pickCourse) {
    await fireEvent.press(await screen.findByTestId('create-course-course-1'));
    await fireEvent.press(screen.getByTestId('create-tee-tee-1'));
  }
  await fireEvent.press(screen.getByTestId('create-next'));
}

describe('CreateGame: påmeldingen i en kompisrunde (#2840 del 4)', () => {
  afterEach(() => publishGameMock.mockClear());

  // #3097 tillegg 5: brettet ligger over innholdet, så ingenting står bak det.
  it('innholdet får bunnpolstring lik brettets høyde, også når brettet vokser', async () => {
    await renderWizard();
    await formatToPlayers('stableford');
    const padding = () => StyleSheet.flatten(screen.getByTestId('create-screen').props.contentContainerStyle).paddingBottom;
    const layout = (height: number) => ({ nativeEvent: { layout: { x: 0, y: 0, width: 390, height } } });
    expect(StyleSheet.flatten(screen.getByTestId('player-tray').props.style).position).toBe('absolute');
    await fireEvent(screen.getByTestId('player-tray'), 'layout', layout(148));
    expect(padding()).toBe(148);
    // Hintet under knappen gjør brettet høyere.
    await fireEvent(screen.getByTestId('player-tray'), 'layout', layout(171));
    expect(padding()).toBe(171);
  });

  it('brettet står fast bare når det er plass (#3044)', async () => {
    await renderWizard();
    await formatToPlayers('stableford');
    await expectBarFollowsTheRule({ area: 'create-area', scroll: 'create-screen', bar: 'player-tray' });
  });

  // #3097 tillegg 5, punkt 12. Brettet er `position: absolute` nederst i veiviserens
  // rot. På Android krymper KeyboardInset roten til rett over tastaturet, så
  // brettet (≈150 dp) la seg over de nederste dp-ene av rullefeltet, akkurat der
  // Android ruller det fokuserte feltet til. Gjesteskjemaet sto under brettet.
  describe('brettet og tastaturet', () => {
    type Listener = () => void;
    function captureKeyboard() {
      const listeners: Record<string, Listener[]> = {};
      const spy = jest.spyOn(Keyboard, 'addListener').mockImplementation(((event: string, cb: Listener) => {
        (listeners[event] ??= []).push(cb);
        return { remove: () => undefined };
      }) as unknown as typeof Keyboard.addListener);
      const fire = (event: string) => act(async () => (listeners[event] ?? []).forEach((cb) => cb()));
      return { fire, spy };
    }
    const padding = () => StyleSheet.flatten(screen.getByTestId('create-screen').props.contentContainerStyle).paddingBottom;
    const layout = (height: number) => ({ nativeEvent: { layout: { x: 0, y: 0, width: 390, height } } });

    it('på Android står brettet ikke over skjemaet mens tastaturet er oppe', async () => {
      const os = jest.replaceProperty(Platform, 'OS', 'android');
      const { fire, spy } = captureKeyboard();
      try {
        await renderWizard();
        await formatToPlayers('stableford');
        await fireEvent(screen.getByTestId('player-tray'), 'layout', layout(148));
        expect(padding()).toBe(148);

        await fire('keyboardDidShow');
        expect(screen.queryByTestId('player-tray')).toBeNull();
        // Ingen ekstra «Neste» i innholdet: veien videre er brettet, og det er tilbake med tastaturet ned.
        expect(screen.queryByTestId('create-next')).toBeNull();
        // Rullefeltet har bare vanlig luft under, så feltet kan rulles opp over tastaturet.
        expect(padding()).toBe(20);

        await fire('keyboardDidHide');
        expect(screen.getByTestId('player-tray')).toBeTruthy();
        expect(padding()).toBe(148);
      } finally {
        spy.mockRestore();
        os.restore();
      }
    });

    it('på iOS blir brettet stående: tastaturet dekker det, og luften rulles av iOS selv', async () => {
      const os = jest.replaceProperty(Platform, 'OS', 'ios');
      const { fire, spy } = captureKeyboard();
      try {
        await renderWizard();
        await formatToPlayers('stableford');
        await fireEvent(screen.getByTestId('player-tray'), 'layout', layout(148));

        await fire('keyboardWillShow');
        expect(screen.getByTestId('player-tray')).toBeTruthy();
        expect(padding()).toBe(148);
      } finally {
        spy.mockRestore();
        os.restore();
      }
    });
  });

  it('tre valg, bryteren bare under godkjenning, og ingen «Hva melder man på?» uten lag', async () => {
    publishGameMock.mockResolvedValueOnce({ ok: true, gameId: 'g-approval' });
    await renderWizard();
    await formatToPlayers('stableford');

    expect(screen.getByText('Hvordan får dere spillere?')).toBeTruthy();
    // Linja viser det valgte kortet, og de tre kortene står bak et trykk.
    expect(screen.getByTestId('create-registration-value')).toHaveTextContent('Jeg velger dem nå');
    expect(screen.queryByTestId('create-registration-open')).toBeNull();
    await fireEvent.press(screen.getByTestId('create-registration-line'));
    for (const mode of ['invite_only', 'manual_approval', 'open']) {
      expect(screen.getByTestId(`create-registration-${mode}`)).toBeTruthy();
    }
    expect(screen.getByTestId('create-registration-invite_only').props.accessibilityState).toMatchObject({
      selected: true,
    });
    expect(screen.queryByTestId('create-registration-what')).toBeNull();
    expect(screen.queryByTestId('create-registration-friends')).toBeNull();
    expect(screen.getByTestId('create-players-heading').props.children).toBe('Hvem spiller?');

    await pickRegistration('manual_approval');
    expect(screen.getByText('Slipp venner direkte inn')).toBeTruthy();
    expect(screen.getByTestId('create-players-heading').props.children).toBe(
      'Vil du legge inn noen nå? Lista kan stå tom.',
    );
    // Uten lag står du på lista som før.
    expect(screen.getByTestId('create-player-me')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('create-registration-friends-switch'));

    await pickRegistration('open');
    expect(screen.queryByTestId('create-registration-friends')).toBeNull();
    await pickRegistration('manual_approval');

    await fireEvent.press(screen.getByTestId('create-next'));
    // #3097 PR 3: én valgt av «Dere er 4» gir nettets gule rad, og påmeldingen står foran setningen (#3209).
    const playersRow = screen.getByTestId('ready-row-players');
    expect(playersRow).toHaveTextContent(
      rowPart('Spillere', 'Du godkjenner påmeldinger · 1 av 4. Du kan legge til flere senere.'),
    );
    expect(playersRow.props.accessibilityLabel).toMatch(/^Merk: Spillere/);
    await fireEvent.press(screen.getByTestId('create-publish'));
    const [draft] = publishGameMock.mock.calls.at(-1)!;
    expect(draft).toMatchObject({
      registrationMode: 'manual_approval',
      registrationType: 'solo',
      letFriendsSkipGate: true,
    });
    expect(draft.players.map((p) => p.userId)).toEqual(['me']);
  });

  // #3097 PR 2: «Plasser og frist» på «Klar?», bare ved åpen påmelding og godkjenning.
  it('åpen påmelding: plassene telles med nettets steg, og ventelista står på', async () => {
    publishGameMock.mockResolvedValueOnce({ ok: true, gameId: 'g-seats' });
    await renderWizard();
    await formatToPlayers('stableford');
    await pickRegistration('open');
    await fireEvent.press(screen.getByTestId('create-next'));

    expect(screen.getByTestId('seats-and-deadline')).toHaveTextContent(textPart('Ingen grense'));
    expect(screen.getByTestId('seats-value')).toHaveTextContent('–');
    expect(screen.getByTestId('seats-less').props.accessibilityState).toMatchObject({ disabled: true });
    await fireEvent.press(screen.getByTestId('seats-more'));
    await fireEvent.press(screen.getByTestId('seats-more'));
    await fireEvent.press(screen.getByTestId('seats-less'));
    // Første trykk gir nettets start (16), så ett opp og ett ned.
    expect(screen.getByTestId('seats-value')).toHaveTextContent(String(CAP_START));
    expect(screen.getByTestId('seats-and-deadline')).toHaveTextContent(textPart('4 flights à 4'));
    expect(screen.getByTestId('waitlist-toggle')).toBeTruthy();
    expect(screen.getByTestId('deadline-value')).toHaveTextContent('Ingen frist');
    await fireEvent.press(screen.getByTestId('create-publish'));

    const [draft] = publishGameMock.mock.calls.at(-1)!;
    expect(draft).toMatchObject({ registrationMode: 'open', registrationCap: CAP_START, waitlistEnabled: true, signupDeadlineAt: null });
  });

  // #3097 PR 2: et antall formatet ikke spilles med, er en gul rad med setningen
  // i stedet for antallet (nettets `playersRowParts`). Den stopper ikke knappen.
  // #3097 PR 5: som på nettet stopper et feil antall «Neste» på steg 4, med
  // nettets «Mangler: …» (`stepFourPlayers`).
  it('feil antall for formatet gjør «Neste» grå med nettets linje', async () => {
    await renderWizard();
    await formatToPlayers('wolf');
    expect(screen.getByTestId('create-next').props.accessibilityState).toMatchObject({ disabled: true });
    expect(screen.getByTestId('create-next-hint')).toHaveTextContent('Mangler: 2 spillere til (minst 3)');
    await fireEvent.press(screen.getByTestId('create-player-p2'));
    await fireEvent.press(screen.getByTestId('create-player-p3'));
    expect(screen.getByTestId('create-next').props.accessibilityState).not.toMatchObject({ disabled: true });
    expect(screen.queryByTestId('create-next-hint')).toBeNull();
  });

  // #3097 PR 3: «Dere er N» fra steg 2, som nettets `readyChecklist`.
  it('færre valgt enn «Dere er 4» gir en gul rad med nettets setning; like mange er grønn', async () => {
    await renderWizard();
    await goToReady('stableford');
    const row = screen.getByTestId('ready-row-players');
    expect(row).toHaveTextContent(rowPart('Spillere', 'Privat · 2 av 4. Du kan legge til flere senere.'));
    expect(row.props.accessibilityLabel).toMatch(/^Merk: Spillere/);
    // Den stopper ikke knappen.
    expect(screen.getByTestId('create-publish').props.accessibilityState?.disabled).toBeFalsy();

    // Tilbake til steg 2: to spillere, som lista. Raden blir grønn med antallet.
    await pressBack();
    await pressBack();
    await pressBack();
    await setCount(2);
    for (let i = 0; i < 3; i++) await fireEvent.press(screen.getByTestId('create-next'));
    expect(screen.getByTestId('ready-row-players')).toHaveTextContent(rowPart('Spillere', '2 spillere · Privat'));
    expect(screen.getByTestId('ready-row-players').props.accessibilityLabel).toMatch(/^I orden: Spillere/);
  });

  // #3097 PR 2: en passert tee-off stopper knappen, som nettets `canPublish`.
  // #3097 PR 4: hjulet tar ikke en passert tid, så tiden passerer mens
  // arrangøren står på spillersteget.
  it('en passert tee-off gjør Tee-off-raden rød og knappen grå', async () => {
    // Midt på dagen: testen velger «i dag» og legger på ti minutter. Med ekte
    // klokke passerte det midnatt i CI etter 23.50 UTC, og tiden havnet i fortiden.
    const start = new Date().setUTCHours(12, 0, 0, 0);
    const clock = jest.spyOn(Date, 'now').mockReturnValue(start);
    try {
      await renderWizard();
      await fireEvent.press(await screen.findByTestId('create-format-stableford'));
      await fireEvent.press(screen.getByTestId('create-next'));
      await fireEvent.press(await screen.findByTestId('create-course-course-1'));
      await fireEvent.press(screen.getByTestId('create-tee-tee-1'));
      // #3097 tillegg 5: tee-off-linja er sammenfoldet til den åpnes.
      await fireEvent.press(screen.getByTestId('create-teeoff-line'));
      await fireEvent.press(screen.getByTestId('create-teeoff-today'));
      await fireEvent.press(screen.getByTestId('create-teeoff-time'));
      await fireEvent(screen.getByTestId('create-teeoff-wheel'), 'valueChange', {}, new Date(start + 10 * 60 * 1000));
      await fireEvent.press(screen.getByTestId('create-next'));
      clock.mockReturnValue(start + 60 * 60 * 1000);
      await fireEvent.press(screen.getByTestId('create-next'));

      const row = screen.getByTestId('ready-row-teeOff');
      expect(row.props.accessibilityLabel).toMatch(/^Ikke klar: Tee-off/);
      expect(row).toHaveTextContent(textPart(READY_TEXT.teeOffPast));
      expect(screen.getByTestId('create-publish').props.accessibilityState).toMatchObject({ disabled: true });
      expect(screen.getByTestId('create-publish-missing')).toHaveTextContent(READY_TEXT.teeOffPast);

      // «Endre» på raden går til steget med banen og tiden, der linja sier fra og
      // «Neste» venter (nettets `step3TeeOffPast`).
      await fireEvent.press(row);
      // Linja er sammenfoldet, men verdien står rød; åpne den for feillinja.
      await fireEvent.press(screen.getByTestId('create-teeoff-line'));
      expect(screen.getByTestId('create-teeoff-past')).toBeTruthy();
      expect(screen.getByTestId('create-next').props.accessibilityState).toMatchObject({ disabled: true });
      expect(screen.getByTestId('create-next-hint').props.children).toBe(
        'Rett tee-off-tiden. Den kan ikke være i fortiden.',
      );
    } finally {
      clock.mockRestore();
    }
  });

  // #3097 tillegg 5, punkt 8 (`Nyttspill-5-klar`): sammendraget er ett kort med en rad per valg.
  it('«Klar?» viser valgene som rader i ett kort, og et trykk på en rad tar deg til radens steg', async () => {
    await renderWizard();
    await goToReady('stableford');

    // Radene i tegningens rekkefølge, hver med valgt verdi til høyre.
    const rows = ['format', 'course', 'tee', 'teeOff', 'players'];
    const card = screen.getByTestId('ready-checklist');
    for (const key of rows) expect(card).toContainElement(screen.getByTestId(`ready-row-${key}`));
    expect(screen.getByTestId('ready-row-format')).toHaveTextContent(rowPart('Format', 'Stableford'));
    expect(screen.getByTestId('ready-row-course')).toHaveTextContent(rowPart('Bane', 'Losby Golfklubb'));
    expect(screen.getByTestId('ready-row-tee')).toHaveTextContent(rowPart('Tee', 'Gul'));
    expect(screen.getByTestId('ready-row-players')).toHaveTextContent(rowPart('Spillere', ''));
    // Publiser-knappen sier hva som publiseres.
    expect(screen.getByTestId('create-publish')).toHaveTextContent(
      /^Publiser — 2 spillere · Stableford · Losby Golfklubb$/,
    );
    // De avanserte feltene er lukket til raden åpnes.
    expect(screen.queryByTestId('create-allowance')).toBeNull();
    await fireEvent.press(screen.getByTestId('create-advanced-toggle'));
    expect(screen.getByTestId('create-allowance-netto').props.accessibilityState).toMatchObject({ selected: true });

    // Et trykk på en rad går til steget den hører til; «Neste» fører tilbake hit.
    await fireEvent.press(screen.getByTestId('ready-row-course'));
    expect(screen.getByTestId('create-step-course')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('create-next'));
    await fireEvent.press(screen.getByTestId('create-next'));
    expect(screen.getByTestId('create-step-summary')).toBeTruthy();

    await fireEvent.press(screen.getByTestId('ready-row-tee'));
    expect(screen.getByTestId('create-step-course')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('create-next'));
    await fireEvent.press(screen.getByTestId('create-next'));

    await fireEvent.press(screen.getByTestId('ready-row-format'));
    expect(screen.getByTestId('create-step-format')).toBeTruthy();
    for (let i = 0; i < 3; i++) await fireEvent.press(screen.getByTestId('create-next'));
    expect(screen.getByTestId('create-step-summary')).toBeTruthy();

    await fireEvent.press(screen.getByTestId('ready-row-players'));
    expect(screen.getByTestId('create-step-players')).toBeTruthy();
  });

  // #2570, #3097 PR 2: bare gjester gir en rød Spillere-rad og grå knapp.
  it('bare gjester i en klubbturnering: rød Spillere-rad med nettets setning, og knappen er grå', async () => {
    mockClubOptions.value = ONE_CLUB;
    await renderWizard({ atType: true });
    await fireEvent.press(await screen.findByTestId('create-type-klubb'));
    await fireEvent.press(await screen.findByTestId('create-format-stableford'));
    await fireEvent.press(screen.getByTestId('create-next'));
    await fireEvent.press(await screen.findByTestId('create-course-course-1'));
    await fireEvent.press(screen.getByTestId('create-tee-tee-1'));
    await fireEvent.press(screen.getByTestId('create-next'));
    await fireEvent.press(await screen.findByTestId('create-guest-card'));
    await fireEvent.changeText(screen.getByTestId('create-guest-form-name'), 'Geir Gjest');
    await fireEvent.changeText(screen.getByTestId('create-guest-form-hcp'), '20');
    await fireEvent.press(screen.getByTestId('create-guest-form-submit'));
    await fireEvent.press(await screen.findByTestId('create-next'));

    const row = screen.getByTestId('ready-row-players');
    expect(row.props.accessibilityLabel).toMatch(/^Ikke klar: Spillere/);
    expect(row).toHaveTextContent(textPart(GUESTS_ONLY_NOTE));
    expect(screen.getByTestId('create-publish').props.accessibilityState).toMatchObject({ disabled: true });

    // «Endre» går tilbake til spillerne.
    await fireEvent.press(row);
    expect(screen.getByTestId('create-step-players')).toBeTruthy();
  });

  // #3174: reglene for lista er `GuestForm.test.tsx` sine. Her låses koblingen til steget.
  it('gjestene fra før: etter den første står skjemaet åpent, og bare den andre tilbys', async () => {
    const { createGuest, fetchEarlierGuests } = require('../data/guests') as Record<string, jest.Mock>;
    createGuest.mockClear();
    // Første svar er tomt, og «+ Gjest» henter på nytt.
    fetchEarlierGuests.mockResolvedValueOnce([]).mockResolvedValueOnce([
      { id: 'anna', name: 'Anna', hcpIndex: 24.6, tee: 'D' },
      { id: 'bo', name: 'Bo', hcpIndex: 18.4, tee: 'M' },
    ]);
    await renderWizard();
    await formatToPlayers('stableford');
    await fireEvent.press(screen.getByTestId('create-guest-card'));
    await fireEvent.press(screen.getByTestId('create-guest-form-earlier-anna'));
    await fireEvent.press(screen.getByTestId('create-guest-form-submit'));
    expect(screen.getByTestId('create-player-anna')).toBeTruthy();
    expect(screen.queryByTestId('create-guest-form-earlier-anna')).toBeNull();
    await fireEvent.press(screen.getByTestId('create-guest-form-earlier-bo'));
    await fireEvent.press(screen.getByTestId('create-guest-form-submit'));
    expect(screen.getByTestId('create-player-bo')).toBeTruthy();
    expect(screen.queryByTestId('create-guest-form')).toBeNull();
    expect(createGuest).not.toHaveBeenCalled();
  });

  it('en gjest har fått konto når du publiserer: meldingen sier hvem når det bare er én gjest', async () => {
    const { fetchEarlierGuests } = require('../data/guests') as Record<string, jest.Mock>;
    fetchEarlierGuests.mockResolvedValueOnce([{ id: 'bo', name: 'Bo', hcpIndex: 18.4, tee: 'M' }]);
    publishGameMock.mockResolvedValueOnce({ ok: false, error: 'not_guest' });
    await renderWizard();
    await formatToPlayers('stableford');
    await fireEvent.press(screen.getByTestId('create-guest-card'));
    await fireEvent.press(screen.getByTestId('create-guest-form-earlier-bo'));
    await fireEvent.press(screen.getByTestId('create-guest-form-submit'));
    await fireEvent.press(screen.getByTestId('create-next'));
    await fireEvent.press(screen.getByTestId('create-publish'));
    expect(await screen.findByTestId('create-error')).toHaveTextContent(
      'Bo har trolig fått egen konto. Ta gjesten ut, og legg til personen som spiller.',
    );
  });

  // #3174: rådet på skjermen er «ta gjesten ut, og legg til personen som spiller». Det må
  // føre fram: lista hentes på nytt, og den som står i den, er ikke en gjest lenger.
  it.each(['kompis', 'klubb'] as const)('%s: gjesten har fått konto, tas ut og legges til som spiller', async (type) => {
    const { fetchEarlierGuests } = require('../data/guests') as Record<string, jest.Mock>;
    fetchEarlierGuests.mockResolvedValueOnce([{ id: 'bo', name: 'Bo', hcpIndex: 18.4, tee: 'M' }]);
    publishGameMock
      .mockResolvedValueOnce({ ok: false, error: 'not_guest' })
      .mockResolvedValueOnce({ ok: true, gameId: 'g-bo' });
    mockClubOptions.value = ONE_CLUB;
    const { navigation } = await renderWizard({ atType: true });
    await fireEvent.press(await screen.findByTestId(`create-type-${type}`));
    await formatToPlayers('stableford');
    if (type === 'klubb') await fireEvent.press(await screen.findByTestId('create-player-me'));
    await fireEvent.press(screen.getByTestId('create-guest-card'));
    await fireEvent.press(screen.getByTestId('create-guest-form-earlier-bo'));
    await fireEvent.press(screen.getByTestId('create-guest-form-submit'));
    await fireEvent.press(screen.getByTestId('create-next'));

    // Bo står i lista fra nå av: veiviseren må hente den på nytt for å vite det.
    fetchRosterCandidatesMock.mockResolvedValueOnce([...mockCandidates, member('bo', 'Bo')] as never);
    mockClubOptions.value = {
      ...ONE_CLUB,
      membersByClub: { 'club-a': [...ONE_CLUB.membersByClub['club-a'], member('bo', 'Bo')] },
    };
    await fireEvent.press(screen.getByTestId('create-publish'));
    expect(await screen.findByTestId('create-error')).toHaveTextContent(textPart('Bo har trolig fått egen konto.'));
    const bo = () => publishGameMock.mock.calls.at(-1)![0].players.find((p) => p.userId === 'bo');
    expect(bo()).toMatchObject({ isGuest: true });

    await pressBack();
    expect(screen.getAllByTestId('create-player-bo')).toHaveLength(1);
    await fireEvent.press(screen.getByTestId('create-player-bo'));
    await fireEvent.press(screen.getByTestId('create-player-bo'));
    await fireEvent.press(screen.getByTestId('create-next'));
    await fireEvent.press(screen.getByTestId('create-publish'));
    await waitFor(() => expect(navigation.replace).toHaveBeenCalledWith('GameReady', { gameId: 'g-bo' }));
    expect(bo()).toBeDefined();
    expect(bo()!.isGuest ?? false).toBe(false);
  });

  it('en privat runde har ikke «Plasser og frist»', async () => {
    await renderWizard();
    await formatToPlayers('stableford');
    await fireEvent.press(screen.getByTestId('create-next'));
    expect(screen.getByTestId('create-step-summary')).toBeTruthy();
    expect(screen.queryByTestId('seats-and-deadline')).toBeNull();
  });

  it('Texas med åpen påmelding og Lag: du går av lista, og runden publiseres uten spillere', async () => {
    (fetchFormatCatalog as jest.Mock).mockResolvedValueOnce(TEXAS_AND_STABLEFORD);
    publishGameMock.mockResolvedValueOnce({ ok: true, gameId: 'g-team' });
    const { navigation } = await renderWizard();
    await formatToPlayers('texas_scramble');

    expect(screen.getByTestId('create-registration-what')).toBeTruthy();
    expect(screen.getByTestId('create-registration-type-solo').props.accessibilityState).toMatchObject({
      selected: true,
    });
    // «Jeg velger dem nå» og Lag: du står på lista, ingen merknad.
    await fireEvent.press(screen.getByTestId('create-registration-type-team'));
    expect(screen.queryByTestId('create-registration-organiser-note')).toBeNull();
    expect(screen.getByTestId('create-player-me')).toBeTruthy();
    // En venn valgt før påmeldingen byttes til lag via lenken.
    await fireEvent.press(screen.getByTestId('create-player-p2'));

    await pickRegistration('open');
    expect(screen.getByTestId('create-registration-organiser-note').props.children).toBe(
      'Du står ikke på lista nå. Når runden er publisert, melder du på laget ditt fra runden.',
    );
    // #2840: ingen liste med lag via lenken (tegningen): lagene melder seg på selv, og
    // en valgt venn ville stått uten lag og ikke kunnet melde på sitt eget.
    expect(screen.queryByTestId('create-player-me')).toBeNull();
    expect(screen.queryByTestId('create-player-p2')).toBeNull();
    expect(screen.queryByTestId('create-roster-count')).toBeNull();
    expect(screen.queryByTestId('create-players-heading')).toBeNull();
    expect(screen.queryByTestId('create-roster-fit')).toBeNull();

    // Lista kan stå tom: «Neste» er åpen, og publiseringen likeså.
    expect(screen.getByTestId('create-next').props.accessibilityState).not.toMatchObject({ disabled: true });
    await fireEvent.press(screen.getByTestId('create-next'));
    // Ingen på lista: raden sier hvordan spillerne kommer, som på nettet.
    expect(screen.getByTestId('ready-row-players')).toHaveTextContent(rowPart('Spillere', 'Åpen påmelding'));
    expect(screen.getByTestId('ready-row-players')).not.toHaveTextContent(textPart('spilles med'));
    await fireEvent.press(screen.getByTestId('create-publish'));

    const [draft] = publishGameMock.mock.calls.at(-1)!;
    expect(draft).toMatchObject({ registrationMode: 'open', registrationType: 'team', players: [] });
    expect(navigation.replace).toHaveBeenCalledWith('GameReady', { gameId: 'g-team' });
  });

  it('et format uten lag setter typen tilbake til Individuelt, og du er på lista igjen', async () => {
    (fetchFormatCatalog as jest.Mock).mockResolvedValueOnce(TEXAS_AND_STABLEFORD);
    await renderWizard();
    await formatToPlayers('texas_scramble');
    await pickRegistration('open');
    await fireEvent.press(screen.getByTestId('create-registration-type-team'));
    expect(screen.queryByTestId('create-player-me')).toBeNull();

    // Tilbake til formatene: Stableford har ikke lag.
    for (let i = 0; i < 2; i += 1) await pressBack();
    await fireEvent.press(screen.getByTestId('create-format-change'));
    await formatToPlayers('stableford', { pickCourse: false });
    expect(screen.queryByTestId('create-registration-what')).toBeNull();
    expect(screen.queryByTestId('create-registration-organiser-note')).toBeNull();
    expect(screen.getByTestId('create-player-me')).toBeTruthy();

    await fireEvent.press(screen.getByTestId('create-next'));
    expect(screen.getByTestId('ready-row-players')).toHaveTextContent(
      rowPart('Spillere', 'Åpen påmelding · 1 av 4. Du kan legge til flere senere.'),
    );

    // Og Texas igjen: Individuelt står valgt, som på nettet.
    for (let i = 0; i < 3; i += 1) await pressBack();
    await fireEvent.press(screen.getByTestId('create-format-change'));
    await formatToPlayers('texas_scramble', { pickCourse: false });
    expect(screen.getByTestId('create-registration-type-solo').props.accessibilityState).toMatchObject({
      selected: true,
    });
  });
});

describe('CreateGame: «Gjenta hver uke» (#2460)', () => {
  afterEach(() => publishGameMock.mockClear());

  it('en kompisrunde har bryteren på «Klar?», med neste dato når den er på', async () => {
    publishGameMock.mockResolvedValueOnce({ ok: true, gameId: 'g-repeat' });
    await renderWizard();
    await formatToPlayers('stableford');
    await fireEvent.press(screen.getByTestId('create-next'));

    const toggle = screen.getByTestId('create-repeat-weekly');
    expect(toggle.props.accessibilityRole).toBe('switch');
    expect(toggle.props.accessibilityLabel).toBe('Gjenta hver uke');
    expect(toggle.props.accessibilityState).toMatchObject({ checked: false });
    expect(screen.queryByText(/^Neste: /)).toBeNull();

    await fireEvent.press(toggle);
    expect(screen.getByTestId('create-repeat-weekly').props.accessibilityState).toMatchObject({
      checked: true,
    });
    expect(
      screen.getByText(/^Neste: \S+ \d{1,2}\. \S+ kl\. \d{2}:\d{2}\. Samme gjeng får invitasjon når denne runden er ferdig\.$/),
    ).toBeTruthy();

    await fireEvent.press(screen.getByTestId('create-publish'));
    const [draft] = publishGameMock.mock.calls.at(-1)!;
    expect(draft.repeatWeekly).toBe(true);
  });
});

describe('CreateGame: «Minn gjengen på runden» (#2450)', () => {
  afterEach(() => publishGameMock.mockClear());

  it('står på fra start på «Klar?», med varselet under, og av havner i utkastet', async () => {
    publishGameMock.mockResolvedValueOnce({ ok: true, gameId: 'g-reminder' });
    await renderWizard();
    await formatToPlayers('stableford');
    await fireEvent.press(screen.getByTestId('create-next'));

    const toggle = screen.getByTestId('create-evening-reminder');
    expect(toggle.props.accessibilityRole).toBe('switch');
    expect(toggle.props.accessibilityLabel).toBe('Minn gjengen på runden');
    expect(toggle.props.accessibilityState).toMatchObject({ checked: true });
    // Fire eller færre går ut samlet: ingen flight i varselet.
    expect(screen.getByTestId('create-evening-reminder-preview')).toHaveTextContent(
      'TTørnyfre. kl. 20:00I morgen: Stableford09:00 på Losby Golfklubb, Gul tee.',
    );

    await fireEvent.press(toggle);
    expect(screen.getByTestId('create-evening-reminder').props.accessibilityState).toMatchObject({ checked: false });
    expect(screen.queryByTestId('create-evening-reminder-preview')).toBeNull();

    await fireEvent.press(screen.getByTestId('create-publish'));
    const [draft] = publishGameMock.mock.calls.at(-1)!;
    expect(draft.eveningReminder).toBe(false);
  });

  it('med to startgrupper viser varselet flight 1 og fornavnene på de andre i den', async () => {
    fetchRosterCandidatesMock.mockResolvedValueOnce([
      ...mockCandidates,
      { id: 'p4', name: 'Per Pe', nickname: null, hcpIndex: 15, gender: 'mens', level: 'normal', pending: false },
      { id: 'p5', name: 'Kari Ku', nickname: null, hcpIndex: 20, gender: 'ladies', level: 'normal', pending: false },
      { id: 'p6', name: 'Lars Li', nickname: null, hcpIndex: 12, gender: 'mens', level: 'normal', pending: false },
    ]);
    (fetchFormatCatalog as jest.Mock).mockResolvedValueOnce(TEXAS_AND_STABLEFORD);
    await renderWizard();
    await formatToPlayers('texas_scramble');
    for (const id of ['p2', 'p3', 'p4', 'p5', 'p6']) await fireEvent.press(screen.getByTestId(`create-player-${id}`));
    // Lag på to: lag 1 og 2 går ut i flight 1, lag 3 i flight 2.
    for (const [id, team] of [['me', 1], ['p2', 1], ['p3', 2], ['p4', 2], ['p5', 3], ['p6', 3]] as const) await assignTeam(id, team);
    await fireEvent.press(screen.getByTestId('create-next'));

    // Den første i flight 1 er arrangøren; Kari og Lars går i flight 2 og står ikke.
    expect(screen.getByTestId('create-evening-reminder-preview')).toHaveTextContent(
      'TTørnyfre. kl. 20:00I morgen: Texas scramble09:00 på Losby Golfklubb. Gul tee, og du går ut i flight 1 med Ada, Ola og Per.',
    );
  });
});

// #3174: reglene er `guestOnlyGroups` sine, og ordene `guestCopy.test.ts` sine. Her låses koblingen til raden.
describe('CreateGame: et lag med bare gjester', () => {
  afterEach(() => publishGameMock.mockClear());

  it('Spillere-raden er gul og sier hvilket lag, og runden kan publiseres', async () => {
    const { createGuest } = require('../data/guests') as { createGuest: jest.Mock };
    for (const n of [1, 2]) {
      createGuest.mockResolvedValueOnce({
        ok: true,
        guest: { id: `gjest-${n}`, name: `Gjest ${n}`, hcpIndex: 20, tee: 'M', gender: 'mens', level: 'normal' },
      });
    }
    fetchRosterCandidatesMock.mockResolvedValueOnce([
      ...mockCandidates,
      { id: 'p4', name: 'Per Pe', nickname: null, hcpIndex: 15, gender: 'mens', level: 'normal', pending: false },
    ]);
    (fetchFormatCatalog as jest.Mock).mockResolvedValueOnce(TEXAS_AND_STABLEFORD);
    publishGameMock.mockResolvedValueOnce({ ok: true, gameId: 'g-guests' });
    await renderWizard();
    await formatToPlayers('texas_scramble');
    for (const id of ['p2', 'p3', 'p4']) await fireEvent.press(screen.getByTestId(`create-player-${id}`));
    for (const n of [1, 2]) {
      await fireEvent.press(screen.getByTestId('create-guest-card'));
      await fireEvent.changeText(screen.getByTestId('create-guest-form-name'), `Gjest ${n}`);
      await fireEvent.changeText(screen.getByTestId('create-guest-form-hcp'), '20');
      await fireEvent.press(screen.getByTestId('create-guest-form-submit'));
    }
    for (const [id, team] of [['me', 1], ['p2', 1], ['p3', 2], ['p4', 2], ['gjest-1', 3], ['gjest-2', 3]] as const) await assignTeam(id, team);
    await fireEvent.press(screen.getByTestId('create-next'));

    const row = screen.getByTestId('ready-row-players');
    expect(row.props.accessibilityLabel).toMatch(/^Merk: Spillere/);
    expect(row).toHaveTextContent(textPart(guestGroupsNote({ unit: 'team', numbers: [3] })));
    await fireEvent.press(screen.getByTestId('create-publish'));
    expect(publishGameMock).toHaveBeenCalledTimes(1);
  });
});

describe('CreateGame: dobbelttrykk på «Neste: Klar?»', () => {
  afterEach(() => {
    mockFastTaps.on = false;
    jest.restoreAllMocks();
    publishGameMock.mockClear();
  });

  it('publiserer ikke og endrer ingenting på «Klar?» de første 300 ms', async () => {
    publishGameMock.mockResolvedValueOnce({ ok: true, gameId: 'g-1' });
    let now = Date.now();
    jest.spyOn(Date, 'now').mockImplementation(() => now);
    mockFastTaps.on = true;
    await renderWizard();
    await goToReady('stableford');

    now += 299;
    await fireEvent.press(screen.getByTestId('create-publish'));
    await fireEvent.press(screen.getByTestId('ready-row-players'));
    expect(publishGameMock).not.toHaveBeenCalled();
    expect(screen.getByTestId('create-publish')).toBeTruthy();

    now += 1;
    await fireEvent.press(screen.getByTestId('create-publish'));
    expect(publishGameMock).toHaveBeenCalledTimes(1);
  });
});

describe('CreateGame: «Rediger profil» på «Klar?»', () => {
  it('et trykk rett etter at «Klar?» åpnet, går ikke til profilen', async () => {
    fetchOwnProfileMock.mockResolvedValueOnce({ ...mockProfile, profileCompletedAt: null });
    const { navigation } = await renderWizard();
    await withFastTaps(async (wait) => {
      await goToReady('stableford');
      wait(299);
      await fireEvent.press(screen.getByTestId('create-warning-profile'));
      expect(navigation.navigate).not.toHaveBeenCalled();
      wait(1);
      await fireEvent.press(screen.getByTestId('create-warning-profile'));
      expect(navigation.navigate).toHaveBeenCalledWith('EditProfile', { returnTo: 'CreateGame' });
    });
  });
});

describe('CreateGame: ordfilteret (#3019)', () => {
  afterEach(() => publishGameMock.mockClear());

  // Tegning 14: feltets navn først, der publiseringens feil står.
  it('sender ikke et rundenavn med et ord fra ordlista, og sier hvilket felt', async () => {
    await renderWizard();
    await fireEvent.press(await screen.findByTestId('create-format-stableford'));
    await fireEvent.press(screen.getByTestId('create-next'));
    await fireEvent.press(await screen.findByTestId('create-course-course-1'));
    await fireEvent.press(screen.getByTestId('create-tee-tee-1'));
    await fireEvent.press(screen.getByTestId('create-next'));
    await fireEvent.press(screen.getByTestId('create-next'));
    // #3097 PR 2: navnet står på invitasjonskortet.
    await fireEvent.changeText(screen.getByTestId('create-name'), 'Wanker Open');

    await fireEvent.press(screen.getByTestId('create-publish'));

    expect(screen.getByTestId('create-error')).toHaveTextContent(blockedWordLine('Rundenavnet'));
    expect(publishGameMock).not.toHaveBeenCalled();
  });
});

describe('blockedWordInDraft (#3019)', () => {
  const base = {
    name: 'Torsdagsrunden',
    gameMode: 'stableford' as const,
    courseId: null,
    teeBoxId: null,
    teeOffAt: '2026-11-20T08:00:00.000Z',
    players: [],
    sideTournamentEnabled: true,
    sideLdCount: 1 as const,
    sideCtpCount: 0 as const,
  };
  const withPrize = (key: string, description: string, sponsor = '') => {
    const p = require('../../../../lib/games/prizes').emptyPrizeDraft();
    p[key] = { description, sponsor, sponsorLogoPath: '' };
    return p;
  };

  it('rundenavnet først, så premieteksten og sponsornavnet', () => {
    expect(blockedWordInDraft({ ...base, name: 'Wanker Open', prizes: withPrize('placement_1', 'Twat') })).toBe(
      blockedWordLine('Rundenavnet'),
    );
    expect(blockedWordInDraft({ ...base, prizes: withPrize('placement_1', 'Twat-pokalen') })).toBe(
      blockedWordLine('Premieteksten', 'en annen'),
    );
    expect(blockedWordInDraft({ ...base, prizes: withPrize('ld_1', 'Ny hanske', 'Wanker AS') })).toBe(
      blockedWordLine('Sponsornavnet'),
    );
    expect(blockedWordInDraft({ ...base, prizes: withPrize('ld_1', 'Ny hanske', 'Byneset Sport') })).toBeNull();
  });

  // Samme slott som lagres (`countPrizesInPlay`): ld_2 står ikke med ett LD-hull.
  it('en premie som ikke lagres, stopper ikke runden', () => {
    expect(blockedWordInDraft({ ...base, prizes: withPrize('ld_2', 'Twat') })).toBeNull();
  });

  // #2479: et lagnavn med et ord fra lista stopper runden, men bare på et lag som lagres.
  it('#2479: et lagnavn med et ord fra lista, på et lag med spillere', () => {
    const teamed = {
      ...base,
      gameMode: 'best_ball' as const,
      players: [
        { userId: 'a', teeGender: 'M' as const, teamNumber: 1 },
        { userId: 'b', teeGender: 'M' as const, teamNumber: 1 },
      ],
    };
    expect(blockedWordInDraft({ ...teamed, teamNames: { 1: 'Wanker FC' } })).toBe(blockedWordLine('Lagnavnet'));
    expect(blockedWordInDraft({ ...teamed, teamNames: { 2: 'Wanker FC' } })).toBeNull();
    expect(blockedWordInDraft({ ...teamed, teamNames: { 1: 'Slicerne' } })).toBeNull();
  });
});

// #3097 G og J: med tastaturet oppe tok rullefeltet første trykk (Android og iOS)
// og lukket bare tastaturet: et kort i søket, «Dame» i gjesteskjemaet og «Legg til
// tee-en» i arket. Arket er en Modal, men trykkene der går også gjennom rullefeltet
// arket står i, så begge må slippe trykket fram. RNTL kan ikke vise selve
// tastaturet; testen låser innstillingen som avgjør det.
describe('CreateGame: et trykk virker med tastaturet oppe (#3097 G og J)', () => {
  it('rullefeltet og «Legg til tee»-arket slipper trykket fram', async () => {
    await renderWizard();
    await goToCourseStep();
    await fireEvent.press(await screen.findByTestId('create-course-course-1'));
    await fireEvent.press(screen.getByTestId('create-tee-add'));
    const persist = (id: string) => screen.getByTestId(id).props.keyboardShouldPersistTaps;
    expect([persist('create-screen'), persist('add-tee-sheet-scroll')]).toEqual(['handled', 'handled']);
  });
});

// #3104 19.12: en tee foreslått på en fast bane finnes med en gang, og ruta gir
// id-en. Veiviseren velger den etter id, også når en annen tee med samme navn
// står på banen (en annens foreslåtte tee du ser fordi du spiller med hen).
describe('CreateGame: en foreslått tee velges i steg 3 (#3104)', () => {
  it('velger teen ruta ga id-en til, ikke en annen med samme navn', async () => {
    (addTeeToCourse as jest.Mock).mockResolvedValueOnce({ ok: true, mode: 'proposed', teeId: 'tee-rod' });
    await renderWizard();
    await goToCourseStep();
    await fireEvent.press(await screen.findByTestId('create-course-course-1'));
    (fetchCourses as jest.Mock).mockResolvedValueOnce([
      {
        id: 'course-1',
        name: 'Losby Golfklubb',
        tees: [
          { id: 'tee-1', name: 'Gul', hasMens: true, hasLadies: true, hasJuniors: true },
          { id: 'tee-2', name: 'Hvit', hasMens: true, hasLadies: false, hasJuniors: true },
          { id: 'tee-rod-other', name: 'Rød', hasMens: false, hasLadies: true, hasJuniors: false },
          { id: 'tee-rod', name: 'Rød', hasMens: false, hasLadies: true, hasJuniors: false },
        ],
      },
    ]);
    await fireEvent.press(screen.getByTestId('create-tee-add'));
    await fireEvent.press(screen.getByTestId('add-tee-color-red'));
    await fireEvent.changeText(screen.getByTestId('add-tee-slope-ladies'), '126');
    await fireEvent.changeText(screen.getByTestId('add-tee-cr-ladies'), '71,4');
    await fireEvent.press(screen.getByTestId('add-tee-sheet-done'));
    expect(await screen.findByTestId('add-tee-proposed')).toBeTruthy();
    expect(addTeeToCourse).toHaveBeenCalledWith('course-1', expect.objectContaining({ name: 'Rød' }));

    // Valget folder Tee sammen: åpne linja og se hvilken som står valgt.
    await waitFor(() => expect(screen.getByTestId('create-tee-value')).toHaveTextContent('Rød'));
    await fireEvent.press(screen.getByTestId('create-tee-line'));
    expect(screen.getByTestId('create-tee-tee-rod').props.accessibilityState).toMatchObject({ selected: true });
    expect(screen.getByTestId('create-tee-tee-rod-other').props.accessibilityState).toMatchObject({ selected: false });
  });
});

describe('CreateGame og «Ny bane» (#2757)', () => {
  it('døra står under lista, også når søket gir treff, og tar med det du søkte på', async () => {
    const { navigation } = await renderWizard();
    await goToCourseStep();
    expect(await screen.findByTestId('create-course-course-1')).toBeTruthy();
    expect(screen.getByTestId('create-course-new')).toBeTruthy();

    await fireEvent.changeText(screen.getByTestId('create-course-search'), ' Testbane 2757 ');
    expect(screen.getByTestId('create-course-none')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('create-course-new'));
    expect(navigation.navigate).toHaveBeenCalledWith('CreateCourse', { name: 'Testbane 2757' });
  });

  it('banen fra skjemaet står valgt, tee tom, lista hentes på nytt én gang og parameteren nulles', async () => {
    const { navigation, rerender } = await renderWizard();
    await goToCourseStep();
    await fireEvent.press(await screen.findByTestId('create-course-course-1'));
    await fireEvent.press(screen.getByTestId('create-tee-tee-1'));
    // Arrangøren sto i søket da hen åpnet skjemaet. (Bane er sammenfoldet etter
    // banevalget, så linja åpnes først.)
    await fireEvent.press(screen.getByTestId('create-course-line'));
    await fireEvent(screen.getByTestId('create-course-search'), 'focus');
    expect(screen.getByTestId('create-course-list')).toBeTruthy();
    (fetchCourses as jest.Mock).mockClear();
    // Lista med den nye banen, for begge hentingene under.
    const withNewCourse = [
      {
        id: 'course-1',
        name: 'Losby Golfklubb',
        tees: [{ id: 'tee-1', name: 'Gul', hasMens: true, hasLadies: true, hasJuniors: true }],
      },
      {
        id: 'course-new',
        name: 'Testbane 2757',
        tees: [{ id: 'tee-new', name: 'Gul', hasMens: true, hasLadies: true, hasJuniors: false }],
      },
    ];
    (fetchCourses as jest.Mock)
      .mockResolvedValueOnce(withNewCourse)
      .mockResolvedValueOnce(withNewCourse);

    await rerender(
      <SessionProvider value={{ userId: 'me', email: 'admin@example.test' }}>
        <CreateGame
          navigation={navigation}
          route={{ key: 'CreateGame-1', name: 'CreateGame', params: { createdCourseId: 'course-new' } }}
        />
      </SessionProvider>,
    );

    // Banen er valgt og teen tom: Tee står åpen (tillegg 5).
    expect(await screen.findByTestId('create-tee-tee-new')).toBeTruthy();
    expect(screen.getByTestId('create-tee-tee-new').props.accessibilityState).toMatchObject({ selected: false });
    expect(screen.getByTestId('create-next-hint')).toBeTruthy();
    // #3097 PR 4: banen står som «Valgt»-kort, og lista er lukket.
    await fireEvent.press(screen.getByTestId('create-course-line'));
    expect(screen.getByTestId('create-recent-course-new').props.accessibilityState).toMatchObject({ selected: true });
    expect(screen.queryByTestId('create-course-list')).toBeNull();
    expect(fetchCourses).toHaveBeenCalledTimes(1);
    expect(navigation.setParams).toHaveBeenCalledWith({ createdCourseId: undefined });

    // Samme bane én gang til fra lista («Bruk denne»): lista lukkes også da.
    const wizard = (params?: { createdCourseId?: string }) => (
      <SessionProvider value={{ userId: 'me', email: 'admin@example.test' }}>
        <CreateGame navigation={navigation} route={{ key: 'CreateGame-1', name: 'CreateGame', params }} />
      </SessionProvider>
    );
    await rerender(wizard());
    await fireEvent(screen.getByTestId('create-course-search'), 'focus');
    expect(screen.getByTestId('create-course-list')).toBeTruthy();
    await rerender(wizard({ createdCourseId: 'course-new' }));
    expect(await screen.findByTestId('create-tee-tee-new')).toBeTruthy();
    expect(screen.queryByTestId('create-course-list')).toBeNull();
  });
});

describe('CreateGame: «Hvor og når?» (#3097 PR 4)', () => {
  it('har nettets tittel, linjene under «Neste», og søket står etter at banen er valgt', async () => {
    await renderWizard();
    await goToCourseStep();
    expect(screen.getByTestId('create-step-title').props.children).toBe('Hvor og når?');
    expect(screen.getByTestId('create-next-hint').props.children).toBe('Velg bane først');
    expect(screen.getByTestId('create-tee-no-course')).toHaveTextContent('Velg bane først');

    await fireEvent.press(await screen.findByTestId('create-course-course-1'));
    expect(screen.getByTestId('create-next-hint').props.children).toBe('Velg tee-boks');
    // Lista lukkes, banen står som «Valgt», og søket er fortsatt veien til en annen.
    expect(screen.queryByTestId('create-course-list')).toBeNull();
    // Tillegg 5: Bane er sammenfoldet, og Tee står åpen.
    expect(screen.getByTestId('create-tee-tee-1')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('create-course-line'));
    expect(screen.getByTestId('create-recent-course-1')).toHaveTextContent(/Valgt/);
    await fireEvent(screen.getByTestId('create-course-search'), 'focus');
    expect(screen.getByTestId('create-course-list')).toBeTruthy();

    await fireEvent.press(screen.getByTestId('create-tee-line'));
    await fireEvent.press(screen.getByTestId('create-tee-tee-1'));
    expect(screen.queryByTestId('create-next-hint')).toBeNull();
  });

  // #3097 tillegg 5, punkt 6: hvert steg arvet rulleposisjonen fra forrige steg.
  it('et stegbytte nullstiller rullingen, framover og tilbake', async () => {
    const scrollTo = jest.spyOn(ScrollView.prototype as unknown as { scrollTo: () => void }, 'scrollTo');
    try {
      await renderWizard();
      await fireEvent.press(await screen.findByTestId('create-format-stableford'));
      scrollTo.mockClear();
      // Framover: steg 2 → 3.
      await fireEvent.press(screen.getByTestId('create-next'));
      expect(screen.getByTestId('create-step-course')).toBeTruthy();
      expect(scrollTo).toHaveBeenCalledTimes(1);
      expect(scrollTo).toHaveBeenCalledWith({ y: 0, animated: false });

      // Tilbake: steg 3 → 2.
      scrollTo.mockClear();
      await pressBack();
      expect(screen.getByTestId('create-step-setup')).toBeTruthy();
      expect(scrollTo).toHaveBeenCalledTimes(1);
      expect(scrollTo).toHaveBeenCalledWith({ y: 0, animated: false });

      // Ingen bytte, ingen rulling: et trykk i steget flytter ikke siden.
      scrollTo.mockClear();
      await fireEvent.press(screen.getByTestId('create-count-more'));
      expect(scrollTo).not.toHaveBeenCalled();
    } finally {
      scrollTo.mockRestore();
    }
  });

  it('en bane med én tee får den valgt, som nettet', async () => {
    (fetchCourses as jest.Mock).mockResolvedValueOnce([
      {
        id: 'course-1',
        name: 'Losby Golfklubb',
        tees: [{ id: 'tee-1', name: 'Gul', color: 'yellow', hasMens: true, hasLadies: true, hasJuniors: false }],
      },
    ]);
    await renderWizard();
    await goToCourseStep();
    await fireEvent.press(await screen.findByTestId('create-course-course-1'));
    // Teen er valgt, så Tee-linja er sammenfoldet og viser den.
    expect(screen.getByTestId('create-tee-value')).toHaveTextContent('Gul');
    expect(screen.queryByTestId('create-tee-tee-1')).toBeNull();
    await fireEvent.press(screen.getByTestId('create-tee-line'));
    expect(screen.getByTestId('create-tee-tee-1').props.accessibilityState).toMatchObject({ selected: true });
  });

  it('«Hull» i en match: valget står på «Klar?» og i utkastet, og et annet format har det ikke (#3198)', async () => {
    (fetchFormatCatalog as jest.Mock).mockResolvedValueOnce([
      entry('stableford', 'Stableford', true),
      entry('singles_matchplay', 'Matchplay'),
    ]);
    publishGameMock.mockResolvedValueOnce({ ok: true, gameId: 'g-1' });
    await renderWizard();
    await screen.findByTestId('create-format-stableford');
    await setCount(2);
    await fireEvent.press(screen.getByTestId('create-format-singles_matchplay'));
    await fireEvent.press(screen.getByTestId('create-next'));
    // Uten bane er det ingenting å velge.
    expect(screen.queryByTestId('create-holes')).toBeNull();
    await fireEvent.press(await screen.findByTestId('create-course-course-1'));
    await fireEvent.press(screen.getByTestId('create-tee-tee-1'));
    await fireEvent.press(screen.getByTestId('create-holes-back9'));
    await fireEvent.press(screen.getByTestId('create-next'));
    await fireEvent.press(await screen.findByTestId('create-player-p2'));
    await assignTeam('me', 1);
    await assignTeam('p2', 2);
    await fireEvent.press(screen.getByTestId('create-next'));
    expect(screen.getByTestId('ready-row-holes')).toHaveTextContent(rowPart('Hull', 'Siste ni'));
    await fireEvent.press(screen.getByTestId('create-publish'));
    await waitFor(() => expect(publishGameMock).toHaveBeenCalled());
    expect(publishGameMock.mock.calls.at(-1)![0]).toMatchObject({ holeChoice: 'back9' });
    publishGameMock.mockClear();

    // Et format uten valget viser det ikke, selv om banen står valgt.
    await fireEvent.press(screen.getByTestId('ready-row-format'));
    await fireEvent.press(screen.getByTestId('create-format-change'));
    await fireEvent.press(screen.getByTestId('create-format-stableford'));
    await fireEvent.press(screen.getByTestId('create-next'));
    expect(screen.queryByTestId('create-holes')).toBeNull();
    expect(screen.getByTestId('create-course-value')).toHaveTextContent('Losby Golfklubb');
  });

  // #3198: reglene er testet i `lib/games/holeChoice.test.ts`. Her er det koblingen
  // skjermen gjør selv: banen, antallet og sidehullene.
  describe('«Hull» følger banen og antallet (#3198)', () => {
    async function toCourseStep() {
      (fetchFormatCatalog as jest.Mock).mockResolvedValueOnce([
        entry('stableford', 'Stableford', true),
        entry('singles_matchplay', 'Matchplay'),
      ]);
      const tees = [{ id: 'tee-1', name: 'Gul', hasMens: true, hasLadies: true, hasJuniors: true }];
      (fetchCourses as jest.Mock).mockResolvedValueOnce([
        { id: 'course-1', name: 'Losby Golfklubb', tees },
        { id: 'course-nine', name: 'Nihullsbanen', nineHoles: true, tees: [{ ...tees[0], id: 'tee-nine' }] },
      ]);
      await renderWizard();
      await screen.findByTestId('create-format-stableford');
      await setCount(2);
      await fireEvent.press(screen.getByTestId('create-format-singles_matchplay'));
      await fireEvent.press(screen.getByTestId('create-next'));
      await fireEvent.press(await screen.findByTestId('create-course-course-1'));
    }
    const selected = (choice: string) =>
      screen.getByTestId(`create-holes-${choice}`).props.accessibilityState?.selected;

    it('en bane med 9 hull har ikke «Siste ni», og valget går til «18 hull»', async () => {
      await toCourseStep();
      await fireEvent.press(screen.getByTestId('create-holes-back9'));
      await fireEvent.press(screen.getByTestId('create-course-line'));
      await fireEvent(screen.getByTestId('create-course-search'), 'focus');
      await fireEvent.press(screen.getByTestId('create-course-course-nine'));
      expect(screen.queryByTestId('create-holes-back9')).toBeNull();
      expect(selected('full')).toBe(true);
      expect(screen.getByTestId('create-holes-twice')).toBeTruthy();
    });

    it('et antall formatet ikke går opp med, tar formatet, men ikke hullene', async () => {
      await toCourseStep();
      await fireEvent.press(screen.getByTestId('create-holes-front9'));
      await pressBack();
      await setCount(3);
      await setCount(2);
      await fireEvent.press(screen.getByTestId('create-format-singles_matchplay'));
      await fireEvent.press(screen.getByTestId('create-next'));
      expect(selected('front9')).toBe(true);
    });

    it('18 hull gjort om til ni gir sideturneringen lengste drive, og arket kjenner hullene', async () => {
      await toCourseStep();
      await fireEvent.press(screen.getByTestId('create-next'));
      await fireEvent.press(await screen.findByTestId('create-player-p2'));
      await assignTeam('me', 1);
      await assignTeam('p2', 2);
      await fireEvent.press(screen.getByTestId('create-next'));
      await openAdvanced();
      await fireEvent.press(screen.getByTestId('create-side-toggle'));
      await fireEvent.press(screen.getByTestId('ready-row-course'));
      await fireEvent.press(screen.getByTestId('create-holes-front9'));
      await fireEvent.press(screen.getByTestId('create-next'));
      await fireEvent.press(screen.getByTestId('create-next'));
      await fireEvent.press(screen.getByTestId('create-next'));
      await openAdvanced();
      expect(screen.getByTestId('create-side-ld-1').props.accessibilityState).toMatchObject({ selected: true });
      // Uten hullene i arket ville 0 og 0 vært lov, som over 18.
      await fireEvent.press(screen.getByTestId('create-side-ld-0'));
      expect(screen.getByTestId('create-side-needs-contest')).toBeOnTheScreen();
      // Et trykk på valget som alt står, rører ikke tellerne.
      await fireEvent.press(screen.getByTestId('ready-row-holes'));
      await fireEvent.press(screen.getByTestId('create-holes-front9'));
      await fireEvent.press(screen.getByTestId('create-next'));
      await fireEvent.press(screen.getByTestId('create-next'));
      await fireEvent.press(screen.getByTestId('create-next'));
      await openAdvanced();
      expect(screen.getByTestId('create-side-needs-contest')).toBeOnTheScreen();
      await fireEvent.press(screen.getByTestId('create-side-ld-1'));
      expect(screen.queryByTestId('create-side-needs-contest')).toBeNull();
    });

    describe('lengste drive som skjemaet satte til 1', () => {
      const ldSelected = (n: number) =>
        screen.getByTestId(`create-side-ld-${n}`).props.accessibilityState?.selected;
      const next = async (times: number) => {
        for (let i = 0; i < times; i++) await fireEvent.press(screen.getByTestId('create-next'));
      };
      /** «Klar?» med sideturneringen på, 0 og 0, gjort om fra 18 hull til første ni. */
      async function raisedOnNine() {
        await toCourseStep();
        await next(1);
        await fireEvent.press(await screen.findByTestId('create-player-p2'));
        await assignTeam('me', 1);
        await assignTeam('p2', 2);
        await next(1);
        await openAdvanced();
        await fireEvent.press(screen.getByTestId('create-side-toggle'));
        await fireEvent.press(screen.getByTestId('ready-row-course'));
        await fireEvent.press(screen.getByTestId('create-holes-front9'));
        await next(3);
        await openAdvanced();
        expect(ldSelected(1)).toBe(true);
      }
      async function backToAll18() {
        await fireEvent.press(screen.getByTestId('ready-row-holes'));
        await fireEvent.press(screen.getByTestId('create-holes-full'));
        await next(3);
        await openAdvanced();
      }

      it('går tilbake til 0 med «Alle 18»', async () => {
        await raisedOnNine();
        await backToAll18();
        expect(ldSelected(0)).toBe(true);
      });

      it('står når arrangøren selv har trykket 1', async () => {
        await raisedOnNine();
        await fireEvent.press(screen.getByTestId('create-side-ld-1'));
        await backToAll18();
        expect(ldSelected(1)).toBe(true);
      });

      it('står når arrangøren har skrevet en premie for den, og premien går med til publiseringen', async () => {
        publishGameMock.mockResolvedValueOnce({ ok: true, gameId: 'g-1' });
        await raisedOnNine();
        await fireEvent.changeText(screen.getByTestId('create-prize-ld_1-desc'), 'Ny driver');
        await backToAll18();
        expect(ldSelected(1)).toBe(true);
        await fireEvent.press(screen.getByTestId('create-publish'));
        await waitFor(() => expect(publishGameMock).toHaveBeenCalled());
        const { sideLdCount, prizes } = publishGameMock.mock.calls.at(-1)![0];
        expect([sideLdCount, prizes?.ld_1.description]).toEqual([1, 'Ny driver']);
        publishGameMock.mockClear();
      });

      it('står når antallet tømmer formatet en stund, og matchen kommer tilbake', async () => {
        await raisedOnNine();
        await fireEvent.press(screen.getByTestId('ready-row-format'));
        await setCount(3);
        await setCount(2);
        await fireEvent.press(screen.getByTestId('create-format-singles_matchplay'));
        await next(2);
        // Et nytt formatvalg tømmer sidene.
        await assignTeam('me', 1);
        await assignTeam('p2', 2);
        await next(1);
        await openAdvanced();
        expect(ldSelected(1)).toBe(true);
      });

      it('går tilbake til 0 når formatet blir stableford', async () => {
        await raisedOnNine();
        await fireEvent.press(screen.getByTestId('ready-row-format'));
        await fireEvent.press(screen.getByTestId('create-format-change'));
        await fireEvent.press(screen.getByTestId('create-format-stableford'));
        await next(3);
        await openAdvanced();
        expect(ldSelected(0)).toBe(true);
      });
    });

    it('et sidehull runden ikke spiller lenger, går ikke med til publiseringen', async () => {
      publishGameMock.mockResolvedValueOnce({ ok: true, gameId: 'g-1' });
      await toCourseStep();
      await fireEvent.press(screen.getByTestId('create-holes-back9'));
      await fireEvent.press(screen.getByTestId('create-next'));
      await fireEvent.press(await screen.findByTestId('create-player-p2'));
      await assignTeam('me', 1);
      await assignTeam('p2', 2);
      await fireEvent.press(screen.getByTestId('create-next'));
      await openAdvanced();
      await fireEvent.press(screen.getByTestId('create-side-toggle'));
      await fireEvent.press(screen.getByTestId('create-side-ld-1'));
      await fireEvent.press(screen.getByTestId('create-side-ld-hole-1'));
      await fireEvent.press(screen.getByTestId('create-side-ld-hole-1-pick-14'));
      await fireEvent.press(screen.getByTestId('ready-row-holes'));
      await fireEvent.press(screen.getByTestId('create-holes-front9'));
      await fireEvent.press(screen.getByTestId('create-next'));
      await fireEvent.press(screen.getByTestId('create-next'));
      await fireEvent.press(screen.getByTestId('create-next'));
      await fireEvent.press(screen.getByTestId('create-publish'));
      await waitFor(() => expect(publishGameMock).toHaveBeenCalled());
      expect(publishGameMock.mock.calls.at(-1)![0]).toMatchObject({ holeChoice: 'front9', sideLdHoles: [null] });
      publishGameMock.mockClear();
    });
  });

  it('«Shotgun-start» og «Nå» havner i utkastet, og «Klar?» sier «Nå, når du publiserer»', async () => {
    publishGameMock.mockResolvedValueOnce({ ok: true, gameId: 'g-1' });
    await renderWizard();
    await goToCourseStep();
    await fireEvent.press(await screen.findByTestId('create-course-course-1'));
    await fireEvent.press(screen.getByTestId('create-tee-tee-1'));
    // Standard er «Senere», med dato og tid. Linja er sammenfoldet til den åpnes.
    await fireEvent.press(screen.getByTestId('create-teeoff-line'));
    expect(screen.getByTestId('create-teeoff-later').props.accessibilityState).toMatchObject({ selected: true });
    expect(screen.getByTestId('create-teeoff-time')).toBeTruthy();
    await fireEvent(screen.getByTestId('create-shotgun'), 'valueChange', true);
    await fireEvent.press(screen.getByTestId('create-teeoff-now'));
    expect(screen.getByTestId('create-teeoff-now-box')).toBeTruthy();
    expect(screen.queryByTestId('create-teeoff-time')).toBeNull();
    await fireEvent.press(screen.getByTestId('create-next'));
    // Med «Nå» velger arrangøren spillerne selv: påmeldingsvalget står ikke.
    expect(screen.queryByTestId('create-registration')).toBeNull();
    await fireEvent.press(screen.getByTestId('create-next'));

    expect(screen.getByTestId('ready-row-teeOff')).toHaveTextContent(textPart(READY_TEXT.teeOffNow));
    // #2450: med «Nå» finnes ingen kveld før, så «Minn gjengen på runden» står ikke.
    expect(screen.queryByTestId('create-evening-reminder')).toBeNull();
    await fireEvent.press(screen.getByTestId('create-publish'));
    await waitFor(() => expect(publishGameMock).toHaveBeenCalled());
    const draft = publishGameMock.mock.calls.at(-1)![0];
    expect(draft).toMatchObject({ teeOffNow: true, teeOffAt: null, startType: 'shotgun', registrationMode: 'invite_only' });
    // Kallet skal ikke telles av testene etter denne (mocken nullstilles ikke av seg selv).
    publishGameMock.mockClear();
  });
});

describe('CreateGame', () => {
  // #1954 D3: med tre knapper på Android ligger navigasjonslinja over bunnen av
  // skjermen. Innholdet skal ende over den, med samme luft som før.
  it('legger systemlinja til bunnluften', async () => {
    setBottomInset(48);
    try {
      await renderWizard();
      await screen.findByTestId('create-screen');
      expect(bottomPadding('create-screen')).toBe(20 + 48);
    } finally {
      setBottomInset(0);
    }
  });

  it('bærer valgene gjennom alle fem stegene, står imot en feilet publisering, og bytter ut seg selv ved suksess', async () => {
    let releasePublish!: (result: Awaited<ReturnType<typeof publishGame>>) => void;
    // Går gjennom alle fem veiviser-stegene i én flyt (bevisst — det er nettopp
    // det testen skal bevise). Tidsgrensen står i jest.config.js (#1872).
    publishGameMock
      // Første forsøk feiler: knappen skal ikke låse seg, og meldingen skal
      // være den norske setningen for koden — ikke en rå PostgREST-streng.
      .mockResolvedValueOnce({ ok: false, error: 'db_game' })
      // Andre forsøk holdes igjen, så testen kan trykke tilbake underveis (#2746).
      .mockReturnValueOnce(
        new Promise((resolve) => {
          releasePublish = resolve;
        }),
      );
    // #2441: Ola har ikke fullført profilen. Det stopper ikke publiseringen.
    // Per venter også, men er ikke valgt, og skal ikke telles med.
    fetchRosterCandidatesMock.mockResolvedValueOnce([
      mockCandidates[0]!,
      { ...mockCandidates[1]!, pending: true },
      {
        id: 'p4',
        name: 'Per Putter',
        nickname: null,
        hcpIndex: 30.2,
        gender: 'mens',
        level: 'normal',
        pending: true,
      },
    ]);
    // Arrangøren er dame. Teen din følger din egen profil, ikke kandidatlista
    // (der står du aldri).
    fetchOwnProfileMock.mockResolvedValueOnce({ ...mockProfile, gender: 'ladies' });

    const { navigation } = await renderWizard();

    // ── Steg 2: format og oppsett ─────────────────────────────────────────
    await screen.findByTestId('create-format-stableford');
    // Tre spillere, som lista under: Spillere-raden sier antallet, ikke «3 av 4».
    await setCount(3);
    // #3097 PR 3: lista følger «Dere er 4»: Wolf går opp med fire og står,
    // selv om rosteret (bare meg) ikke passer ennå. Det sjekkes i steg 4.
    expect(screen.getByTestId('create-format-wolf')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('create-format-stableford'));
    // Formatets oppsett står under det valgte formatet. #3097 PR 2: navnet,
    // handicapet og sideturneringen står på «Klar?».
    expect(screen.getByTestId('create-step-setup')).toBeTruthy();
    expect(screen.queryByTestId('create-name')).toBeNull();
    await fireEvent.press(screen.getByTestId('create-next'));

    // ── Steg 3: bane og tid ───────────────────────────────────────────────
    await screen.findByTestId('create-course-course-1');
    await fireEvent.press(screen.getByTestId('create-course-course-1'));
    await fireEvent.press(screen.getByTestId('create-tee-tee-1'));
    await fireEvent.press(screen.getByTestId('create-next'));

    // ── Steg 4: spillere ──────────────────────────────────────────────────
    expect(screen.getByTestId('create-step-players')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('create-player-p2'));
    await fireEvent.press(screen.getByTestId('create-player-p3'));
    await fireEvent.press(screen.getByTestId('create-next'));

    // ── Steg 5: «Klar?» ───────────────────────────────────────────────────
    // Navnet er forhåndsfylt fra formatet, så `name_required` aldri møter
    // arrangøren. Det står på invitasjonskortet.
    expect(screen.getByTestId('create-name').props.value).toBe('Stableford');
    // En merknad, ikke en sperre: Ola venter, og publiseringen går likevel.
    // Bare de valgte teller: Ola, ikke Per.
    expect(screen.getByTestId('ready-row-players')).toHaveTextContent(
      // Som på nettet: «N venter på profil» før hvordan spillerne kommer.
      rowPart('Spillere', '3 spillere · 1 venter på profil · Privat'),
    );
    expect(screen.queryByTestId('create-warning-profile')).toBeNull();
    // #1980: HCP-andelen fra webbens AllowanceField, bak «Vis avanserte innstillinger».
    await openAdvanced();
    await fireEvent.changeText(screen.getByTestId('create-allowance'), '85');
    expect(screen.getByTestId('create-allowance').props.value).toBe('85');
    // #2709: Tørnys egen bryter (DesignSwitch), et trykk slår den på.
    await fireEvent.press(screen.getByTestId('create-side-toggle'));
    await fireEvent.press(screen.getByTestId('create-side-ld-1'));
    await fireEvent.press(screen.getByTestId('create-side-ctp-1'));
    expect(screen.getByTestId('create-side-toggle').props.accessibilityState).toMatchObject({ checked: true });

    await fireEvent.press(screen.getByTestId('create-publish'));

    // Utkastet skal bære HELE veiviseren, ikke bare siste steg.
    expect(publishGameMock).toHaveBeenCalledTimes(1);
    const draft = publishGameMock.mock.calls[0]![0];
    expect(draft).toEqual(
      expect.objectContaining({
        gameMode: 'stableford',
        name: 'Stableford',
        courseId: 'course-1',
        teeBoxId: 'tee-1',
        sideTournamentEnabled: true,
        sideLdCount: 1,
        sideCtpCount: 1,
        hcpAllowancePct: 85,
      }),
    );
    // Andelen går til `hcp_allowance_pct`, ikke til greensome-kolonnen.
    expect(draft.setup?.greensomeAllowancePct).toBeUndefined();
    expect(draft.teeOffAt).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/);
    // Tee-kjønnet leses fra profilen: Ada og du står som `ladies` og skal
    // spille fra dametee uten at veiviseren spør.
    expect(draft.players).toEqual([
      { userId: 'me', teeGender: 'D', teamNumber: null, flightNumber: null },
      { userId: 'p2', teeGender: 'D', teamNumber: null, flightNumber: null },
      { userId: 'p3', teeGender: 'M', teamNumber: null, flightNumber: null },
    ]);

    // Feilet skriving: norsk melding, ingen navigasjon, knappen fortsatt åpen.
    expect(screen.getByTestId('create-error').props.children).toBe(
      'Klarte ikke å lagre spillet. Prøv igjen om litt.',
    );
    expect(navigation.replace).not.toHaveBeenCalled();

    await fireEvent.press(screen.getByTestId('create-publish'));

    // #2746: tilbake mens publiseringen pågår gjør ingenting, så svaret lander
    // på steget det ble sendt fra.
    await act(async () => {
      mockPreventRemove.callback!({ data: { action: { type: 'GO_BACK' } } });
    });
    expect(screen.getByTestId('create-publish')).toBeTruthy();
    await act(async () => {
      releasePublish({ ok: true, gameId: 'new-game-1' });
    });

    expect(publishGameMock).toHaveBeenCalledTimes(2);
    // #1954 D2: samme runde-id begge gangene, så et forsøk som faktisk lagret
    // runden ikke gir runde nummer to.
    const [firstId, secondId] = publishGameMock.mock.calls.map((call) => call[1]);
    expect(firstId).toMatch(/^wizard-game-id-\d+$/);
    expect(secondId).toBe(firstId);
    // #3097 PR 6: publiseringen lander på kvitteringen, ikke rett på spillet.
    expect(navigation.replace).toHaveBeenCalledWith('GameReady', {
      gameId: 'new-game-1',
    });
    expect(navigation.replace).not.toHaveBeenCalledWith('GameHome', expect.anything());
    expect(navigation.navigate).not.toHaveBeenCalled();
    // #2746: `replace` fjerner veiviseren, og sperra slipper den gjennom i
    // stedet for å gå ett steg tilbake.
    expect(mockPreventRemove.enabled).toBe(true);
    const replaceAction = { type: 'REPLACE' };
    await act(async () => {
      mockPreventRemove.callback!({ data: { action: replaceAction } });
    });
    expect(navigation.dispatch).toHaveBeenCalledWith(replaceAction);
  });

  // #2746 (`docs/user-flows.md` §Tilbake): pila, sveipet og Android-tilbake
  // går ett steg, som «Tilbake»-knappen. På første steg står ingen sperre, så
  // skjermen lukkes.
  it('tilbake går ett steg med valgene beholdt, og første steg slipper skjermen', async () => {
    const { navigation } = await renderWizard();
    await fireEvent.press(await screen.findByTestId('create-format-stableford'));
    // Formatet er steg 2 etter #2753, så sperra står alt her.
    expect(mockPreventRemove.enabled).toBe(true);
    // #3097 PR 2: navnet står på «Klar?», så valget her er «Par».
    await fireEvent.press(screen.getByTestId('create-team-size-2'));
    await fireEvent.press(screen.getByTestId('create-next'));
    expect(screen.getByTestId('create-step-course')).toBeTruthy();
    expect(screen.queryByTestId('create-step-setup')).toBeNull();

    // Steg 3 → tilbake → steg 2: formatet står som én linje, med oppsettet under.
    expect(mockPreventRemove.enabled).toBe(true);
    await act(async () => {
      mockPreventRemove.callback!({ data: { action: { type: 'GO_BACK' } } });
    });
    expect(screen.getByTestId('create-format-chosen')).toHaveTextContent(textPart('Stableford'));
    expect(screen.getByTestId('create-team-size-2').props.accessibilityState).toMatchObject({ selected: true });
    // «Bytt» åpner lista igjen, med formatet fortsatt valgt.
    await fireEvent.press(screen.getByTestId('create-format-change'));
    expect(screen.getByTestId('create-format-stableford').props.accessibilityState).toMatchObject({
      selected: true,
    });

    // Formatsteget → tilbake → typevalget, med Kompis-runde valgt (#2753).
    expect(mockPreventRemove.enabled).toBe(true);
    await act(async () => {
      mockPreventRemove.callback!({ data: { action: { type: 'GO_BACK' } } });
    });
    expect(screen.getByTestId('create-type-kompis').props.accessibilityState).toMatchObject({
      selected: true,
    });
    // Første steg: ingen sperre, så navigatoren fjerner skjermen selv.
    expect(mockPreventRemove.enabled).toBe(false);
    expect(navigation.dispatch).not.toHaveBeenCalled();
  });

  // N6a-evaluatorens funn N2: at `selectMode` nullstiller oppsettet var
  // ubeskyttet -- begge linjene kunne slettes med 511/511 groenne tester. Selve
  // lekkasjen fanges av `isParStableford` i payload-laget, men nullstillingen er
  // det som gjoer at SKJERMEN ikke viser et «Par»-valg som ikke lenger gjelder.
  it('setter brutto som 0 % og viser webbens brutto-tekst (#1980)', async () => {
    await renderWizard();
    await goToReady('stableford');
    // #3097 tillegg 5: feltet står bak «Vis avanserte innstillinger» på «Klar?».
    await openAdvanced();

    await fireEvent.press(screen.getByTestId('create-allowance-brutto'));

    expect(screen.queryByTestId('create-allowance')).toBeNull();
    expect(screen.getByTestId('create-allowance-brutto-helper').props.children).toBe(
      'Stableford-poeng beregnes på bruttoscore mot par. Scratch-format.',
    );

    // Tilbake til netto: feltet er der igjen, tomt = 100.
    await fireEvent.press(screen.getByTestId('create-allowance-netto'));
    expect(screen.getByTestId('create-allowance').props.value).toBe('');
  });

  // #2561: wolf spiller om poeng med enhet, og appen spør om kroner per poeng
  // bare når oppgjørsbryteren (rot-`lib/launchRules.ts`) er på. Ved lansering er
  // den av.
  it.each([
    { on: false, field: false },
    { on: true, field: true },
  ])('#2561: «Kroner per …» i oppsettet følger oppgjørsbryteren ($on)', async ({ on, field }) => {
    mockSettlement.on = on;
    await renderWizard();
    await fireEvent.press(await screen.findByTestId('create-format-wolf'));
    expect(screen.getByTestId('create-step-setup')).toBeTruthy();
    expect(screen.queryByTestId('create-kr-per-unit') !== null).toBe(field);
    mockSettlement.on = false;
  });

  it('kaster modus-spesifikke valg naar formatet byttes, og lar dobbelttrykk staa', async () => {
    await renderWizard();

    // Stableford -> «Par», altsaa 4BBB.
    await fireEvent.press(await screen.findByTestId('create-format-stableford'));
    await fireEvent.press(screen.getByTestId('create-team-size-2'));

    // Dobbelttrykk paa formatet som ALLEREDE er valgt skal ikke kaste noe.
    await fireEvent.press(screen.getByTestId('create-format-change'));
    await fireEvent.press(screen.getByTestId('create-format-stableford'));
    expect(screen.getByTestId('create-team-size-2').props.accessibilityState)
      .toMatchObject({ selected: true });

    // Bytte til wolf skal kaste det. Wolf rendrer ikke kontrollen i det hele
    // tatt, saa fravaeret av den beviser ingenting -- vi maa gaa TILBAKE til
    // stableford og se at valget faktisk er borte. Uten nullstillingen staar
    // «Par» der fortsatt, og arrangoeren faar 4BBB hen ikke har bedt om.
    await fireEvent.press(screen.getByTestId('create-format-change'));
    await fireEvent.press(screen.getByTestId('create-format-wolf'));
    expect(screen.queryByTestId('create-team-size-2')).toBeNull();

    await fireEvent.press(screen.getByTestId('create-format-change'));
    await fireEvent.press(screen.getByTestId('create-format-stableford'));
    expect(screen.getByTestId('create-team-size-1').props.accessibilityState)
      .toMatchObject({ selected: true });
  });

  // #1859. Selve utledningen (profil-default + overstyring + klem) er dekket i
  // `lib/teeChoice.test.ts`; det som bare kan ses gjennom hele veiviseren er
  // KOBLINGEN: at chipen faktisk skriver til utkastet, og at et sett teen ikke
  // rater er avslått i stedet for å bli et stille feil banehandicap.
  it('lar arrangøren velge tee-sett per spiller, og slår av settene teen ikke rater', async () => {
    fetchOwnProfileMock.mockResolvedValueOnce({ ...mockProfile, profileCompletedAt: null });
    const { focusListener } = await renderWizard();

    await fireEvent.press(await screen.findByTestId('create-format-stableford'));
    await fireEvent.press(screen.getByTestId('create-next'));

    // Hvit rater herre og junior, men ikke dame.
    await fireEvent.press(await screen.findByTestId('create-course-course-1'));
    await fireEvent.press(screen.getByTestId('create-tee-tee-2'));
    await fireEvent.press(screen.getByTestId('create-next'));

    // #2441: ditt eget kort sier «Venter» når profilen din ikke er fullført. Leses
    // fra din egen profil, for kandidatlista har deg aldri.
    expect(within(screen.getByTestId('create-player-me')).queryByText('Venter')).toBeTruthy();

    await fireEvent.press(screen.getByTestId('create-player-p2'));
    // #3097 tillegg 3: kategoritegnet. Ada står som `ladies`, men Hvit har ingen
    // dame-rating: klemmen setter herre, og Dame er avslått i arket.
    expect(screen.getByTestId('create-tee-sign-p2')).toHaveTextContent('Herre');
    await fireEvent.press(screen.getByTestId('create-tee-sign-p2'));
    expect(screen.getByTestId('create-tee-sign-p2-option-D').props.accessibilityState)
      .toMatchObject({ disabled: true });

    // Junior rates av Hvit, så det er et ekte valg.
    await fireEvent.press(screen.getByTestId('create-tee-sign-p2-option-J'));
    expect(screen.getByTestId('create-tee-sign-p2')).toHaveTextContent('Junior');
    await fireEvent.press(screen.getByTestId('create-next'));

    // #2441: din egen profil er ikke fullført. Merknaden og «Rediger profil»
    // står, og publiseringen er åpen.
    expect(screen.getByTestId('ready-row-players')).toHaveTextContent(textPart('1 venter på profil'));
    expect(screen.getByTestId('create-warning-profile')).toBeTruthy();
    expect(screen.getByTestId('create-publish').props.accessibilityState?.disabled).toBeFalsy();

    // Tilbake fra profilskjemaet: skjermen får fokus, henter profilen på nytt
    // (nå fullført), og merknaden er borte.
    await act(async () => {
      focusListener()();
    });
    await waitFor(() => {
      expect(screen.queryByTestId('create-warning-pending-self')).toBeNull();
    });
    expect(screen.queryByTestId('create-warning-profile')).toBeNull();
  });
});

// #2749 PR B: oppsummeringen sier kontingenten og antallet premier som lagres.
describe('readySettings — INNSTILLINGER på «Klar?» (#3097 PR 2)', () => {
  const prizes = () => {
    const p = require('../../../../lib/games/prizes').emptyPrizeDraft();
    p.placement_1 = { description: 'Middag for to', sponsor: '', sponsorLogoPath: '' };
    p.ld_1 = { description: 'Ny hanske', sponsor: 'Byneset Sport', sponsorLogoPath: '' };
    p.ld_2 = { description: 'Baller', sponsor: '', sponsorLogoPath: '' };
    return p;
  };
  const base = {
    name: 'Torsdagsrunden',
    gameMode: 'stableford' as const,
    courseId: null,
    teeBoxId: null,
    teeOffAt: '2026-11-20T08:00:00.000Z',
    players: [{ userId: 'me', teeGender: 'M' as const, teamNumber: null }],
    sideTournamentEnabled: true,
    sideLdCount: 1 as const,
    sideCtpCount: 0 as const,
  };
  const rows = (over: object, mode: 'stableford' | 'wolf' | 'singles_matchplay' = 'stableford') =>
    readySettings({
      draft: { ...base, gameMode: mode, ...over },
      mode,
      text: { allowance: '', krPerUnit: '' },
      setup: {},
      sheet: () => null,
    });

  it('har nettets fire rader med verdiene: Netto 100 %, 200 kr, Vis alt, På · 2 premier', () => {
    const found = rows({ entryFeeKr: 200, paymentLink: '12345', prizes: prizes() });
    expect(found.map((r) => [r.key, r.value])).toEqual([
      ['handicap', 'Netto, 100 %'],
      ['fee', '200 kr'],
      ['duringRound', 'Vis alt'],
      // ld_2 lagres ikke med ett LD-hull, så den telles ikke.
      ['sideAndPrizes', 'På · 2 premier'],
    ]);
  });

  it('#3198: en match over ni hull uten hullkonkurranse har sideturneringen «Av»', () => {
    const side = (over: object) => rows({ holeChoice: 'front9', ...over }, 'singles_matchplay').find((r) => r.key === 'sideAndPrizes')?.value;
    expect(side({ sideLdCount: 0 })).toBe('Av');
    expect(side({ sideLdCount: 1 })).toBe('På');
    expect(side({ sideLdCount: 0, holeChoice: 'full' })).toBe('På');
  });

  it('uten kontingent: «Ingen»; avslør og godkjenning står på samme rad', () => {
    const found = rows({ entryFeeKr: 0, scoreVisibility: 'reveal', requirePeerApproval: true });
    expect(found.find((r) => r.key === 'fee')?.value).toBe('Ingen');
    expect(found.find((r) => r.key === 'duringRound')?.value).toBe('Avslør på slutten · Godkjenning fra flighten');
  });

  it('brutto er «Brutto»', () => {
    expect(rows({ hcpAllowancePct: 0 })[0]).toMatchObject({ key: 'handicap', value: 'Brutto' });
  });

  it('ingen Handicap-rad for et format uten handicapfelt i appen', () => {
    expect(rows({}, 'wolf').map((r) => r.key)).not.toContain('handicap');
  });
});

describe('Nassau', () => {
  // #2755: Nassau-oppsettet, `Nyttspill-2-nassau`: ett kort med scoring, netto valgt fra start.
  it('Nassau viser oppsettet med netto valgt, tar brutto, og har ikke noe kronefelt', async () => {
    (fetchFormatCatalog as jest.Mock).mockResolvedValueOnce([
      { slug: 'nassau', label: 'Nassau', iconKey: 'nassau', isPrimary: false, sortOrder: 60 },
    ]);
    publishGameMock.mockResolvedValueOnce({ ok: true, gameId: 'nassau-game' });
    await renderWizard();
    await fireEvent.press(await screen.findByTestId('create-format-nassau'));

    expect(screen.getByText('Nassau-oppsett')).toBeTruthy();
    expect(screen.getByText('Scoring')).toBeTruthy();
    expect(screen.getByTestId('create-setup-value-scoring')).toHaveTextContent('Med handicap (netto)');
    await openSetupLine('scoring', 'create-nassau-net');
    expect(screen.getByLabelText('Nassau-scoring')).toBeTruthy();
    expect(screen.getByTestId('create-nassau-net').props.accessibilityState).toMatchObject({ selected: true });
    expect(screen.getByTestId('create-nassau-gross').props.accessibilityState).toMatchObject({ selected: false });
    expect(screen.queryByTestId('create-kr-per-unit')).toBeNull();
    await fireEvent.press(screen.getByTestId('create-nassau-gross'));
    expect(screen.getByTestId('create-nassau-gross').props.accessibilityState).toMatchObject({ selected: true });

    await fireEvent.press(screen.getByTestId('create-next'));
    await fireEvent.press(await screen.findByTestId('create-course-course-1'));
    await fireEvent.press(screen.getByTestId('create-tee-tee-1'));
    await fireEvent.press(screen.getByTestId('create-next'));
    await fireEvent.press(await screen.findByTestId('create-player-p2'));
    await fireEvent.press(screen.getByTestId('create-next'));
    await fireEvent.press(screen.getByTestId('create-publish'));

    const [draft] = publishGameMock.mock.calls.at(-1)!;
    expect(draft.gameMode).toBe('nassau');
    expect(draft.setup).toMatchObject({ nassauScoring: 'gross' });
    publishGameMock.mockClear();
  });

  // #2880: handicap-andelen (Stableford) og lag-handicap (Texas) bytter chips mot valgkort.
  // Det som sendes skal være det samme: urørt = netto, trykket brutto = 0.
  it.each([
    { slug: 'stableford', press: null, field: 'hcpAllowancePct', expected: undefined },
    { slug: 'stableford', press: 'create-allowance-brutto', field: 'hcpAllowancePct', expected: 0 },
    { slug: 'texas_scramble', press: null, field: 'teamHandicapSumPct', expected: undefined },
    { slug: 'texas_scramble', press: 'create-team-hcp-brutto', field: 'teamHandicapSumPct', expected: 0 },
  ])('#2880: $slug, trykket: $press, sender $field = $expected som før', async ({ slug, press, field, expected }) => {
    (fetchFormatCatalog as jest.Mock).mockResolvedValueOnce([
      { slug, label: slug, iconKey: slug, isPrimary: false, sortOrder: 10 },
    ]);
    publishGameMock.mockResolvedValueOnce({ ok: true, gameId: `${slug}-game` });
    await renderWizard();
    await goToReady(slug);
    if (press) {
      await openAdvanced();
      await fireEvent.press(screen.getByTestId(press));
    }
    await fireEvent.press(screen.getByTestId('create-publish'));

    const [draft] = publishGameMock.mock.calls.at(-1)!;
    const sent = field === 'hcpAllowancePct' ? draft.hcpAllowancePct : draft.setup?.[field as 'teamHandicapSumPct'];
    expect(sent).toBe(expected);
    publishGameMock.mockClear();
  });

  // #2880: handicap-andelen og lag-handicap står som valgkort med netto valgt fra start.
  it.each([
    { slug: 'stableford', net: 'create-allowance-netto', gross: 'create-allowance-brutto' },
    { slug: 'texas_scramble', net: 'create-team-hcp-netto', gross: 'create-team-hcp-brutto' },
  ])('#2880: $slug viser netto/brutto som valgkort', async ({ slug, net, gross }) => {
    (fetchFormatCatalog as jest.Mock).mockResolvedValueOnce([
      { slug, label: slug, iconKey: slug, isPrimary: false, sortOrder: 10 },
    ]);
    await renderWizard();
    await goToReady(slug);
    await openAdvanced();
    expect(screen.getByTestId(net).props.accessibilityState).toMatchObject({ selected: true });
    expect(screen.getByTestId(gross).props.accessibilityState).toMatchObject({ selected: false });
    await fireEvent.press(screen.getByTestId(gross));
    expect(screen.getByTestId(gross).props.accessibilityState).toMatchObject({ selected: true });
    expect(screen.getByTestId(net).props.accessibilityState).toMatchObject({ selected: false });
  });

  // #2880: tallfeltet under kortene er 50 høyt og etiketten har ingen egen toppluft (`Nyttspill-5-avansert-a`).
  it.each([
    { slug: 'stableford', input: 'create-allowance', label: 'Handicap-andel (%)', descriptionText: ALLOWANCE_TEXT.description, reveal: null },
    // #3002: Texas viser tallfeltet under «Egen prosent».
    { slug: 'texas_scramble', input: 'create-team-hcp', label: 'Prosent av lagets snitthandicap', descriptionText: TEAM_HANDICAP_TEXT.description, reveal: 'create-team-hcp-pct' },
  ])('#2880: $slug har tallfeltet 50 høyt og etiketten uten toppluft', async ({ slug, input, label, descriptionText, reveal }) => {
    (fetchFormatCatalog as jest.Mock).mockResolvedValueOnce([
      { slug, label: slug, iconKey: slug, isPrimary: false, sortOrder: 10 },
    ]);
    await renderWizard();
    await goToReady(slug);
    await openAdvanced();
    if (reveal) await fireEvent.press(screen.getByTestId(reveal));
    expect(StyleSheet.flatten(screen.getByTestId(input).props.style).minHeight).toBe(50);
    const labelText = screen.getAllByText(/./).find((n) => n.props.children === label);
    expect(labelText).toBeTruthy();
    expect(StyleSheet.flatten(labelText!.props.style).marginTop).toBe(0);
    // Forklaringen over kortene: 13 pt med 18,85 i linjen og 12 pt ned til kortene.
    const description = screen.getAllByText(/./).find((n) => n.props.children === descriptionText);
    expect(StyleSheet.flatten(description!.props.style)).toMatchObject({ fontSize: 13, lineHeight: 18.85, marginBottom: 6 });
  });

  // #2880: Wolf og Skins, `Nyttspill-2-wolf` og `-skins`: ett kort med scoring, netto valgt fra start.
  it.each([
    { slug: 'wolf', legend: 'Wolf-oppsett', label: 'Wolf-scoring', startNote: true },
    { slug: 'skins', legend: 'Skins-oppsett', label: 'Skins-scoring', startNote: false },
  ])('$slug viser oppsettet som valgkort med netto valgt, og tar brutto', async ({ slug, legend, label, startNote }) => {
    (fetchFormatCatalog as jest.Mock).mockResolvedValueOnce([
      { slug, label: slug, iconKey: slug, isPrimary: false, sortOrder: 60 },
    ]);
    await renderWizard();
    await fireEvent.press(await screen.findByTestId(`create-format-${slug}`));

    expect(screen.getByText(legend)).toBeTruthy();
    expect(screen.getByText('Scoring')).toBeTruthy();
    await openSetupLine('scoring', `create-${slug}-net`);
    expect(screen.getByLabelText(label)).toBeTruthy();
    expect(screen.getByTestId(`create-${slug}-net`).props.accessibilityState).toMatchObject({ selected: true });
    expect(screen.getByTestId(`create-${slug}-gross`).props.accessibilityState).toMatchObject({ selected: false });
    expect(screen.queryByText('Rotasjonen trekkes når runden starter.') !== null).toBe(startNote);
    // Chips-kontrollen og dens spørsmål er borte; kroner står bak oppgjørsbryteren (#2561).
    expect(screen.queryByTestId('create-scoring-net')).toBeNull();
    expect(screen.queryByText('Teller brutto eller netto?')).toBeNull();
    expect(screen.queryByTestId('create-kr-per-unit')).toBeNull();

    await fireEvent.press(screen.getByTestId(`create-${slug}-gross`));
    expect(screen.getByTestId(`create-${slug}-gross`).props.accessibilityState).toMatchObject({ selected: true });
    expect(screen.getByTestId(`create-${slug}-net`).props.accessibilityState).toMatchObject({ selected: false });
  });

  // #2880: Wolf og Skins bytter kontroll for netto/brutto (chips til valgkort).
  // Det som sendes til serveren skal være det samme: urørt gir netto, et trykk
  // gir det som er trykket. Verdiene er skrevet inn fra en kjøring før endringen.
  it.each([
    { slug: 'wolf', press: null, expectSetup: {}, expectModeConfig: { kind: 'wolf', team_size: 1, teams_count: 3, wolf_scoring: 'net' } },
    { slug: 'wolf', press: 'net', expectSetup: { wolfScoring: 'net' }, expectModeConfig: { kind: 'wolf', team_size: 1, teams_count: 3, wolf_scoring: 'net' } },
    { slug: 'wolf', press: 'gross', expectSetup: { wolfScoring: 'gross' }, expectModeConfig: { kind: 'wolf', team_size: 1, teams_count: 3, wolf_scoring: 'gross' } },
    { slug: 'skins', press: null, expectSetup: {}, expectModeConfig: { kind: 'skins', team_size: 1, skins_scoring: 'net' } },
    { slug: 'skins', press: 'net', expectSetup: { skinsScoring: 'net' }, expectModeConfig: { kind: 'skins', team_size: 1, skins_scoring: 'net' } },
    { slug: 'skins', press: 'gross', expectSetup: { skinsScoring: 'gross' }, expectModeConfig: { kind: 'skins', team_size: 1, skins_scoring: 'gross' } },
  ])(
    '#2880: $slug, trykket: $press, sender det samme som før',
    async ({ slug, press, expectSetup, expectModeConfig }) => {
      (fetchFormatCatalog as jest.Mock).mockResolvedValueOnce([
        { slug, label: slug, iconKey: slug, isPrimary: false, sortOrder: 60 },
      ]);
      publishGameMock.mockResolvedValueOnce({ ok: true, gameId: `${slug}-game` });
      await renderWizard();
      await fireEvent.press(await screen.findByTestId(`create-format-${slug}`));
      if (press) {
        await openSetupLine('scoring', `create-${slug}-${press}`);
        await fireEvent.press(screen.getByTestId(`create-${slug}-${press}`));
      }

      await fireEvent.press(screen.getByTestId('create-next'));
      await fireEvent.press(await screen.findByTestId('create-course-course-1'));
      await fireEvent.press(screen.getByTestId('create-tee-tee-1'));
      await fireEvent.press(screen.getByTestId('create-next'));
      await fireEvent.press(await screen.findByTestId('create-player-p2'));
      await fireEvent.press(screen.getByTestId('create-player-p3'));
      await fireEvent.press(screen.getByTestId('create-next'));
      await fireEvent.press(screen.getByTestId('create-publish'));

      const [draft] = publishGameMock.mock.calls.at(-1)!;
      expect(draft.setup).toEqual(expectSetup);
      expect(buildDraftPayload(draft).payload.mode_config).toEqual(expectModeConfig);
      publishGameMock.mockClear();
    },
  );
});

describe('CreateGame: lagskjermen (#3097 PR 5)', () => {
  it('brettet går til lagene, «Jevne lag» fordeler, tilbake fra «Klar?» er lagskjermen, og intervallet følger med', async () => {
    (fetchFormatCatalog as jest.Mock).mockResolvedValueOnce([
      { slug: 'best_ball', label: 'Best ball', iconKey: 'b', isPrimary: true, sortOrder: 10 },
    ]);
    await renderWizard();
    await screen.findByTestId('create-count');
    await setCount(2);
    await fireEvent.press(await screen.findByTestId('create-format-best_ball'));
    await fireEvent.press(screen.getByTestId('create-next'));
    await fireEvent.press(await screen.findByTestId('create-course-course-1'));
    await fireEvent.press(screen.getByTestId('create-tee-tee-1'));
    await fireEvent.press(screen.getByTestId('create-next'));

    // Med påmeldingsvalget er tittelen «Hvordan får dere spillere?», som nettet.
    expect(screen.getByText('Hvordan får dere spillere?')).toBeTruthy();
    await fireEvent.press(await screen.findByTestId('create-player-p2'));
    expect(screen.getByTestId('player-tray-count')).toHaveTextContent('2 av 2');
    // Nettets undertekst (`pickerSubtitle`), under «Hvordan får dere spillere?».
    expect(screen.getByTestId('create-step-subtitle')).toHaveTextContent(/^Best ball · 2 spillere/);
    expect(screen.getByTestId('create-next')).toHaveTextContent('Neste: lagene');
    await fireEvent.press(screen.getByTestId('create-next'));

    expect(screen.getByTestId('create-step-teams')).toBeTruthy();
    expect(screen.getByTestId('create-step-title')).toHaveTextContent('Hvem skal spille?');
    expect(screen.getByTestId('create-step-subtitle')).toHaveTextContent(
      'Velg et partall spillere, så fordeler du lag og flights',
    );
    // Uten lag er «Neste» grå med nettets «Mangler».
    expect(screen.getByTestId('create-next').props.accessibilityState).toMatchObject({ disabled: true });
    expect(screen.getByTestId('create-next-hint')).toHaveTextContent('Mangler: lagfordeling (2 per lag)');
    await fireEvent.press(screen.getByTestId('create-teams-balance'));
    expect(screen.getByTestId('create-team-card-1')).toHaveTextContent(/Ada/);
    // Ett par gir ingen spredning, så linja står tom, som på nettet. Summen: 12,4 + 8,1.
    expect(screen.getByTestId('create-team-hcp-1')).toHaveTextContent(/Sum HCP20,5/);
    await fireEvent.press(screen.getByTestId('create-next'));

    // Tilbake fra «Klar?» står lagskjermen, som nettets `goPrev`; så velgeren.
    await pressBack();
    expect(screen.getByTestId('create-step-teams')).toBeTruthy();
    await pressBack();
    expect(screen.getByTestId('create-player-grid')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('create-next'));
    await fireEvent.press(screen.getByTestId('create-next'));
    await fireEvent.press(screen.getByTestId('create-publish'));

    const [draft] = publishGameMock.mock.calls.at(-1)!;
    expect(draft.teeIntervalMinutes).toBe(10);
    expect(draft.players.map((p: { teamNumber: number | null }) => p.teamNumber)).toEqual([1, 1]);
  });
});

describe('CreateGame: Minicup (#3199)', () => {
  const FOUR = [
    ...mockCandidates,
    { ...mockCandidates[1]!, id: 'p4', name: 'Kari Karlsen' },
    { ...mockCandidates[1]!, id: 'p5', name: 'Nina Nes' },
  ];
  const state = (id: string) => screen.getByTestId(id).props.accessibilityState;
  const draftSent = () => publishGameMock.mock.calls.at(-1)![0];

  /** Fram til spillersteget. `first` er et format valgt før Minicup. */
  async function toPlayers(slug = 'mini_cup') {
    fetchRosterCandidatesMock.mockResolvedValueOnce(FOUR as never);
    (fetchFormatCatalog as jest.Mock).mockResolvedValueOnce([
      entry('mini_cup', 'Sluttspill', true),
      entry('stableford', 'Stableford'),
    ]);
    await renderWizard();
    await fireEvent.press(await screen.findByTestId(`create-format-${slug}`));
    await fireEvent.press(screen.getByTestId('create-next'));
    await fireEvent.press(await screen.findByTestId('create-course-course-1'));
    await fireEvent.press(screen.getByTestId('create-tee-tee-1'));
    await fireEvent.press(screen.getByTestId('create-next'));
    await screen.findByTestId('create-player-p2');
  }
  const pick = async (...ids: string[]) => {
    for (const id of ids) await fireEvent.press(screen.getByTestId(`create-player-${id}`));
  };

  it('tre på en fast liste stopper; fire kommer til semifinalene, og valgene går med til «Klar?» og publiseringen', async () => {
    await toPlayers();
    await pick('p2', 'p3');
    expect(screen.getByTestId('create-next')).toHaveTextContent('Neste: semifinalene');
    expect(state('create-next')).toMatchObject({ disabled: true });
    await pick('p4');
    await fireEvent.press(screen.getByTestId('create-next'));

    expect(screen.getByTestId('create-step-title')).toHaveTextContent('Sluttspill');
    // Ordet skal ha plass på én linje på største skrift.
    expect(screen.getByTestId('create-step-title').props.maxFontSizeMultiplier).toBeLessThanOrEqual(3);
    expect(screen.queryByTestId('create-step-subtitle')).toBeNull();
    expect(screen.queryByTestId('player-tray')).toBeNull();
    expect(screen.getByTestId('mini-cup-pairing-12-34')).toHaveTextContent('Jørgen mot Ada, Ola mot Kari');
    expect(state('mini-cup-pairing-12-34')).toMatchObject({ selected: true });
    expect(state('mini-cup-tie-last_hole_won')).toMatchObject({ selected: true });
    await fireEvent.press(screen.getByTestId('mini-cup-pairing-14-23'));
    await fireEvent.press(screen.getByTestId('mini-cup-tie-fewest_strokes'));
    await fireEvent.press(screen.getByTestId('create-next'));

    expect(screen.getByTestId('ready-row-semifinals')).toHaveTextContent(
      rowPart('Semifinaler', 'Jørgen mot Kari, Ada mot Ola · Færrest slag'),
    );
    expect(screen.getByText('Semifinalene kan ikke endres etter publisering.')).toBeTruthy();

    // Tilbake: semifinalene, så spillerne, med valgene beholdt.
    await pressBack();
    expect(state('mini-cup-pairing-14-23')).toMatchObject({ selected: true });
    await pressBack();
    expect(screen.getByTestId('create-player-grid')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('create-next'));
    await fireEvent.press(screen.getByTestId('create-next'));
    await fireEvent.press(screen.getByTestId('ready-row-semifinals'));
    expect(state('mini-cup-pairing-14-23')).toMatchObject({ selected: true });
    expect(state('mini-cup-tie-fewest_strokes')).toMatchObject({ selected: true });
    await fireEvent.press(screen.getByTestId('create-next'));
    await fireEvent.press(screen.getByTestId('create-publish'));
    const { payload } = buildDraftPayload(draftSent());
    expect(payload.errorCode).toBeUndefined();
    // Navnene på raden og plassene som lagres, må peke på de samme fire.
    expect(payload.players.map((p) => [p.user_id, p.team_number])).toEqual([['me', 1], ['p2', 2], ['p3', 3], ['p4', 4]]);
    expect(payload.mode_config).toMatchObject({
      tie: 'fewest_strokes',
      matches: [{ sides: [{ seat: 1 }, { seat: 4 }] }, { sides: [{ seat: 2 }, { seat: 3 }] }, {}, {}],
    });
  });

  it('et trykk på «Semifinaler» rett etter at «Klar?» åpnet, bytter ikke side', async () => {
    await toPlayers();
    await pick('p2', 'p3', 'p4');
    await fireEvent.press(screen.getByTestId('create-next'));
    await withFastTaps(async (wait) => {
      await fireEvent.press(screen.getByTestId('create-next'));
      wait(299);
      await fireEvent.press(screen.getByTestId('ready-row-semifinals'));
      expect(screen.getByTestId('create-publish')).toBeTruthy();
      wait(1);
      await fireEvent.press(screen.getByTestId('ready-row-semifinals'));
      expect(screen.getByTestId('mini-cup-pairing-12-34')).toBeTruthy();
    });
  });

  it('plassene og ventelista endres ikke av et trykk rett etter at «Klar?» åpnet', async () => {
    await toPlayers();
    await pickRegistration('open');
    await fireEvent.press(screen.getByTestId('create-next'));
    await withFastTaps(async (wait) => {
      await fireEvent.press(screen.getByTestId('create-next'));
      const waitlist = () => state('waitlist-toggle').checked;
      const before = waitlist();
      const tapBoth = async () => {
        await fireEvent.press(screen.getByTestId('seats-more'));
        await fireEvent.press(screen.getByTestId('waitlist-toggle'));
      };
      wait(299);
      await tapBoth();
      expect(screen.getByTestId('seats-value')).toHaveTextContent('–');
      expect(waitlist()).toBe(before);
      wait(1);
      await tapBoth();
      expect(screen.getByTestId('seats-value')).toHaveTextContent('4');
      expect(waitlist()).toBe(!before);
    });
  });

  it('en byttet spiller gir den første raden igjen, og regelen ved likt står', async () => {
    await toPlayers();
    await pick('p2', 'p3', 'p4');
    await fireEvent.press(screen.getByTestId('create-next'));
    await fireEvent.press(screen.getByTestId('mini-cup-pairing-14-23'));
    await fireEvent.press(screen.getByTestId('mini-cup-tie-fewest_strokes'));
    await pressBack();
    await pick('p4', 'p5');
    await fireEvent.press(screen.getByTestId('create-next'));
    expect(state('mini-cup-pairing-12-34')).toMatchObject({ selected: true });
    expect(screen.getByTestId('mini-cup-pairing-12-34')).toHaveTextContent('Jørgen mot Ada, Ola mot Nina');
    expect(state('mini-cup-tie-fewest_strokes')).toMatchObject({ selected: true });
  });

  it('med åpen påmelding og bare deg på lista velger du regelen og kommer til «Klar?», der plassene er fire eller uten grense', async () => {
    await toPlayers();
    await pickRegistration('open');
    expect(state('create-next')).toMatchObject({ disabled: false });
    await fireEvent.press(screen.getByTestId('create-next'));
    expect(screen.queryByTestId('mini-cup-pairing-12-34')).toBeNull();
    expect(screen.getByText(/^Dere er ikke fire ennå\./)).toBeTruthy();
    await fireEvent.press(screen.getByTestId('create-next'));
    expect(screen.getByTestId('ready-row-semifinals')).toHaveTextContent(
      rowPart('Semifinaler', '1 mot 2 og 3 mot 4 · Sist vunnet hull'),
    );
    // Færre plasser enn fire ville gjort at runden aldri kunne starte (`organizerCapBounds`).
    expect(screen.getByTestId('seats-value')).toHaveTextContent('–');
    await fireEvent.press(screen.getByTestId('seats-more'));
    expect(screen.getByTestId('seats-value')).toHaveTextContent('4');
    expect(state('seats-more')).toMatchObject({ disabled: true });
    await fireEvent.press(screen.getByTestId('seats-less'));
    expect(screen.getByTestId('seats-and-deadline')).toHaveTextContent(textPart('Formatet tar høyst 4 spillere'));
    expect(screen.getByTestId('waitlist-toggle')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('seats-more'));
    await fireEvent.press(screen.getByTestId('create-publish'));
    expect(buildDraftPayload(draftSent()).payload).toMatchObject({ registration_cap: 4, waitlist_enabled: true });
  });

  it('fem på lista stopper, også når den er valgfri', async () => {
    await toPlayers('stableford');
    await pick('p2', 'p3', 'p4', 'p5');
    await pickRegistration('open');
    await pressBack();
    await pressBack();
    await fireEvent.press(screen.getByTestId('create-format-change'));
    await fireEvent.press(await screen.findByTestId('create-format-mini_cup'));
    await fireEvent.press(screen.getByTestId('create-next'));
    await fireEvent.press(screen.getByTestId('create-next'));
    expect(state('create-next')).toMatchObject({ disabled: true });
    expect(screen.getByText(/for mange spillere/)).toBeTruthy();
  });

  it('shotgun fra et annet format følger ikke med, og valget står ikke', async () => {
    await toPlayers('stableford');
    await pick('p2', 'p3', 'p4');
    await pressBack();
    await fireEvent(screen.getByTestId('create-shotgun'), 'valueChange', true);
    await pressBack();
    await fireEvent.press(screen.getByTestId('create-format-change'));
    await fireEvent.press(await screen.findByTestId('create-format-mini_cup'));
    await fireEvent.press(screen.getByTestId('create-next'));
    expect(screen.queryByTestId('create-shotgun')).toBeNull();
    await fireEvent.press(screen.getByTestId('create-next'));
    await fireEvent.press(screen.getByTestId('create-next'));
    await fireEvent.press(screen.getByTestId('create-next'));
    await fireEvent.press(screen.getByTestId('create-publish'));
    expect(draftSent()).toMatchObject({ gameMode: 'mini_cup', startType: 'first_tee' });
  });
});

describe('CreateGame: Sluttspill for åtte og seksten (#3199)', () => {
  const NAMES = ['Ada Aas', 'Ola Olsen', 'Kari Karlsen', 'Nina Nes', 'Per Pil', 'Siri Sand', 'Tor Tun', 'Una Ur'];
  const PEOPLE = NAMES.map((name, i) => ({ ...mockCandidates[1]!, id: `p${i + 2}`, name, hcpIndex: 5 + i }));
  const SEVEN = PEOPLE.slice(0, 7).map((p) => p.id);
  const createKnockoutMock = createKnockout as jest.MockedFunction<typeof createKnockout>;
  const state = (id: string) => screen.getByTestId(id).props.accessibilityState;
  const press = async (...ids: string[]) => {
    for (const id of ids) await fireEvent.press(screen.getByTestId(id));
  };
  const pick = (...ids: string[]) => press(...ids.map((id) => `create-player-${id}`));
  const seats = () => screen.getAllByTestId(/^draw-player-/).map((seat) => seat.props.testID.replace('draw-player-', ''));

  beforeEach(() => {
    mockSizes.allowed = [8, 16];
    createKnockoutMock.mockReset();
    publishGameMock.mockClear();
  });

  async function toFormat(people = PEOPLE) {
    fetchRosterCandidatesMock.mockResolvedValueOnce(people as never);
    (fetchFormatCatalog as jest.Mock).mockResolvedValueOnce([entry('mini_cup', 'Sluttspill', true), entry('stableford', 'Stableford')]);
    const { navigation } = await renderWizard();
    await screen.findByTestId('create-format-mini_cup');
    return navigation;
  }
  async function toPlayers(people = PEOPLE) {
    const navigation = await toFormat(people);
    await press('create-format-mini_cup', 'create-knockout-players-8', 'create-next');
    await fireEvent.press(await screen.findByTestId('create-course-course-1'));
    await press('create-tee-tee-1', 'create-next');
    await screen.findByTestId('create-player-p2');
    return navigation;
  }

  it('et trykk på en størrelse setter også telleren, og + og − skifter aldri størrelsen', async () => {
    await toFormat();
    await press('create-format-mini_cup');
    expect(state('create-knockout-players-4')).toMatchObject({ checked: true });
    expect(screen.getByText('To semifinaler, så finale og bronsefinale')).toBeTruthy();
    await press('create-knockout-players-8');
    expect(screen.getByTestId('create-count-value')).toHaveTextContent('8');
    expect(screen.getByText('To runder på 18 hull')).toBeTruthy();
    expect(state('create-next')).toMatchObject({ disabled: false });

    await setCount(10);
    expect(state('create-knockout-players-8')).toMatchObject({ checked: true });
    expect(screen.getByTestId('create-knockout-wrong-count')).toHaveTextContent('Sluttspill for 8 har ikke plass til 10 spillere.');
    expect(state('create-next')).toMatchObject({ disabled: true });
    await setCount(7);
    expect(screen.getByTestId('create-knockout-wrong-count')).toHaveTextContent('Sluttspill for 8 trenger 8 spillere.');
    expect(screen.getByTestId('create-knockout-wrong-count')).toHaveStyle({ fontFamily: FONTS.sansSemiBold });
    expect(state('create-next')).toMatchObject({ disabled: true });
  });

  it.each(['draw', 'round2'])('et trykk på raden «%s» rett etter at «Klar?» åpnet, bytter ikke side', async (row) => {
    await toPlayers();
    await pick(...SEVEN);
    await press('create-next');
    await withFastTaps(async (wait) => {
      await press('create-next');
      wait(299);
      await press(`ready-row-${row}`);
      expect(screen.getByTestId('create-publish')).toBeTruthy();
      wait(1);
      await press(`ready-row-${row}`);
      expect(screen.getByTestId('draw-row-way')).toBeTruthy();
    });
  });

  it('står telleren på seksten når formatet velges, er det sluttspill for seksten', async () => {
    await toFormat();
    await setCount(16);
    expect(screen.queryByText(/semifinale/i)).toBeNull();
    await press('create-format-mini_cup');
    expect(state('create-knockout-players-16')).toMatchObject({ checked: true });
  });

  it.each([
    ['størrelsene er av', () => { mockSizes.allowed = []; }],
    ['størrelsene kunne ikke leses', () => { mockSizes.allowed = []; mockSizes.ok = false; }],
  ])('%s: bare fire, og ingen spørsmål om antall', async (_name, arrange) => {
    arrange();
    await toFormat();
    await press('create-format-rules-mini_cup');
    expect(screen.queryByText(/Er dere åtte/)).toBeNull();
    await press('create-format-mini_cup');
    expect(screen.queryByTestId('create-knockout-players')).toBeNull();
    await setCount(8);
    expect(screen.queryByTestId('create-format-mini_cup')).toBeNull();
  });

  it('feilet hentingen av størrelsene, sier steget det, og «Prøv igjen» henter dem', async () => {
    mockSizes.allowed = [];
    mockSizes.ok = false;
    await toFormat();
    expect(screen.queryByTestId('create-knockout-sizes-failed')).toBeNull();
    await press('create-format-mini_cup');
    expect(screen.getByTestId('create-knockout-sizes-failed')).toHaveTextContent(
      'Fikk ikke hentet hvor mange dere kan være. Sjekk nettet og prøv igjen.',
    );
    // Fire går uansett.
    expect(state('create-next')).toMatchObject({ disabled: false });

    mockSizes.allowed = [8, 16];
    mockSizes.ok = true;
    await press('create-knockout-sizes-retry');
    expect(await screen.findByTestId('create-knockout-players-8')).toBeTruthy();
    expect(screen.queryByTestId('create-knockout-sizes-failed')).toBeNull();
  });

  it('feilet hentingen mens telleren står på åtte, sier lista hvorfor Sluttspill mangler', async () => {
    mockSizes.allowed = [];
    mockSizes.ok = false;
    await toFormat();
    await press('create-format-mini_cup');
    await setCount(8);
    expect(screen.queryByTestId('create-format-mini_cup')).toBeNull();
    expect(screen.getByTestId('create-knockout-sizes-failed')).toHaveTextContent(
      'Fikk ikke hentet Sluttspill for 8. Sjekk nettet og prøv igjen.',
    );
    await setCount(7);
    expect(screen.queryByTestId('create-knockout-sizes-failed')).toBeNull();
    await setCount(16);
    mockSizes.allowed = [8, 16];
    mockSizes.ok = true;
    await press('create-knockout-sizes-retry');
    expect(await screen.findByTestId('create-format-mini_cup')).toBeTruthy();
    expect(screen.queryByTestId('create-knockout-sizes-failed')).toBeNull();
  });

  it('er formatet slått av, sier ikke steget noe om Sluttspill', async () => {
    mockSizes.allowed = [];
    mockSizes.ok = false;
    (fetchFormatCatalog as jest.Mock).mockResolvedValueOnce([entry('stableford', 'Stableford', true)]);
    await renderWizard();
    await screen.findByTestId('create-format-stableford');
    await setCount(8);
    expect(screen.queryByTestId('create-knockout-sizes-failed')).toBeNull();
  });

  it('er størrelsene av, står det ingen feil', async () => {
    mockSizes.allowed = [];
    await toFormat();
    await setCount(8);
    expect(screen.queryByTestId('create-knockout-sizes-failed')).toBeNull();
    await setCount(4);
    await press('create-format-mini_cup');
    expect(screen.queryByTestId('create-knockout-sizes-failed')).toBeNull();
  });

  it('regelteksten nevner størrelsene som er slått på', async () => {
    mockSizes.allowed = [8];
    await toFormat();
    await press('create-format-rules-mini_cup');
    expect(screen.getByText(/^Er dere åtte/)).toBeTruthy();
    expect(screen.queryByText(/^Er dere seksten/)).toBeNull();
  });

  it('åtte: alle plassene fylles, trekkes og byttes, og hele sluttspillet sendes i ett kall', async () => {
    createKnockoutMock.mockResolvedValueOnce({ ok: true, id: 'k1' });
    const navigation = await toPlayers();
    expect(screen.queryByTestId('create-email-card')).toBeNull();
    await pick(...SEVEN.slice(0, 6));
    expect(screen.getByTestId('player-tray-count')).toHaveTextContent(/7 av 8/);
    expect(screen.getByTestId('create-next')).toHaveTextContent('Neste: trekningen');
    expect(state('create-next')).toMatchObject({ disabled: true });
    await pick('p8');
    // Den niende har ingen plass.
    expect(state('create-player-p9')).toMatchObject({ disabled: true });
    await press('create-next');

    expect(screen.getByTestId('create-step-title')).toHaveTextContent('Trekningen');
    expect(seats().sort()).toEqual(['me', ...SEVEN].sort());
    await press('draw-row-way', 'draw-way-handicap');
    // Lavest handicap (p2) møter det høyeste (deg, 12,4).
    expect(seats().slice(0, 2)).toEqual(['p2', 'me']);
    await press('draw-player-p2', 'draw-player-p3', 'draw-row-round2', 'draw-round2-top_four', 'draw-row-interval', 'draw-interval-12');
    const drawn = seats();
    await press('create-next');

    expect(screen.getByTestId('ready-row-draw')).toHaveTextContent(rowPart('Trekningen', 'Byttet selv · Sist vunnet hull'));
    expect(screen.getByTestId('ready-row-teeOff')).toHaveTextContent(/Runde 1lørdag .*første start 09:00\s*siste start 09:12/);
    expect(screen.getByTestId('ready-row-round2')).toHaveTextContent(rowPart('Runde 2', 'Bare de fire beste'));
    expect(screen.queryByTestId('ready-row-semifinals')).toBeNull();
    expect(screen.queryByTestId('create-repeat-weekly')).toBeNull();
    expect(screen.getByText('To runder. Runde 2 settes opp når runde 1 er ferdig.')).toBeTruthy();

    // Tilbake til trekningen og fram igjen: byttet står.
    await pressBack();
    expect(seats()).toEqual(drawn);
    await press('create-next', 'create-publish');

    expect(publishGameMock).not.toHaveBeenCalled();
    const [request] = createKnockoutMock.mock.calls[0]!;
    expect(request).toMatchObject({
      draw: 'manual',
      tie: 'last_hole_won',
      round2For: 'top_four',
      intervalMinutes: 12,
      allowancePct: 100,
      eveningReminder: true,
      courseId: 'course-1',
      teeBoxId: 'tee-1',
    });
    expect(request.id).toMatch(/^wizard-game-id-/);
    expect(request.balls.flat()).toEqual(drawn);
    expect(navigation.replace).toHaveBeenCalledWith('Knockout', { knockoutId: 'k1' });
  });

  it('en byttet spiller gir en ny trekning på samme måte', async () => {
    await toPlayers();
    await pick(...SEVEN);
    await press('create-next', 'draw-row-way', 'draw-way-handicap');
    await pressBack();
    await pick('p2', 'p9');
    await press('create-next');
    expect(screen.getByLabelText('Hvem møter hvem, Etter handicap')).toBeTruthy();
    // Nå er p3 lavest, og p9 har fått plass.
    expect(seats()[0]).toBe('p3');
    expect(seats()).toContain('p9');
  });

  it('et avslag står på «Klar?», og neste forsøk bruker samme id', async () => {
    createKnockoutMock
      .mockResolvedValueOnce({ ok: false, reason: 'player_not_allowed', userIds: ['p3'], balls: [] })
      .mockResolvedValueOnce({ ok: false, reason: 'other_setup', userIds: [], balls: [] });
    const navigation = await toPlayers();
    await pick(...SEVEN);
    await press('create-next', 'create-next', 'create-publish');
    expect(screen.getByText('Du kan ikke legge til Ola Olsen. Velg en annen spiller.')).toBeTruthy();
    await press('create-publish');
    expect(screen.getByText(/^Sluttspillet ble laget første gang/)).toBeTruthy();
    const [first, second] = createKnockoutMock.mock.calls;
    expect(second![0].id).toBe(first![0].id);
    expect(navigation.replace).not.toHaveBeenCalled();
  });

  it('et tomt navn blir «Sluttspill», og en andel over 100 sier hva som er galt før noe sendes', async () => {
    createKnockoutMock.mockResolvedValueOnce({ ok: true, id: 'k1' });
    await toPlayers();
    await pick(...SEVEN);
    await press('create-next', 'draw-row-allowance');
    await fireEvent.changeText(screen.getByTestId('create-allowance'), '110');
    await press('create-next');
    await fireEvent.changeText(screen.getByTestId('create-name'), '  ');
    await press('create-publish');
    expect(screen.getByText('HCP-andelen må være et helt tall mellom 0 og 100.')).toBeTruthy();
    expect(createKnockoutMock).not.toHaveBeenCalled();

    await pressBack();
    await press('draw-row-allowance');
    await fireEvent.changeText(screen.getByTestId('create-allowance'), '100');
    await press('create-next', 'create-publish');
    expect(createKnockoutMock.mock.calls[0]![0]).toMatchObject({ name: 'Sluttspill', allowancePct: 100 });
  });

  it('en ball med bare gjester stopper «Neste», og sier hvilken ball det er', async () => {
    const { createGuest } = require('../data/guests') as { createGuest: jest.Mock };
    await toPlayers();
    await pick('p2', 'p3', 'p4');
    const guests = ['g1', 'g2', 'g3', 'g4'];
    for (const id of guests) {
      createGuest.mockResolvedValueOnce({
        ok: true,
        guest: { id, name: `Gjest ${id}`, hcpIndex: 20, tee: 'M', gender: 'mens', level: 'normal' },
      });
      await press('create-guest-card');
      await fireEvent.changeText(screen.getByTestId('create-guest-form-name'), `Gjest ${id}`);
      await fireEvent.changeText(screen.getByTestId('create-guest-form-hcp'), '20');
      await press('create-guest-form-submit');
    }
    await press('create-next');
    // Gjestene over i ball B, én om gangen.
    for (const guest of guests) {
      const now = seats();
      if (now.indexOf(guest) >= 4) continue;
      await press(`draw-player-${guest}`, `draw-player-${now.slice(4).find((id) => !guests.includes(id))}`);
    }
    expect(state('create-next')).toMatchObject({ disabled: true });
    expect(screen.getByTestId('create-next-hint')).toHaveTextContent(/^I ball B er alle gjester/);
    await press('draw-player-g1', 'draw-player-me');
    expect(state('create-next')).toMatchObject({ disabled: false });
  });

  it('åpen påmelding og «Nå» fra et annet format følger ikke med, og andelen av handicap gjelder hele sluttspillet', async () => {
    createKnockoutMock.mockResolvedValueOnce({ ok: true, id: 'k1' });
    await toFormat();
    await setCount(8);
    await press('create-format-stableford', 'create-next');
    await fireEvent.press(await screen.findByTestId('create-course-course-1'));
    await press('create-tee-tee-1', 'create-next');
    await screen.findByTestId('create-player-p2');
    await pick(...SEVEN);
    await pickRegistration('open');
    await pressBack();
    await press('create-teeoff-line', 'create-teeoff-now');
    await pressBack();
    await press('create-format-change', 'create-format-mini_cup', 'create-next');
    expect(screen.queryByTestId('create-teeoff-now')).toBeNull();
    await press('create-next');
    expect(screen.queryByTestId('create-registration-line')).toBeNull();
    await press('create-next', 'draw-row-allowance');
    await fireEvent.changeText(screen.getByTestId('create-allowance'), '90');
    expect(screen.getByLabelText('Andel av handicap, 90\u00a0%')).toBeTruthy();
    await press('create-next');
    expect(screen.getByTestId('ready-row-players')).toHaveTextContent(rowPart('Spillere', '8 spillere · Privat'));
    expect(screen.queryByTestId('seats-and-deadline')).toBeNull();
    await openAdvanced();
    expect(screen.getAllByTestId(/^ready-advanced-/).map((row) => row.props.testID)).toEqual(['ready-advanced-handicap']);
    await press('create-publish');
    expect(createKnockoutMock.mock.calls[0]![0]).toMatchObject({ allowancePct: 90 });
  });

  it('mangler en spiller profil, kan dere ikke trekke etter handicap', async () => {
    await toPlayers(PEOPLE.map((p) => (p.id === 'p3' ? { ...p, pending: true } : p)));
    await pick(...SEVEN);
    await press('create-next', 'draw-row-way');
    expect(state('draw-way-handicap')).toMatchObject({ disabled: true });
  });
});

// #3097 tillegg 3: tee-tegnet per spiller på spillersteget (#3105). Komponenten
// er dekket i `PlayersStep.test.tsx`; her står koblingen til utkastet.
describe('CreateGame: tee-tegnet per spiller (#3105)', () => {
  // Før hver test: kall fra testene over lekker ellers inn i `calls[0]`.
  beforeEach(() => publishGameMock.mockClear());

  async function toPlayersOnGul() {
    await renderWizard();
    await formatToPlayers('stableford');
    await fireEvent.press(await screen.findByTestId('create-player-p2'));
  }

  it('en egen tee går i utkastet, og kategorien klemmes mot den teen', async () => {
    await toPlayersOnGul();
    expect(screen.getByTestId('create-tee-chip-p2')).toHaveTextContent('Gul');
    expect(screen.getByTestId('create-tee-sign-p2')).toHaveTextContent('Dame');
    await fireEvent.press(screen.getByTestId('create-tee-chip-p2'));
    await fireEvent.press(screen.getByTestId('create-tee-chip-p2-option-tee-2'));
    expect(screen.getByTestId('create-tee-chip-p2')).toHaveTextContent('Hvit');
    // Hvit rater ikke dame: Ada står som herre fra den teen.
    expect(screen.getByTestId('create-tee-sign-p2')).toHaveTextContent('Herre');

    await fireEvent.press(screen.getByTestId('create-next'));
    await fireEvent.press(screen.getByTestId('create-publish'));
    const draft = publishGameMock.mock.calls[0]![0];
    expect(draft.teeBoxId).toBe('tee-1');
    expect(draft.players.find((p) => p.userId === 'p2')).toEqual(
      expect.objectContaining({ teeBoxId: 'tee-2', teeGender: 'M' }),
    );
    expect(draft.players.find((p) => p.userId === 'me')?.teeBoxId ?? null).toBeNull();
  });

  it('rundens tee i arket er ingen egen tee', async () => {
    await toPlayersOnGul();
    await fireEvent.press(screen.getByTestId('create-tee-chip-p2'));
    await fireEvent.press(screen.getByTestId('create-tee-chip-p2-option-tee-2'));
    await fireEvent.press(screen.getByTestId('create-tee-chip-p2'));
    await fireEvent.press(screen.getByTestId('create-tee-chip-p2-option-tee-1'));
    expect(screen.getByTestId('create-tee-chip-p2')).toHaveTextContent('Gul');
    expect(screen.getByTestId('create-tee-sign-p2')).toHaveTextContent('Dame');
    await fireEvent.press(screen.getByTestId('create-next'));
    await fireEvent.press(screen.getByTestId('create-publish'));
    const draft = publishGameMock.mock.calls[0]![0];
    expect(draft.players.find((p) => p.userId === 'p2')?.teeBoxId ?? null).toBeNull();
  });

  it('en ny rundens tee tar bort de egne som nå er den, så de ikke kommer tilbake', async () => {
    await toPlayersOnGul();
    await fireEvent.press(screen.getByTestId('create-tee-chip-p2'));
    await fireEvent.press(screen.getByTestId('create-tee-chip-p2-option-tee-2'));

    // Tilbake til «Hvor og når?»: Hvit blir rundens, så Gul igjen.
    await pressBack();
    await fireEvent.press(screen.getByTestId('create-tee-line'));
    await fireEvent.press(screen.getByTestId('create-tee-tee-2'));
    // Valget foldet Tee sammen: åpne linja igjen før neste valg.
    await fireEvent.press(screen.getByTestId('create-tee-line'));
    await fireEvent.press(screen.getByTestId('create-tee-tee-1'));
    await fireEvent.press(screen.getByTestId('create-next'));
    expect(screen.getByTestId('create-tee-chip-p2')).toHaveTextContent('Gul');
  });

  // #3174: gjesten følger sin egen kategori når teen byttes, som en vanlig spiller.
  describe('gjester når rundens tee byttes', () => {
    const sign = (id: string) => screen.getByTestId(`create-tee-sign-${id}`);
    const pickTee = async (id: string) => {
      await pressBack();
      await fireEvent.press(screen.getByTestId('create-tee-line'));
      await fireEvent.press(screen.getByTestId(`create-tee-${id}`));
      await fireEvent.press(screen.getByTestId('create-next'));
    };
    /** Dina (dame) og Jo (junior) er lagt til på «57», som bare har tall for herrer. */
    async function withGuestsOn57() {
      const { fetchEarlierGuests } = require('../data/guests') as Record<string, jest.Mock>;
      const earlier = [
        { id: 'dina', name: 'Dina', hcpIndex: 17, tee: 'D' },
        { id: 'jo', name: 'Jo', hcpIndex: 27, tee: 'J' },
      ];
      fetchEarlierGuests.mockResolvedValueOnce(earlier).mockResolvedValueOnce(earlier);
      (fetchCourses as jest.Mock).mockResolvedValueOnce([
        {
          id: 'course-1',
          name: 'Losby Golfklubb',
          tees: [
            { id: 'tee-1', name: '57', hasMens: true, hasLadies: false, hasJuniors: false },
            { id: 'tee-2', name: 'Gul', hasMens: true, hasLadies: true, hasJuniors: true },
          ],
        },
      ]);
      await renderWizard();
      await formatToPlayers('stableford');
      await fireEvent.press(await screen.findByTestId('create-guest-card'));
      for (const id of ['dina', 'jo']) {
        await fireEvent.press(await screen.findByTestId(`create-guest-form-earlier-${id}`));
        await fireEvent.press(screen.getByTestId('create-guest-form-submit'));
      }
      expect(sign('dina')).toHaveTextContent('Herre');
      expect(sign('jo')).toHaveTextContent('Herre');
    }

    it('fra «57» til «Gul» og tilbake', async () => {
      await withGuestsOn57();
      await pickTee('tee-2');
      expect(sign('dina')).toHaveTextContent('Dame');
      expect(sign('jo')).toHaveTextContent('Junior');
      await fireEvent.press(screen.getByTestId('create-next'));
      await fireEvent.press(screen.getByTestId('create-publish'));
      expect(publishGameMock.mock.calls[0]![0].players.map((p) => [p.userId, p.teeGender])).toEqual([
        ['me', 'M'],
        ['dina', 'D'],
        ['jo', 'J'],
      ]);
      await pressBack();
      await pickTee('tee-1');
      expect(sign('dina')).toHaveTextContent('Herre');
      expect(sign('jo')).toHaveTextContent('Herre');
    });

    it('arrangørens eget valg under «Tee per spiller» står', async () => {
      await withGuestsOn57();
      await pickTee('tee-2');
      await fireEvent.press(sign('dina'));
      await fireEvent.press(screen.getByTestId('create-tee-sign-dina-option-J'));
      await pickTee('tee-1');
      expect(sign('dina')).toHaveTextContent('Herre');
      await pickTee('tee-2');
      expect(sign('dina')).toHaveTextContent('Junior');
      expect(sign('jo')).toHaveTextContent('Junior');
    });
  });

  // Evaluatoren (runde 1): sperren leser teen spilleren spiller fra, ikke rundens.
  it('publiseringen er åpen når spilleren står på en rated kategori fra sin egen tee', async () => {
    (fetchCourses as jest.Mock).mockResolvedValueOnce([
      {
        id: 'course-1',
        name: 'Losby Golfklubb',
        tees: [
          { id: 'tee-d', name: 'Rød', hasMens: false, hasLadies: true, hasJuniors: false },
          { id: 'tee-m', name: 'Gul', hasMens: true, hasLadies: false, hasJuniors: false },
        ],
      },
    ]);
    await renderWizard();
    await fireEvent.press(await screen.findByTestId('create-format-stableford'));
    await fireEvent.press(screen.getByTestId('create-next'));
    await fireEvent.press(await screen.findByTestId('create-course-course-1'));
    await fireEvent.press(screen.getByTestId('create-tee-tee-d'));
    await fireEvent.press(screen.getByTestId('create-next'));
    await fireEvent.press(await screen.findByTestId('create-player-p2'));
    // Rundens Rød rater bare dame; Gul bare herre. Ada flyttes til Gul og blir herre.
    await fireEvent.press(screen.getByTestId('create-tee-chip-p2'));
    await fireEvent.press(screen.getByTestId('create-tee-chip-p2-option-tee-m'));
    expect(screen.getByTestId('create-tee-sign-p2')).toHaveTextContent('Herre');
    await fireEvent.press(screen.getByTestId('create-next'));
    expect(screen.getByTestId('create-publish').props.accessibilityState?.disabled).toBeFalsy();
    await fireEvent.press(screen.getByTestId('create-publish'));
    const draft = publishGameMock.mock.calls[0]![0];
    expect(draft.players.find((p) => p.userId === 'p2')).toEqual(
      expect.objectContaining({ teeBoxId: 'tee-m', teeGender: 'M' }),
    );
  });

  it('en ny bane tar med seg de egne tee-ene, også når arrangøren går tilbake til den første', async () => {
    const losby = {
      id: 'course-1',
      name: 'Losby Golfklubb',
      tees: [
        { id: 'tee-1', name: 'Gul', hasMens: true, hasLadies: true, hasJuniors: true },
        { id: 'tee-2', name: 'Hvit', hasMens: true, hasLadies: false, hasJuniors: true },
      ],
    };
    const other = {
      id: 'course-2',
      name: 'Bogstad Golfklubb',
      tees: [
        { id: 'tee-3', name: 'Gul', hasMens: true, hasLadies: true, hasJuniors: true },
        { id: 'tee-4', name: 'Rød', hasMens: true, hasLadies: true, hasJuniors: true },
      ],
    };
    (fetchCourses as jest.Mock).mockResolvedValueOnce([other, losby]);
    await toPlayersOnGul();
    await fireEvent.press(screen.getByTestId('create-tee-chip-p2'));
    await fireEvent.press(screen.getByTestId('create-tee-chip-p2-option-tee-2'));

    await pressBack();
    // Linjene står sammenfoldet når du kommer tilbake: åpne Bane for søket.
    await fireEvent.press(screen.getByTestId('create-course-line'));
    await fireEvent(screen.getByTestId('create-course-search'), 'focus');
    await fireEvent.press(await screen.findByTestId('create-course-course-2'));
    await fireEvent.press(screen.getByTestId('create-course-line'));
    await fireEvent(screen.getByTestId('create-course-search'), 'focus');
    await fireEvent.press(await screen.findByTestId('create-course-course-1'));
    await fireEvent.press(screen.getByTestId('create-tee-tee-1'));
    await fireEvent.press(screen.getByTestId('create-next'));
    expect(screen.getByTestId('create-tee-chip-p2')).toHaveTextContent('Gul');
  });
});

// #3199: adressen som er skrevet, men ikke lagt til. Før ble den borte uten et ord.
describe('CreateGame: en skrevet e-postadresse følger med videre (#3199)', () => {
  beforeEach(() => publishGameMock.mockClear());

  async function typeEmail(value: string) {
    await renderWizard();
    await formatToPlayers('stableford');
    await fireEvent.press(await screen.findByTestId('create-player-p2'));
    await fireEvent.press(screen.getByTestId('create-email-card'));
    await fireEvent.changeText(screen.getByTestId('create-email-input'), value);
  }

  it('«Neste» legger til en gyldig adresse, og den blir med i publiseringen', async () => {
    publishGameMock.mockResolvedValueOnce({ ok: true, gameId: 'g1' });
    await typeEmail(' Kari@Example.test ');
    await fireEvent.press(screen.getByTestId('create-next'));
    await fireEvent.press(await screen.findByTestId('create-publish'));
    expect(publishGameMock.mock.calls[0]![0].inviteEmails).toEqual(['kari@example.test']);
  });

  it('«Neste» stopper på noe som ikke er en adresse, og sier hvorfor ved feltet', async () => {
    await typeEmail('kari');
    expect(screen.queryByTestId('create-email-error')).toBeNull();
    await fireEvent.press(screen.getByTestId('create-next'));
    expect(screen.queryByTestId('create-publish')).toBeNull();
    expect(within(screen.getByTestId('create-email-form')).getByTestId('create-email-error')).toHaveTextContent(
      'Det ser ikke ut som en e-postadresse. Rett den, eller tøm feltet.',
    );
    // Grunnen står over feltet, så tastaturet ikke dekker den.
    const inForm = within(screen.getByTestId('create-email-form')).getAllByTestId(/^create-email-(error|input)$/);
    expect(inForm.map((el) => el.props.testID)).toEqual(['create-email-error', 'create-email-input']);

    await fireEvent.changeText(screen.getByTestId('create-email-input'), '');
    expect(screen.queryByTestId('create-email-error')).toBeNull();
    await fireEvent.press(screen.getByTestId('create-next'));
    expect(await screen.findByTestId('create-publish')).toBeTruthy();
  });

  it('«+ Gjest» legger til adressen før gjesteskjemaet tar plassen', async () => {
    await typeEmail('kari@example.test');
    await fireEvent.press(screen.getByTestId('create-guest-card'));
    expect(screen.getByTestId('create-guest-form')).toBeTruthy();
    expect(screen.getByTestId('create-email-0')).toHaveTextContent('kari@example.test');
  });

  it('«+ Gjest» venter når det som står der, ikke er en adresse', async () => {
    await typeEmail('kari');
    await fireEvent.press(screen.getByTestId('create-guest-card'));
    expect(screen.queryByTestId('create-guest-form')).toBeNull();
    expect(screen.getByTestId('create-email-error')).toBeTruthy();
  });

  it('er det ikke plass til flere adresser, stopper «Neste» og sier det', async () => {
    await typeEmail('a0@example.test');
    for (let i = 1; i <= 10; i += 1) {
      await fireEvent.press(screen.getByTestId('create-email-add'));
      await fireEvent.changeText(screen.getByTestId('create-email-input'), `a${i}@example.test`);
    }
    await fireEvent.press(screen.getByTestId('create-next'));
    expect(screen.queryByTestId('create-publish')).toBeNull();
    expect(screen.getByTestId('create-email-error')).toHaveTextContent(
      'Det er ikke plass til flere. Tøm feltet for å gå videre.',
    );
  });

  it('tilbake og fram igjen: det du skrev, står der fortsatt', async () => {
    await typeEmail('kari');
    await pressBack();
    await fireEvent.press(screen.getByTestId('create-next'));
    expect((await screen.findByTestId('create-email-input')).props.value).toBe('kari');
  });

  it('lukker du skjemaet selv, er adressen forkastet', async () => {
    await typeEmail('kari@example.test');
    await fireEvent.press(screen.getByTestId('create-email-card'));
    await fireEvent.press(screen.getByTestId('create-next'));
    expect(await screen.findByTestId('create-publish')).toBeTruthy();
    await pressBack();
    expect(screen.queryByTestId('create-email-0')).toBeNull();
    expect(screen.queryByTestId('create-email-form')).toBeNull();
  });
});

// #3174: gjesten som er skrevet, men ikke lagt til. Før ble hen borte uten et ord.
describe('CreateGame: en skrevet gjest forsvinner ikke (#3174)', () => {
  const STOP = 'Trykk «Legg til gjest» først, eller tøm feltene.';
  const field = (name: 'name' | 'hcp') => screen.getByTestId(`create-guest-form-${name}`);
  const type = (name: 'name' | 'hcp', value: string) => fireEvent.changeText(field(name), value);
  const order = () =>
    within(screen.getByTestId('create-guest-form'))
      .getAllByTestId(/^create-guest-form-(name|hcp|not-added)$/)
      .map((el) => el.props.testID.replace('create-guest-form-', ''));
  let spoken: jest.SpyInstance;
  beforeEach(() => {
    spoken = jest.spyOn(AccessibilityInfo, 'announceForAccessibilityWithOptions').mockImplementation(() => {});
  });
  afterEach(() => spoken.mockRestore());

  async function openGuestForm() {
    await renderWizard();
    await formatToPlayers('stableford');
    await fireEvent.press(await screen.findByTestId('create-player-p2'));
    await fireEvent.press(screen.getByTestId('create-guest-card'));
  }

  it.each<[string, Partial<Record<'name' | 'hcp', string>>, string[]]>([
    ['bare navnet', { name: 'Geir Gjest' }, ['name', 'not-added', 'hcp']],
    ['bare handicapet', { hcp: '20' }, ['not-added', 'name', 'hcp']],
    ['begge', { name: 'Geir Gjest', hcp: '20' }, ['name', 'not-added', 'hcp']],
  ])('%s er skrevet: «Neste» stopper ved feltet, og setningen leses opp', async (_what, typed, where) => {
    await openGuestForm();
    for (const [name, value] of Object.entries(typed)) await type(name as 'name' | 'hcp', value);
    await fireEvent.press(screen.getByTestId('create-next'));
    expect(screen.queryByTestId('create-publish')).toBeNull();
    expect(screen.getByTestId('create-guest-form-not-added')).toHaveTextContent(STOP);
    // Setningen står over feltet, så tastaturet ikke dekker den.
    expect(order()).toEqual(where);
    expect(spoken.mock.calls).toEqual([[STOP, { queue: true }]]);

    for (const name of Object.keys(typed)) await type(name as 'name' | 'hcp', ' ');
    expect(screen.queryByTestId('create-guest-form-not-added')).toBeNull();
    await fireEvent.press(screen.getByTestId('create-next'));
    expect(await screen.findByTestId('create-publish')).toBeTruthy();
  });

  it('«E-post» stopper på samme måte, og åpner når gjesten er lagt til', async () => {
    await openGuestForm();
    await type('name', 'Geir Gjest');
    await fireEvent.press(screen.getByTestId('create-email-card'));
    expect(screen.queryByTestId('create-email-form')).toBeNull();
    expect(screen.getByTestId('create-guest-form-not-added')).toBeTruthy();

    await type('hcp', '20');
    await fireEvent.press(screen.getByTestId('create-guest-form-submit'));
    await fireEvent.press(screen.getByTestId('create-email-card'));
    expect(screen.getByTestId('create-email-form')).toBeTruthy();
  });

  it('tilbake og fram igjen: gjesten du skrev, står der fortsatt', async () => {
    await openGuestForm();
    await type('name', 'Geir Gjest');
    await fireEvent.press(screen.getByTestId('create-guest-form-tee-D'));
    await pressBack();
    await fireEvent.press(screen.getByTestId('create-next'));
    expect((await screen.findByTestId('create-guest-form-name')).props.value).toBe('Geir Gjest');
    expect(screen.getByTestId('create-guest-form-tee-D')).toBeSelected();
  });

  it('lukker du skjemaet selv, er gjesten forkastet', async () => {
    await openGuestForm();
    await type('name', 'Geir Gjest');
    await fireEvent.press(screen.getByTestId('create-guest-card'));
    await fireEvent.press(screen.getByTestId('create-guest-card'));
    expect(field('name').props.value).toBe('');
    await fireEvent.press(screen.getByTestId('create-next'));
    expect(await screen.findByTestId('create-publish')).toBeTruthy();
  });
});

it('en ny venn står i spillerlista når telefonen våkner', async () => {
  await renderWizard();
  await formatToPlayers('stableford');
  await screen.findByTestId('create-player-p2');
  fetchRosterCandidatesMock.mockResolvedValueOnce([{ ...mockCandidates[0]!, id: 'ny-venn', name: 'Ny Venn' }]);
  await act(async () => fireForeground());
  expect(await screen.findByTestId('create-player-ny-venn')).toBeTruthy();
});

it('en ny venn står i lista når arrangøren kommer tilbake, og den som var valgt, er det fortsatt', async () => {
  const { focusListener } = await renderWizard();
  await formatToPlayers('stableford');
  await fireEvent.press(await screen.findByTestId('create-player-p2'));
  fetchRosterCandidatesMock.mockResolvedValueOnce([{ ...mockCandidates[0]!, id: 'ny-venn', name: 'Ny Venn' }]);
  await act(async () => focusListener()());
  expect(await screen.findByTestId('create-player-ny-venn')).toBeTruthy();
  expect(screen.getByTestId('create-player-p2').props.accessibilityState).toMatchObject({ checked: true });
  fetchRosterCandidatesMock.mockRejectedValueOnce(new Error('offline'));
  await act(async () => focusListener()());
  expect(screen.queryByTestId('create-players-retry')).toBeNull();
});

describe('CreateGame: Byttelag (#3209)', () => {
  // Klokka går ett sekund per trykk: sidene i oppsettet tar ikke imot et dobbelttrykk.
  let clock = 0;
  let nowSpy: jest.SpyInstance;
  beforeEach(() => {
    clock = Date.now();
    nowSpy = jest.spyOn(Date, 'now').mockImplementation(() => clock);
    mockFastTaps.on = true;
  });
  afterEach(() => {
    mockFastTaps.on = false;
    nowSpy.mockRestore();
    publishGameMock.mockClear();
  });
  const press = async (id: string) => {
    clock += 1000;
    await fireEvent.press(screen.getByTestId(id));
  };
  const names = ['Ada Aas', 'Ola Olsen', 'Nina Nes', 'Per Persen'];
  const candidates = names.map((name, i) => ({ ...mockCandidates[1]!, id: `p${i + 2}`, name }));
  const title = () => screen.getByTestId('round-title').props.children;
  const isDisabled = (id: string) => screen.getByTestId(id).props.accessibilityState?.disabled === true;

  async function openWizard() {
    (fetchFormatCatalog as jest.Mock).mockResolvedValueOnce([
      entry('stableford', 'Stableford', true),
      entry('mixed_round', 'Byttelag'),
    ]);
    fetchRosterCandidatesMock.mockResolvedValueOnce(candidates as never);
    const view = await renderWizard();
    await screen.findByTestId('create-format-stableford');
    await setCount(4);
    return view;
  }
  /** Til spillerlista med deg og `ids`. */
  async function toPlayers(ids: string[]) {
    const view = await openWizard();
    await press('create-format-mixed_round');
    await press('create-next');
    await screen.findByTestId('create-course-course-1');
    expect(screen.queryByTestId('create-shotgun')).toBeNull();
    expect(screen.queryByTestId('create-holes')).toBeNull();
    await press('create-course-course-1');
    await press('create-tee-tee-1');
    await press('create-next');
    await screen.findByTestId('create-player-p2');
    for (const id of ids) await press(`create-player-${id}`);
    return view;
  }
  /** Et tomt felt til en lagret del. */
  async function fill(from: number, game: string) {
    await press(`mixed-empty-${from}`);
    await press(`mixed-game-${game}`);
    await press('mixed-save');
  }

  it('9 + 9 hele veien: plassene og oppsettet er med, og et dobbelttrykk gir ett kall', async () => {
    let answer: (value: { ok: true; gameId: string }) => void = () => {};
    publishGameMock.mockImplementationOnce(() => new Promise((resolve) => (answer = resolve)) as never);
    const { navigation } = await toPlayers(['p2', 'p3', 'p4']);
    expect(screen.queryByTestId('create-registration')).toBeNull();
    expect(screen.queryByTestId('create-email-card')).toBeNull();
    expect(screen.getByTestId('create-guest-card')).toBeTruthy();

    await press('create-next');
    expect(title()).toBe('Velg oppsett');
    await press('mixed-next');
    expect(isDisabled('mixed-next')).toBe(true);
    /** Fremdriften i toppen, `undefined` uten stripe. */
    const progress = () => {
      const { header } = (navigation.setOptions as unknown as jest.Mock).mock.calls.at(-1)![0];
      return header({ navigation, options: {} }).props.children.props.children.props.progress;
    };
    const stepFour = progress();
    expect(stepFour).toBeGreaterThan(0);
    await press('mixed-empty-1');
    expect(progress()).toBeUndefined();
    await press('mixed-game-best_ball');
    await press('mixed-save');
    expect(progress()).toBe(stepFour);
    await fill(10, 'singles');
    await press('mixed-next');

    expect(screen.getByTestId('ready-row-setup')).toHaveTextContent(rowPart('Oppsett', '9 + 9'));
    expect(screen.getByText(MIXED_SETUP_TEXT.lockedAfterPublish)).toBeTruthy();
    expect(screen.queryByTestId('create-repeat-weekly')).toBeNull();
    await press('create-publish');
    await press('create-publish');
    expect(publishGameMock).toHaveBeenCalledTimes(1);
    const { payload } = buildDraftPayload(publishGameMock.mock.calls[0]![0]);
    expect(payload.errorCode).toBeUndefined();
    expect(payload.players.map((p) => [p.user_id, p.team_number])).toEqual([['me', 1], ['p2', 2], ['p3', 3], ['p4', 4]]);
    expect((payload.mode_config as unknown as { parts: { from: number; to: number; game: string }[] }).parts).toMatchObject([
      { from: 1, to: 9, game: 'best_ball' },
      { from: 10, to: 18, game: 'singles' },
    ]);
    await act(async () => answer({ ok: true, gameId: 'g-1' }));
  });

  it('et annet kort bytter oppsettet først på «Neste», og spør når delene er endret', async () => {
    const checked = (id: string) => screen.getByTestId(`mixed-template-${id}`).props.accessibilityState.checked;
    const back = () => act(async () => mockPreventRemove.callback!({ data: { action: { type: 'GO_BACK' } } }));
    await toPlayers(['p2', 'p3', 'p4']);
    await press('create-next');
    await press('mixed-next');
    await fill(1, 'best_ball');

    // Et annet kort og tilbake igjen: delen står.
    await back();
    await press('mixed-template-six_six_six');
    expect(checked('six_six_six')).toBe(true);
    await press('mixed-template-nine_nine');
    await press('mixed-next');
    expect(screen.queryByTestId('round-discard-sheet')).toBeNull();
    expect(screen.getByTestId('mixed-part-1')).toHaveTextContent(/Best ball/);
    expect(screen.getByTestId('mixed-empty-10')).toBeTruthy();

    // Behold: kortet er valgt, og delen er ikke borte.
    await back();
    await press('mixed-template-six_six_six');
    await press('mixed-next');
    await press('round-discard-keep');
    expect(title()).toBe('Velg oppsett');
    expect(checked('six_six_six')).toBe(true);
    await press('mixed-template-nine_nine');
    await press('mixed-next');
    expect(screen.getByTestId('mixed-part-1')).toBeTruthy();

    // Forkast: det nye oppsettet.
    await back();
    await press('mixed-template-six_six_six');
    await press('mixed-next');
    await press('round-discard-confirm');
    expect(title()).toBe('Oppsettet for runden');
    expect(screen.getByTestId('mixed-setup-name')).toHaveTextContent('6 + 6 + 6');

    // Et ferdig oppsett ingen har rørt, byttes uten spørsmål.
    await back();
    await press('mixed-template-three_by_six');
    await press('mixed-next');
    expect(screen.getByTestId('mixed-setup-name')).toHaveTextContent('3 + 3 + 3 + 3 + 3 + 3');
  });

  it('«Bygg din egen» fra tomt til publisert: tre deler, hull 12 for seg, og reglene på «Klar?»', async () => {
    publishGameMock.mockResolvedValueOnce({ ok: true, gameId: 'g-1' });
    await toPlayers(['p2', 'p3', 'p4']);
    await press('create-next');
    await press('mixed-template-own');
    await press('mixed-next');
    /** «Legg til del» på et tomt felt, hullene, spillet og «Lagre». */
    const add = async (field: number, from: number, to: number, game: string) => {
      await press(`mixed-empty-${field}`);
      expect(title()).toBe('Velg hull');
      expect(isDisabled('mixed-next')).toBe(true);
      await press(`mixed-hole-${from}`);
      await press(`mixed-hole-${to}`);
      await press('mixed-next');
      await press(`mixed-game-${game}`);
      await press('mixed-save');
    };
    await add(1, 1, 4, 'best_ball');
    await add(5, 9, 5, 'all');
    await add(10, 10, 18, 'singles');
    expect(screen.getByTestId('mixed-setup-name')).toHaveTextContent('Eget oppsett');

    // Hull 12 ut av 10–18: ingenting er skrevet før «Lagre».
    await press('mixed-part-10');
    await press('mixed-row-holes');
    await press('mixed-hole-3');
    await pressBack();
    expect(title()).toBe('Hull 10–18');
    await press('mixed-row-holes');
    await press('mixed-hole-12');
    await press('mixed-next');
    expect(title()).toBe('Hull 12');
    await press('mixed-save');
    await press('mixed-next');

    await press('create-advanced-toggle');
    await press('mixed-share-best-ball-minus');
    await press('mixed-withdrawal-stop');
    await press('create-publish');
    const { payload } = buildDraftPayload(publishGameMock.mock.calls[0]![0]);
    expect(payload.mode_config).toMatchObject({
      allowance: { best_ball: 85, own: 100 },
      withdrawal: 'stop',
      parts: [
        { from: 1, to: 4, game: 'best_ball' },
        { from: 5, to: 9, game: 'all' },
        { from: 10, to: 11, game: 'singles' },
        { from: 12, to: 12, game: 'singles' },
        { from: 13, to: 18, game: 'singles' },
      ],
    });
  });

  it('brutto går hele veien: andelene står urørt, og «netto» er blitt «score» i oppsettet', async () => {
    publishGameMock.mockResolvedValueOnce({ ok: true, gameId: 'g-1' });
    await toPlayers(['p2', 'p3', 'p4']);
    await press('create-next');
    await press('mixed-template-three_by_six');
    await press('mixed-next');
    expect(screen.getAllByText(/Laveste netto/).length).toBeGreaterThan(0);
    await press('mixed-next');
    await press('create-advanced-toggle');
    await press('mixed-share-best-ball-minus');
    await press('mixed-scoring-gross');
    expect(screen.queryByTestId('mixed-shares')).toBeNull();

    await press('ready-row-setup');
    expect(screen.queryByText(/Laveste netto/)).toBeNull();
    expect(screen.getAllByText(/Laveste score/).length).toBeGreaterThan(0);
    await press('mixed-next');
    await press('create-publish');
    expect(buildDraftPayload(publishGameMock.mock.calls[0]![0]).payload.mode_config).toMatchObject({
      scoring: 'gross',
      allowance: { best_ball: 85, own: 100 },
    });
  });

  it('tre spillere gir grå knapp', async () => {
    await toPlayers(['p2', 'p3']);
    expect(isDisabled('create-next')).toBe(true);
    await press('create-player-p4');
    expect(isDisabled('create-next')).toBe(false);
  });

  it('et dobbelttrykk på «Neste: oppsettet» hopper ikke over «Velg oppsett»', async () => {
    await toPlayers(['p2', 'p3', 'p4']);
    await withFastTaps(async (wait) => {
      await fireEvent.press(screen.getByTestId('create-next'));
      await fireEvent.press(screen.getByTestId('mixed-next'));
      expect(title()).toBe('Velg oppsett');
      wait(300);
      await fireEvent.press(screen.getByTestId('mixed-next'));
      expect(title()).toBe('Oppsettet for runden');
    });
  });

  it('det andre trykket i et dobbelttrykk treffer ingen valg på siden som åpnes', async () => {
    const again = (id: string) => fireEvent.press(screen.getByTestId(id));
    await toPlayers(['p2', 'p3', 'p4']);
    await press('create-next');
    await press('mixed-next');
    await press('mixed-empty-1');
    await press('mixed-game-all');
    await again('mixed-per-part');
    expect(screen.getByTestId('mixed-per-hole').props.accessibilityState.checked).toBe(true);
    // Raske trykk på samme side teller alle.
    clock += 1000;
    await again('mixed-points-plus');
    await again('mixed-points-plus');
    expect(screen.getByTestId('mixed-points')).toHaveTextContent('3');
    // «Neste» og «Lagre» står på samme sted.
    await press('mixed-save');
    await fill(10, 'singles');
    await again('mixed-next');
    expect(title()).toBe('Oppsettet for runden');
    await press('mixed-part-10');
    await again('mixed-save');
    expect(title()).toBe('Hull 10–18');
  });

  it('et dobbelttrykk fram til eller tilbake fra «Klar?» publiserer ikke og endrer ingenting', async () => {
    publishGameMock.mockResolvedValueOnce({ ok: true, gameId: 'g-1' });
    const again = (id: string) => fireEvent.press(screen.getByTestId(id));
    const firstPart = () => screen.getByTestId('mixed-part-1');
    await toPlayers(['p2', 'p3', 'p4']);
    await press('create-next');
    await press('mixed-template-six_six_six');
    await press('mixed-next');
    await press('mixed-part-1');
    await press('mixed-save');
    await again('mixed-shuffle');
    expect(firstPart()).toHaveTextContent(/Jørgen og Ada mot Ola og Nina/);

    await press('mixed-next');
    await again('create-evening-reminder');
    await again('create-publish');
    expect(screen.getByTestId('create-evening-reminder').props.accessibilityState).toMatchObject({ checked: true });
    expect(publishGameMock).not.toHaveBeenCalled();

    await press('ready-row-setup');
    await again('mixed-shuffle');
    expect(firstPart()).toHaveTextContent(/Jørgen og Ada mot Ola og Nina/);
    await press('mixed-next');
    await press('create-publish');
    expect(publishGameMock).toHaveBeenCalledTimes(1);
  });

  it('tilbake går ett steg om gangen, og radene på «Klar?» går til oppsettet og spillerlista', async () => {
    await toPlayers(['p2', 'p3', 'p4']);
    await press('create-next');
    await press('mixed-template-six_six_six');
    await press('mixed-next');
    await press('mixed-next');
    expect(screen.getByTestId('create-step-summary')).toBeTruthy();

    await pressBack();
    expect(title()).toBe('Oppsettet for runden');
    // En endret del spør, og «Forkast endringene» lar oppsettet stå.
    await press('mixed-part-7');
    await press('mixed-points-plus');
    await pressBack();
    expect(title()).toBe('Hull 7–12');
    await press('round-discard-confirm');
    expect(title()).toBe('Oppsettet for runden');
    expect(screen.queryByText(/2 poeng per hull/)).toBeNull();
    await pressBack();
    expect(title()).toBe('Velg oppsett');
    await pressBack();
    expect(screen.getByTestId('create-player-p2')).toBeTruthy();

    await press('create-next');
    await press('mixed-next');
    await press('mixed-next');
    await press('ready-row-setup');
    expect(title()).toBe('Oppsettet for runden');
    await press('mixed-next');
    await press('ready-row-players');
    expect(screen.getByTestId('create-player-p2')).toBeTruthy();
    expect(screen.queryByTestId('mixed-page')).toBeNull();
  });

  it('en ny spiller tar plassen til den som gikk ut, og delene står', async () => {
    await toPlayers(['p2', 'p3', 'p4']);
    await press('create-next');
    await press('mixed-template-six_six_six');
    await press('mixed-next');
    expect(screen.getByTestId('mixed-part-1')).toHaveTextContent(/Jørgen og Ada mot Ola og Nina/);
    await press('mixed-part-1');
    await press('mixed-points-plus');
    await press('mixed-save');
    await pressBack();
    await pressBack();
    await press('create-player-p2');
    await press('create-player-p5');
    await press('create-next');
    await press('mixed-next');
    expect(screen.getByTestId('mixed-part-1')).toHaveTextContent(/Jørgen og Per mot Ola og Nina.*2 poeng per hull/);
  });

  it('valg fra stableford er borte når formatet blir Byttelag', async () => {
    publishGameMock.mockResolvedValueOnce({ ok: true, gameId: 'g-1' });
    await openWizard();
    await press('create-format-stableford');
    await press('create-next');
    await screen.findByTestId('create-course-course-1');
    await press('create-course-course-1');
    await press('create-tee-tee-1');
    await press('create-teeoff-line');
    await fireEvent(screen.getByTestId('create-shotgun'), 'valueChange', true);
    await press('create-next');
    await pickRegistration('open');
    for (const id of ['p2', 'p3', 'p4']) await press(`create-player-${id}`);
    await press('create-next');
    await press('seats-more');
    await press('deadline-row');
    await fireEvent(screen.getByTestId('deadline-picker'), 'change', {
      nativeEvent: { timestamp: clock + 3_600_000, utcOffset: 0 },
    });
    expect(screen.getByTestId('deadline-value')).not.toHaveTextContent('Ingen frist');
    await press('create-repeat-weekly');

    await press('ready-row-format');
    await press('create-format-change');
    await press('create-format-mixed_round');
    await press('create-next');
    expect(screen.queryByTestId('create-shotgun')).toBeNull();
    await press('create-next');
    expect(screen.queryByTestId('create-registration')).toBeNull();
    await press('create-next');
    await press('mixed-template-three_by_six');
    await press('mixed-next');
    await press('mixed-next');
    expect(screen.queryByTestId('seats-and-deadline')).toBeNull();
    expect(screen.queryByTestId('create-repeat-weekly')).toBeNull();
    await press('create-publish');
    expect(buildDraftPayload(publishGameMock.mock.calls[0]![0]).payload).toMatchObject({
      registration_mode: 'invite_only',
      registration_cap: null,
      signup_deadline: null,
      start_type: 'first_tee',
      repeat_weekly: false,
    });
  });
});
