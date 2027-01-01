/**
 * The database behind «Send resultatet til gjesten» (#3138), for the tests of
 * `guestClaimAccess.ts`, `sendGuestResult.ts` and the app's route. One model,
 * so the three files cannot each answer the same query their own way.
 *
 * It answers the queries those modules make through `createAdminClientMock`:
 * `gameOrganiserAccess` (games, users.is_admin), `readBroughtGuests`
 * (game_registration_requests, filtered by the recorded eq/in filters), the
 * core's reads, and the `invitations` insert, which it records.
 */
import type { QueryOp, QueryResponse } from '@/lib/supabase/testing/adminClientMock';

export const GAME_ID = '22222222-2222-2222-2222-222222222222';
export const ORGANISER = '11111111-1111-1111-1111-111111111111';
export const ADMIN = '33333333-3333-3333-3333-333333333333';
export const HOST = '44444444-4444-4444-4444-444444444444';
export const CAPTAIN = '55555555-5555-5555-5555-555555555555';
export const PLAYER = '66666666-6666-6666-6666-666666666666';
/** Brought by HOST («Ta med en gjest»). */
export const GUEST_HOST = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
/** On CAPTAIN's team (`team_request_id`). */
export const GUEST_TEAM = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
/** Added by the organiser on the web page: no sign-up row. */
export const GUEST_ORGANISER = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';

export type RequestRow = {
  id: string;
  game_id: string;
  user_id: string;
  status: string;
  is_team_captain: boolean;
  team_request_id: string | null;
  brought_by_user_id: string | null;
};

export type GuestUser = { name: string | null; email: string; deleted_at: string | null };

export type GuestResultDb = {
  game: { created_by: string; league_round_id: string | null; name: string; status: string; source_game_id: string | null; tournament_id: string | null } | null;
  admins: string[];
  names: Record<string, string | null>;
  requests: RequestRow[];
  /** `users` rows with `is_guest = true`. */
  guests: Record<string, GuestUser>;
  /** `game_players.user_id` on the round. */
  roster: string[];
  failRequests: boolean;
  /** `users.guest_created_by`. The organiser made every guest but the host's and the captain's. */
  madeBy: Record<string, string | null>;
  /** The guests' other rounds: who organises each. */
  otherRounds: Record<string, { id: string; created_by: string | null; source_game_id: string | null; tournament_id: string | null }[]>;
  failRounds: boolean;
  invitations: Record<string, unknown>[];
};

const request = (row: Partial<RequestRow> & Pick<RequestRow, 'id' | 'user_id'>): RequestRow => ({
  game_id: GAME_ID,
  status: 'approved',
  is_team_captain: false,
  team_request_id: null,
  brought_by_user_id: null,
  ...row,
});

/** A finished round with a host's guest, a captain's team guest and the organiser's guest. */
export function freshDb(): GuestResultDb {
  return {
    game: { created_by: ORGANISER, league_round_id: null, name: 'Julecupen', status: 'finished', source_game_id: null, tournament_id: null },
    admins: [ADMIN],
    names: { [ORGANISER]: 'Olav Arrangør', [ADMIN]: null, [HOST]: 'Vera Vert', [CAPTAIN]: 'Kari Kaptein' },
    requests: [
      request({ id: 'req-host', user_id: HOST }),
      request({ id: 'req-guest-host', user_id: GUEST_HOST, brought_by_user_id: HOST }),
      request({ id: 'req-captain', user_id: CAPTAIN, is_team_captain: true }),
      request({ id: 'req-guest-team', user_id: GUEST_TEAM, team_request_id: 'req-captain' }),
      request({ id: 'req-player', user_id: PLAYER }),
    ],
    guests: {
      [GUEST_HOST]: { name: 'Gina Gjest', email: 'gjest+1@guest.tornygolf.no', deleted_at: null },
      [GUEST_TEAM]: { name: 'Tor Lagsgjest', email: 'tor@example.com', deleted_at: null },
      [GUEST_ORGANISER]: { name: 'Ole Gjest', email: 'gjest+3@guest.tornygolf.no', deleted_at: null },
    },
    roster: [ORGANISER, HOST, GUEST_HOST, CAPTAIN, GUEST_TEAM, PLAYER, GUEST_ORGANISER],
    failRequests: false,
    madeBy: { [GUEST_HOST]: HOST, [GUEST_TEAM]: CAPTAIN, [GUEST_ORGANISER]: ORGANISER },
    otherRounds: {},
    failRounds: false,
    invitations: [],
  };
}

