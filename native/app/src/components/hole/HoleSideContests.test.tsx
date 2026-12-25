// GIR på et rundekort (#3174): der laget deler ball, har laget én bryter.
// Selve arket er prøvd i `GirContestCard.test.tsx`; dette er koblingen fra
// kortets lagball-hull til linjene.
/* eslint-disable @typescript-eslint/no-require-imports -- jest.mock-factories heises over importene og må bruke require */
import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import type { GameBundle } from '../../data/gameBundle';
import type { RosterEntry } from '../../lib/roster';
import { resetServer } from '../../test/sideClaimsServer';
import { HoleSideContests } from './HoleSideContests';

jest.mock('../../supabase', () => require('../../test/supabaseMock'));
jest.mock('react-native-safe-area-context', () => require('../../test/safeAreaMock').safeAreaMock());
jest.mock('../../data/sideClaims', () => require('../../test/sideClaimsServer').sideClaimsModule);
jest.mock('@react-navigation/native', () => ({
  useFocusEffect: (callback: () => void) => {
    const { useEffect: effect } = require('react') as typeof import('react');
    effect(callback, [callback]);
  },
}));

const seat = (userId: string, name: string, teamNumber: number) => ({ userId, name, nickname: null, teamNumber });
const PLAYERS = [seat('me', 'Jonas Berg', 1), seat('marte', 'Marte Lie', 1), seat('tore', 'Tore Lunde', 2), seat('kari', 'Kari Nilsen', 2)];
const ROSTER = PLAYERS.map((player) => ({
  user_id: player.userId,
  flight_number: 1,
  withdrawn_at: null,
  submitted_at: null,
  submitted_by_user_id: null,
  approved_at: null,
  player,
})) as RosterEntry[];
const BUNDLE = {
  game: {
    status: 'active',
    gameMode: 'solo_strokeplay',
    modeConfig: { kind: 'solo_strokeplay', team_ball: [{ from: 1, to: 6, format: 'greensome_matchplay' }] },
    sourceGameId: null,
  },
  players: PLAYERS,
  cupSideAwards: [5, 7].map((holeNumber) => ({ kind: 'gir', holeNumber, points: 1.5, girMaxPerTeam: 2 })),
} as GameBundle;

async function openGir(holeNumber: number) {
  await render(
    <HoleSideContests gameId="game-1" holeNumber={holeNumber} userId="me" bundle={BUNDLE} roster={ROSTER} flight={ROSTER} par={4} online />,
  );
  await waitFor(() => expect(screen.getByTestId('side-contest-gir')).toBeTruthy());
  await fireEvent.press(screen.getByTestId('side-contest-gir'));
}
const lines = () => screen.getAllByTestId(/^side-contest-gir-line-(?!none)/).map((line) => line.props.testID);

beforeEach(() => resetServer());

it('ett valg per lag på et lagball-hull', async () => {
  await openGir(5);
  expect(lines()).toEqual(['side-contest-gir-line-side-1', 'side-contest-gir-line-side-2']);
  expect(screen.getByText(/Laget spiller én ball/)).toBeTruthy();
});

it('ett valg per spiller på et hull med egen ball', async () => {
  await openGir(7);
  expect(lines()).toHaveLength(4);
  expect(screen.queryByText(/Laget spiller én ball/)).toBeNull();
});
