// #2840 del 3: lagsiden som skjerm (Type C).
//
// Reglene (`teamPageModel.ts`) og tekstene (`teamPageCopy.ts`) har egne Type A-tester.
// Her låses det skjermen svarer for: hvilken flate hvert svar gir, hva «•••» tilbyr for
// hvem, at «Fjern fra laget» og «Gi kapteinsrollen» går til bekreftelsen og aldri skriver
// her, og hvor «Velg en venn» og «Bytt med en venn» fører.
/* eslint-disable @typescript-eslint/no-require-imports -- jest.mock-fabrikkene heises over importene */
import { fireEvent, render, screen } from '@testing-library/react-native';
import { Dimensions, StyleSheet } from 'react-native';
import type {
  AppTeamPageMember,
  AppTeamPageResponse,
  AppTeamPageTeam,
} from '../../../../lib/games/appRoundInviteView';
import type { TeamPageActionResult, TeamPageLoadResult } from '../data/teamPage';
import { ROUND_INVITE_TEXT } from '../lib/roundInviteCopy';
import { TEAM_PAGE_TEXT } from '../lib/teamPageCopy';
import type { ScreenProps } from '../navigation';
import { stackNavigation } from '../test/stackNavigation';
import { TeamPage } from './TeamPage';
import { expectBarFollowsTheRule } from '../test/fixedBar';

jest.mock('../supabase', () => require('../test/supabaseMock'));
jest.mock('react-native-safe-area-context', () => require('react-native-safe-area-context/jest/mock').default);
jest.mock('@react-navigation/native', () => ({
  useIsFocused: () => true,
  useFocusEffect: (callback: () => void) => {
    require('react').useEffect(callback, [callback]);
  },
}));
jest.mock('../data/roundInvite', () => ({
  acceptTeamInvite: jest.fn(async () => mockAnswer),
  declineTeamInvite: jest.fn(async () => mockAnswer),
}));
jest.mock('../data/teamPage', () => ({
  fetchTeamPage: jest.fn(async () => mockLoads.shift() ?? mockLoad),
  resendInvite: jest.fn(async () => mockAction),
  attachToTeam: jest.fn(async () => mockAction),
}));

let mockLoads: TeamPageLoadResult[] = [];
let mockLoad: TeamPageLoadResult;
let mockAction: TeamPageActionResult = { ok: true, status: 'resent' };
let mockAnswer: { ok: true } | { ok: false; reason: string } = { ok: true };

const { fetchTeamPage, resendInvite, attachToTeam } = jest.requireMock('../data/teamPage') as {
  fetchTeamPage: jest.Mock;
  resendInvite: jest.Mock;
  attachToTeam: jest.Mock;
};
const { acceptTeamInvite, declineTeamInvite } = jest.requireMock('../data/roundInvite') as {
  acceptTeamInvite: jest.Mock;
  declineTeamInvite: jest.Mock;
};

const SHORT_ID = 'abcd2345';
const GAME = {
  id: 'g1',
  shortId: SHORT_ID,
  name: 'Onsdagsgolfen',
  courseName: 'Byneset',
  joinEffect: 'instant' as const,
  signupsClosed: false,
  started: false,
  teamSize: 4,
  teeOffAt: null,
};
const member = (id: string, status: AppTeamPageMember['status'], isGuest = false): AppTeamPageMember => ({
  requestId: `r-${id}`,
  userId: `u-${id}`,
  displayName: `${id} Kompis`,
  status,
  isGuest,
  ...(status === 'approved' ? { hasSeat: true as const } : {}),
});

/** Tegningen, «Kapteinen»: Ola har sagt ja, Kari venter, Per takket nei. */
function captainView(overrides: Partial<AppTeamPageTeam> = {}): AppTeamPageResponse {
  return {
    kind: 'captain',
    game: GAME,
    myRowId: 'r-meg',
    myStatus: 'approved',
    teamName: 'Birdie-jegerne',
    captain: { requestId: 'r-meg', userId: 'u-meg', displayName: 'Martin Berg', status: 'approved' },
    members: [member('Ola', 'approved'), member('Kari', 'pending'), member('Per', 'rejected')],
    unavailableFriendIds: ['u-eirik'],
    ...overrides,
  };
}

