import { act } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import type { PlayerOption } from '@/app/[locale]/admin/games/new/GameForm';

// Type C: what stays ticked after the server has answered. The page stays alive
// while Kari removes a player on another page, so the component is only given
// new props here, never mounted again.
const addLeaguePlayers = vi.hoisted(() => vi.fn<(fd: FormData) => Promise<{ error: string }>>());
vi.mock('@/lib/league/actions', () => ({ addLeaguePlayers }));

import { LigaAddPlayers } from './LigaAddPlayers';

const player = (id: string, name: string): PlayerOption => ({
  id,
  name,
  nickname: null,
  hcp_index: 12,
  pending: false,
  gender: null,
  level: 'normal',
});
const PLAYERS = [player('ola', 'Ola'), player('nina', 'Nina')];
const view = (...participants: string[]) => (
  <LigaAddPlayers leagueId="l1" players={PLAYERS} participantIds={new Set(participants)} />
);
const box = (name: RegExp) => screen.getByRole<HTMLInputElement>('checkbox', { name });
const submit = () => screen.getByRole<HTMLButtonElement>('button');

async function addOla() {
  const { rerender } = render(view());
  fireEvent.click(box(/Ola/));
  await act(async () => fireEvent.click(submit()));
  expect(addLeaguePlayers).toHaveBeenCalledTimes(1);
  return rerender;
}

beforeEach(() => addLeaguePlayers.mockReset());

describe('LigaAddPlayers', () => {
  it('a player who was added and removed again is not ticked', async () => {
    addLeaguePlayers.mockResolvedValue({ error: '' });
    const rerender = await addOla();
    rerender(view('ola'));
    expect(submit().disabled).toBe(true);
    rerender(view());
    expect(box(/Ola/).checked).toBe(false);
    expect(submit().disabled).toBe(true);
  });

  it('a player ticked while the others are sent stays ticked', async () => {
    let answer = (_: { error: string }) => {};
    addLeaguePlayers.mockReturnValue(new Promise((resolve) => (answer = resolve)));
    await addOla();
    fireEvent.click(box(/Nina/));
    await act(async () => answer({ error: '' }));
    expect([box(/Ola/).checked, box(/Nina/).checked]).toEqual([false, true]);
  });

  it('the choice stands when the server refuses', async () => {
    addLeaguePlayers.mockResolvedValue({ error: 'players_failed' });
    await addOla();
    expect(box(/Ola/).checked).toBe(true);
    expect(submit().disabled).toBe(false);
  });

  it('a player someone else added in the meantime is neither counted nor sent', async () => {
    addLeaguePlayers.mockResolvedValue({ error: '' });
    const { rerender } = render(view());
    fireEvent.click(box(/Ola/));
    rerender(view('ola'));
    expect(submit().disabled).toBe(true);
    fireEvent.click(box(/Nina/));
    await act(async () => fireEvent.click(submit()));
    expect(addLeaguePlayers.mock.calls[0][0].get('player_ids')).toBe('["nina"]');
  });
});
