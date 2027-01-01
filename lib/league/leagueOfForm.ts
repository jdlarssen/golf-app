import { isDeepStrictEqual } from 'node:util';
import type { getServerClient } from '@/lib/supabase/server';
import type { TablesInsert } from '@/lib/database.types';
import type { GeneratedRoundWindow } from './generateRounds';

/**
 * One press gives one league. The id comes from the form and is the same for every
 * try, so a try can find a league that is there already. These are the questions it
 * asks then.
 */
type ServerClient = Awaited<ReturnType<typeof getServerClient>>;

export type LeagueForm = {
  fields: Omit<TablesInsert<'leagues'>, 'id' | 'created_by' | 'join_code'>;
  windows: GeneratedRoundWindow[];
  playerIds: string[];
};

export type LeagueNow = NonNullable<Awaited<ReturnType<typeof readOwnLeague>>>;

/** The league as it is now. Null when it is not theirs, is gone, or cannot be read. */
export async function readOwnLeague(supabase: ServerClient, id: string, userId: string) {
  const { data, error } = await supabase
    .from('leagues')
    .select(
      'name, season_start, season_end, format, scoring, standings_model, missed_round_policy, penalty_kind, penalty_fixed_over_par, best_n_count, course_scope, course_id, tee_box_id, group_id, is_simulator, sim_settings, hcp_allowance_pct, hcp_max_strokes, status, league_rounds(sequence, opens_at, closes_at), league_players(user_id)',
    )
    .eq('id', id)
    .eq('created_by', userId)
    .maybeSingle();
  if (error) console.error('[league] read of the league of the form failed', { id, error });
  if (!data) return null;
  const { status, league_rounds: rounds, league_players: players, ...fields } = data;
  return { status, fields, rounds, playerIds: players.map((p) => p.user_id) };
}

/** A draft without rounds and players: nobody has built on it yet. */
export function isBareDraft(league: LeagueNow): boolean {
  return league.status === 'draft' && league.rounds.length === 0 && league.playerIds.length === 0;
}

/** Everything the league has is what the form says. It may still lack rounds or players. */
export function agreesWithForm(league: LeagueNow, form: LeagueForm): boolean {
  const times = (rounds: GeneratedRoundWindow[]) =>
    new Map(rounds.map((r) => [r.sequence, [Date.parse(r.opens_at), Date.parse(r.closes_at)]]));
  return (
    league.status === 'draft' &&
    isDeepStrictEqual(league.fields, form.fields) &&
    (league.rounds.length === 0 || isDeepStrictEqual(times(league.rounds), times(form.windows))) &&
    (league.playerIds.length === 0 || isDeepStrictEqual(new Set(league.playerIds), new Set(form.playerIds)))
  );
}

/** The form has rounds or players, and the league has none of them. */
export function lacksFromForm(league: LeagueNow, form: LeagueForm): boolean {
  return (
    (league.rounds.length === 0 && form.windows.length > 0) ||
    (league.playerIds.length === 0 && form.playerIds.length > 0)
  );
}
