import type { ReactElement, ReactNode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { LiveBoardStripAction } from '@/lib/leaderboard/liveBoard';

/**
 * #3174: the strip on the board for holes 10–18 of a split cup day. The board is
 * called as a plain async function, and the strip it hands on is read off the
 * returned element.
 */

vi.mock('next-intl/server', () => ({
  getTranslations: async () => (key: string) => key,
  getLocale: async () => 'no',
}));
vi.mock('@/lib/supabase/admin', () => ({ getAdminClient: () => ({}) }));
const siblingMock = vi.fn(async (..._args: unknown[]) => null as unknown);
vi.mock('@/lib/games/segmentSibling', () => ({ findSegmentSibling: (...args: unknown[]) => siblingMock(...args) }));
const cardsMock = vi.fn(async (..._args: unknown[]) => new Map<string, unknown>());
vi.mock('@/lib/games/segmentCards', () => ({ segmentCards: (...args: unknown[]) => cardsMock(...args) }));

import { renderTeamLiveBoard } from './teamLiveBoard';

type Opts = Parameters<typeof renderTeamLiveBoard>[0];

const BACK = [10, 11, 12, 13, 14, 15, 16, 17, 18];
const TEAMS = [['me', 1], ['mate', 1], ['rival', 2], ['rita', 2]] as const;

function stripIn(node: ReactNode): LiveBoardStripAction | null {
  if (Array.isArray(node)) return node.map(stripIn).find((found) => found !== null) ?? null;
  if (node === null || typeof node !== 'object' || !('props' in node)) return null;
  const { strip, children } = (node as ReactElement<{ strip?: { action: LiveBoardStripAction } | null; children?: ReactNode }>).props;
  return strip?.action ?? stripIn(children);
}

async function strip(played: number[], game: Partial<Opts['game']> = {}) {
  const el = await renderTeamLiveBoard({
    gameId: 'back',
    game: {
      name: 'Cupdagen',
      status: 'active',
      game_mode: 'best_ball',
      mode_config: { kind: 'best_ball', team_size: 2, teams_count: 2 },
      hole_from: 10,
      hole_to: 18,
      start_type: 'first_tee',
      tournament_id: 'cup',
      source_game_id: null,
      require_peer_approval: false,
      team_names: null,
      ...game,
    } as Opts['game'],
    players: TEAMS.map(([user_id, team_number]) => ({
      user_id,
      team_number,
      users: { name: user_id, nickname: null },
      course_handicap: 0,
      tee_gender: 'mens',
      withdrawn_at: null,
      submitted_at: null,
      approved_at: null,
    })),
    holesRows: BACK.map((hole_number) => ({ hole_number, par_mens: 4, par_ladies: 4, par_juniors: 4, stroke_index: hole_number })),
    scoresRows: played.flatMap((hole_number) => TEAMS.map(([user_id]) => ({ user_id, hole_number, strokes: 4 }))),
    backHref: '/',
    viewerUserId: 'me',
  });
  return stripIn(el);
}

const deliver = { kind: 'submit', href: '/games/back/submit' };
const front = (filled: number[], more: object = {}) => {
  siblingMock.mockResolvedValue({ gameId: 'front', gameMode: 'greensome_matchplay', holeSegment: 'front9', mySubmittedAt: null, myTeamNumber: 1, status: 'active', ...more });
  cardsMock.mockResolvedValue(new Map([['me', { filled: new Map(filled.map((hole) => [hole, 0])), newestAt: 0 }]]));
};

describe('the strip on holes 10–18 of a split cup day', () => {
  beforeEach(() => {
    siblingMock.mockReset().mockResolvedValue(null);
    cardsMock.mockReset().mockResolvedValue(new Map());
  });

  it('10–18 are played and 1–9 are not begun: hole 1 in the other game', async () => {
    front([]);
    expect(await strip(BACK)).toEqual({ kind: 'hole', holeNumber: 1, href: '/games/front/holes/1' });
  });

  it.each<[string, number[], object]>([
    ['1–9 are begun', [1, 2], {}],
    ['1–9 are played', [1, 2, 3, 4, 5, 6, 7, 8, 9], {}],
    ['1–9 are delivered', [], { mySubmittedAt: '2027-01-01T10:00:00Z' }],
    ['the game with 1–9 is finished', [], { status: 'finished' }],
  ])('delivers when %s', async (_what, filled, more) => {
    front(filled, more);
    expect(await strip(BACK)).toEqual(deliver);
  });

  it('delivers when the other game cannot be read', async () => {
    const quiet = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    siblingMock.mockRejectedValue(new Error('connection reset'));
    expect(await strip(BACK)).toEqual(deliver);
    quiet.mockRestore();
  });

  it('goes to the open hole on 10–18 first, and asks for nothing else', async () => {
    front([]);
    expect(await strip(BACK.filter((hole) => hole !== 14))).toMatchObject({ kind: 'hole', href: '/games/back/holes/14' });
    expect(siblingMock).not.toHaveBeenCalled();
  });

  it('is the delivery in a round of its own', async () => {
    expect(await strip(BACK, { tournament_id: null })).toEqual(deliver);
    expect(siblingMock).not.toHaveBeenCalled();
  });
});
