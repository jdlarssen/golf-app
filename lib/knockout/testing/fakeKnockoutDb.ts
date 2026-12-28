/**
 * The database behind the knockout's server code, in memory (#3199).
 *
 * The rows are real, so a test asks what is left after a failure and not which
 * calls were made. It builds on `createAdminClientMock` and answers the filters
 * the knockout uses. An unknown one throws, so a query is never answered wrong.
 *
 * `link_knockout_round` and `award_knockout_match` are stand-ins: they write what
 * 0289 writes and refuse a round that exists. The other refusals belong to
 * `supabase/tests/knockouts_test.sql`; a test sets one with `failNext`.
 */
import { createAdminClientMock, type QueryOp, type QueryResponse } from '@/lib/supabase/testing/adminClientMock';

type Row = Record<string, unknown>;
/** The server cuts an answer here and says nothing (`selectAllRows`). Rows inside a row are counted for themselves. */
const MAX_ROWS = 1000;
export type FakeStep = `${QueryOp['kind']} ${string}` | `rpc ${string}`;
/** `refused`: nothing was written. `lost`: it was written, and the answer never came. */
type Failure = { how: 'refused' | 'lost'; message: string; code?: string; times: number };

export function createFakeKnockoutDb(opts: { tokens?: Record<string, string> } = {}) {
  const tables: Record<string, Row[]> = {};
  const rowsOf = (table: string) => (tables[table] ??= []);
  const failures = new Map<string, Failure>();
  const rpcCalls: { name: string; args: Row }[] = [];
  /** Runs before the named step: something another call does in the meantime. */
  const before = new Map<string, () => void>();

  function step(name: FakeStep, run: () => QueryResponse): QueryResponse {
    const happens = before.get(name);
    before.delete(name);
    happens?.();
    const failure = failures.get(name);
    if (failure && --failure.times === 0) failures.delete(name);
    const error = failure && { message: failure.message, code: failure.code };
    if (failure?.how === 'refused') return { data: null, error };
    const answer = run();
    return error ? { data: null, error } : answer;
  }

  const base = createAdminClientMock({
    tokens: opts.tokens,
    respond: (op) => step(`${op.kind} ${op.table}`, () => answer(op, rowsOf(op.table))),
  });

  /** The players of a ball, for the one filter that goes through two tables. */
  const PLAYER_IN_BALL = 'games.game_players.user_id';
  const isHit = (row: Row, filter: QueryOp['filters'][number]) =>
    filter.column === PLAYER_IN_BALL
      ? rowsOf('game_players').some((p) => p.game_id === row.game_id && p.user_id === filter.value)
      : matches(row, filter);

  function answer(op: QueryOp, rows: Row[]): QueryResponse {
    if (op.kind === 'insert') {
      const added = [op.payload].flat() as Row[];
      rows.push(...added.map((row) => ({ ...row })));
      return { data: added };
    }
    const hits = rows.filter((row) => op.filters.every((f) => isHit(row, f)));
    if (op.kind === 'update') hits.forEach((row) => Object.assign(row, op.payload));
    if (op.kind === 'delete') {
      tables[op.table] = rows.filter((row) => !hits.includes(row));
      if (op.table === 'games') cascade(hits.map((row) => row.id));
    }
    const [from, to] = op.range ?? [0, hits.length];
    const data = structuredClone(hits.slice(from, Math.min(to + 1, from + MAX_ROWS)));
    // The join a player's name comes from.
    if (op.table === 'game_players') {
      for (const row of data) row.users = rowsOf('users').find((user) => user.id === row.user_id) ?? null;
    }
    if (op.table === 'games' && op.columns?.includes('scores(')) {
      for (const row of data) {
        row.game_players = structuredClone(rowsOf('game_players').filter((p) => p.game_id === row.id)).map((p) => ({
          ...p,
          users: rowsOf('users').find((user) => user.id === p.user_id) ?? null,
        }));
        row.scores = structuredClone(rowsOf('scores').filter((s) => s.game_id === row.id));
      }
    }
    if (op.table === 'knockout_balls' && op.columns?.includes('games!inner(status')) {
      for (const row of data) {
        const { status } = rowsOf('games').find((game) => game.id === row.game_id)!;
        row.games = { status, game_players: rowsOf('game_players').filter((p) => p.game_id === row.game_id) };
      }
    }
    return { data: op.single ? (data[0] ?? null) : data };
  }

  function cascade(gameIds: unknown[]) {
    for (const table of ['game_players', 'knockout_balls', 'scores']) {
      tables[table] = rowsOf(table).filter((row) => !gameIds.includes(row.game_id));
    }
  }

  const rpcs: Record<string, (args: Row) => QueryResponse> = {
    link_knockout_round: (args) => {
      const round = args.p_round_no;
      const exists =
        round === 1
          ? rowsOf('knockouts').some((k) => k.id === args.p_knockout_id)
          : rowsOf('knockout_balls').some((b) => b.knockout_id === args.p_knockout_id && b.round_no === round);
      if (exists) return refusal('knockout_round_exists');
      if (round === 1) rowsOf('knockouts').push({ id: args.p_knockout_id, ...(args.p_knockout as Row) });
      for (const ball of (args.p_previous ?? []) as Row[]) {
        const link = rowsOf('knockout_balls').find((b) => b.game_id === ball.game_id);
        if (link) link.places = ball.places;
      }
      const ids = args.p_game_ids as string[];
      ids.forEach((game_id, i) => {
        rowsOf('knockout_balls').push({ knockout_id: args.p_knockout_id, round_no: round, ball_no: i + 1, game_id, places: null });
        Object.assign(rowsOf('games').find((g) => g.id === game_id) ?? {}, { status: 'scheduled' });
      });
      return { data: ids.length };
    },
    award_knockout_match: ({ p_game_id, p_match, p_seat }) => {
      const game = rowsOf('games').find((g) => g.id === p_game_id);
      if (!game) return refusal('knockout_ball_not_linked');
      const config = game.mode_config as { awarded?: Row[] };
      const others = (config.awarded ?? []).filter((a) => a.match !== p_match);
      game.mode_config = { ...config, awarded: [...others, { match: p_match, seat: p_seat }] };
      return { data: game.mode_config };
    },
    foreign_guest_ids: () => ({ data: [] }),
  };

  const own = { ...rpcs };

  const client = {
    ...base.client,
    rpc: async (name: string, args: Row): Promise<QueryResponse> => {
      rpcCalls.push({ name, args });
      const run = rpcs[name];
      if (!run) throw new Error(`fakeKnockoutDb has no function ${name}`);
      return { error: null, ...step(`rpc ${name}`, () => run(args)) };
    },
  };

  return {
    client,
    ops: base.ops,
    rpcCalls,
    rows: rowsOf,
    rpcs,
    /** The next time this step runs, it fails; `times` for more than once. */
    failNext: (name: FakeStep, failure: Partial<Failure> = {}) =>
      failures.set(name, { how: 'refused', message: 'the connection broke', times: 1, ...failure }),
    beforeNext: (name: FakeStep, run: () => void) => before.set(name, run),
    reset() {
      base.reset();
      Object.assign(rpcs, own);
      for (const table of Object.keys(tables)) delete tables[table];
      failures.clear();
      before.clear();
      rpcCalls.length = 0;
    },
  };
}

export type FakeKnockoutDb = ReturnType<typeof createFakeKnockoutDb>;

/** A refusal from 0289: P0001 with one word. */
export const refusal = (word: string) => ({ data: null, error: { message: word, code: 'P0001' } });

function matches(row: Row, { op, column, value }: QueryOp['filters'][number]): boolean {
  const cell = row[column] ?? null;
  if (op === 'eq') return cell === value;
  if (op === 'neq') return cell !== value;
  if (op === 'in') return (value as unknown[]).includes(cell);
  if (op === 'is') return cell === value;
  // `.not(column, 'in', '(a,b)')` sends its list as text.
  if (op === 'not' && typeof value === 'string') return !value.slice(1, -1).split(',').includes(String(cell));
  if (op === 'not') return cell !== value;
  throw new Error(`fakeKnockoutDb does not know the filter ${op}`);
}