function matches(row: Record<string, unknown>, op: QueryOp): boolean {
  return op.filters.every((f) => {
    if (f.op === 'eq') return row[f.column] === f.value;
    if (f.op === 'in') return (f.value as unknown[]).includes(row[f.column]);
    if (f.op === 'is') return row[f.column] === f.value;
    throw new Error(`uventet filter: ${f.op} ${f.column}`);
  });
}

const value = (op: QueryOp, column: string) => op.filters.find((f) => f.column === column)?.value;

export function respondFrom(db: GuestResultDb, op: QueryOp): QueryResponse {
  if (op.table === 'games') {
    if (!db.game || value(op, 'id') !== GAME_ID) return { data: null };
    if (op.columns === 'created_by, league_round_id') {
      return { data: { created_by: db.game.created_by, league_round_id: db.game.league_round_id } };
    }
    if (op.columns === 'name, status, source_game_id') {
      return { data: { name: db.game.name, status: db.game.status, source_game_id: db.game.source_game_id } };
    }
  }

  if (op.table === 'users') {
    const id = value(op, 'id') as string;
    if (op.columns === 'is_admin') return { data: { is_admin: db.admins.includes(id) } };
    if (op.columns === 'is_admin, name') {
      return { data: { is_admin: db.admins.includes(id), name: db.names[id] ?? null } };
    }
    if (op.columns === 'id, guest_created_by') {
      return { data: (value(op, 'id') as string[]).map((g) => ({ id: g, guest_created_by: db.madeBy[g] ?? null })) };
    }
    if (op.columns === 'id, name, email') {
      const ids = (value(op, 'id') as string[]) ?? [];
      return {
        data: ids
          .filter((g) => db.guests[g] && db.guests[g].deleted_at === null)
          .map((g) => ({ id: g, name: db.guests[g].name, email: db.guests[g].email })),
      };
    }
  }

  if (op.table === 'game_registration_requests') {
    if (db.failRequests) return { data: null, error: { message: 'boom' } };
    const rows = db.requests
      .filter((r) => matches(r, op))
      .map((r) => {
        const guest = db.guests[r.user_id];
        return {
          ...r,
          users: { is_guest: Boolean(guest), name: guest?.name ?? null, nickname: null, email: guest?.email ?? null },
        };
      });
    return { data: op.single ? (rows[0] ?? null) : rows };
  }

  if (op.table === 'game_players' && op.filters.some((f) => f.column === 'user_id')) {
    if (db.failRounds) return { data: null, error: { message: 'boom' } };
    const here = { id: GAME_ID, created_by: db.game?.created_by ?? null, source_game_id: null, tournament_id: db.game?.tournament_id ?? null };
    return {
      data: (value(op, 'user_id') as string[]).flatMap((user_id) =>
        [here, ...(db.otherRounds[user_id] ?? [])].map((games) => ({ user_id, games })),
      ),
    };
  }

  if (op.table === 'game_players') {
    if (value(op, 'game_id') !== GAME_ID) return { data: [] };
    return { data: db.roster.map((user_id) => ({ user_id })) };
  }

  if (op.table === 'invitations' && op.kind === 'insert') {
    db.invitations.push(op.payload ?? {});
    return { data: null };
  }

  throw new Error(`uventet spørring: ${op.kind} ${op.table} ${op.columns}`);
}
