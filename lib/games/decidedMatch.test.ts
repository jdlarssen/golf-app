// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { GameMode } from '@/lib/scoring/modes/types';
import { createAdminClientMock, type QueryOp, type QueryResponse } from '@/lib/supabase/testing/adminClientMock';
import { isDecidedGame, matchesReading, type ReadingMatch } from './decidedMatch';
import { DECIDED_COLUMNS } from './roundBundle';

/**
 * Type A (#3174): when a game is over with holes left. The results come from the real
 * engine: after 14 holes Kari leads Ola by 5 (won), and Per leads Liv by 1 (open).
 */
const ROUND = 'runde';
const LEAD: Record<string, number> = { kari: 0, ola: 5, per: 0, liv: 1 };
const SCORES = Object.entries(LEAD).flatMap(([user_id, lost]) =>
  Array.from({ length: 14 }, (_, i) => ({ user_id, hole_number: i + 1, strokes: i < lost ? 5 : 4 })),
);
const COURSE = Array.from({ length: 18 }, (_, i) => ({
  hole_number: i + 1, par_mens: 4, par_ladies: 4, par_juniors: 4, stroke_index: i + 1,
}));

type Game = Parameters<typeof isDecidedGame>[1];

let matches: ReadingMatch[];
let readFails: boolean;

function respond(op: QueryOp): QueryResponse {
  if (readFails) return { data: null, error: { message: 'read failed' } };
  if (op.table === 'games') return { data: matches };
  if (op.table === 'course_holes') return { data: COURSE };
  if (op.table === 'scores') return { data: op.range?.[0] === 0 ? SCORES : [] };
  const id = op.filters.find((f) => f.column === 'game_id')?.value;
  return { data: [OWN, ...matches].find((m) => m.id === id)?.game_players ?? [] };
}

const fake = createAdminClientMock({ respond: (op) => respond(op) });
const admin = fake.client as unknown as Parameters<typeof isDecidedGame>[0];

function match(one: string, two: string, overrides: Partial<Record<'game_mode' | 'withdrawn' | 'status', string>> = {}): ReadingMatch {
  const mode = (overrides.game_mode ?? 'singles_matchplay') as GameMode;
  return {
    id: `${one}-${two}`,
    game_mode: mode,
    mode_config: { kind: mode, team_size: 1, teams_count: 2, allowance_pct: 100 },
    course_id: 'bane',
    hole_from: 1,
    hole_to: 18,
    source_game_id: ROUND,
    status: overrides.status ?? 'active',
    is_round_card: false,
    tournament_id: 'cup',
    scheduled_tee_off_at: '2027-01-02T12:00:00Z',
    game_players: [one, two].map((user_id, i) => ({
      user_id,
      team_number: i + 1,
      flight_number: 1,
      course_handicap: 0,
      raw_course_handicap: 0,
      tee_gender: 'mens',
      withdrawn_at: overrides.withdrawn === user_id ? '2027-01-02T10:00:00Z' : null,
      users: { name: user_id, nickname: null },
    })),
  } as unknown as ReadingMatch;
}

const WON = match('kari', 'ola');
const OPEN = match('per', 'liv');
/** Liv withdrew before the start, so the cup has the result and the match never starts. */
const NEVER_STARTED = match('per', 'liv', { withdrawn: 'liv', status: 'scheduled' });
/** A fourball where Liv withdrew before the start, with what the organiser chose for Ola. */
const fourball = (choice: { withdrawal_play_on?: boolean }) =>
  ({
    ...match('per', 'liv', { game_mode: 'fourball_matchplay', status: 'scheduled' }),
    mode_config: { kind: 'fourball_matchplay', team_size: 2, teams_count: 2, allowance_pct: 100, ...choice },
    game_players: [...WON.game_players, ...NEVER_STARTED.game_players],
  }) as ReadingMatch;
/** The game itself, as a match on its own strokes. */
const OWN = { ...match('kari', 'ola'), id: ROUND, source_game_id: null, is_round_card: false };
const CARD: Game = { ...OWN, game_mode: 'solo_strokeplay', mode_config: { kind: 'solo_strokeplay', team_size: 1 }, is_round_card: true };
/** The best ball of a split cup day: it hosts the singles, and its own total counts every hole. */
const BEST_BALL_HOST: Game = { ...OWN, game_mode: 'best_ball', mode_config: { kind: 'best_ball', team_size: 2, teams_count: 2 } };
const WON_AGAIN = { ...WON, id: 'igjen' };