function show(view: AppTeamPageResponse) {
  mockLoads = [];
  mockLoad = { ok: true, view };
}

async function renderPage() {
  const navigation = { ...stackNavigation([{ name: 'Home' }, { name: 'TeamPage', params: { shortId: SHORT_ID } }]), popToTop: jest.fn() };
  const props = { navigation, route: { key: 'team', name: 'TeamPage', params: { shortId: SHORT_ID } } };
  await render(<TeamPage {...(props as unknown as ScreenProps<'TeamPage'>)} />);
  return navigation;
}

async function openMenu(requestId: string) {
  await fireEvent.press(screen.getByTestId(`team-page-row-${requestId}-menu`));
}

beforeEach(() => {
  jest.clearAllMocks();
  show(captainView());
  mockAction = { ok: true, status: 'resent' };
  mockAnswer = { ok: true };
});

describe('kapteinen', () => {
  it('ser laget, «•••» for den som har sagt ja og den som venter, og «Bytt med en venn» for et nei', async () => {
    await renderPage();
    expect(fetchTeamPage).toHaveBeenCalledWith(SHORT_ID);
    expect(screen.getByTestId('team-page-captain')).toBeTruthy();
    expect(screen.getByTestId('team-page-title')).toHaveTextContent('Birdie-jegerne');
    expect(screen.getByTestId('team-page-slot-0-disc-captain')).toBeTruthy();
    expect(screen.getByTestId('team-page-row-r-Ola-menu')).toBeTruthy();
    expect(screen.getByTestId('team-page-row-r-Kari-menu')).toBeTruthy();
    expect(screen.queryByTestId('team-page-row-r-Per-menu')).toBeNull();
    expect(screen.getByTestId('team-page-row-r-Per-swap')).toBeTruthy();
    expect(screen.getByTestId('team-page-note')).toHaveTextContent(TEAM_PAGE_TEXT.captainNote);
  });

  it.each([
    ['venter på svar', 'r-Kari', ['team-menu-resend', 'team-menu-remove'], ['team-menu-transfer']],
    ['med på laget', 'r-Ola', ['team-menu-transfer', 'team-menu-remove'], ['team-menu-resend']],
  ])('«•••» for en som %s', async (_label, requestId, shown, hidden) => {
    await renderPage();
    await openMenu(requestId);
    for (const id of shown) expect(screen.getByTestId(id)).toBeTruthy();
    for (const id of hidden) expect(screen.queryByTestId(id)).toBeNull();
  });

  it('#3192: en spiller arrangøren har satt på laget, står på laget uten «•••» og uten bytte', async () => {
    show(captainView({ members: [{ ...member('Ola', 'approved'), seatOnly: true }] }));
    await renderPage();
    expect(screen.getByTestId('team-page-row-r-Ola-status')).toHaveTextContent(TEAM_PAGE_TEXT.approved);
    expect(screen.queryByTestId('team-page-row-r-Ola-menu')).toBeNull();
    expect(screen.queryByTestId('team-page-row-r-Ola-swap')).toBeNull();
  });

  it('#3192: en som er tatt ut av runden, er «Ikke påmeldt» og kan bare fjernes', async () => {
    show(captainView({ members: [{ ...member('Ola', 'approved'), hasSeat: undefined, notInRound: true }] }));
    await renderPage();
    expect(screen.getByTestId('team-page-row-r-Ola-status')).toHaveTextContent(TEAM_PAGE_TEXT.notSignedUp);
    expect(screen.queryByTestId('team-page-row-r-Ola-swap')).toBeNull();
    await openMenu('r-Ola');
    expect(screen.getByTestId('team-menu-remove')).toBeTruthy();
    expect(screen.queryByTestId('team-menu-transfer')).toBeNull();
  });

  it('#3192: et lag arrangøren har avslått, kan ikke endres, og siden sier det', async () => {
    show(
      captainView({
        myStatus: 'rejected',
        captain: { requestId: 'r-meg', userId: 'u-meg', displayName: 'Martin Berg', status: 'rejected' },
        members: [member('Per', 'rejected')],
      }),
    );
    await renderPage();
    expect(screen.getByTestId('team-page-meta')).toHaveTextContent('Onsdagsgolfen · laget er ikke påmeldt');
    expect(screen.queryByTestId('team-page-row-r-Per-swap')).toBeNull();
    expect(screen.queryByTestId('team-page-free-0-pick')).toBeNull();
    expect(screen.queryByTestId('team-page-note')).toBeNull();
  });

  it('#3192: en kaptein som er tatt ut av runden, får det å vite og kan ikke velge venner', async () => {
    const captain = { requestId: 'r-meg', userId: 'u-meg', displayName: 'Martin Berg', status: 'approved' as const, notInRound: true as const };
    show(captainView({ captain, members: [member('Ola', 'approved'), member('Per', 'rejected')] }));
    await renderPage();
    expect(screen.getByTestId('team-page-meta')).toHaveTextContent('Onsdagsgolfen · du er ikke påmeldt');
    expect(screen.queryByTestId('team-page-free-0')).toBeNull();
    expect(screen.queryByTestId('team-page-row-r-Per-swap')).toBeNull();
    expect(screen.getByTestId('team-page-note')).toHaveTextContent(ROUND_INVITE_TEXT.organiserMustAdd);
    await openMenu('r-Ola');
    expect(screen.getByTestId('team-menu-transfer')).toBeTruthy();
    expect(screen.queryByTestId('team-menu-remove')).toBeNull();
  });

  it('#3192: feiler en ny henting, står det over laget, og «Prøv igjen» henter på nytt', async () => {
    const loaded: TeamPageLoadResult = { ok: true, view: captainView() };
    mockLoads = [loaded, { ok: false, reason: 'offline' }, loaded];
    mockAction = { ok: false, reason: 'not_found' };
    await renderPage();
    expect(screen.queryByTestId('team-page-stale')).toBeNull();
    // Medspilleren er borte fra laget, så skjermen spør på nytt.
    await openMenu('r-Kari');
    await fireEvent.press(screen.getByTestId('team-menu-resend'));
    expect(await screen.findByTestId('team-page-stale')).toHaveTextContent(new RegExp(ROUND_INVITE_TEXT.retry));
    expect(screen.getByTestId('team-page-list')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('team-page-stale-retry'));
    expect(screen.queryByTestId('team-page-stale')).toBeNull();
  });

  describe('#3192: knappene på raden med stor skrift', () => {
    const window = Dimensions.get('window');
    afterEach(() => Dimensions.set({ window }));

    it.each([
      [1, 'ved siden av navnet', undefined],
      // #3044: samme grense som resten av appen.
      [1.25, 'på egen linje', 'wrap'],
      [1.35, 'på egen linje', 'wrap'],
      [2, 'på egen linje', 'wrap'],
    ])('skrift %s: knappen står %s', async (fontScale, _place, flexWrap) => {
      Dimensions.set({ window: { ...window, fontScale } });
      show(captainView({ members: [member('Per', 'rejected')] }));
      await renderPage();
      for (const row of ['team-page-row-r-Per', 'team-page-free-0']) {
        expect(StyleSheet.flatten(screen.getByTestId(row).props.style).flexWrap).toBe(flexWrap);
      }
      // #3044: når knappen står på egen linje, kuttes ikke navnet.
      expect(screen.getByText('Per Kompis').props.numberOfLines).toBe(flexWrap ? undefined : 1);
    });
  });

  it('en gjest kan ikke få kapteinsrollen', async () => {
    show(captainView({ members: [member('Gjest', 'approved', true)] }));
    await renderPage();
    await openMenu('r-Gjest');
    expect(screen.queryByTestId('team-menu-transfer')).toBeNull();
    expect(screen.getByTestId('team-menu-remove')).toBeTruthy();
  });

  it('«Fjern fra laget» går til bekreftelsen og skriver ingenting her', async () => {
    const navigation = await renderPage();
    await openMenu('r-Kari');
    await fireEvent.press(screen.getByTestId('team-menu-remove'));
    expect(navigation.navigate).toHaveBeenCalledWith('TeamRemoveConfirm', {
      shortId: SHORT_ID,
      requestId: 'r-Kari',
      name: 'Kari Kompis',
      teamName: 'Birdie-jegerne',
      pending: true,
    });
    expect(screen.queryByTestId('team-menu')).toBeNull();
  });

  it('«Gi kapteinsrollen» går til bekreftelsen', async () => {
    const navigation = await renderPage();
    await openMenu('r-Ola');
    await fireEvent.press(screen.getByTestId('team-menu-transfer'));
    expect(navigation.navigate).toHaveBeenCalledWith('TeamTransferConfirm', {
      shortId: SHORT_ID,
      requestId: 'r-Ola',
      name: 'Ola Kompis',
      teamName: 'Birdie-jegerne',
    });
  });

  it('«Send på nytt» skjer i arket, og linja sier at varselet gikk', async () => {
    await renderPage();
    await openMenu('r-Kari');
    await fireEvent.press(screen.getByTestId('team-menu-resend'));
    expect(resendInvite).toHaveBeenCalledWith(SHORT_ID, 'r-Kari');
    expect(screen.queryByTestId('team-menu')).toBeNull();
    expect(screen.getByTestId('team-page-notice')).toBeTruthy();
  });

  it('«Send på nytt» uten nett står i arket med «Prøv igjen»', async () => {
    mockAction = { ok: false, reason: 'network' };
    await renderPage();
    await openMenu('r-Kari');
    await fireEvent.press(screen.getByTestId('team-menu-resend'));
    expect(screen.getByTestId('team-menu-error')).toBeTruthy();
    expect(screen.getByTestId('team-menu-resend')).toHaveTextContent('Prøv igjen');
  });

  it('«Bytt med en venn» åpner velgeren med raden som byttes ut', async () => {
    const navigation = await renderPage();
    await fireEvent.press(screen.getByTestId('team-page-row-r-Per-swap'));
    expect(navigation.navigate).toHaveBeenCalledWith('TeamSlotPicker', {
      shortId: SHORT_ID,
      teamName: 'Birdie-jegerne',
      open: 1,
      replaceRequestId: 'r-Per',
      // #3192: Per sa nei og er ikke på laget.
      teamUserIds: ['u-meg', 'u-Ola', 'u-Kari'],
      unavailableFriendIds: ['u-eirik'],
    });
  });

  it('#3192: en spiller arrangøren har avslått, har ikke «Bytt med en venn», og plassen er ledig', async () => {
    show(
      captainView({
        members: [member('Ola', 'approved'), member('Per', 'rejected'), { ...member('Aksel', 'rejected'), turnedDown: true }],
      }),
    );
    await renderPage();
    expect(screen.getByTestId('team-page-row-r-Aksel-status')).toBeTruthy();
    expect(screen.queryByTestId('team-page-row-r-Aksel-swap')).toBeNull();
    expect(screen.getByTestId('team-page-row-r-Per-swap')).toBeTruthy();
    expect(screen.getByTestId('team-page-free-0-pick')).toBeTruthy();
  });

  it('#3192: et fullt lag har ingen plass å bytte inn en venn på', async () => {
    show(
      captainView({
        members: [member('Ola', 'approved'), member('Kari', 'approved'), member('Eva', 'approved'), member('Per', 'rejected')],
      }),
    );
    await renderPage();
    expect(screen.queryByTestId('team-page-row-r-Per-swap')).toBeNull();
  });

  it('en ledig plass står stiplet med «Velg en venn», uten rad å bytte ut', async () => {
    show(captainView({ members: [member('Ola', 'approved'), member('Kari', 'pending')] }));
    const navigation = await renderPage();
    expect(screen.getByTestId('team-page-slot-3-free')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('team-page-free-0-pick'));
    expect(navigation.navigate).toHaveBeenCalledWith(
      'TeamSlotPicker',
      expect.objectContaining({ open: 1, replaceRequestId: null }),
    );
  });

  it.each([
    [true, ROUND_INVITE_TEXT.closedCup],
    [undefined, ROUND_INVITE_TEXT.closed],
  ])('#3174: stengt med inCup %s sier den riktige grunnen til kapteinen', async (inCup, text) => {
    show(captainView({ game: { ...GAME, signupsClosed: true, ...(inCup ? { inCup } : {}) } }));
    await renderPage();
    expect(screen.getByText(text)).toBeTruthy();
  });

  it('etter at påmeldingen er stengt, står laget uten knapper', async () => {
    show(captainView({ game: { ...GAME, signupsClosed: true } }));
    await renderPage();
    expect(screen.queryByTestId('team-page-row-r-Ola-menu')).toBeNull();
    expect(screen.queryByTestId('team-page-row-r-Per-swap')).toBeNull();
  });
});

