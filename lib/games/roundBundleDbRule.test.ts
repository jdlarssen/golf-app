/**
 * Trap #4 agreement test (AGENTS.md): which games are in a bundle has two homes,
 * `inBundle` here and `game_in_bundle` in the database (0283), which leaves the
 * start, the sides and the flights of a cup round to the server. A condition
 * that stands in one of them and not the other goes red.
 *
 * What the database does with the rule is proven in
 * `supabase/tests/bundle_start_and_grouping_test.sql`.
 */
import { describe, expect, it } from 'vitest';
import { lastMigrationMatch } from '@/lib/__tests__/migrationCheck';
import { createAdminClientMock } from '@/lib/supabase/testing/adminClientMock';
import { inBundle } from './roundBundle';

const body = lastMigrationMatch(/function public\.game_in_bundle\([\s\S]*?\$function\$([\s\S]*?)\$function\$/i)
  .match[1]!.replace(/--.*$/gm, '')
  .replace(/\s+/g, ' ')
  .trim();

/** One game per condition of the rule, and the condition the database has for it. */
const IN_A_BUNDLE = [
  ['a round card', 'g.is_round_card', { is_round_card: true, tournament_id: 'cup' }, false],
  ['a match on a round', 'g.source_game_id is not null', { source_game_id: 'round', tournament_id: 'cup' }, false],
  [
    'a cup game that a match reads',
    '(g.tournament_id is not null and exists (select 1 from public.games m where m.source_game_id = g.id))',
    { tournament_id: 'cup' },
    true,
  ],
] as const;

const answer = (game: Parameters<typeof inBundle>[2], isRead: boolean) =>
  inBundle(
    createAdminClientMock({ respond: () => ({ data: isRead ? [{ id: 'match' }] : [] }) }).client as never,
    'game',
    game,
  );

describe('games in a bundle: the database and inBundle agree', () => {
  it('the database has these conditions and no others', () => {
    expect(body).toBe(
      `select exists ( select 1 from public.games g where g.id = p_game_id and ( ${IN_A_BUNDLE.map(([, sql]) => sql).join(' or ')} ) );`,
    );
  });

  it.each(IN_A_BUNDLE)('%s is in one', async (_what, _sql, game, isRead) => {
    expect(await answer(game, isRead)).toBe(true);
  });

  it.each([
    ['a round outside a cup that another game reads', { tournament_id: null }, true],
    ['a cup match that nobody reads', { tournament_id: 'cup' }, false],
  ])('%s is not', async (_what, game, isRead) => {
    expect(await answer(game, isRead)).toBe(false);
  });
});
