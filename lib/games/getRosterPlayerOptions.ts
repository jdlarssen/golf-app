import 'server-only';
import { getAdminClient } from '@/lib/supabase/admin';
import type { PlayerOption } from '@/app/[locale]/admin/games/new/GameForm';

type RosterUserRow = {
  id: string;
  name: string | null;
  nickname: string | null;
  hcp_index: number | string;
  profile_completed_at: string | null;
  gender: 'mens' | 'ladies' | null;
  level: 'junior' | 'normal' | 'senior';
  is_guest: boolean;
};

/**
 * #2210 — the users on a game's roster as `PlayerOption` rows, for the
 * creator's edit page (`/games/[id]/rediger`).
 *
 * The page's own options list holds the creator's co-players
 * (`getNewGameFormData`, from `getCoPlayerIds`), and an organiser who does not
 * play in their own game is no co-player of its players. Before 0263 users-RLS
 * hid their rows as well. Such an organiser saw none of the players:
 * best ball with finished teams crashed, and the other formats had invisible
 * players who got the men's tee on save.
 *
 * Service-role, for exactly the ids passed in. The caller is responsible for
 * the gate: the route runs `requireAdminOrCreator`, and the ids come from the
 * game's own `game_players`, which the creator can already read (0160). The
 * columns are the ones users-RLS shows the organiser of the game (0263), and
 * no e-mail (#435). `deleted_at` is not filtered: 0174 removes
 * anonymised users from rosters that have not started.
 *
 * Throws on a failed read — the page's error boundary is the right answer,
 * not a form with silently missing players.
 */
export async function getRosterPlayerOptions(
  userIds: string[],
): Promise<PlayerOption[]> {
  if (userIds.length === 0) return [];

  const { data, error } = await getAdminClient()
    .from('users')
    .select(
      'id, name, nickname, hcp_index, profile_completed_at, gender, level, is_guest',
    )
    .in('id', userIds)
    .returns<RosterUserRow[]>();
  if (error) {
    console.error('[getRosterPlayerOptions] lookup failed', error);
    throw error;
  }

  return (data ?? []).map((u) => ({
    id: u.id,
    name: u.name,
    nickname: u.nickname ?? null,
    hcp_index: Number(u.hcp_index),
    pending: u.profile_completed_at === null,
    gender: u.gender,
    level: u.level,
    isGuest: u.is_guest,
  }));
}

/**
 * #2210: the picker's options with every rostered player in them. The options
 * the caller already has come first; roster users missing from them (people
 * an organiser who does not play cannot see under RLS) are added after, read
 * by `getRosterPlayerOptions`. Same gate rule as above: the ids come from the
 * game's own `game_players`.
 */
export async function withRosterPlayerOptions<P extends { id: string }>(
  players: P[],
  rosterUserIds: string[],
): Promise<(P | PlayerOption)[]> {
  const knownIds = new Set(players.map((p) => p.id));
  const missingIds = rosterUserIds.filter((id) => !knownIds.has(id));
  const rosterOptions = await getRosterPlayerOptions(missingIds);
  return [...players, ...rosterOptions.filter((p) => !knownIds.has(p.id))];
}
