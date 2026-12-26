import { render, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { miniCupRound } from '@/lib/games/__fixtures__/miniCupRound';
import type { MiniCupResult } from '@/lib/scoring/modes/miniCup';
import { MiniCupLiveView, MiniCupResultView } from './MiniCupView';

// Type B (#3199): the matches and the places in the page. The sentences have
// their own suite (`miniCupText.test.ts`).
vi.mock('./LeaderboardRealtime', () => ({ LeaderboardRealtime: () => null }));
vi.mock('./ShareResultButton', () => ({
  ShareResultButton: ({ onStrong }: { onStrong?: boolean }) => (
    <button data-testid={onStrong ? 'share-in-band' : 'share-at-foot'} />
  ),
}));

const NAMES: Record<string, string> = { a: 'Selma', b: 'Aksel', c: 'Tuva', d: 'Even' };
const shared = {
  gameName: 'Lørdagsrunden',
  backHref: '/games/g1',
  nameOf: (id: string) => NAMES[id],
};
const showResult = (result: MiniCupResult) =>
  render(
    <MiniCupResultView {...shared} result={result} courseName="Bjørkli" holeCount={18} viewerUserId="a" />,
  );
const sections = () =>
  screen.getAllByTestId(/^mini-cup-section-/).map((el) => el.dataset.testid?.replace('mini-cup-section-', ''));

describe('MiniCupLiveView', () => {
  it('has the finals on top once they have started', () => {
    render(<MiniCupLiveView {...shared} result={miniCupRound({ through: 13 })} anyStrokes />);
    expect(screen.getByRole('heading', { level: 1, name: 'Stillingen' })).toBeInTheDocument();
    expect(screen.getByTestId('mini-cup-after')).toHaveTextContent('Etter hull 13');
    expect(sections()).toEqual(['final', 'bronze', 'semifinals']);
    expect(screen.getByTestId('mini-cup-match-final')).toHaveTextContent('Selma mot Tuva');
  });

  it('has the semifinals and a note before the finals are set up', () => {
    render(<MiniCupLiveView {...shared} result={miniCupRound({ through: 0 })} anyStrokes={false} />);
    expect(sections()).toEqual(['semifinals', 'finals']);
    expect(screen.getByTestId('mini-cup-after')).toHaveTextContent('Ingen hull er spilt ennå');
    expect(screen.getByTestId('mini-cup-section-finals')).toHaveTextContent('Finalene settes opp når');
  });

  it('does not say that no hole is played when there are strokes', () => {
    render(<MiniCupLiveView {...shared} result={miniCupRound({ through: 0 })} anyStrokes />);
    expect(screen.queryByTestId('mini-cup-after')).toBeNull();
  });
});

describe('MiniCupResultView', () => {
  it('says who won, places all four and lists the matches', () => {
    showResult(miniCupRound({ finalHole10: 5 }));
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent(/Selma vant\s*sluttspillet/);
    expect(screen.getByTestId('mini-cup-final-line')).toHaveTextContent('Finalen: 1 opp mot Tuva');
    expect(screen.getByTestId('mini-cup-hero')).toHaveTextContent('Sluttresultat · 18 hull');
    expect(screen.getByTestId('mini-cup-hero')).toHaveTextContent('Lørdagsrunden · Bjørkli');
    const rows = screen.getAllByTestId(/^mini-cup-place-/);
    expect(rows.map((row) => row.textContent)).toEqual(['1SelmaDu', '2Tuva', '3Even', '4Aksel']);
    expect(rows.map((row) => row.dataset.winner)).toEqual(['true', 'false', 'false', 'false']);
    expect(sections()).toEqual(['finals', 'semifinals']);
    // One share button, in the green top.
    expect(screen.getByTestId('share-in-band')).toBeInTheDocument();
    expect(screen.queryByTestId('share-at-foot')).toBeNull();
  });

  it('names no winner while the final is open', () => {
    showResult(miniCupRound({ through: 12 }));
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Spillet er ferdig');
    expect(screen.queryByTestId('mini-cup-final-line')).toBeNull();
    expect(within(screen.getByTestId('mini-cup-place-a')).getByText('Ikke avgjort')).toBeInTheDocument();
  });

  it('says who led when the final was never finished', () => {
    showResult(miniCupRound({ through: 12, finalHole10: 5 }));
    expect(screen.getByTestId('mini-cup-match-final')).toHaveTextContent('Finale. Selma 1 opp · Ikke avgjort');
  });
});