describe('p17: runden har startet', () => {
  it.each([
    ['kapteinen', {}],
    ['medspilleren', { kind: 'member' as const, myRowId: 'r-Ola' }],
  ])('%s ser laget uten knapper, og at runden har startet', async (_label, over) => {
    show(captainView({ ...over, game: { ...GAME, signupsClosed: true, started: true } }));
    await renderPage();
    expect(screen.queryByTestId('team-page-row-r-Ola-menu')).toBeNull();
    expect(screen.queryByTestId('team-page-row-r-Per-swap')).toBeNull();
    expect(screen.getByText(TEAM_PAGE_TEXT.started)).toBeTruthy();
  });
});

describe('medspilleren', () => {
  it('ser laget uten «•••», og at bare kapteinen kan endre det', async () => {
    show(
      captainView({
        kind: 'member',
        myRowId: 'r-Ola',
        captain: { requestId: 'r-kari', userId: 'u-kari', displayName: 'Kari Nord', status: 'approved' },
      }),
    );
    await renderPage();
    expect(screen.getByTestId('team-page-member')).toBeTruthy();
    expect(screen.queryByTestId('team-page-row-r-Kari-menu')).toBeNull();
    expect(screen.queryByTestId('team-page-row-r-Per-swap')).toBeNull();
    expect(screen.queryByTestId('team-page-row-r-Ola')).toBeNull();
    expect(screen.getByTestId('team-page-row-r-kari-status')).toHaveTextContent(TEAM_PAGE_TEXT.captain);
    expect(screen.getByTestId('team-page-note')).toHaveTextContent(TEAM_PAGE_TEXT.memberNote);
  });

  it('#3192: en som ikke er med på laget, får ikke linja om hvem som kan endre det', async () => {
    show(
      captainView({
        kind: 'member',
        myRowId: 'r-Per',
        myStatus: 'rejected',
        captain: { requestId: 'r-kari', userId: 'u-kari', displayName: 'Kari Nord', status: 'approved' },
      }),
    );
    await renderPage();
    expect(screen.getByTestId('team-page-member')).toBeTruthy();
    expect(screen.queryByTestId('team-page-note')).toBeNull();
    expect(screen.queryByText('Til påmeldingen')).toBeNull();
  });

  it('#3192: en som har trukket laget, står ikke som «Kaptein», og raden er blek', async () => {
    show(
      captainView({
        kind: 'member',
        myRowId: 'r-Per',
        myStatus: 'withdrawn',
        captain: { requestId: 'r-kari', userId: 'u-kari', displayName: 'Kari Nord', status: 'withdrawn', closedBy: 'self' },
      }),
    );
    await renderPage();
    expect(screen.getByTestId('team-page-row-r-kari-status')).toHaveTextContent('Har trukket laget');
    expect(screen.queryByText(TEAM_PAGE_TEXT.captain)).toBeNull();
    expect(screen.queryByTestId('team-page-slot-0-disc-captain')).toBeNull();
    expect(screen.getByTestId('team-page-row-r-kari-disc')).toHaveStyle({ opacity: 0.55 });
  });

  it('#3192: den som kan melde på et eget lag, får «Til påmeldingen», og påmeldingen viser skjemaet', async () => {
    show(captainView({ kind: 'member', myRowId: 'r-Per', myStatus: 'withdrawn', canSignUpOwnTeam: true }));
    const navigation = await renderPage();
    await fireEvent.press(screen.getByText('Til påmeldingen'));
    expect(navigation.navigate).toHaveBeenCalledWith('RoundInvite', { shortId: SHORT_ID, src: null, toSignup: expect.any(Number) });
    // #3044: knappen følger regelen for raden nederst.
    await expectBarFollowsTheRule({ area: 'team-page-member', scroll: 'team-page-scroll', bar: 'team-dock' });
  });
});

