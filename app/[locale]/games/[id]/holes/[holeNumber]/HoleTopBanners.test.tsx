import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { GameForHole, PlayerForHole } from '@/lib/games/getGameWithPlayers';
import { setFoursomesTeeStarter } from '../../foursomesActions';
import { HoleTopBanners } from './HoleTopBanners';

vi.mock('../../foursomesActions', () => ({ setFoursomesTeeStarter: vi.fn(async () => ({ ok: true })) }));
vi.mock('../../patsomeActions', () => ({ setPatsomeTeeStarter: vi.fn() }));

const player = (userId: string, name: string) =>
  ({ user_id: userId, team_number: 1, users: { name, nickname: null } }) as PlayerForHole;
const ANNA = player('anna', 'Anna Berg');
const BO = player('bo', 'Bo Dahl');

/** #3198: a foursomes match over the back nine. */
function renderHole(holeNumber: number, starter: string | null) {
  const game = {
    game_mode: 'foursomes_matchplay',
    hole_from: 10,
    hole_to: 18,
    foursomes_side1_tee_starter_user_id: starter,
    foursomes_side2_tee_starter_user_id: null,
  } as GameForHole;
  return render(
    <HoleTopBanners
      game={game}
      me={ANNA}
      flight={[ANNA, BO]}
      gameId="g1"
      holeNumber={holeNumber}
      patsomeTeeStarterUserId={null}
      playerFallback="Spiller"
    />,
  );
}

describe('HoleTopBanners, foursomes over the back nine', () => {
  it('asks on hole 10, by that number, and not on hole 11', () => {
    const { unmount } = renderHole(10, null);
    expect(screen.getByTestId('foursomes-tee-starter-banner')).toHaveTextContent('hull 10');
    unmount();
    renderHole(11, null);
    expect(screen.queryByTestId('foursomes-tee-starter-banner')).toBeNull();
  });

  // The stored player has the odd holes, so an answer for hole 10 stores the partner.
  it('stores the partner when Anna is chosen for hole 10', async () => {
    renderHole(10, null);
    fireEvent.click(screen.getByRole('button', { name: 'Anna' }));
    await waitFor(() => expect(setFoursomesTeeStarter).toHaveBeenCalledWith('g1', 1, 'bo'));
  });

  it.each([
    [10, 'Anna'],
    [11, 'Bo'],
    [18, 'Anna'],
  ])('hole %i: %s tees off when Bo is stored for the odd holes', (holeNumber, name) => {
    renderHole(holeNumber, 'bo');
    expect(screen.getByTestId('foursomes-tee-hint')).toHaveTextContent(name);
  });
});

// #3174: the question about who tees off is about my team's own ball.
it.each([
  ['a teammate has delivered', '2026-08-30T12:00:00Z', false],
  ['nobody has delivered', null, true],
])('patsome, hole 13, %s', (_name, submittedAt, asked) => {
  render(
    <HoleTopBanners
      game={{ game_mode: 'patsome', hole_from: 1, hole_to: 18 } as GameForHole}
      me={ANNA}
      flight={[ANNA, { ...BO, submitted_at: submittedAt }]}
      gameId="g1"
      holeNumber={13}
      patsomeTeeStarterUserId={null}
      playerFallback="Spiller"
    />,
  );
  expect(screen.queryByRole('button', { name: 'Anna' }) !== null).toBe(asked);
});
