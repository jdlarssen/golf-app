// native/app/src/screens/CreateGame.navigator.test.tsx
// #2746: veiviseren i en ekte navigator. Type C.
//
// `CreateGame.test.tsx` mocker `usePreventRemove`, så den kan ikke vise at
// sperra faktisk stanser navigatoren. Her er både hooken, ruteren og
// native-stack ekte. `goBack()` er det Androids tilbakeknapp sender. Pila gir en
// `pop`, som sperra fanger på samme måte, og den er kjørt her med `StackActions`.
// Selve trykket, og sveipet på iPhone, kan ikke kjøres i jest og står i
// tapptesten.
/* eslint-disable @typescript-eslint/no-require-imports -- jest.mock-factories heises over importene og må bruke require */
import {
  NavigationContainer,
  StackActions,
  createNavigationContainerRef,
} from '@react-navigation/native';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { Pressable, StyleSheet, View } from 'react-native';
import { createCourse } from '../data/createCourse';
import { publishGame } from '../data/createGame';
import { saveProfile } from '../data/profile';
import { backTo } from '../lib/backTo';
import type { RootStackParamList, ScreenProps } from '../navigation';
import { SessionProvider } from '../session';
import { CreateCourse } from './CreateCourse';
import { CreateGame } from './CreateGame';
import { EditProfile } from './EditProfile';
import { GameReady } from './GameReady';

