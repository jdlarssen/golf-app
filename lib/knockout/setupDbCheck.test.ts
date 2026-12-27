// Trap 4: the choices for a knockout live in code and as CHECKs in the
// database. This test reads the newest migration that defines each CHECK and
// fails when the two drift.
import { describe, expect, it } from 'vitest';
import { lastMigrationMatch } from '@/lib/__tests__/migrationCheck';
import { MINI_CUP_PLAYERS, MINI_CUP_TIE_RULES } from '@/lib/games/miniCup';
import { BALL_RANKS, ballInRound2, nextRoundBalls, type BallSeats } from './bracket';
import { AWARD_REFUSED, ROUND_EXISTS, ROUND_REFUSED, UNEXPECTED_REFUSALS } from './refusals';
import { readKnockoutRequest } from './roundPlan';
import {
  BALL_PLAYERS,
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

/** The words a function in the newest migration that has it refuses with. */
function wordsIn(name: string): string[] {
  const { match } = lastMigrationMatch(new RegExp(`create (?:or replace )?function public\\.${name}\\([\\s\\S]*?\\$\\$([\\s\\S]*?)\\$\\$`));
  return [...new Set([...match[1].matchAll(/raise exception '(\w+)'/g)].map((m) => m[1]))].sort();
}

describe('the words the database refuses with', () => {
  it('a round: each one has an answer here, or is one the server never gives cause for', () => {
    const known = [ROUND_EXISTS, ...Object.keys(ROUND_REFUSED), ...UNEXPECTED_REFUSALS.round];
    expect(wordsIn('link_knockout_round')).toEqual(known.sort());
  });

  it('a decided match', () => {
    expect(wordsIn('award_knockout_match')).toEqual([...Object.keys(AWARD_REFUSED), ...UNEXPECTED_REFUSALS.award].sort());
  });
});

describe('numbers that stand in more than one place', () => {
  it('the share of the handicap goes as far as the database lets it', () => {
    const { match } = lastMigrationMatch(/create table public\.games \([\s\S]*?check \(hcp_allowance_pct between (\d+) and (\d+)\)/i);
    const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
    const isTaken = (allowancePct: number) =>
      readKnockoutRequest({
        id: id(1), name: 'Vårcupen', tie: 'last_hole_won', draw: 'random', round2For: 'all', allowancePct, eveningReminder: true,
        balls: [[1, 2, 3, 4].map(id), [5, 6, 7, 8].map(id)], courseId: id(9), teeBoxId: id(10),
        firstTeeOffAt: '2099-05-01T08:00:00.000Z', intervalMinutes: 10, timezone: 'Europe/Oslo',
      }) !== null;
    const [low, high] = [Number(match[1]), Number(match[2])];
    expect([low - 1, low, high, high + 1].map(isTaken)).toEqual([false, true, true, false]);
  });

  it('a ball has one place per player', () => {
    expect(BALL_RANKS).toEqual(Array.from({ length: BALL_PLAYERS }, (_, i) => i + 1));
  });

  it.each(KNOCKOUT_SIZES)('%i: the ball a place leads to is the one round 2 puts the player in', (size) => {
    const orders = Array.from({ length: size / BALL_PLAYERS }, (_, b) => BALL_RANKS.map((rank) => `${b}:${rank}`) as BallSeats);
    nextRoundBalls(size, 'all', orders).forEach((ball, i) => {
      for (const player of ball) expect(ballInRound2(size, Number(player.split(':')[1]) as 1)).toBe(i + 1);
    });
  });
});
