// native/app/src/components/hole/MatchStandings.test.tsx
import { fireEvent, render, screen } from '@testing-library/react-native';
import type { HoleMatches } from '../../lib/roundMatches';
import { MatchStandings } from './MatchStandings';

jest.mock('./MatchSheet', () => ({ MatchSheet: () => null }));

const matches = (count: number) =>
  ({
    rows: Array.from({ length: count }, (_, i) => ({
      match: { id: `m${i}` }, label: `Match ${i + 1}`, side: 1, standing: { leader: null, up: 0, through: 0 },
    })),
    compact: count > 2,
    through: null,
  }) as unknown as HoleMatches;

// Hullsiden går ikke videre av seg selv mens arket er åpent. En trukket match kan ta
// arket bort, og da må siden få vite det.
it('forsvinner arket fordi matchene blir to, meldes det som lukket', async () => {
  const onSheet = jest.fn();
  await render(<MatchStandings holeNumber={3} matches={matches(3)} onSheet={onSheet} />);
  await fireEvent.press(screen.getByTestId('hole-matches-line'));
  expect(onSheet).toHaveBeenLastCalledWith(true);

  await screen.rerender(<MatchStandings holeNumber={3} matches={matches(2)} onSheet={onSheet} />);
  expect(onSheet).toHaveBeenLastCalledWith(false);
});
