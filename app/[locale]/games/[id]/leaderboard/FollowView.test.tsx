import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, it, expect } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import { FollowView } from './FollowView';
import type { FollowViewData } from '@/lib/leaderboard/followPlayer';
import type { LiveBoard, LiveBoardRow } from '@/lib/leaderboard/liveBoard';

// Type C (#2286): the follow page's structure — the links, the selected flight
// button, the followed row and «Se hele tavla». The numbers come ready from
// lib/leaderboard/followPlayer.ts, which owns how they are computed.

function row(userId: string, rank: number, name: string): LiveBoardRow {
  return {
    userId,
    name,
    nickname: null,
    rank,
    tied: false,
    total: 27 - rank,
    holesPlayed: 11,
    movement: null,
    recent: ['par', 'under', 'over1', 'par', 'under'],
    recentHoles: [7, 8, 9, 10, 11].map((holeNumber, i) => ({
      holeNumber,
      gross: [4, 3, 5, 4, 3][i],
      par: 4,
      points: [2, 3, 1, 2, 3][i],
      net: null,
    })),
  };
}

const rows = [row('marte', 1, 'Marte Lie'), row('jonas', 2, 'Jonas Berg'), row('anders', 3, 'Anders Moe')];
const board: LiveBoard = { unit: 'points', holesPlayed: 11, rows };

const view: FollowViewData = {
  row: rows[1],
  standing: { rank: 2, tied: false, fieldSize: 3, total: 25, holesPlayed: 11, leaderUserIds: ['marte'], gap: 1 },
  lead: null,
  next: { kind: 'hole', holeNumber: 12, par: 4 },
  moment: 'birdie',
  others: [
    { row: rows[1], fullName: false },
    { row: rows[0], fullName: false },
  ],
};

describe('FollowView', () => {
  it('points below zero have the minus sign the boards have, on the holes too (#3209)', () => {
    const low: LiveBoardRow = { ...rows[1], total: -2, recentHoles: rows[1].recentHoles.map((h) => ({ ...h, points: -1 })) };
    render(<FollowView token="tok" board={{ ...board, rows: [rows[0], low, rows[2]] }} view={{ ...view, row: low }} subtitle="x" cta={null} />);
    const first = screen.getAllByTestId('follow-hole')[0];
    expect(first).toHaveTextContent('−1 p');
    expect(first).toHaveTextContent('−1 poeng');
    expect(document.body.textContent).toContain('−2 p');
    expect(document.body.textContent).not.toMatch(/-\d/);
  });

  it('lays out the head, the last holes, the flight, «Se hele tavla» and the board as links to ?folg=', () => {
    render(
      <FollowView
        token="tok"
        board={board}
        view={view}
        subtitle="Lørdagsrunden · Byneset North"
        cta={<span data-testid="cta-slot" />}
      />,
    );

    // One heading, naming the followed player.
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent(/Jonas Berg/);

    // Five holes, the moment only on the newest.
    const holes = screen.getAllByTestId('follow-hole');
    expect(holes.map((h) => h.dataset.hole)).toEqual(['7', '8', '9', '10', '11']);
    expect(screen.getAllByTestId('follow-moment')).toHaveLength(1);
    expect(within(holes[4]).getByTestId('follow-moment')).toBeInTheDocument();
    expect(screen.getByTestId('follow-next')).toHaveAttribute('data-kind', 'hole');

    // The flight: the followed player first and selected.
    const others = screen.getAllByTestId('follow-other');
    expect(others.map((a) => a.getAttribute('href'))).toEqual([
      '/spectate/tok?folg=jonas',
      '/spectate/tok?folg=marte',
    ]);
    expect(others[0]).toHaveAttribute('aria-current', 'true');
    expect(others[1]).not.toHaveAttribute('aria-current');
    expect(within(screen.getByRole('navigation')).getAllByRole('link')).toHaveLength(2);

    // «Se hele tavla» goes back to the plain board, without ?folg.
    expect(screen.getByTestId('follow-see-board')).toHaveAttribute('href', '/spectate/tok');

    // The board: the followed row is marked and not a link; the others link on.
    const boardRows = screen.getAllByTestId('follow-board-row');
    expect(boardRows.map((r) => r.dataset.userId)).toEqual(['marte', 'jonas', 'anders']);
    expect(boardRows[1]).toHaveAttribute('data-followed', 'true');
    expect(within(boardRows[1]).queryByRole('link')).not.toBeInTheDocument();
    expect(within(boardRows[0]).getByRole('link')).toHaveAttribute('href', '/spectate/tok?folg=marte');
    expect(within(boardRows[2]).getByRole('link')).toHaveAttribute('href', '/spectate/tok?folg=anders');

    expect(screen.getByTestId('cta-slot')).toBeInTheDocument();
    expect(document.querySelector('[data-follow-view]')).not.toBeNull();
  });
});

// #2930 (Type B): the flight row scrolls sideways when there are many players, so
// its right edge fades out instead of cutting a chip with no hint.
describe('FollowView — the flight row fades at the edge (#2930)', () => {
  it('puts .edge-fade-x on the flight nav, and the class masks the right 24px', () => {
    render(<FollowView token="tok" board={board} view={view} subtitle="x" cta={null} />);
    const nav = screen.getByRole('navigation');
    expect(nav).toHaveClass('edge-fade-x', 'overflow-x-auto', 'pr-6');
    expect(nav).not.toHaveClass('px-4');

    const css = readFileSync(join(process.cwd(), 'app/globals.css'), 'utf8');
    const rule = css.match(/\.edge-fade-x\s*{([^}]*)}/)?.[1] ?? '';
    const mask = 'linear-gradient(to right, #000 calc(100% - 24px), transparent)';
    expect(rule).toContain(`mask-image: ${mask}`);
    expect(rule).toContain(`-webkit-mask-image: ${mask}`);
  });
});

// #2712, #2850 (Type B, owner 12.11): a league flight has no place on the
// follow page either. The view reads the board's flag only, so a flight of
// several behaves as one alone; a game outside a league keeps its place.
describe('FollowView — a league flight (#2712, #2850)', () => {
  const only = row('marte', 1, 'Marte Lie');
  const aloneView: FollowViewData = {
    ...view,
    row: only,
    standing: { rank: 1, tied: false, fieldSize: 1, total: 26, holesPlayed: 11, leaderUserIds: ['marte'], gap: null },
    others: [{ row: only, fullName: false }],
  };
  const renderAlone = (leagueFlight: boolean) =>
    render(
      <FollowView
        token="tok"
        board={{ unit: 'points', holesPlayed: 11, rows: [only], leagueFlight }}
        view={aloneView}
        subtitle="Vinterligaen · runde 1"
        cta={null}
      />,
    );

  it('no place and no leader gold', () => {
    renderAlone(true);
    const place = screen.getByTestId('follow-place');
    expect(place).not.toHaveAttribute('data-leader');
    expect(place.textContent).not.toContain('1');
  });

  it('a field of one outside a league keeps its place', () => {
    renderAlone(false);
    expect(screen.getByTestId('follow-place')).toHaveAttribute('data-leader', 'true');
  });
});