jest.mock('../supabase', () => require('../test/supabaseMock'));
// Trykkene i testen kommer uten pause. Låsen mot dobbelttrykk har sin test i CreateGame.test.tsx.
const mockOpenPage = { opened: () => undefined, isNew: () => false };
jest.mock('../lib/pageLock', () => ({ usePageLock: () => mockOpenPage }));
// #3097 PR 4: «Sist brukt» leses under RLS. Uten egen mock ville lesingen feilet
// mot supabase-mocken og logget; kortene testes for seg (CourseStep.test.tsx).
jest.mock('../data/recentCourses', () => ({
  ...jest.requireActual('../data/recentCourses'),
  fetchRecentCourses: jest.fn(async () => []),
}));
jest.mock('../data/syncTriggers', () => ({
  ...require('../test/syncTriggersMock'),
  isDeviceOnline: () => true,
}));
jest.mock('../data/formatCatalog', () => ({
  ...jest.requireActual('../data/formatCatalog'),
  fetchFormatCatalog: jest.fn(async () => [
    { slug: 'stableford', label: 'Stableford', iconKey: 'flag', isPrimary: true, sortOrder: 1 },
  ]),
}));
jest.mock('../data/profile', () => {
  const profile = {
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
  return {
    saveProfile: jest.fn(),
    fetchOwnProfile: jest.fn(async () => profile),
    readBeforeSave: jest.fn(async () => ({ ok: true, profile })),
  };
});
jest.mock('../data/createGame', () => ({
  fetchCourses: jest.fn(async () => [
    {
      id: 'course-1',
      name: 'Losby Golfklubb',
      tees: [{ id: 'tee-1', name: 'Gul', hasMens: true, hasLadies: true, hasJuniors: true }],
    },
  ]),
  fetchRosterCandidates: jest.fn(async () => [
    {
      id: 'p2',
      name: 'Ada Aas',
      nickname: null,
      hcpIndex: 8.1,
      gender: 'ladies',
      level: 'normal',
      pending: false,
    },
  ]),
  publishGame: jest.fn(),
  newGameId: jest.fn(() => 'wizard-game-id'),
}));

// «Ny bane» (#2757): det som betyr noe her, er veien tilbake. Lista er satt til
// en bane veiviseren alt kjenner, så «Bruk denne» går samme vei som en lagret bane.
jest.mock('../data/similarCourses', () => ({
  fetchSimilarCourses: jest.fn(async () => [
    { id: 'course-1', name: 'Losby Golfklubb', holeCount: 18, par: 72, teeCount: 1, roundCount: 3 },
  ]),
}));
jest.mock('../data/createCourse', () => ({ createCourse: jest.fn() }));
// #3097 PR 6: kvitteringen er den ekte skjermen. Bare lesingen er rigget.
jest.mock('react-native-safe-area-context', () => require('../test/safeAreaMock').safeAreaMock());
jest.mock('../data/gameReceipt', () => ({
  fetchGameReceipt: jest.fn(async (gameId: string) => ({
    ok: true,
    receipt: {
      gameId,
      name: 'Losby 18. des',
      status: 'scheduled',
      gameMode: 'stableford',
      modeConfig: {},
      scheduledTeeOffAt: null,
      createdBy: 'me',
      shortId: 'abcd1234',
      registrationMode: 'invite_only',
      signupsClosedAt: null,
      signupDeadline: null,
      courseName: 'Losby Golfklubb',
      teeName: 'Gul',
      players: [],
      emailInvites: 0,
    },
  })),
}));

const Stack = createNativeStackNavigator<RootStackParamList>();
const ref = createNavigationContainerRef<RootStackParamList>();

const HomeStub = () => <View testID="home-stub" />;
// Cup-veiviseren har sine egne tester. Her teller bare stakken: «ferdig» går til
// cup-rommet slik `CreateCup` gjør når cupen er laget.
const CreateCupStub = ({ navigation }: ScreenProps<'CreateCup'>) => (
  <Pressable testID="cup-done" onPress={() => backTo(navigation, 'Cup', { cupId: 'c1' })} />
);
const CupStub = () => <View testID="cup-stub" />;
// En lenkeskjerm (#2748) som sender deg til runden når du er med, slik
// `RoundInvite` gjør.
const InviteStub = ({ navigation }: ScreenProps<'RoundInvite'>) => (
  <Pressable testID="invite-done" onPress={() => backTo(navigation, 'GameHome', { gameId: 'g1' })} />
);
const GameStub = () => <View testID="game-stub" />;

const wizardIsOpen = () => ref.getRootState()?.routes.at(-1)?.name === 'CreateGame';

async function pressBack() {
  await act(async () => {
    ref.goBack();
  });
}

/** Veiviseren åpnet. Uten `atType` er Kompis-runde valgt, og formatsteget står. */
async function openWizard({ atType = false }: { atType?: boolean } = {}) {
  await render(
    <SessionProvider value={{ userId: 'me', email: 'admin@example.test' }}>
      <NavigationContainer ref={ref}>
        <Stack.Navigator>
          <Stack.Screen name="Home" component={HomeStub} />
          <Stack.Screen name="CreateGame" component={CreateGame} />
          <Stack.Screen name="CreateCourse" component={CreateCourse} />
          <Stack.Screen name="EditProfile" component={EditProfile} />
          <Stack.Screen name="CreateCup" component={CreateCupStub} />
          <Stack.Screen name="RoundInvite" component={InviteStub} />
          <Stack.Screen name="Cup" component={CupStub} />
          <Stack.Screen name="GameReady" component={GameReady} />
          <Stack.Screen name="GameHome" component={GameStub} />
        </Stack.Navigator>
      </NavigationContainer>
    </SessionProvider>,
  );
  await act(async () => {
    ref.navigate('CreateGame');
  });
  // #3097 PR 3: et trykk på flisen går rett til steg 2.
  if (!atType) await fireEvent.press(await screen.findByTestId('create-type-kompis'));
}

/** Fra formatet til «Publiser», med det minste en runde trenger. */
async function publishRound() {
  await fireEvent.press(await screen.findByTestId('create-format-stableford'));
  await fireEvent.press(screen.getByTestId('create-next'));
  await fireEvent.press(await screen.findByTestId('create-course-course-1'));
  // #3097 tillegg 5: banen har én tee, så den er valgt og Tee-linja er sammenfoldet.
  await fireEvent.press(screen.getByTestId('create-tee-line'));
  await fireEvent.press(screen.getByTestId('create-tee-tee-1'));
  await fireEvent.press(screen.getByTestId('create-next'));
  await fireEvent.press(screen.getByTestId('create-player-p2'));
  await fireEvent.press(screen.getByTestId('create-next'));
  await fireEvent.press(screen.getByTestId('create-publish'));
}

describe('CreateGame i en ekte navigator (#2746)', () => {
  it('adressene som ikke gikk ut, følger med til kvitteringen (#3199)', async () => {
    const emailInvites = { sent: 0, refused: ['anna@eksempel.no'], unknown: [] };
    (publishGame as jest.Mock).mockResolvedValueOnce({ ok: true, gameId: 'new-game-1', emailInvites });
    await openWizard();
    await publishRound();

    expect(ref.getRootState()?.routes[1]).toMatchObject({ name: 'GameReady', params: { gameId: 'new-game-1', emailInvites } });
  });

  it('«Opprett» slipper gjennom sperra: kvitteringen erstatter veiviseren (#3097 PR 6)', async () => {
    (publishGame as jest.Mock).mockResolvedValueOnce({ ok: true, gameId: 'new-game-1' });
    await openWizard();
    await publishRound();

    expect(ref.getRootState()?.routes.map((route) => route.name)).toEqual(['Home', 'GameReady']);
    expect(ref.getRootState()?.routes[1]?.params).toEqual({ gameId: 'new-game-1' });

    // «Gå til spillet» bytter kvitteringen ut med spillet (orkestratorens valg 19.12),
    // så tilbake fra spillet er Hjem, og «… er klar» kommer aldri tilbake.
    await fireEvent.press(await screen.findByTestId('game-ready-go-to-game'));
    expect(ref.getRootState()?.routes.map((route) => route.name)).toEqual(['Home', 'GameHome']);
    expect(ref.getRootState()?.routes[1]?.params).toEqual({ gameId: 'new-game-1' });
    await pressBack();
    expect(ref.getRootState()?.routes.map((route) => route.name)).toEqual(['Home']);
  });

  it('pila (`pop`) går ett steg, som Android-tilbake', async () => {
    await openWizard();
    await fireEvent.press(await screen.findByTestId('create-format-stableford'));
    await fireEvent.press(screen.getByTestId('create-next'));
    await act(async () => {
      ref.dispatch(StackActions.pop());
    });
    expect(wizardIsOpen()).toBe(true);
    expect(screen.queryByTestId('create-step-course')).toBeNull();
    expect(screen.getByTestId('create-format-chosen')).toBeTruthy();
  });

  // #3097 PR 3: toppen er nettets: pila, «Nytt spill · Steg N av 5» og stripen.
  it('toppen viser steget og fremdriften, og pila i toppen går ett steg', async () => {
    await openWizard({ atType: true });
    expect(await screen.findByText('Nytt spill · Steg 1 av 5')).toBeTruthy();
    const stripe = () => StyleSheet.flatten(screen.getByTestId('kicker-top-bar-progress-fill').props.style);
    expect(stripe()).toMatchObject({ width: '20%' });

    await fireEvent.press(screen.getByTestId('create-type-kompis'));
    expect(screen.getByText('Nytt spill · Steg 2 av 5')).toBeTruthy();
    expect(stripe()).toMatchObject({ width: '40%' });

    // Pila er navigatorens tilbake: sperra gjør den til ett steg.
    await fireEvent.press(screen.getByTestId('header-back'));
    expect(wizardIsOpen()).toBe(true);
    expect(screen.getByTestId('create-step-type')).toBeTruthy();
    expect(screen.getByText('Nytt spill · Steg 1 av 5')).toBeTruthy();

    // På første steg lukker pila veiviseren.
    await fireEvent.press(screen.getByTestId('header-back'));
    expect(wizardIsOpen()).toBe(false);
  });

  it('tilbake går ett steg med valgene beholdt, og første steg lukker veiviseren', async () => {
    await openWizard();

    await fireEvent.press(await screen.findByTestId('create-format-stableford'));
    // #3097 PR 2: navnet står på «Klar?», så valget her er «Par».
    await fireEvent.press(screen.getByTestId('create-team-size-2'));
    await fireEvent.press(screen.getByTestId('create-next'));
    expect(screen.queryByTestId('create-step-setup')).toBeNull();

    // Steg 3 → steg 2: navigatoren står, formatet er valgt, og «Par» står.
    await pressBack();
    expect(wizardIsOpen()).toBe(true);
    expect(screen.getByTestId('create-format-chosen')).toBeTruthy();
    expect(screen.getByTestId('create-step-setup')).toBeTruthy();
    expect(screen.getByTestId('create-team-size-2').props.accessibilityState).toMatchObject({ selected: true });

    // Formatet → typevalget (#2753), med Kompis-runde valgt.
    await pressBack();
    expect(wizardIsOpen()).toBe(true);
    expect(screen.getByTestId('create-type-kompis').props.accessibilityState).toMatchObject({
      selected: true,
    });

    // Steg 1: ingen sperre, så skjermen forsvinner.
    await pressBack();
    expect(wizardIsOpen()).toBe(false);
    expect(ref.getRootState()?.routes.map((route) => route.name)).toEqual(['Home']);
  });

  it('Cup legges oppå typevalget, og tilbake derfra står på typevalget (#2753)', async () => {
    await openWizard({ atType: true });
    // #3097 PR 3: trykket på flisen åpner cup-veiviseren.
    await fireEvent.press(await screen.findByTestId('create-type-cup'));
    expect(ref.getRootState()?.routes.map((route) => route.name)).toEqual([
      'Home',
      'CreateGame',
      'CreateCup',
    ]);

    await pressBack();
    expect(ref.getRootState()?.routes.map((route) => route.name)).toEqual(['Home', 'CreateGame']);
    expect(screen.getByTestId('create-step-type')).toBeTruthy();
    expect(screen.getByTestId('create-type-cup').props.accessibilityState).toMatchObject({
      selected: true,
    });

    // Laget cupen: typevalget går ut med cup-veiviseren, og tilbake fra cupen er Hjem.
    await fireEvent.press(screen.getByTestId('create-next'));
    await fireEvent.press(screen.getByTestId('cup-done'));
    expect(ref.getRootState()?.routes.map((route) => route.name)).toEqual(['Home', 'Cup']);
  });

  it.each([
    ['steg 1', true],
    ['steg 2', false],
  ])('en lenke over veiviseren på %s: runden legges oppå, veiviseren står (#2748, #2753)', async (_step, atType) => {
    await openWizard({ atType });
    await act(async () => {
      ref.navigate('RoundInvite', { shortId: 'abc123', src: null });
    });
    await fireEvent.press(screen.getByTestId('invite-done'));
    expect(ref.getRootState()?.routes.map((route) => route.name)).toEqual([
      'Home',
      'CreateGame',
      'GameHome',
    ]);
    await pressBack();
    expect(screen.getByTestId(atType ? 'create-step-type' : 'create-step-format')).toBeTruthy();
  });

  it('«Ny bane»: tilbake lar veiviseren stå, og lagret bane er borte fra tilbake-veien (#2757)', async () => {
    await openWizard();
    await fireEvent.press(await screen.findByTestId('create-format-stableford'));
    await fireEvent.press(screen.getByTestId('create-next'));
    await screen.findByTestId('create-course-new');

    // Tilbake uten å lagre: steg 3 står, sperra ett steg tilbake slår ikke inn.
    await fireEvent.press(screen.getByTestId('create-course-new'));
    expect(ref.getRootState()?.routes.at(-1)?.name).toBe('CreateCourse');
    await pressBack();
    expect(ref.getRootState()?.routes.map((route) => route.name)).toEqual(['Home', 'CreateGame']);
    expect(screen.getByTestId('create-step-course')).toBeTruthy();

    // Med en bane tilbake: samme veiviser, banen valgt og parameteren nullet.
    await fireEvent.changeText(screen.getByTestId('create-course-search'), 'Losby');
    await fireEvent.press(screen.getByTestId('create-course-new'));
    expect((await screen.findByTestId('course-name')).props.value).toBe('Losby');
    await fireEvent.press(await screen.findByTestId('similar-course-course-1'));
    const routes = ref.getRootState()?.routes;
    expect(routes?.map((route) => route.name)).toEqual(['Home', 'CreateGame']);
    expect(routes?.[1]?.params).toEqual({ createdCourseId: undefined });
    expect(await screen.findByTestId('create-tee-tee-1')).toBeTruthy();
    // #3097 PR 4: banen står som «Valgt»-kort, og lista er lukket. Tillegg 5: Bane er
    // sammenfoldet (Tee står åpen), så åpne linja først.
    await fireEvent.press(screen.getByTestId('create-course-line'));
    expect(screen.getByTestId('create-recent-course-1').props.accessibilityState).toMatchObject({ selected: true });
    expect(screen.queryByTestId('create-course-list')).toBeNull();

    // Tilbake fra steg 3 går ett steg, ikke inn i skjemaet (regel 6), og
    // formatet står etter hele turen.
    await pressBack();
    expect(screen.getByTestId('create-step-setup')).toBeTruthy();
    expect(screen.getByTestId('create-format-chosen')).toBeTruthy();
  });

  async function fillCourseForm() {
    await openWizard();
    await fireEvent.press(await screen.findByTestId('create-format-stableford'));
    await fireEvent.press(screen.getByTestId('create-next'));
    await fireEvent.press(await screen.findByTestId('create-course-new'));
    await fireEvent.changeText(await screen.findByTestId('course-name'), 'Ny bane');
    for (let hole = 1; hole <= 18; hole++) {
      await fireEvent.changeText(screen.getByTestId(`course-index-1-${hole}`), String(hole));
    }
    await fireEvent.press(screen.getByTestId('tee-chip-yellow'));
    await fireEvent.changeText(screen.getByTestId('tee-0-slope-mens'), '125');
    await fireEvent.changeText(screen.getByTestId('tee-0-cr-mens'), '70,5');
  }

  it('tilbake under lagring gjør ingenting, og svaret lander på steg 3 med banen valgt (#2757)', async () => {
    let answer: (result: unknown) => void = () => undefined;
    (createCourse as jest.Mock).mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          answer = resolve;
        }),
    );
    await fillCourseForm();
    await fireEvent.press(screen.getByTestId('course-save'));

    await pressBack();
    expect(ref.getRootState()?.routes.at(-1)?.name).toBe('CreateCourse');
    await act(async () => {
      ref.dispatch(StackActions.pop());
    });
    expect(ref.getRootState()?.routes.at(-1)?.name).toBe('CreateCourse');

    await act(async () => {
      answer({ ok: true, courseId: 'course-1' });
    });
    expect(ref.getRootState()?.routes.map((route) => route.name)).toEqual(['Home', 'CreateGame']);
    expect(screen.getByTestId('create-step-course')).toBeTruthy();
    // Banen er valgt og teen tom: Tee står åpen, Bane er sammenfoldet.
    expect(await screen.findByTestId('create-tee-tee-1')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('create-course-line'));
    expect(screen.getByTestId('create-recent-course-1')).toBeTruthy();
  });

  it('et profilsvar etter at skjemaet er lukket, flytter ikke veiviseren (#2757)', async () => {
    let answer: (result: unknown) => void = () => undefined;
    (saveProfile as jest.Mock).mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          answer = resolve;
        }),
    );
    await openWizard();
    await fireEvent.press(await screen.findByTestId('create-format-stableford'));
    await act(async () => {
      ref.navigate('EditProfile', { returnTo: 'CreateGame' });
    });
    await fireEvent.changeText(await screen.findByTestId('edit-profile-name'), 'Nytt Navn');
    await fireEvent.press(screen.getByTestId('edit-profile-save'));

    await pressBack();
    expect(ref.getRootState()?.routes.map((route) => route.name)).toEqual(['Home', 'CreateGame']);
    await act(async () => {
      answer({ ok: true });
    });
    expect(ref.getRootState()?.routes.map((route) => route.name)).toEqual(['Home', 'CreateGame']);
    expect(screen.getByTestId('create-step-setup')).toBeTruthy();
  });

  it('etter en feilet lagring virker tilbake igjen (#2757)', async () => {
    (createCourse as jest.Mock).mockResolvedValueOnce({ ok: false, code: 'db' });
    await fillCourseForm();
    await fireEvent.press(screen.getByTestId('course-save'));
    expect(screen.getByTestId('course-save-error')).toBeTruthy();

    await pressBack();
    expect(ref.getRootState()?.routes.map((route) => route.name)).toEqual(['Home', 'CreateGame']);
    expect(screen.getByTestId('create-step-course')).toBeTruthy();
  });
});
