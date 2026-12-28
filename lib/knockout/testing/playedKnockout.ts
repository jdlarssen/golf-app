/**
 * A knockout in the fake database, played as far as a test needs (#3199).
 *
 * A player's strokes on every hole say who wins: the lower number. Players are
 * `a1`–`a4` in ball A, `b1`–`b4` in ball B and so on, on seats 1–4. Unless a test
 * says something else, `a1` beats everybody in ball A, then `a2`, `a3` and `a4`.
 * Seat 1 meets 2 and 3 meets 4, so the places in a ball are 1, 3, 2, 4 by seat.
 */
import { buildKnockoutBallConfig, type MiniCupAward } from '@/lib/games/miniCup';
import { stampNewGameModeConfig } from '@/lib/games/modeConfigEdit';
import type { FakeKnockoutDb } from './fakeKnockoutDb';
import type { KnockoutRound, KnockoutRound2For, KnockoutSize } from '../setup';

export type BallInPlay = {
  round: KnockoutRound;
  ball: number;
  players: readonly string[];
  status?: 'scheduled' | 'active' | 'finished';
  startedAt?: string;
  /** Strokes on every hole. Without a number it is 3 plus the player's own number. */
  strokes?: Record<string, number>;
  /** The holes each player has a score on: 18 when the ball is finished, else 0. */
  holes?: number | Record<string, number>;
  awarded?: MiniCupAward[];
  /** The order locked when round 2 was set up. */
  places?: string[] | null;
};

/** The ball's game. The first knockout, `k1`, has the short names. */
export const gameIdOf = (round: number, ball: number, knockoutId = 'k1') =>
  `${knockoutId === 'k1' ? '' : `${knockoutId}-`}r${round}-${ball}`;

/** The players `a1`–`a4`, `b1`–`b4`, … ball by ball. */
export const playersOf = (size: KnockoutSize): string[][] =>
  Array.from({ length: size / 4 }, (_, i) => [1, 2, 3, 4].map((n) => `${'abcd'[i]}${n}`));

export function seedKnockout(
  db: FakeKnockoutDb,
  { id: knockoutId = 'k1', size = 8, round2For = 'all', balls }: { id?: string; size?: KnockoutSize; round2For?: KnockoutRound2For; balls: BallInPlay[] },
): void {
  db.rows('knockouts').push({
    id: knockoutId, name: 'Vårcupen', created_by: 'a1', size, tie: 'last_hole_won', draw: 'random', round2_for: round2For,
  });
  // A second knockout is played by the same people on the same course.
  if (db.rows('tee_boxes').length === 0) db.rows('course_holes').push(
    ...Array.from({ length: 18 }, (_, i) => ({
      course_id: 'course', hole_number: i + 1, stroke_index: i + 1, par_mens: 4, par_ladies: 4, par_juniors: 4,
    })),
  );
  if (db.rows('tee_boxes').length === 0) db.rows('tee_boxes').push({ id: 'tee', course_id: 'course', archived_at: null });
  for (const id of playersOf(size).flat()) {
    if (db.rows('users').some((user) => user.id === id)) continue;
    db.rows('users').push({ id, name: `Navn ${id}`, nickname: null, is_guest: false, deleted_at: null });
  }
  for (const ball of balls) seedBall(db, size, ball, knockoutId);
}

export function seedBall(db: FakeKnockoutDb, size: KnockoutSize, ball: BallInPlay, knockoutId = 'k1'): void {
  const { round, players, status = 'finished' } = ball;
  const id = gameIdOf(round, ball.ball, knockoutId);
  const config = stampNewGameModeConfig(
    buildKnockoutBallConfig({ bracket: { size, round, ball: ball.ball }, tie: 'last_hole_won' }),
  );
  db.rows('games').push({
    id,
    status,
    game_mode: 'mini_cup',
    mode_config: ball.awarded ? { ...config, awarded: ball.awarded } : config,
    hcp_allowance_pct: 85,
    evening_reminder: false,
    course_id: 'course',
    source_game_id: null,
    hole_from: 1,
    hole_to: 18,
    scheduled_tee_off_at: `2099-05-0${round}T08:${ball.ball}0:00+00:00`,
    started_at: ball.startedAt ?? null,
    ended_at: status === 'finished' ? `2099-05-0${round}T13:00:00.123456+00:00` : null,
    is_round_card: false,
    round_report: status === 'finished' ? 'Rapporten' : null,
  });
  db.rows('knockout_balls').push({ knockout_id: knockoutId, round_no: round, ball_no: ball.ball, game_id: id, places: ball.places ?? null });
  const holesOf = (player: string) =>
    typeof ball.holes === 'object' ? (ball.holes[player] ?? 18) : (ball.holes ?? (status === 'finished' ? 18 : 0));
  players.forEach((user_id, seat) => {
    db.rows('game_players').push({
      game_id: id, user_id, team_number: seat + 1, flight_number: 1, course_handicap: 0, raw_course_handicap: 0,
      tee_gender: 'mens', withdrawn_at: null, result_summary: null,
    });
    for (let hole = 1; hole <= holesOf(user_id); hole++) {
      db.rows('scores').push({
        id: `${id}-${user_id}-${hole}`, game_id: id, user_id, hole_number: hole,
        strokes: ball.strokes?.[user_id] ?? 3 + Number(user_id.slice(1)),
      });
    }
  });
}
