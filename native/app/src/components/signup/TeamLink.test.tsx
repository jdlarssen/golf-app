// #2840 del 3: raden til lagsiden (Type C). Linja og skivene er Type A
// (`teamPageCopy.test.ts`, `teamPageModel.test.ts`). Her låses at raden bare står med et
// lag, og at et trykk åpner lagsiden.
/* eslint-disable @typescript-eslint/no-require-imports -- jest.mock-fabrikkene heises over importene */
import { fireEvent, render, screen } from '@testing-library/react-native';
import { Dimensions, StyleSheet } from 'react-native';
import type { AppTeamPageResponse } from '../../../../../lib/games/appRoundInviteView';
import type { TeamPageLoadResult } from '../../data/teamPage';
import { TeamLink } from './TeamLink';

jest.mock('../../supabase', () => require('../../test/supabaseMock'));
jest.mock('@react-navigation/native', () => ({
  useFocusEffect: (callback: () => void) => {
    require('react').useEffect(callback, [callback]);
  },
}));
jest.mock('../../data/teamPage', () => ({
  fetchTeamPage: jest.fn(async () => mockLoad),
}));

let mockLoad: TeamPageLoadResult;

const GAME = {
  id: 'g1',
  shortId: 'abcd2345',
  name: 'Onsdagsgolfen',
  courseName: null,
  joinEffect: 'instant' as const,
  signupsClosed: false,
  started: false,
  teamSize: 4,
  teeOffAt: null,
};
const TEAM: AppTeamPageResponse = {
  kind: 'captain',
  game: GAME,
  myRowId: 'r-meg',
  myStatus: 'approved',
  teamName: 'Birdie-jegerne',
  captain: { requestId: 'r-meg', userId: 'u-meg', displayName: 'Martin Berg', status: 'approved' },
  members: [
    { requestId: 'r-ola', userId: 'u-ola', displayName: 'Ola Kompis', status: 'approved', isGuest: false },
    { requestId: 'r-kari', userId: 'u-kari', displayName: 'Kari Nord', status: 'pending', isGuest: false },
    { requestId: 'r-per', userId: 'u-per', displayName: 'Per Hansen', status: 'rejected', isGuest: false },
  ],
};

it('med et lag: lagnavnet og linja, og et trykk åpner lagsiden', async () => {
  mockLoad = { ok: true, view: TEAM };
  const onOpen = jest.fn();
  await render(<TeamLink shortId="abcd2345" onOpen={onOpen} />);
  expect(screen.getByTestId('team-link-title')).toHaveTextContent('Birdie-jegerne');
  expect(screen.getByTestId('team-link-line')).toHaveTextContent('Laget ditt · 2 av 3 har svart ja');
  await fireEvent.press(screen.getByTestId('team-link'));
  expect(onOpen).toHaveBeenCalledTimes(1);
  // #2840: raden er en titt. Varslene merkes lest først når lagsiden åpnes.
  expect(require('../../data/teamPage').fetchTeamPage).toHaveBeenCalledWith('abcd2345', { visit: false });
});

// #3044: mellom skivene og pila ble «svart» delt midt i ordet.
it.each([
  ['vanlig', 1, false],
  ['1,2', 1.2, false],
  ['stor', 1.3, true],
  ['største', 3.1, true],
] as const)('med %s skrift får lagnavnet og linja plass til hele ord', async (_name, fontScale, stacked) => {
  const before = Dimensions.get('window');
  try {
    Dimensions.set({ window: { ...before, fontScale } });
    mockLoad = { ok: true, view: TEAM };
    await render(<TeamLink shortId="abcd2345" onOpen={jest.fn()} />);
    const text = StyleSheet.flatten(screen.getByTestId('team-link-title').parent!.props.style);
    expect([text.flex, text.flexBasis]).toEqual([stacked ? undefined : 1, undefined]);
    expect(StyleSheet.flatten(screen.getByTestId('team-link').props.style)).toMatchObject(
      stacked ? { flexDirection: 'column', alignItems: 'stretch' } : { flexDirection: 'row' },
    );
  } finally {
    Dimensions.set({ window: before });
  }
});

it.each([
  ['uten lag', { ok: true, view: { kind: 'no_team', game: GAME } }],
  ['uten nett', { ok: false, reason: 'offline' }],
] as const)('%s står ingen rad', async (_label, load) => {
  mockLoad = load as TeamPageLoadResult;
  await render(<TeamLink shortId="abcd2345" onOpen={jest.fn()} />);
  expect(screen.queryByTestId('team-link')).toBeNull();
});

it.each([
  ['på et annet lag', 'approved', { onOtherTeam: true }],
  ['tatt ut av runden', 'approved', { notInRound: true }],
  ['takket nei', 'rejected', { closedBy: 'self' }],
] as const)('#3192: en medspiller som er %s, har ingen rad om «Laget ditt»', async (_label, myStatus, place) => {
  const me = { requestId: 'r-ola', userId: 'u-ola', displayName: 'Ola Kompis', status: myStatus, isGuest: false, ...place };
  mockLoad = { ok: true, view: { ...TEAM, kind: 'member', myRowId: 'r-ola', myStatus, members: [me] } as AppTeamPageResponse };
  await render(<TeamLink shortId="abcd2345" onOpen={jest.fn()} />);
  expect(screen.queryByTestId('team-link')).toBeNull();
});

it.each(['approved', 'pending'] as const)('en medspiller på laget (%s) har raden', async (myStatus) => {
  const me = { requestId: 'r-ola', userId: 'u-ola', displayName: 'Ola Kompis', status: myStatus, isGuest: false };
  mockLoad = { ok: true, view: { ...TEAM, kind: 'member', myRowId: 'r-ola', myStatus, members: [me] } as AppTeamPageResponse };
  await render(<TeamLink shortId="abcd2345" onOpen={jest.fn()} />);
  expect(screen.getByTestId('team-link')).toBeTruthy();
});
