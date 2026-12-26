// #3174: venterommet leser bundelen, så en match som venter på runden sin, teller
// aldri ned (Type C). Setningene er låst i `lib/waitingRoom.test.ts`, og reglene
// for når en match venter i `OrganiserSection.test.tsx`.
import { render, screen } from '@testing-library/react-native';
import type { GameBundle } from '../../data/gameBundle';
import { homeBundle, homePlayer } from '../../test/homeFixtures';
import { WaitingRoom } from './WaitingRoom';

jest.mock('../../supabase', () => ({ supabase: {} }));
jest.mock('../../data/realtime', () => ({ subscribeGameStatus: jest.fn(() => () => {}) }));
jest.mock('../../data/startBlock', () => ({ fetchStartBlock: jest.fn(async () => null) }));

const teeOffAt = new Date(Date.now() + 12 * 60_000).toISOString();
const ROUND = { status: 'scheduled', gameMode: 'best_ball', modeConfig: null, isRoundCard: false, scheduledTeeOffAt: teeOffAt, roster: [] };
const match = (over: Partial<GameBundle>, cupStatus = 'active'): GameBundle => ({
  ...homeBundle({
    game: { status: 'scheduled', scheduledTeeOffAt: teeOffAt, tournamentId: 'cup-1', cupStatus, sourceGameId: 'round-1' },
    players: [homePlayer({ userId: 'kari' })],
  }),
  ...over,
});

it.each<[string, GameBundle, string, boolean]>([
  ['runden er planlagt', match({ sourceRound: ROUND }), 'Matchen starter sammen med runden sin.', false],
  ['cupen er avsluttet', match({ sourceRound: ROUND }, 'finished'), 'Cupen er avsluttet.', false],
  ['runden er ukjent, som i en eldre bundel', match({}), 'Scorekortet åpner ved tee-off.', true],
])('en match der %s', async (_what, bundle, sentence, countsDown) => {
  await render(<WaitingRoom gameId="g-live" teeOffAt={teeOffAt} bundle={bundle} onChanged={jest.fn()} />);
  expect(screen.getByTestId('waiting-room')).toHaveTextContent(sentence, { exact: false });
  expect(screen.queryByTestId('waiting-room-countdown') !== null).toBe(countsDown);
});
