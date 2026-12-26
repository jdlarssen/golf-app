import { render, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { mixedRoundResult } from '@/lib/games/__fixtures__/mixedRound';
import { MixedRoundLiveView, MixedRoundResultView } from './MixedRoundView';

// Type B (#3209): the places, the parts and the headline in the page. The
// sentences have their own suite (`mixedRoundText.test.ts`).
vi.mock('./LeaderboardRealtime', () => ({ LeaderboardRealtime: () => null }));
vi.mock('./ShareResultButton', () => ({
  ShareResultButton: ({ onStrong }: { onStrong?: boolean }) => (
    <button data-testid={onStrong ? 'share-in-band' : 'share-at-foot'} />
  ),
}));

const NAMES: Record<string, string> = { a: 'Selma', b: 'Aksel', c: 'Tuva', d: 'Even' };
const shared = {
  gameName: 'Lørdagsrunden',
  courseName: 'Bjørkli',
  backHref: '/games/g1',
  nameOf: (id: string) => NAMES[id],
  viewerUserId: 'a',
};
const places = () => screen.queryAllByTestId(/^mixed-round-place-/).map((row) => row.textContent);
const showResult = (opts: Parameters<typeof mixedRoundResult>[0], anyStrokes = true) =>
  render(<MixedRoundResultView {...shared} result={mixedRoundResult(opts)} holeCount={18} anyStrokes={anyStrokes} />);

describe('MixedRoundLiveView', () => {
  it('has the places, the points and the parts so far', () => {
    render(<MixedRoundLiveView {...shared} result={mixedRoundResult({ through: 9 })} anyStrokes />);
    expect(screen.getByRole('heading', { level: 1, name: 'Byttelag' })).toBeInTheDocument();
    expect(screen.getByTestId('mixed-round-after')).toHaveTextContent('Etter 9 hull · Bjørkli');
    const own = screen.getByTestId('mixed-round-place-a');
    expect(within(own).getByText('Du')).toBeInTheDocument();
    expect(own).toHaveTextContent('7,5');
    const table = within(screen.getByTestId('mixed-round-parts')).getByRole('table');
    expect(within(table).getAllByRole('columnheader').map((h) => h.textContent)).toEqual([
      'Hull', 'Spill', 'Selma', 'Aksel', 'Tuva', 'Even',
    ]);
    expect(within(table).getByRole('rowheader', { name: '1–8' })).toBeInTheDocument();
  });

  it('has nobody on a place before the first point', () => {
    render(<MixedRoundLiveView {...shared} viewerUserId="" result={mixedRoundResult({ through: 0 })} anyStrokes={false} />);
    expect(screen.getByTestId('mixed-round-after')).toHaveTextContent('Ingen hull er spilt ennå');
    expect(places().every((text) => text?.includes('–'))).toBe(true);
    expect(screen.queryByText('Du')).toBeNull();
  });
});

describe('when all four have withdrawn', () => {
  const result = mixedRoundResult({ withdrawn: ['a', 'b', 'c', 'd'], through: 9 });

  it.each([
    ['live', <MixedRoundLiveView key="live" {...shared} result={result} anyStrokes />],
    ['finished', <MixedRoundResultView key="finished" {...shared} result={result} holeCount={18} anyStrokes />],
  ])('%s: only the list of the withdrawn, and no empty board', (_state, view) => {
    render(view);
    expect(places()).toEqual([]);
    expect(screen.queryByTestId('mixed-round-places')).toBeNull();
    expect(screen.getAllByText('Trukket')).toHaveLength(4);
  });
});

describe('MixedRoundResultView', () => {
  it('says who won with how many points, and only the winner is gold', () => {
    showResult({});
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('Selma vant med 7,5 poeng');
    expect(screen.getByTestId('mixed-round-hero')).toHaveTextContent('Sluttresultat · 18 hull');
    expect(screen.getByTestId('mixed-round-hero')).toHaveTextContent('Byttelag · 4 spillere');
    expect(places()).toEqual(['1SelmaDu7,5', '2Tuva5', '2Even5', '4Aksel2,5']);
    expect(screen.getAllByTestId(/^mixed-round-place-/).map((row) => row.dataset.winner)).toEqual([
      'true', 'false', 'false', 'false',
    ]);
    expect(screen.getByTestId('share-in-band')).toBeInTheDocument();
    expect(screen.queryByTestId('share-at-foot')).toBeNull();
  });

  it('names nobody when no hole gave a point', () => {
    showResult({ through: 0 }, false);
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Ingen vinner');
    expect(screen.getAllByTestId(/^mixed-round-place-/).every((row) => row.dataset.winner === 'false')).toBe(true);
  });

  it('lists a withdrawn player below, with the points they won', () => {
    showResult({ withdrawn: ['b'] });
    expect(screen.queryByTestId('mixed-round-place-b')).toBeNull();
    expect(places()).toHaveLength(3);
    expect(screen.getByTestId('mixed-round-hero')).toHaveTextContent('Byttelag · 3 spillere');
    expect(screen.getByText('Trukket').closest('li')).toHaveTextContent(/^AkselTrukket\d/);
  });
});
