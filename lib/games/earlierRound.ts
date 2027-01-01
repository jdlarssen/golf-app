import 'server-only';
import { isDeepStrictEqual } from 'node:util';
import { getAdminClient } from '@/lib/supabase/admin';
import { normalizeInviteEmail } from '@/lib/games/inviteEmail';
import type { Database } from '@/lib/database.types';

type Tables = Database['public']['Tables'];
type PlayerRow = Tables['game_players']['Insert'];

export type EarlierRound<P> =
  /** The round this try would make. The rows are the ones the first try did not get to. */
  | { kind: 'same'; regular: P[]; guests: P[] }
  /** The same round with the same players, and it has started: nothing is written or sent. */
  | { kind: 'started' }
  /** The form publishes, and the round is a draft. */
  | { kind: 'draft' }
  /** The round says something else than the form. */
  | { kind: 'differs' }
  /** Someone else's id, or a failed read. */
  | { kind: 'unusable' };

/** The columns a round gets new values in when it starts. */
const NOT_COMPARED = new Set(['status', 'started_at']);
const TIMES = new Set(['scheduled_tee_off_at', 'signup_deadline']);
/** «Nå» is read just before the round is written. */
const NOW_MS = 60_000;

/** `sent` is what a form writes; `stored` is the same value as the database gives it back. */
function sameValue(column: string, stored: unknown, sent: unknown): boolean {
  if (sent === undefined) return true;
  if (TIMES.has(column) && typeof stored === 'string' && typeof sent === 'string') {
    return Date.parse(stored) === Date.parse(sent);
  }
  return isDeepStrictEqual(stored, JSON.parse(JSON.stringify(sent)));
}

/** The addresses that have a place in the round, and the ones that have an invitation. */
async function readAddresses(gameId: string, playerIds: string[]) {
  const admin = getAdminClient();
  const [accounts, invitations] = await Promise.all([
    playerIds.length > 0
      ? admin.from('users').select('id, email').in('id', playerIds)
      : { data: [], error: null },
    admin.from('invitations').select('email').eq('game_id', gameId),
  ]);
  const error = accounts.error ?? invitations.error;
  if (error || !accounts.data || !invitations.data) return { error };
  return {
    byPlayer: new Map(accounts.data.map((u) => [u.id, normalizeInviteEmail(u.email ?? '')])),
    invited: invitations.data.map((i) => normalizeInviteEmail(i.email)),
  };
}

/**
 * The round that already has the id a form sent: made by an earlier try whose
 * answer was lost, or by one that still runs. Only reads.
 *
 * The first try writes the round, then the players with an account, then the
 * guests, each in one go, and then it invites the `emails`. So a roster that is
 * empty, or holds exactly the players with an account, is one the first try did
 * not finish. Any other roster must hold every player as the form has them. A
 * player the form does not have must be one of the addresses.
 *
 * Read with the service role, and only a round of the caller's own.
 */
export async function earlierRound<P extends PlayerRow>(params: {
  id: string;
  userId: string;
  fields: Tables['games']['Insert'];
  regular: P[];
  guests: P[];
  teeOffNow: boolean;
  /** As `parseInviteEmailList` gives them. */
  emails: readonly string[];
}): Promise<EarlierRound<P>> {
  const { id, userId, fields, regular, guests, teeOffNow, emails } = params;
  const admin = getAdminClient();
  const [own, roster] = await Promise.all([
    admin.from('games').select('*').eq('id', id).eq('created_by', userId).maybeSingle(),
    admin
      .from('game_players')
      .select('user_id, team_number, flight_number, tee_gender, tee_box_id')
      .eq('game_id', id),
  ]);
  const error = own.error ?? roster.error;
  if (error || !own.data || !roster.data) {
    console.error('[earlierRound] the id cannot be used', { id, error });
    return { kind: 'unusable' };
  }

  const { status, created_at, scheduled_tee_off_at } = own.data;
  if (fields.status === 'scheduled' && status === 'draft') return { kind: 'draft' };

  // «Nå» is the moment of the first try, when the first try said «Nå» too.
  const bothNow =
    teeOffNow &&
    scheduled_tee_off_at !== null &&
    Math.abs(Date.parse(scheduled_tee_off_at) - Date.parse(created_at)) < NOW_MS;
  const stored: Record<string, unknown> = own.data;
  const sameRound = Object.entries(fields).every(
    ([column, sent]) =>
      NOT_COMPARED.has(column) ||
      (bothNow && column === 'scheduled_tee_off_at') ||
      sameValue(column, stored[column], sent),
  );
  if (!sameRound) return { kind: 'differs' };

  const started = fields.status === 'scheduled' && (status === 'active' || status === 'finished');
  if (!started && status !== fields.status) return { kind: 'differs' };

  const rows = roster.data;
  const inForm = new Set([...regular, ...guests].map((p) => p.user_id));
  const others = rows.filter((r) => !inForm.has(r.user_id));
  let notReached: string[] = [];
  if (emails.length > 0 && (started || others.length > 0)) {
    const addresses = await readAddresses(id, rows.map((r) => r.user_id));
    if (!addresses.byPlayer) {
      console.error('[earlierRound] the addresses cannot be read', { id, error: addresses.error });
      return { kind: 'unusable' };
    }
    const { byPlayer, invited } = addresses;
    if (!others.every((r) => emails.includes(byPlayer.get(r.user_id) ?? ''))) return { kind: 'differs' };
    const reached = new Set([...byPlayer.values(), ...invited]);
    notReached = emails.filter((email) => !reached.has(email));
  } else if (others.length > 0) {
    return { kind: 'differs' };
  }

  if (started) {
    // The start may have given the players other teams and flights.
    const there = new Set(rows.map((r) => r.user_id));
    const complete = notReached.length === 0 && [...inForm].every((userId) => there.has(userId));
    return { kind: complete ? 'started' : 'differs' };
  }

  if (rows.length === 0) return { kind: 'same', regular, guests };
  const isThere = (p: P) =>
    rows.some(
      (r) =>
        r.user_id === p.user_id &&
        r.team_number === p.team_number &&
        r.flight_number === p.flight_number &&
        r.tee_gender === p.tee_gender &&
        r.tee_box_id === p.tee_box_id,
    );
  if (!regular.every(isThere)) return { kind: 'differs' };
  if (rows.length === regular.length) return { kind: 'same', regular: [], guests };
  return guests.every(isThere) ? { kind: 'same', regular: [], guests: [] } : { kind: 'differs' };
}