// #2840: varselet «Kari vil ha deg med på laget» peker på lagsiden, men svaret står på
// påmeldingsskjermen (tegningen, «2. Svaret på invitasjonen»).
describe('en medspiller som ikke har svart', () => {
  const pending = (overrides: Partial<AppTeamPageTeam> = {}) =>
    captainView({
      kind: 'member',
      myRowId: 'r-Kari',
      myStatus: 'pending',
      captain: { requestId: 'r-ola', userId: 'u-ola', displayName: 'Ola Kompis', status: 'approved' },
      ...overrides,
    });

  it('går videre til svaret på påmeldingsskjermen, og lagsiden går ut av stakken', async () => {
    show(pending());
    const navigation = await renderPage();
    expect(navigation.replace).toHaveBeenCalledWith('RoundInvite', { shortId: SHORT_ID, src: null });
  });

  it('#3192: en med plass på et annet lag blir stående, og siden sier det', async () => {
    show(captainView({ kind: 'member', myRowId: 'r-Kari', myStatus: 'pending', members: [{ ...member('Kari', 'pending'), hasSeat: true, onOtherTeam: true }] }));
    const navigation = await renderPage();
    expect(navigation.replace).not.toHaveBeenCalled();
    expect(screen.getByTestId('team-page-meta')).toHaveTextContent('Onsdagsgolfen · du er med i runden, men ikke på dette laget');
    expect(screen.queryByTestId('team-page-note')).toBeNull();
  });

  // Påmeldingen har ingenting å svare på når spilleren har plass, så svaret gis her.
  describe('#3192: en arrangøren har satt på laget', () => {
    const seated = (status: AppTeamPageMember['status'] = 'pending', overrides: Partial<AppTeamPageTeam> = {}) =>
      pending({ myStatus: status, members: [{ ...member('Kari', status), ...(status === 'rejected' ? { closedBy: 'self' as const } : { hasSeat: true as const }) }], ...overrides });

    it('blir stående, med laget, spørsmålet og begge svarene', async () => {
      show(seated());
      const navigation = await renderPage();
      expect(navigation.replace).not.toHaveBeenCalled();
      expect(screen.getByTestId('team-invite-title')).toHaveTextContent('Birdie-jegerne');
      expect(screen.getByTestId('team-invite-ask')).toHaveTextContent('Ola vil ha deg med på laget');
      expect(screen.getByTestId('team-invite-self')).toBeTruthy();
      expect(screen.getByTestId('team-invite-accept')).toBeTruthy();
      expect(screen.getByTestId('team-invite-decline')).toBeTruthy();
    });

    it.each([
      ['ja', 'team-invite-accept', acceptTeamInvite, 'approved', TEAM_PAGE_TEXT.metaMemberIn],
      ['nei', 'team-invite-decline', declineTeamInvite, 'rejected', TEAM_PAGE_TEXT.metaMemberDeclined],
    ] as const)('svarer %s, og laget hentes på nytt', async (_label, button, send, status, line) => {
      show(seated());
      await renderPage();
      show(seated(status));
      await fireEvent.press(screen.getByTestId(button));
      expect(send).toHaveBeenCalledWith(SHORT_ID, 'r-Kari');
      expect(fetchTeamPage).toHaveBeenCalledTimes(2);
      expect(screen.getByTestId('team-page-meta')).toHaveTextContent(`Onsdagsgolfen · ${line}`);
      expect(screen.queryByTestId(button)).toBeNull();
    });

    it('invitasjonen er alt avgjort: siden viser hvordan det står nå', async () => {
      show(seated());
      await renderPage();
      mockAnswer = { ok: false, reason: 'not_found' };
      show(seated('approved'));
      await fireEvent.press(screen.getByTestId('team-invite-accept'));
      expect(screen.getByTestId('team-page-meta')).toHaveTextContent(TEAM_PAGE_TEXT.metaMemberIn, { exact: false });
    });

    it('laget kan ikke hentes etter svaret: siden sier det, og spør ikke en gang til', async () => {
      show(seated());
      await renderPage();
      mockLoad = { ok: false, reason: 'network' };
      await fireEvent.press(screen.getByTestId('team-invite-accept'));
      expect(screen.getByTestId('team-page-stale')).toBeTruthy();
      expect(screen.queryByTestId('team-invite-accept')).toBeNull();
    });

    it.each([
      ['påmeldingen er stengt', { signupsClosed: true }],
      ['runden har startet', { signupsClosed: true, started: true }],
    ])('%s: laget står der, uten svarene', async (_label, game) => {
      show(seated('pending', { game: { ...GAME, ...game } }));
      const navigation = await renderPage();
      expect(navigation.replace).not.toHaveBeenCalled();
      expect(screen.getByTestId('team-page-member')).toBeTruthy();
      expect(screen.queryByTestId('team-invite-accept')).toBeNull();
    });
  });

  it('flytter ingenting når skjermen ikke står øverst lenger', async () => {
    show(pending());
    const navigation = { ...stackNavigation([{ name: 'Home' }, { name: 'TeamPage', params: { shortId: SHORT_ID } }]), popToTop: jest.fn() };
    navigation.isFocused.mockReturnValue(false);
    const props = { navigation, route: { key: 'team', name: 'TeamPage', params: { shortId: SHORT_ID } } };
    await render(<TeamPage {...(props as unknown as ScreenProps<'TeamPage'>)} />);
    expect(navigation.replace).not.toHaveBeenCalled();
  });
});

