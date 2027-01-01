/**
 * A Supabase client over tables in memory, for tests where one write decides
 * what the next call reads. For a single call, use `buildSupabaseMock`.
 *
 * It knows the filters listed in `FILTERS` and nothing else: a chain with
 * another one throws, so a filter is never skipped in silence. A select gives
 * the whole row, embeds included when the row holds them. The unique key of
 * `game_players` and `game_registration_requests` is (game_id, user_id).
 */
export type TableRow = Record<string, unknown>;

type Match = (row: TableRow) => boolean;

const FILTERS: Record<string, (...args: never[]) => Match> = {
  eq: (column: string, value: unknown) => (row) => (row[column] ?? null) === value,
  is: (column: string, value: unknown) => (row) => (row[column] ?? null) === value,
  in: (column: string, values: unknown[]) => (row) => values.includes(row[column]),
  // «a.eq.x,b.eq.y», the only form the cores send here.
  or: (expression: string) => {
    const parts = expression.split(',').map((part) => part.split('.eq.'));
    if (parts.some((part) => part.length !== 2)) throw new Error(`tableDouble: or(${expression})`);
    return (row) => parts.some(([column, value]) => String(row[column!]) === value);
  },
};

export function tableDouble(tables: Record<string, TableRow[]>, rpc: Record<string, () => unknown> = {}) {
  let nextId = 1;

  function from(name: string) {
    const rows = (tables[name] ??= []);
    const matches: Match[] = [];
    let run: () => { data: TableRow[] | null; error: { code: string; message: string } | null } = () => ({
      data: hits().map((row) => ({ ...row })),
      error: null,
    });
    const hits = () => rows.filter((row) => matches.every((match) => match(row)));
    const one = async () => {
      const { data, error } = run();
      return { data: data?.[0] ?? null, error };
    };
    const insert = (row: TableRow, options?: { ignoreDuplicates?: boolean }) => {
      run = () => {
        if (rows.some((old) => old.game_id === row.game_id && old.user_id === row.user_id)) {
          // `upsert` with `ignoreDuplicates` leaves the row that is there as it is.
          return options?.ignoreDuplicates ? { data: [], error: null } : { data: null, error: { code: '23505', message: 'duplicate key' } };
        }
        const added = { id: `new-${nextId++}`, ...row };
        rows.push(added);
        return { data: [{ ...added }], error: null };
      };
      return builder;
    };
    const builder: Record<string, (...args: never[]) => unknown> = {
      select: () => builder,
      returns: async () => run(),
      maybeSingle: one,
      single: one,
      then: (resolve: (value: unknown) => unknown, reject: (reason: unknown) => unknown) =>
        Promise.resolve().then(run).then(resolve, reject),
      delete: () => {
        run = () => {
          const gone = hits();
          tables[name] = rows.filter((row) => !gone.includes(row));
          return { data: gone, error: null };
        };
        return builder;
      },
      update: (values: TableRow) => {
        run = () => ({ data: hits().map((row) => ({ ...Object.assign(row, values) })), error: null });
        return builder;
      },
      insert,
      upsert: insert,
    };
    for (const [filter, make] of Object.entries(FILTERS)) {
      builder[filter] = (...args: never[]) => {
        matches.push(make(...args));
        return builder;
      };
    }
    return builder;
  }

  return {
    from,
    rpc: async (name: string) => ({ data: rpc[name]?.() ?? null, error: null }),
    tables,
  };
}
