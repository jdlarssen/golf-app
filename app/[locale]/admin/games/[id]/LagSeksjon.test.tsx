import { describe, it, expect, vi } from 'vitest';
import { fireEvent, render, screen, within } from '@testing-library/react';

vi.mock('./flightActions', () => ({
  suggestTeamAssignment: vi.fn(),
  setPlayerTeam: vi.fn(),
}));

/**
 * #2569 (Type C): each team card says where it stands against the team-size
 * rule. Which status a size gets is `teamSizeStatus`'s (Type A, teamScope);
 * here only that the card shows a line for a short team and a warning line
 * for one outside the rule, and none for a full team.
 */
describe('LagSeksjon — lag mot lagstørrelsen (#2569)', () => {
  it('Texas à 4 med 4/3/2: før start fullt lag uten linje, kort lag med linje, for få med advarsel; i gang ingen linjer', async () => {
    const { LagSeksjon } = await import('./LagSeksjon');
    const players = [4, 3, 2].flatMap((count, t) =>
      Array.from({ length: count }, (_, m) => ({
        user_id: `t${t + 1}-${m}`,
        team_number: t + 1,
        withdrawn_at: null,
        displayName: `Spiller ${t + 1}.${m}`,
      })),
    );
    const { rerender } = render(
      <LagSeksjon gameId="g1" teamSize={4} gameMode="texas_scramble" players={players} beforeStart />,
    );

    expect(screen.getByTestId('team-card-1').dataset.sizeStatus).toBe('full');
    expect(screen.queryByTestId('team-card-1-size-line')).toBeNull();
    expect(screen.getByTestId('team-card-2').dataset.sizeStatus).toBe('short');
    expect(screen.getByTestId('team-card-2-size-line')).toBeInTheDocument();
    expect(screen.getByTestId('team-card-3').dataset.sizeStatus).toBe('outside');
    expect(screen.getByTestId('team-card-3-size-line')).toBeInTheDocument();

    // A round in progress: no start to wait for, so no size lines at all.
    rerender(
      <LagSeksjon gameId="g1" teamSize={4} gameMode="texas_scramble" players={players} beforeStart={false} />,
    );
    expect(screen.queryByTestId('team-card-2-size-line')).toBeNull();
    expect(screen.queryByTestId('team-card-3-size-line')).toBeNull();
  });
});

describe('LagSeksjon: a team changed elsewhere', () => {
  const two = (nina: number) =>
    [
      ['ola', 1],
      ['nina', nina],
    ].map(([id, team]) => ({
      user_id: String(id),
      team_number: Number(team),
      withdrawn_at: null,
      displayName: String(id),
    }));
  const picker = (id: string) => within(screen.getByTestId(`team-move-${id}`)).getByRole<HTMLSelectElement>('combobox');

  it('the picker shows the new team, and a choice for another player stands', async () => {
    const { LagSeksjon } = await import('./LagSeksjon');
    const section = (nina: number) => (
      <LagSeksjon gameId="g1" teamSize={2} gameMode="texas_scramble" players={two(nina)} beforeStart />
    );
    const { rerender } = render(section(1));
    fireEvent.change(picker('ola'), { target: { value: '2' } });
    rerender(section(2));
    expect(picker('nina').value).toBe('2');
    expect(picker('ola').value).toBe('2');
  });
});
