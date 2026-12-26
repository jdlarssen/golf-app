import { render } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';

const getGameWithPlayers = vi.hoisted(() => vi.fn());
const syncBanner = vi.hoisted(() => vi.fn((_props: { gameId: string; people: { userId: string }[] }) => null));
vi.mock('@/lib/games/getGameWithPlayers', () => ({ getGameWithPlayers }));
vi.mock('@/lib/auth/userId', () => ({ getProxyVerifiedUserId: async () => 'kari' }));
vi.mock('@/components/sync/SyncBanner', () => ({ SyncBanner: syncBanner }));
vi.mock('@/components/sync/SyncBoot', () => ({ SyncBoot: () => null }));
vi.mock('./RealtimeMount', () => ({ RealtimeMount: () => null }));

import GameLayout from './layout';

const game = (id: string, source: string | null, players: string[]) => ({
  game: { id, status: 'active', game_mode: 'stableford', mode_config: {}, source_game_id: source },
  players: players.map((user_id) => ({ user_id, users: { name: user_id, nickname: null } })),
});
const open = async (id: string) => {
  render(await GameLayout({ children: null, params: Promise.resolve({ id }) }));
  const { gameId, people } = syncBanner.mock.lastCall![0];
  return { gameId, people: people.map((p) => p.userId).sort() };
};

beforeEach(() => {
  const games: Record<string, unknown> = {
    card: game('card', null, ['jon', 'kari', 'nina', 'ola']),
    match: game('match', 'card', ['kari', 'ola']),
    lone: game('lone', 'gone', ['kari', 'ola']),
  };
  getGameWithPlayers.mockImplementation(async (id: string) => games[id] ?? null);
});

// A cup match reads the round card's strokes, and they are queued under the card's id.
it('a match that reads a round card: the notices are the card\'s, with everybody on it', async () => {
  expect(await open('match')).toEqual({ gameId: 'card', people: ['jon', 'kari', 'nina', 'ola'] });
});

it('a round of its own: its own id and players', async () => {
  expect(await open('card')).toEqual({ gameId: 'card', people: ['jon', 'kari', 'nina', 'ola'] });
});

it('reading the card fails: the match still opens', async () => {
  const read = getGameWithPlayers.getMockImplementation()!;
  getGameWithPlayers.mockImplementation(async (id: string) => {
    if (id === 'card') throw new Error('no database');
    return read(id);
  });
  expect(await open('match')).toEqual({ gameId: 'card', people: ['kari', 'ola'] });
});

it('the card can not be read: the players of the match', async () => {
  expect(await open('lone')).toEqual({ gameId: 'gone', people: ['kari', 'ola'] });
});