describe('en gammel invitasjon på e-post', () => {
  it('«Bli med på laget» kobler deg på, og skjermen spør på nytt', async () => {
    mockLoads = [
      {
        ok: true,
        view: { kind: 'invited_unknown', game: GAME, invitationId: 'i1', captainName: 'Kari Nord', teamName: 'Birdie-jegerne' },
      },
    ];
    mockLoad = { ok: true, view: captainView({ kind: 'member', myRowId: 'r-Ola' }) };
    mockAction = { ok: true, status: 'attached' };
    await renderPage();
    expect(screen.getByTestId('team-page-attach-ask')).toHaveTextContent('Kari vil ha deg med på laget');
    // Knappen står fast bare når det er plass (#3044).
    await expectBarFollowsTheRule({ area: 'team-page-attach', scroll: 'team-page-attach-scroll', bar: 'team-dock' });
    await fireEvent.press(screen.getByTestId('team-page-attach-join'));
    expect(attachToTeam).toHaveBeenCalledWith(SHORT_ID, 'i1');
    expect(fetchTeamPage).toHaveBeenCalledTimes(2);
    expect(screen.getByTestId('team-page-member')).toBeTruthy();
  });
});

describe('en runde på sin egen klokke (#3099)', () => {
  it('lagsiden viser rundens klokke med «lokal tid» for en Dubai-runde', async () => {
    mockLoad = {
      ok: true,
      view: {
        kind: 'invited_unknown',
        game: { ...GAME, teeOffAt: '2026-12-20T06:00:00.000Z', timezone: 'Asia/Dubai' },
        invitationId: 'i1',
        captainName: 'Kari Nord',
        teamName: 'Birdie-jegerne',
      },
    };
    await renderPage();
    expect(screen.getByTestId('team-page-meta')).toHaveTextContent(
      'Onsdagsgolfen · søn 20. des kl. 10:00 lokal tid',
    );
  });
});

describe('uten lag', () => {
  it.each([
    ['no_team', { kind: 'no_team', game: GAME }, 'team-page-no-team'],
    ['solo', { kind: 'solo', game: GAME }, 'team-page-solo'],
    ['team_unknown', { kind: 'team_unknown', game: GAME, noCaptain: false }, 'team-page-team-unknown'],
  ] as const)('%s: et rolig kort og veien til påmeldingen', async (_kind, view, testID) => {
    show(view as AppTeamPageResponse);
    const navigation = await renderPage();
    await fireEvent.press(screen.getByTestId(`${testID}-button`));
    // `toSignup`: påmeldingen skal vise skjemaet, ikke beskjeden om et gammelt svar (#3192).
    expect(navigation.navigate).toHaveBeenCalledWith('RoundInvite', { shortId: SHORT_ID, src: null, toSignup: expect.any(Number) });
  });

  it('en runde som ikke finnes: til Hjem', async () => {
    mockLoad = { ok: false, reason: 'not_found' };
    const navigation = await renderPage();
    await fireEvent.press(screen.getByTestId('team-page-not-found-button'));
    expect(navigation.popToTop).toHaveBeenCalled();
  });
});
