import { expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen } from '@testing-library/react';

const setLiveFollow = vi.hoisted(() => vi.fn());
vi.mock('@/lib/games/spectate', () => ({ setLiveFollow }));

import { LiveFollowControl } from './LiveFollowControl';

const view = (spectateToken: string | null) => (
  <LiveFollowControl
    gameId="game-1"
    spectateToken={spectateToken}
    locale="no"
    gameName="Lørdagsrunden"
    embed={{ compact: false, height: 700 }}
  />
);
const seen = () => ({
  on: screen.getByRole('switch').getAttribute('aria-checked'),
  link: screen.queryByTestId('live-follow-tv')?.getAttribute('href') ?? null,
});

it('follows a change made elsewhere, and its own switch answers at once', async () => {
  const { rerender } = render(view('abc'));
  expect(seen()).toEqual({ on: 'true', link: '/spectate/abc/tv' });
  rerender(view(null));
  expect(seen()).toEqual({ on: 'false', link: null });

  setLiveFollow.mockResolvedValue('def');
  await act(async () => fireEvent.click(screen.getByRole('switch')));
  expect(seen()).toEqual({ on: 'true', link: '/spectate/def/tv' });
});
