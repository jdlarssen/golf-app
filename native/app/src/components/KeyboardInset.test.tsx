// KeyboardInset (Type B): appen tegner kant til kant på Android (Expo-malen setter
// `edgeToEdgeEnabled=true`, og valget finnes ikke lenger), og da krymper ikke
// vinduet når tastaturet kommer opp (#1954 Del B: e-postfeltet for invitasjon lå
// under tastaturet på startbilletten). Her låses at roten krymper med det
// tastaturet faktisk dekker av den, at den slipper når tastaturet går ned, at
// den ikke trekker fra to ganger når systemet selv har krympet vinduet, at
// båndet under innholdet har appens bakgrunn, og at den står urørt på iOS.
/* eslint-disable @typescript-eslint/no-require-imports -- fs/path i vaktene under */
import { act, fireEvent, render, renderHook, screen } from '@testing-library/react-native';
import { Fragment, useImperativeHandle } from 'react';
import { AccessibilityInfo, Keyboard, Platform, ScrollView, StyleSheet, Text, type View } from 'react-native';
import { themeFor } from '../theme';
import { mockKeyboard } from '../test/keyboardMock';
import {
  KEYBOARD_SCROLL_PROPS,
  KEYBOARD_TAP_PROPS,
  KeyboardInset,
  SearchScrollView,
  useKeyboardGuard,
  useKeyboardShown,
  useSearchToTop,
  useShowOnScreen,
} from './KeyboardInset';
import { TabBarHeightProvider } from './windowInsets';

type KeyboardEvent = { endCoordinates: { height: number; screenY: number } };
type Listener = (e: KeyboardEvent) => void;

function captureKeyboardListeners() {
  const listeners: Record<string, Listener> = {};
  const removed: string[] = [];
  jest.spyOn(Keyboard, 'addListener').mockImplementation(((event: string, cb: Listener) => {
    listeners[event] = cb;
    return { remove: () => removed.push(event) };
  }) as unknown as typeof Keyboard.addListener);
  return { listeners, removed };
}

function rootStyle() {
  return screen.getByTestId('keyboard-inset').props.style as {
    paddingBottom?: number;
    backgroundColor?: string;
  };
}

function paddingBottom() {
  return rootStyle().paddingBottom ?? 0;
}

async function layoutRoot(height: number) {
  await fireEvent(screen.getByTestId('keyboard-inset'), 'layout', {
    nativeEvent: { layout: { x: 0, y: 0, width: 412, height } },
  });
}

async function renderInset() {
  return render(
    <KeyboardInset>
      <Text>Innhold</Text>
    </KeyboardInset>,
  );
}

afterEach(() => {
  jest.restoreAllMocks();
});

it('på Android krymper roten med det tastaturet dekker, og slipper når tastaturet går ned', async () => {
  jest.replaceProperty(Platform, 'OS', 'android');
  const { listeners, removed } = captureKeyboardListeners();
  const { unmount } = await renderInset();
  // Kant til kant: roten går helt ned (914 dp), og tastaturets topp står på 578 dp.
  await layoutRoot(914);

  expect(paddingBottom()).toBe(0);
  await act(async () => listeners.keyboardDidShow({ endCoordinates: { height: 312, screenY: 578 } }));
  expect(paddingBottom()).toBe(336);
  await act(async () => listeners.keyboardDidHide({ endCoordinates: { height: 0, screenY: 914 } }));
  expect(paddingBottom()).toBe(0);
  expect(screen.getByText('Innhold')).toBeTruthy();

  await unmount();
  expect(removed.sort()).toEqual(['keyboardDidHide', 'keyboardDidShow']);
});

it('på Android legger roten ingen luft til når systemet selv har krympet vinduet', async () => {
  jest.replaceProperty(Platform, 'OS', 'android');
  const { listeners } = captureKeyboardListeners();
  await renderInset();
  // Vinduet er krympet til over tastaturets topp, og roten slutter 24 dp før den.
  await layoutRoot(554);

  await act(async () => listeners.keyboardDidShow({ endCoordinates: { height: 312, screenY: 578 } }));
  expect(paddingBottom()).toBe(0);
});

it('båndet under innholdet har appens bakgrunn, ikke vinduets', async () => {
  jest.replaceProperty(Platform, 'OS', 'android');
  captureKeyboardListeners();
  await renderInset();
  expect(rootStyle().backgroundColor).toBe(themeFor('light').colors.bg);
});

it('på iOS lytter roten ikke på tastaturet og legger ingen luft under innholdet', async () => {
  jest.replaceProperty(Platform, 'OS', 'ios');
  const { listeners } = captureKeyboardListeners();
  await renderInset();
  await layoutRoot(874);

  expect(Object.keys(listeners)).toEqual([]);
  expect(paddingBottom()).toBe(0);
});