beforeEach(() => {
  fake.reset();
  matches = [];
  readFails = false;
});

describe('isDecidedGame', () => {
  const decided = (game: Game, players: string[], read: ReadingMatch[] | null) => {
    matches = read ?? [];
    return isDecidedGame(admin, game, players, read);
  };

  it.each<[string, Game, string[], ReadingMatch[] | null, boolean]>([
    ['a round card where every match is won', CARD, ['kari', 'ola'], [WON], true],
    ['a player in two matches, both won', CARD, ['kari', 'ola'], [WON, WON_AGAIN], true],
    ['a withdrawal decided one before the start, and the other is won', CARD, ['kari', 'ola', 'per'], [WON, NEVER_STARTED], true],
    ['a withdrawal decided one before the start, and the other is open', CARD, ['kari', 'ola', 'per'], [NEVER_STARTED, match('kari', 'per')], false],
    ['the organiser has not said if the partner plays alone', CARD, ['kari', 'ola', 'per'], [WON, fourball({})], false],
    ['the organiser said the partner does not play alone', CARD, ['kari', 'ola', 'per'], [WON, fourball({ withdrawal_play_on: false })], true],
    ['a player withdrew from a match under way', CARD, ['kari', 'ola', 'per'], [WON, match('per', 'liv', { withdrawn: 'liv' })], false],
    ['one match is open', CARD, ['kari', 'ola', 'per', 'liv'], [WON, OPEN], false],
    ['a player on the card is in no match', CARD, ['kari', 'ola', 'per'], [WON], false],
    ['a player has withdrawn from their only match', CARD, ['kari', 'ola'], [match('kari', 'ola', { withdrawn: 'ola' })], false],
    ['one of them counts all the holes', CARD, ['kari', 'ola'], [WON, match('kari', 'ola', { game_mode: 'best_ball' })], false],
    ['no match reads the round', CARD, ['kari', 'ola'], [], false],
    ['the matches could not be read', CARD, ['kari', 'ola'], null, false],
    ['a match on its own, won', OWN, ['kari', 'ola'], [], true],
    ['the best ball that hosts two won singles', BEST_BALL_HOST, ['kari', 'ola'], [WON, WON_AGAIN], false],
  ])('%s', async (_what, game, players, read, expected) => {
    await expect(decided(game, players, read)).resolves.toBe(expected);
  });

  it('asks the database nothing when the answer is clear without a result', async () => {
    await decided(CARD, ['kari', 'ola', 'per'], [WON]);
    await decided(CARD, ['kari'], []);
    expect(fake.ops).toEqual([]);
  });

  it('says no when a result cannot be read', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    readFails = true;
    await expect(decided(CARD, ['kari', 'ola'], [WON])).resolves.toBe(false);
    expect(log).toHaveBeenCalledWith(expect.stringContaining('result of the match'), expect.anything());
    log.mockRestore();
  });
});

describe('matchesReading', () => {
  const games = [{ id: ROUND, is_round_card: true }, { id: 'vanlig', is_round_card: false }, { id: 'runde-2', is_round_card: true }];

  it('reads the matches of every round card in one lookup, and sorts them by round', async () => {
    const other = { ...OPEN, source_game_id: 'runde-2' };
    matches = [WON, other];
    await expect(matchesReading(admin, games)).resolves.toEqual(new Map([[ROUND, [WON]], ['runde-2', [other]]]));
    expect(fake.ops.map((op) => op.filters)).toEqual([[{ op: 'in', column: 'source_game_id', value: [ROUND, 'runde-2'] }]]);
    expect(fake.ops[0]!.columns).toContain(DECIDED_COLUMNS);
  });

  it('asks nothing for other games', async () => {
    await expect(matchesReading(admin, [games[1]!])).resolves.toEqual(new Map());
    expect(fake.ops).toEqual([]);
  });

  it('answers null when the read fails', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    readFails = true;
    await expect(matchesReading(admin, games)).resolves.toBeNull();
    log.mockRestore();
  });
});
