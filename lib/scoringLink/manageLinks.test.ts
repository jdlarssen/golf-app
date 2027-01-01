// @vitest-environment node
import { expect, it, vi } from 'vitest';
import { createAdminClientMock } from '@/lib/supabase/testing/adminClientMock';

/** The holes each player has strokes on, and who has delivered. */
let card: { holes: Record<string, number[]>; delivered: string[] };

const fake = createAdminClientMock({
  tokens: {},
  respond: (op) => {
    if (op.table === 'scores') {
      const data = Object.entries(card.holes).flatMap(([user_id, holes]) =>
        holes.map((hole_number) => ({
          game_id: 'card-1',
          user_id,
          hole_number,
          strokes: 5,
          client_updated_at: '2026-12-31T12:00:00Z',
          scoring_link_id: null,
        })),
      );
      return { data };
    }
    return {
      data: [
        {
          id: 'card-1',
          status: 'active',
          created_by: 'organiser',
          tournament_match_label: 'Gruppe 1',
          game_mode: 'solo_strokeplay',
          mode_config: { kind: 'solo_strokeplay', team_size: 1 },
          game_players: Object.keys(card.holes).map((user_id, index) => ({
            user_id,
            team_number: index < 2 ? 1 : 2,
            withdrawn_at: null,
            // Only what the query asks for, like the database.
            ...(op.columns?.includes('submitted_at')
              ? { submitted_at: card.delivered.includes(user_id) ? '2026-12-31T12:00:00Z' : null }
              : {}),
            users: { name: user_id, nickname: null },
          })),
          scoring_links: [],
        },
      ],
    };
  },
});
vi.mock('@/lib/supabase/admin', () => ({ getAdminClient: () => fake.client }));
const { listScoringLinks } = await import('./manageLinks');

const to = (last: number, ...skipped: number[]) =>
  Array.from({ length: last }, (_, index) => index + 1).filter((hole) => !skipped.includes(hole));

const nextHole = async (holes: Record<string, number[]>, delivered: string[]) => {
  card = { holes, delivered };
  return (await listScoringLinks('cup-1', 'organiser'))[0]!.nextHole;
};

// #3199: the list opens the hole the group's link opens (`nextOpenHole`).
it('does not wait for strokes from a player who has delivered with empty holes', async () => {
  const pickedUp = { selma: to(14, 12), even: to(14), tuva: to(14), aksel: to(14) };
  expect(await nextHole(pickedUp, ['selma'])).toBe(15);
  const leftAfterNine = { selma: to(9), even: to(13), tuva: to(13), aksel: to(13) };
  expect(await nextHole(leftAfterNine, ['selma'])).toBe(14);
});

it('waits for the same strokes until the player has delivered', async () => {
  const skipped = { selma: to(14, 12), even: to(14), tuva: to(14), aksel: to(14) };
  expect(await nextHole(skipped, [])).toBe(12);
  expect(await nextHole(skipped, ['even'])).toBe(12);
});