// iOS løfter arket (KeyboardAvoidingView) på `keyboardWill…`, så luften må følge
// de samme hendelsene, ellers hopper arket 34 pt etter animasjonen. Android har
// bare `keyboardDid…`.
it.each([
  ['android', 'keyboardDidShow', 'keyboardDidHide'],
  ['ios', 'keyboardWillShow', 'keyboardWillHide'],
] as const)(
  'useKeyboardShown sier om tastaturet er oppe (%s: %s/%s), så bunnluften for systemlinja kan droppes',
  async (os, showEvent, hideEvent) => {
    jest.replaceProperty(Platform, 'OS', os);
    const { listeners } = captureKeyboardListeners();
    const { result } = await renderHook(() => useKeyboardShown());
    expect(Object.keys(listeners).sort()).toEqual([hideEvent, showEvent].sort());
    expect(result.current).toBe(false);
    await act(async () => listeners[showEvent]({ endCoordinates: { height: 312, screenY: 578 } }));
    expect(result.current).toBe(true);
    await act(async () => listeners[hideEvent]({ endCoordinates: { height: 0, screenY: 914 } }));
    expect(result.current).toBe(false);
  },
);

// Vaktene under leser kildekoden. På iOS krymper ikke vinduet heller, og der gjør
// RN selv det KeyboardInset gjør på Android: med `automaticallyAdjustKeyboardInsets`
// måler ScrollView-en hvor mye tastaturet dekker den og ruller feltet fram.
// Startbilletten (invitasjon), venner, rediger profil og veiviseren manglet den,
// og e-postfeltet for invitasjon lå under tastaturet i simulatoren.
const fs = require('fs') as typeof import('fs');
const path = require('path') as typeof import('path');
const SRC = path.join(__dirname, '..');
const read = (rel: string) => fs.readFileSync(path.join(SRC, rel), 'utf8');

function walkTsx(dir: string): string[] {
  return fs.readdirSync(path.join(SRC, dir), { withFileTypes: true }).flatMap((e) => {
    const rel = path.join(dir, e.name);
    if (e.isDirectory()) return walkTsx(rel);
    return e.name.endsWith('.tsx') && !e.name.includes('.test.') ? [rel] : [];
  });
}

/**
 * Every JSX `<ScrollView …>` or `<SearchScrollView …>` opener, read up to its own `>` (tolerant of `=>` and
 * nested braces). A type argument such as `useRef<ScrollView>` is skipped: there
 * the `<` follows an identifier.
 */
function scrollViewOpeners(src: string): string[] {
  const out: string[] = [];
  for (const { index: at } of src.matchAll(/(?<![\w$])<(?:Search)?ScrollView\b/g)) {
    let depth = 0;
    let i = at + 1;
    for (; i < src.length; i++) {
      const ch = src[i];
      if (ch === '{') depth++;
      else if (ch === '}') depth--;
      else if (ch === '>' && depth === 0) break;
    }
    out.push(src.slice(at, i + 1));
  }
  return out;
}

const isVertical = (opener: string) => !/\bhorizontal\b/.test(opener);
const spreads = (opener: string) => opener.includes('{...KEYBOARD_SCROLL_PROPS}');

