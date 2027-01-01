import 'server-only';
import { isDeepStrictEqual } from 'node:util';
import { getAdminClient } from '@/lib/supabase/admin';
import type { Database } from '@/lib/database.types';

type Tables = Database['public']['Tables'];
type PlayerRow = Tables['game_players']['Insert'];

export type EarlierRound<P> =
  /** The round this try would make. The rows are the ones the first try did not get to. */
  | { kind: 'same'; regular: P[]; guests: P[] }
  /** The same round, and it has started: nothing is written or sent. */
  | { kind: 'started' }
  /** The round says something else than the form. */
  | { kind: 'differs' }
  /** Someone else's id, or a failed read. */
  | { kind: 'unusable' };

/** The columns a round gets new values in when it starts. */
const NOT_COMPARED = new Set(['status', 'started_at']);
const TIMES = new Set(['scheduled_tee_off_at', 'signup_deadline']);

/** `sent` is what a form writes; `stored` is the same value as the database gives it back. */
function sameValue(column: string, stored: unknown, sent: unknown): boolean {
  if (sent === undefined) return true;
  if (TIMES.has(column) && typeof stored === 'string' && typeof sent === 'string') {
    return Date.parse(stored) === Date.parse(sent);
  }
  return isDeepStrictEqual(stored, JSON.parse(JSON.stringify(sent)));
}

/**
 * The round that already has the id a form sent: made by an earlier try whose
 * answer was lost, or by one that still runs. Only reads.
 *
 * The first try writes the round, then the players with an account, then the
 * guests, each in one go. So a roster that is empty, or holds exactly the players
 * with an account, is one the first try did not finish. Any other roster must
 * hold every player as the form has them. `othersMayJoin` says that more players
 * than the form's can be there: invited by e-mail, or signed up.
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
  othersMayJoin: boolean;
}): Promise<EarlierRound<P>> {
  const { id, userId, fields, regular, guests, teeOffNow, othersMayJoin } = params;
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

  const stored: Record<string, unknown> = own.data;
  const sameRound = Object.entries(fields).every(
    ([column, sent]) =>
      NOT_COMPARED.has(column) ||
      // «Nå» is the moment of the first try.
      (teeOffNow && column === 'scheduled_tee_off_at') ||
      sameValue(column, stored[column], sent),
  );
  if (!sameRound) return { kind: 'differs' };

  const { status } = own.data;
  if (fields.status === 'scheduled' && (status === 'active' || status === 'finished')) {
    return { kind: 'started' };
  }
  if (status !== fields.status) return { kind: 'differs' };

  const rows = roster.data;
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
  const complete = guests.every(isThere) && (othersMayJoin || rows.length === regular.length + guests.length);
  return complete ? { kind: 'same', regular: [], guests: [] } : { kind: 'differs' };
}
