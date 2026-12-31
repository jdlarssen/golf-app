import { beforeEach, expect, it, vi } from 'vitest';
import { buildKnockoutBallConfig } from '@/lib/games/miniCup';
import { drawnKnockout } from '@/lib/knockout/testing/drawnKnockout';

const linked = vi.fn();
const readKnockout = vi.fn();
vi.mock('@/lib/supabase/server', () => ({
  getServerClient: async () => ({ from: () => ({ select: () => ({ eq: () => ({ maybeSingle: linked }) }) }) }),
}));
vi.mock('@/lib/knockout/readKnockout', () => ({ readKnockout: (id: string) => readKnockout(id) }));

import { sharedPlaceOf } from './sharedPlaceOf';

// Type A (#3199): «Delt 5. plass» on the result of a finished ball in round 1.
const round = (n: 1 | 2) => buildKnockoutBallConfig({ bracket: { size: 8, round: n, ball: 1 }, tie: 'last_hole_won' });
const ask = (viewerId: string, modeConfig: unknown = round(1)) => sharedPlaceOf({ gameId: 'g1', modeConfig, viewerId });
const topFour = () => ({ ...drawnKnockout(), places: [{ userId: 'Cato', place: 5, shared: true }] });

beforeEach(() => {
  vi.clearAllMocks();
  linked.mockResolvedValue({ data: { knockout_id: 'k1' }, error: null });
  readKnockout.mockResolvedValue(topFour());
});

it('is the place of somebody who does not play round 2', async () => {
  expect(await ask('Cato')).toBe(5);
  expect(readKnockout).toHaveBeenCalledWith('k1');
});

it('is nothing for somebody who goes on', async () => {
  expect(await ask('Anna')).toBeNull();
});

it('is nothing for a place that is the player’s own: round 2 gave it', async () => {
  readKnockout.mockResolvedValue({ ...drawnKnockout(), places: [{ userId: 'Cato', place: 5, shared: false }] });
  expect(await ask('Cato')).toBeNull();
});

it('reads no knockout for somebody who may not see it', async () => {
  linked.mockResolvedValue({ data: null, error: null });
  expect(await ask('Cato')).toBeNull();
  expect(readKnockout).not.toHaveBeenCalled();
});

it.each([['round 2', round(2)], ['a round with four', { kind: 'mini_cup' }]])('does not ask about %s', async (_what, modeConfig) => {
  expect(await ask('Cato', modeConfig)).toBeNull();
  expect(linked).not.toHaveBeenCalled();
});

it('leaves the result standing when the knockout cannot be read', async () => {
  const log = vi.spyOn(console, 'error').mockImplementation(() => {});
  readKnockout.mockRejectedValue(new Error('timeout'));
  expect(await ask('Cato')).toBeNull();
  expect(log).toHaveBeenCalledOnce();
});