// Hver komponent med et tekstfelt, og hvor feltet havner. En ny feltkomponent
// faller ut av testen under til den står her.
const FIELD_COMPONENTS: Record<string, { host: string; scrollTestID: string } | 'modal' | 'bottom-sheet'> = {
  'components/game/OrganiserSection.tsx': { host: 'screens/GameHome.tsx', scrollTestID: 'game-home-screen' },
  // #3138: e-postfeltet i «Send resultatet til gjesten», på en ferdig runde.
  'components/game/GuestResultSection.tsx': { host: 'screens/GameHome.tsx', scrollTestID: 'game-home-screen' },
  'components/create/CourseStep.tsx': { host: 'screens/CreateGame.tsx', scrollTestID: 'create-screen' },
  'components/create/FeeAndPrizes.tsx': { host: 'screens/CreateGame.tsx', scrollTestID: 'create-screen' },
  'components/create/SetupStep.tsx': { host: 'screens/CreateGame.tsx', scrollTestID: 'create-screen' },
  'components/create/PlayersStep.tsx': { host: 'screens/CreateGame.tsx', scrollTestID: 'create-screen' },
  // #3097: «Legg til gjest» og «Inviter på e-post» på spillersteget. Gjesteskjemaet
  // står også under «Styr spillere», i spill-hjems rullefelt.
  'components/create/GuestForm.tsx': { host: 'screens/CreateGame.tsx', scrollTestID: 'create-screen' },
  'components/create/InviteEmailFields.tsx': { host: 'screens/CreateGame.tsx', scrollTestID: 'create-screen' },
  // #2479: navnefeltet på lagkortet, på lagskjermen.
  'components/create/TeamsStep.tsx': { host: 'screens/CreateGame.tsx', scrollTestID: 'create-screen' },
  // #3097 PR 2: navnet på invitasjonskortet på «Klar?». Feltene i arkene der
  // (SetupStep, FeeAndPrizes) står i SettingsSheet, en Modal med KeyboardAvoidingView.
  'components/create/ReadyParts.tsx': { host: 'screens/CreateGame.tsx', scrollTestID: 'create-screen' },
  // #3097 PR 4: «Legg til tee» på «Hvor og når?». Feltene står i SettingsSheet, en
  // Modal med KeyboardAvoidingView, som arkene på «Klar?».
  'components/create/AddTeeSheet.tsx': { host: 'screens/CreateGame.tsx', scrollTestID: 'create-screen' },
  // #2757: hullkortet og tee-tabellen på «Ny bane».
  // #3174: gjesten i en cup, under «Spillere».
  'components/cup/CupGuestForm.tsx': { host: 'screens/CupParticipants.tsx', scrollTestID: 'cup-participants-screen' },
  'components/cup/lineup/LineupForms.tsx': { host: 'screens/CupLineup.tsx', scrollTestID: 'cup-lineup-screen' },
  'components/course/HoleGrid.tsx': { host: 'screens/CreateCourse.tsx', scrollTestID: 'create-course-screen' },
  'components/course/TeeTable.tsx': { host: 'screens/CreateCourse.tsx', scrollTestID: 'create-course-screen' },
  // Arket ligger i en Modal (eget vindu) med KeyboardAvoidingView rundt seg.
  'components/approve/RejectSheet.tsx': 'modal',
  // #2297: «Skriv inn tallet» i handicaparket, samme oppbygning.
  'components/game/HandicapSheet.tsx': 'modal',
  // #2283: «Hvor nær?» i arket for nærmest pinnen på hullet, samme oppbygning.
  'components/hole/SideContestParts.tsx': 'modal',
  // #3019: «Fortell mer» i rapporten står i arket «Rapporter eller blokker».
  'components/moderation/ReportOrBlockSheet.tsx': 'modal',
  // #3199: søket i «Velg en annen spiller», i det delte arket `BottomSheet`.
  'components/knockout/ChoiceSheet.tsx': 'bottom-sheet',
  // #2675: søkefeltet over medspillerlista og over markørvalget.
  'components/PickerSearch.tsx': { host: 'screens/LeagueRoundStart.tsx', scrollTestID: 'round-start-scroll' },
  // #2840: lagnavnet og søket i lagskjemaet, i skjemaets eget rullefelt.
  'components/signup/TeamSignupForm.tsx': {
    host: 'components/signup/TeamSignupForm.tsx',
    scrollTestID: 'team-form-scroll',
  },
  // #2840: søket i vennevelgeren, delt med lagskjemaet over. «Velg en venn» på lagsiden
  // (#2840 del 3) er den andre verten.
  'components/signup/FriendPicker.tsx': { host: 'screens/TeamSlotPicker.tsx', scrollTestID: 'team-slot-scroll' },
};

// #3097 G og J: med tastaturet oppe tok rullefeltet første trykk og lukket bare
// tastaturet. Veiviseren og arkene i den spreder KEYBOARD_TAP_PROPS (testet på
// skjermene), «Rett banen» setter den selv.
it('KEYBOARD_TAP_PROPS slipper et trykk fram med tastaturet oppe', () => {
  expect(KEYBOARD_TAP_PROPS).toEqual({ keyboardShouldPersistTaps: 'handled' });
});

it('KEYBOARD_SCROLL_PROPS slipper også trykket fram, så hver skjerm med tekstfelt gjør det', () => {
  expect(KEYBOARD_SCROLL_PROPS).toEqual({
    automaticallyAdjustKeyboardInsets: true,
    keyboardShouldPersistTaps: 'handled',
  });
});

// Vakten på bakteppet til et ark med felt. Regelen er rullefeltets egen
// (`_keyboardIsDismissible` i RN).
describe('useKeyboardGuard: første trykk lukker bare tastaturet', () => {
  const setup = async (os: 'ios' | 'android', version?: number) => {
    jest.replaceProperty(Platform, 'OS', os);
    if (version !== undefined) jest.spyOn(Platform, 'Version', 'get').mockReturnValue(version);
    const keyboard = mockKeyboard();
    const { result } = await renderHook(() => useKeyboardGuard());
    /** Et trykk på knappen: `true` = vakten tok det. */
    const press = async () => {
      let taken = false;
      await act(async () => {
        taken = result.current();
      });
      return taken;
    };
    return { keyboard, press };
  };

  it.each(['ios', 'android'] as const)('%s: tar første trykk, slipper det neste fram', async (os) => {
    const { keyboard, press } = await setup(os, os === 'android' ? 36 : undefined);
    await keyboard.up();
    expect(await press()).toBe(true);
    expect(keyboard.dismiss).toHaveBeenCalledTimes(1);
    expect(await press()).toBe(false);
    expect(keyboard.dismiss).toHaveBeenCalledTimes(1);
  });

  it('slipper trykket fram når ingen felt har fokus', async () => {
    const { keyboard, press } = await setup('ios');
    await keyboard.upWithoutFocus();
    expect(await press()).toBe(false);
    expect(keyboard.dismiss).not.toHaveBeenCalled();
  });

  it('slipper trykket fram når feltet har fokus uten at tastaturet er oppe', async () => {
    const { keyboard, press } = await setup('android', 36);
    keyboard.focusOnly();
    expect(await press()).toBe(false);
  });

  it('tror på RN når tastaturet kom opp før skjermen begynte å lytte', async () => {
    const { keyboard, press } = await setup('ios');
    jest.spyOn(Keyboard, 'isVisible').mockReturnValue(true);
    keyboard.focusOnly();
    expect(await press()).toBe(true);
  });

  it('Android eldre enn API 30 sier ikke sikkert fra om tastaturet, så fokus er nok', async () => {
    const { keyboard, press } = await setup('android', 29);
    keyboard.focusOnly();
    expect(await press()).toBe(true);
    expect(await press()).toBe(false);
  });
});

