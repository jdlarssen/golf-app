// #2265: statistikken bak Rundedagboka. Type C — seksjonene i webbens
// rekkefølge, årsvalget i «Sesongen din», og at putte-seksjonen ikke står,
// heller ikke for den som har ført putter (#3042 funn 1). Tallene er Type A
// (`lib/roundHistory.test.ts` og `lib/stats/*`).
/* eslint-disable @typescript-eslint/no-require-imports -- jest.mock-fabrikkene heises over importene og må bruke require */
import { fireEvent, render, screen, within } from '@testing-library/react-native';
import { fetchRoundHistory } from '../data/roundHistory';
import { HISTORY_TEXT } from '../lib/historyCopy';
import type { ScreenProps } from '../navigation';
import { historyRound, localIso } from '../test/historyFixtures';
import { RoundStats } from './RoundStats';
import { setBottomInset, bottomPadding } from '../test/safeAreaMock';

jest.mock('../supabase', () => require('../test/supabaseMock'));
jest.mock('react-native-safe-area-context', () => require('../test/safeAreaMock').safeAreaMock());
// #2201: merk-lest har sin egen test; manuell mock i lib/__mocks__/.
jest.mock('../lib/useMarkVisitRead');
jest.mock('../session', () => ({ useSession: () => ({ userId: 'me' }) }));
jest.mock('../data/roundHistory', () => ({ fetchRoundHistory: jest.fn() }));

const fetchRoundHistoryMock = fetchRoundHistory as jest.Mock;

async function renderScreen() {
  await render(
    <RoundStats {...({ navigation: {}, route: {} } as unknown as ScreenProps<'RoundStats'>)} />,
  );
}

beforeEach(() => {
  jest.clearAllMocks();
});

describe('RoundStats', () => {
  // #1954 D3: med tre knapper på Android ligger navigasjonslinja over bunnen av
  // skjermen. Innholdet skal ende over den, med samme luft som før.
  it('legger systemlinja til bunnluften', async () => {
    setBottomInset(48);
    try {
      fetchRoundHistoryMock.mockResolvedValue([historyRound({ gameId: 'a', date: localIso(8, 19) })]);
      await renderScreen();
      await screen.findByTestId('stats-my');
      expect(bottomPadding('round-stats-screen')).toBe(32 + 48);
    } finally {
      setBottomInset(0);
    }
  });

  it('shows the sections in the web’s order, and switches the season year', async () => {
    fetchRoundHistoryMock.mockResolvedValue([
      historyRound({ gameId: 'a', date: localIso(8, 19), differential: 12.1, putts: Array(18).fill(2) }),
      historyRound({ gameId: 'b', date: localIso(8, 12), differential: 13.4, completeBrutto: 90, brutto: 90 }),
      historyRound({ gameId: 'c', date: localIso(5, 1, 12, 0, 2025), completeBrutto: 95, brutto: 95 }),
    ]);
    await renderScreen();

    expect(await screen.findByTestId('stats-my')).toBeTruthy();
    const order = [
      'stats-my',
      'stats-handicap-form',
      'stats-season',
      'stats-streak',
      'stats-achievements',
      'stats-courses',
    ];
    // Rekkefølgen i treet er rekkefølgen på skjermen.
    const tree = JSON.stringify(screen.toJSON());
    const positions = order.map((id) => tree.indexOf(`"testID":"${id}"`));
    expect(positions.every((p) => p >= 0)).toBe(true);
    expect(positions).toEqual([...positions].sort((a, b) => a - b));
    // #3042 funn 1: putter er skjult. Runde a har 18 førte putter, og
    // «Puttsnitt» står likevel ikke.
    expect(screen.queryByTestId('stats-putts')).toBeNull();

    const numbers = screen.getByTestId('stats-season-numbers');
    expect(within(numbers).getByLabelText(`${HISTORY_TEXT.seasonColRounds}: 2, +1`)).toBeTruthy();
    const lastYear = screen.getByTestId('stats-season-year-2025');
    expect(lastYear.props.accessibilityRole).toBe('tab');
    await fireEvent.press(lastYear);
    expect(
      within(screen.getByTestId('stats-season-numbers')).getByLabelText(
        `${HISTORY_TEXT.seasonColRounds}: 1`,
      ),
    ).toBeTruthy();
  });

  it('leaves out the handicap form under two rounds', async () => {
    fetchRoundHistoryMock.mockResolvedValue([historyRound({ gameId: 'a', differential: 12.1 })]);
    await renderScreen();

    expect(await screen.findByTestId('stats-my')).toBeTruthy();
    expect(screen.queryByTestId('stats-handicap-form')).toBeNull();
  });
});
