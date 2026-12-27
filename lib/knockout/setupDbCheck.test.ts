// Trap 4: the choices for a knockout live in code and as CHECKs in the
// database. This test reads the newest migration that defines each CHECK and
// fails when the two drift.
import { describe, expect, it } from 'vitest';
import { lastMigrationMatch } from '@/lib/__tests__/migrationCheck';
import { MINI_CUP_PLAYERS, MINI_CUP_TIE_RULES } from '@/lib/games/miniCup';
import {
  KNOCKOUT_DEFAULT_ROUND2_FOR,
  KNOCKOUT_DRAWS,
  KNOCKOUT_ROUND2_FOR,
  KNOCKOUT_ROUNDS,
  KNOCKOUT_SIZES,
  knockoutBallCount,
} from './setup';

/** The values in `constraint <name> check (<column> in (…))`. */
function valuesIn(constraint: string): string[] {
  const { match } = lastMigrationMatch(
    new RegExp(`constraint ${constraint}\\s+check\\s*\\(\\s*\\w+ in \\(([^)]*)\\)\\s*\\)`, 'i'),
  );
  return match[1].split(',').map((value) => value.trim().replace(/^'|'$/g, ''));
}

describe('the choices for a knockout are the same in code and in the database', () => {
  it.each([
    ['knockouts_size_check', KNOCKOUT_SIZES],
    ['knockouts_tie_check', MINI_CUP_TIE_RULES],
    ['knockouts_draw_check', KNOCKOUT_DRAWS],
    ['knockouts_round2_for_check', KNOCKOUT_ROUND2_FOR],
    ['knockout_balls_round_no_check', KNOCKOUT_ROUNDS],
  ] as const)('%s', (constraint, values) => {
    expect(valuesIn(constraint)).toEqual(values.map(String));
  });

  it('the largest knockout uses every ball number the database takes', () => {
    const { match } = lastMigrationMatch(
      /constraint knockout_balls_ball_no_check\s+check\s*\(ball_no between 1 and (\d+)\)/i,
    );
    const counts = KNOCKOUT_SIZES.map((size) => knockoutBallCount(size, 1, KNOCKOUT_DEFAULT_ROUND2_FOR));
    expect(Math.max(...counts)).toBe(Number(match[1]));
  });

  it('a locked order has one place per player in the ball', () => {
    const { match } = lastMigrationMatch(
      /constraint knockout_balls_places_check\s+check\s*\(places is null or cardinality\(places\) = (\d+)\)/i,
    );
    expect(Number(match[1])).toBe(MINI_CUP_PLAYERS);
  });
});

// The same table as B1–B7 and C1–C8 in supabase/tests/knockouts_test.sql.
describe('balls per round', () => {
  it.each([
    [8, 1, 'all', 2],
    [8, 1, 'top_four', 2],
    [8, 2, 'all', 2],
    [8, 2, 'top_four', 1],
    [16, 1, 'all', 4],
    [16, 1, 'top_four', 4],
    [16, 2, 'all', 4],
    [16, 2, 'top_four', 1],
  ] as const)('%i players, round %i, round 2 for %s: %i', (size, round, round2For, balls) => {
    expect(knockoutBallCount(size, round, round2For)).toBe(balls);
  });
});