describe('rullefeltet på skjermer med tekstfelt', () => {
  const screensWithFields = walkTsx('screens').filter((f) => read(f).includes('<TextInput'));
  const componentsWithFields = walkTsx('components').filter((f) => read(f).includes('<TextInput'));

  it('finner skjermene med egne tekstfelt', () => {
    expect(screensWithFields.sort()).toEqual([
      'screens/CompleteProfile.tsx',
      'screens/CreateCourse.tsx',
      'screens/CreateCup.tsx',
      'screens/CupSideAwards.tsx',
      'screens/EditProfile.tsx',
      'screens/Friends.tsx',
      'screens/LeagueSurvey.tsx',
      'screens/Login.tsx',
      'screens/RoundInvite.tsx',
    ]);
  });

  it('hver komponent med tekstfelt står i tabellen over', () => {
    expect(componentsWithFields.sort()).toEqual(Object.keys(FIELD_COMPONENTS).sort());
  });

  it.each(
    Object.entries(FIELD_COMPONENTS)
      .filter(([, v]) => v === 'modal')
      .map(([file]) => file),
  )('arket %s holder seg over tastaturet selv', (file) => {
    const sheet = read(file);
    expect(sheet).toMatch(/<Modal\b/);
    expect(sheet).toMatch(/<KeyboardAvoidingView\b/);
  });

  // Tillegg 7 (Android): arket er en Modal med edge-to-edge, som ikke endrer vinduets
  // størrelse. `padding` på begge plattformer løfter feltene og knappen over tastaturet;
  // uten det (`undefined` på Android) lå «Legg til tee-en» under tastaturet.
  it.each([
    'components/create/SettingsSheet.tsx',
    'components/cup/round/parts.tsx',
    ...Object.entries(FIELD_COMPONENTS)
      .filter(([, v]) => v === 'modal')
      .map(([file]) => file),
  ])('arket %s løftes med padding på begge plattformer', (file) => {
    const sheet = read(file);
    expect(sheet).toMatch(/<KeyboardAvoidingView[^>]*behavior="padding"/s);
    expect(sheet).not.toMatch(/behavior=\{Platform\.OS/);
  });

  it.each(
    Object.entries(FIELD_COMPONENTS)
      .filter(([, v]) => v === 'bottom-sheet')
      .map(([file]) => file),
  )('feltet i %s står i BottomSheet', (file) => {
    expect(read(file)).toMatch(/<BottomSheet\b/);
  });

  const hosts = [
    ...screensWithFields,
    ...new Set(Object.values(FIELD_COMPONENTS).flatMap((v) => (typeof v === 'string' ? [] : [v.host]))),
  ];

  it.each(hosts)('%s sprer KEYBOARD_SCROLL_PROPS på alle vertikale rullefelt', (file) => {
    const vertical = scrollViewOpeners(read(file)).filter(isVertical);
    expect(vertical.length).toBeGreaterThan(0);
    expect(vertical.filter((o) => !spreads(o))).toEqual([]);
  });

  it.each(Object.entries(FIELD_COMPONENTS).filter(([, v]) => typeof v !== 'string'))(
    '%s havner i et rullefelt med KEYBOARD_SCROLL_PROPS',
    (_component, v) => {
      const { host, scrollTestID } = v as { host: string; scrollTestID: string };
      const target = scrollViewOpeners(read(host)).filter((o) => o.includes(`testID="${scrollTestID}"`));
      expect(target).toHaveLength(1);
      expect(spreads(target[0])).toBe(true);
    },
  );
});

// Markørvalget (`MarkerPicker`) har søkefeltet fra `PickerSearch` og står i
// scorekortets rullefelt (#2675).
it('scorekortet, der markørvalget har søkefelt, sprer KEYBOARD_SCROLL_PROPS på rullefeltet', () => {
  const target = scrollViewOpeners(read('screens/Scorecard.tsx')).filter((o) => o.includes('testID="scorecard-screen"'));
  expect(target).toHaveLength(1);
  expect(spreads(target[0])).toBe(true);
});

// Byttet i en cup har søkefeltet fra `PickerSearch` (#2752).
it('byttet i en cup, med søkefelt, sprer KEYBOARD_SCROLL_PROPS på rullefeltet', () => {
  const target = scrollViewOpeners(read('screens/CupSwapPlayer.tsx')).filter((o) => o.includes('testID="cup-swap-screen"'));
  expect(target).toHaveLength(1);
  expect(spreads(target[0])).toBe(true);
});

// Spillerlista har søkefeltet fra `PickerSearch` (#2752).
it.each([
  ['screens/CreateCup.tsx', 'create-cup-screen'],
  ['screens/CupParticipants.tsx', 'cup-participants-screen'],
])('%s sprer KEYBOARD_SCROLL_PROPS på rullefeltet', (file, testID) => {
  const target = scrollViewOpeners(read(file)).filter((o) => o.includes(`testID="${testID}"`));
  expect(target).toHaveLength(1);
  expect(spreads(target[0])).toBe(true);
});

// Sidepoengene har tallfelt og søkefelt (#2752).
it('sidepoengene i en cup, med tallfelt, sprer KEYBOARD_SCROLL_PROPS på rullefeltet', () => {
  const target = scrollViewOpeners(read('screens/CupSideAwards.tsx')).filter((o) =>
    o.includes('testID="cup-side-awards-screen"'),
  );
  expect(target).toHaveLength(1);
  expect(spreads(target[0])).toBe(true);
});

// Rullefelt uten eget tekstfelt, der et ark over dem har et, eller der tastaturet kan
// være oppe når de vises. Trykket går gjennom hvert rullefelt over knappen i
// React-treet, også når knappen står i en Modal.
it.each([
  ['screens/FriendPage.tsx', 1],
  ['screens/Hole.tsx', 1],
  ['components/cup/round/parts.tsx', 1],
  ['components/game/FlightPicker.tsx', 1],
])('%s sprer KEYBOARD_TAP_PROPS på rullefeltet (%i)', (file, count) => {
  const vertical = scrollViewOpeners(read(file)).filter(isVertical);
  expect(vertical).toHaveLength(count);
  expect(vertical.filter((o) => !o.includes('{...KEYBOARD_TAP_PROPS}'))).toEqual([]);
});

// #3044: the message under a button low on the page is a `NoticeText`, and only a
// `SearchScrollView` moves for it. An ordinary ScrollView left it behind the bottom menu.
it.each([
  ['screens/Scorecard.tsx', 'submit-error', 'screens/Scorecard.tsx', 'scorecard-screen'],
  ['screens/Approve.tsx', 'approve-error', 'screens/Approve.tsx', 'approve-screen'],
  ['screens/MarkerApprove.tsx', 'marker-action-error', 'screens/MarkerApprove.tsx', 'marker-screen'],
  ['screens/EndGame.tsx', 'end-game-reminder-error', 'screens/EndGame.tsx', 'end-game-screen'],
  ['screens/Cup.tsx', 'cup-start-error', 'screens/Cup.tsx', 'cup-screen'],
  ['screens/CupDeleteSession.tsx', 'cup-delete-session-error', 'screens/CupDeleteSession.tsx', 'cup-delete-session-screen'],
  ['screens/CupScoringLinks.tsx', 'cup-link-error-', 'screens/CupScoringLinks.tsx', 'cup-links-screen'],
  ['screens/CupSideAwards.tsx', 'side-award-error-', 'screens/CupSideAwards.tsx', 'cup-side-awards-screen'],
  ['screens/CupGroupCard.tsx', 'cup-group-card-save-failed', 'screens/CupGroupCard.tsx', 'cup-group-card-screen'],
  ['screens/RoundInvite.tsx', 'round-invite-error', 'screens/RoundInvite.tsx', 'round-invite-screen'],
  ['screens/LeagueJoin.tsx', 'league-join-error', 'screens/LeagueJoin.tsx', 'league-join-screen'],
  ['screens/EditProfile.tsx', 'edit-profile-error', 'screens/EditProfile.tsx', 'edit-profile-screen'],
  ['screens/CreateCourse.tsx', 'course-save-error', 'screens/CreateCourse.tsx', 'create-course-screen'],
  ['screens/DeleteAccount.tsx', 'delete-account-notice', 'screens/DeleteAccount.tsx', 'delete-account-screen'],
  ['screens/AccountSettings.tsx', 'account-export-error', 'screens/AccountSettings.tsx', 'account-settings-screen'],
  ['screens/AccountSettings.tsx', 'account-privacy-error', 'screens/AccountSettings.tsx', 'account-settings-screen'],
  ['screens/AccountSettings.tsx', 'account-terms-error', 'screens/AccountSettings.tsx', 'account-settings-screen'],
  ['screens/AccountSettings.tsx', 'account-contact-error', 'screens/AccountSettings.tsx', 'account-settings-screen'],
  ['screens/AccountSettings.tsx', 'account-logout-error', 'screens/AccountSettings.tsx', 'account-settings-screen'],
  ['screens/NotificationsAndTheme.tsx', 'theme-save-error', 'screens/NotificationsAndTheme.tsx', 'notifications-theme-screen'],
  ['screens/BlockedUsers.tsx', 'blocked-users-error', 'screens/BlockedUsers.tsx', 'blocked-users-screen'],
  ['components/game/OrganiserSection.tsx', 'organiser-notice', 'screens/GameHome.tsx', 'game-home-screen'],
  ['components/game/PlayerWithdraw.tsx', 'player-withdraw-notice', 'screens/GameHome.tsx', 'game-home-screen'],
  ['components/game/TicketStub.tsx', 'scheduled-action-notice', 'screens/GameHome.tsx', 'game-home-screen'],
  ['components/game/TicketStub.tsx', 'withdrawn-undo-notice', 'screens/GameHome.tsx', 'game-home-screen'],
  ['components/game/GuestResultSection.tsx', '-notice', 'screens/GameHome.tsx', 'game-home-screen'],
])('%s: beskjeden «%s» flytter siden', (file, notice, screenFile, page) => {
  const lines = [...read(file).matchAll(/<(NoticeText|Text)\b[^<]*?testID=(?:"|\{`)([^"`]*)/g)].filter(([, , id]) =>
    id.replace(/\$\{[^}]*\}/g, '').includes(notice),
  );
  expect(lines.length).toBeGreaterThan(0);
  expect(lines.filter(([, tag]) => tag !== 'NoticeText')).toEqual([]);
  const pages = scrollViewOpeners(read(screenFile)).filter((o) => o.includes(`testID="${page}"`));
  expect(pages.some((o) => o.startsWith('<SearchScrollView'))).toBe(true);
});

describe('Android-halvdelen: roten er pakket inn', () => {
  const app = fs.readFileSync(path.join(SRC, '..', 'App.tsx'), 'utf8');
  const wrapped = (inner: string) =>
    [...app.matchAll(/<KeyboardInset>([\s\S]*?)<\/KeyboardInset>/g)].some((m) => m[1].includes(inner));

  it('innloggingen står i KeyboardInset', () => {
    expect(wrapped('<Login />')).toBe(true);
  });

  it('navigatoren med alle skjermene står i KeyboardInset', () => {
    expect(wrapped('<RootNavigator />')).toBe(true);
  });
});

// #3044: the hits stand under the search field, so the field goes to the top of
// what the keyboard leaves. iOS alone only lifts the field itself above it.
describe('useSearchToTop', () => {
  /** A list screen with a search field `y` down, and the keyboard's top at 407. */
  async function field({ reduceMotion = false, provided = true, menu = false } = {}) {
    const { listeners } = captureKeyboardListeners();
    jest.spyOn(AccessibilityInfo, 'isReduceMotionEnabled').mockResolvedValue(reduceMotion);
    const place = { y: 900 };
    const onScroll = jest.fn();
    const onLayout = jest.fn();
    const isVisible = jest.spyOn(Keyboard, 'isVisible').mockReturnValue(false);
    const content = {};
    const measureLayout = jest.fn((_to: unknown, done: (x: number, y: number) => void) => done(0, place.y));
    const node: View = Object.assign(Object.create(null), { measureLayout });
    const { result } = await renderHook(() => useSearchToTop(), {
      wrapper: ({ children }) =>
        provided ? (
          <TabBarHeightProvider height={0} placed={menu}>
            <SearchScrollView testID="list" contentContainerStyle={{ paddingBottom: 20 }} onScroll={onScroll} onLayout={onLayout}>
              {children}
            </SearchScrollView>
          </TabBarHeightProvider>
        ) : (
          <Fragment>{children}</Fragment>
        ),
    });
    // jest's ScrollView does not fill in `innerViewRef` the way the real one does.
    if (provided) screen.getByTestId('list').props.innerViewRef.current = content;
    const scrollTo = jest.spyOn(ScrollView.prototype, 'scrollTo');
    scrollTo.mockClear();
    await act(async () => result.current.ref(node));
    const list = () => screen.getByTestId('list');
    return {
      field: result.current,
      scrollTo,
      measureLayout,
      content,
      place,
      roomBelow: () => StyleSheet.flatten(list().props.contentContainerStyle).paddingBottom,
      keyboardUp: () =>
        act(async () => {
          isVisible.mockReturnValue(true);
          listeners.keyboardDidShow?.({ endCoordinates: { height: 260, screenY: 407 } });
        }),
      keyboardGone: () =>
        act(async () => {
          isVisible.mockReturnValue(false);
          listeners.keyboardDidHide?.({ endCoordinates: { height: 0, screenY: 667 } });
        }),
      onLayout,
      heightChanged: () => fireEvent(list(), 'layout', { nativeEvent: { layout: { x: 0, y: 0, width: 375, height: 500 } } }),
      onScroll,
      scrolledTo: (y: number) =>
        act(async () => list().props.onScroll({ nativeEvent: { contentOffset: { x: 0, y } } })),
      contentChanged: () => act(async () => list().props.onContentSizeChange(375, 2000)),
    };
  }

  it('scrolls the field to the top when the keyboard is up, and only while the field has focus', async () => {
    const { field: f, scrollTo, measureLayout, content, keyboardUp } = await field();
    await keyboardUp();
    expect(scrollTo).not.toHaveBeenCalled();

    f.onFocus();
    await keyboardUp();
    expect(measureLayout).toHaveBeenCalledWith(content, expect.any(Function));
    expect(scrollTo).toHaveBeenLastCalledWith({ y: 892, animated: true });

    await act(async () => f.onBlur());
    await keyboardUp();
    expect(scrollTo).toHaveBeenCalledTimes(1);
  });

  it('jumps instead of gliding with reduced motion', async () => {
    const { field: f, scrollTo, keyboardUp } = await field({ reduceMotion: true });
    f.onFocus();
    await keyboardUp();
    expect(scrollTo).toHaveBeenLastCalledWith({ y: 892, animated: false });
  });

  // With few hits the page is short. Without room below, the field would slide down
  // behind the keyboard's top, and the hits would come back under the keyboard.
  it('keeps room below the field while you type, so it stays at the top with no hits', async () => {
    const { field: f, roomBelow, keyboardUp } = await field();
    expect(roomBelow()).toBe(20);
    f.onFocus();
    await keyboardUp();
    expect(roomBelow()).toBe(407);
    // No bottom menu on this screen, so its height stays the same and the room can go at once.
    await act(async () => f.onBlur());
    expect(roomBelow()).toBe(20);
  });

  // The bottom menu is away while the keyboard is up. Taken away before the menu is back,
  // the room leaves the page standing too high, and the button at its end is hidden.
  it('keeps the room until the screen has its height back', async () => {
    const { field: f, roomBelow, keyboardUp, heightChanged, onLayout } = await field({ menu: true });
    f.onFocus();
    await keyboardUp();
    await act(async () => f.onBlur());
    expect(roomBelow()).toBe(407);
    await heightChanged();
    expect(roomBelow()).toBe(20);
    // The screen's own listener still hears it.
    expect(onLayout).toHaveBeenCalledTimes(1);
  });

  it('keeps the room when you go on to another search field', async () => {
    const { field: f, roomBelow, keyboardUp, heightChanged, keyboardGone } = await field({ menu: true });
    f.onFocus();
    await keyboardUp();
    await act(async () => {
      f.onBlur();
      f.onFocus();
    });
    await keyboardUp();
    await heightChanged();
    expect(roomBelow()).toBe(407);
    await act(async () => f.onBlur());
    await keyboardGone();
    expect(roomBelow()).toBe(20);
  });

  // In the cup's side awards: over to the next search and a choice without a letter typed.
  // The room is there from before, so the first change of content is the choice itself.
  it('does not move the page again when you choose in the next field without typing', async () => {
    const { field: f, scrollTo, keyboardUp, contentChanged, scrolledTo } = await field({ menu: true });
    f.onFocus();
    await keyboardUp();
    await contentChanged();
    await act(async () => {
      f.onBlur();
      f.onFocus();
    });
    await keyboardUp();
    await scrolledTo(1300);
    scrollTo.mockClear();
    await contentChanged();
    expect(scrollTo).not.toHaveBeenCalled();
  });

  it('follows the field when something over it grows, but not when only the hits change', async () => {
    const { field: f, scrollTo, place, keyboardUp, contentChanged, scrolledTo } = await field();
    f.onFocus();
    await keyboardUp();
    // The room is drawn now, so the first scroll can go all the way.
    await contentChanged();
    expect(scrollTo).toHaveBeenCalledTimes(2);
    await contentChanged();
    expect(scrollTo).toHaveBeenCalledTimes(2);
    await scrolledTo(892);
    place.y = 960;
    await contentChanged();
    expect(scrollTo).toHaveBeenLastCalledWith({ y: 952, animated: false });
  });

  // In «Opprett spill» a note over the field comes and goes with each player you pick.
  it('leaves the cards where they are when you have scrolled down to them', async () => {
    const { field: f, scrollTo, place, keyboardUp, contentChanged, scrolledTo, onScroll } = await field();
    f.onFocus();
    await keyboardUp();
    await contentChanged();
    await scrolledTo(1300);
    // The screen's own listener still hears it.
    expect(onScroll).toHaveBeenCalledTimes(1);
    place.y = 960;
    await contentChanged();
    expect(scrollTo).toHaveBeenLastCalledWith({ y: 1360, animated: false });
    await scrolledTo(1360);
    place.y = 900;
    await contentChanged();
    expect(scrollTo).toHaveBeenLastCalledWith({ y: 1300, animated: false });
  });

  // «Nytt spill» on an iPhone with a home indicator: the air for the indicator goes as the
  // keyboard opens, after the field got focus and before `keyboardDidShow`.
  it('still goes to the top when the padding below the content changes as the keyboard opens', async () => {
    const { listeners } = captureKeyboardListeners();
    const node: View = Object.assign(Object.create(null), {
      measureLayout: (_to: unknown, done: (x: number, y: number) => void) => done(0, 900),
    });
    function Field() {
      const { ref, onFocus } = useSearchToTop();
      // React hands the field to a new `ref` the same way it does for a View.
      useImperativeHandle(ref, () => node, []);
      return <Text testID="field" onPress={onFocus} />;
    }
    const page = (paddingBottom: number) => (
      <SearchScrollView testID="list" contentContainerStyle={{ paddingBottom }}>
        <Field />
      </SearchScrollView>
    );
    const { rerender } = await render(page(54));
    screen.getByTestId('list').props.innerViewRef.current = {};
    const scrollTo = jest.spyOn(ScrollView.prototype, 'scrollTo');
    scrollTo.mockClear();

    await fireEvent.press(screen.getByTestId('field'));
    await rerender(page(20));
    await act(async () => listeners.keyboardDidShow({ endCoordinates: { height: 260, screenY: 407 } }));
    expect(scrollTo).toHaveBeenLastCalledWith({ y: 892, animated: true });
  });

  it('lets go when the field is removed while it has focus', async () => {
    const { field: f, scrollTo, roomBelow, keyboardUp } = await field();
    f.onFocus();
    await keyboardUp();
    scrollTo.mockClear();
    await act(async () => f.ref(null));
    expect(roomBelow()).toBe(20);
    await keyboardUp();
    expect(scrollTo).not.toHaveBeenCalled();
  });

  // #3174: a tap on a guest shows the fields and the button.
  describe('useShowOnScreen', () => {
    /** A part of the page: its top and its height. */
    const part = (top: number, height: number): View =>
      Object.assign(Object.create(null), {
        measureLayout: (_to: unknown, done: (x: number, y: number, w: number, h: number) => void) => done(0, top, 375, height),
      });
    async function page(reduceMotion = false) {
      jest.spyOn(AccessibilityInfo, 'isReduceMotionEnabled').mockResolvedValue(reduceMotion);
      const { result } = await renderHook(() => useShowOnScreen(), {
        wrapper: ({ children }) => (
          <SearchScrollView testID="list" contentContainerStyle={{ paddingBottom: 100 }}>
            {children}
          </SearchScrollView>
        ),
      });
      const list = screen.getByTestId('list');
      list.props.innerViewRef.current = {};
      await fireEvent(list, 'layout', { nativeEvent: { layout: { x: 0, y: 0, width: 375, height: 600 } } });
      const scrollTo = jest.spyOn(ScrollView.prototype, 'scrollTo');
      scrollTo.mockClear();
      return { show: result.current, scrollTo };
    }

    it('puts the part at the top when the button has room below it', async () => {
      const { show, scrollTo } = await page();
      show(part(400, 60), part(700, 48));
      expect(scrollTo).toHaveBeenLastCalledWith({ y: 392, animated: true });
    });

    it('goes on to the button when the text is large, over the bar at the bottom', async () => {
      const { show, scrollTo } = await page();
      show(part(400, 60), part(1200, 48));
      // The button's end, 1248, is 8 over the bar: 600 high, less the 100 the bar covers.
      expect(scrollTo).toHaveBeenLastCalledWith({ y: 756, animated: true });
    });

    it('with the keyboard up, the end of the part is over it', async () => {
      const { show, scrollTo } = await page();
      const list = screen.getByTestId('list');
      // The page begins at 80 on the screen, and is scrolled 300 down.
      list.props.innerViewRef.current = { measureInWindow: (done: (x: number, y: number) => void) => done(0, -220) };
      await fireEvent.scroll(list, { nativeEvent: { contentOffset: { x: 0, y: 300 } } });
      const short = part(900, 90);
      show(short, short, 434);
      expect(scrollTo).toHaveBeenLastCalledWith({ y: 892, animated: true });
      const long = part(900, 400);
      show(long, long, 434);
      // 354 is seen over the keyboard, so the top of the part goes out: its end, 1300, is 8 over.
      expect(scrollTo).toHaveBeenLastCalledWith({ y: 954, animated: true });
    });

    it('jumps with reduced motion, and only goes back to the list without a button', async () => {
      const { show, scrollTo } = await page(true);
      show(part(300, 60));
      expect(scrollTo).toHaveBeenLastCalledWith({ y: 292, animated: false });
    });

    it('does nothing when the part is not drawn', async () => {
      const { show, scrollTo } = await page();
      show(null);
      expect(scrollTo).not.toHaveBeenCalled();
    });
  });

  it('does nothing in an ordinary ScrollView', async () => {
    const { field: f, scrollTo, keyboardUp } = await field({ provided: false });
    f.onFocus();
    await keyboardUp();
    expect(scrollTo).not.toHaveBeenCalled();
  });

  // Every search with hits below it on a long page.
  it.each([
    'screens/Scorecard.tsx',
    'screens/LeagueRoundStart.tsx',
    'screens/CreateGame.tsx',
    'screens/GameHome.tsx',
    'components/signup/TeamSignupForm.tsx',
    'screens/CupSwapPlayer.tsx',
    'screens/CupSideAwards.tsx',
    'screens/CupParticipants.tsx',
    'screens/CreateCup.tsx',
    'screens/TeamSlotPicker.tsx',
  ])('%s gives its scroll view to the search fields', (file) => {
    const { readFileSync } = require('node:fs') as typeof import('node:fs');
    const { join } = require('node:path') as typeof import('node:path');
    expect(readFileSync(join(__dirname, '..', file), 'utf8')).toContain('<SearchScrollView');
  });
});
