import 'server-only';
import { getAdminClient } from '@/lib/supabase/admin';
import { readInChunks } from '@/lib/notifications/inboxReads';
import { readFriendIds } from './getFriendIds';
import type { PlayerOption } from '@/app/[locale]/admin/games/new/GameForm';

type FriendUserRow = {
  id: string;
  name: string | null;
  nickname: string | null;
  hcp_index: number | string;
  profile_completed_at: string | null;
  gender: 'mens' | 'ladies' | null;
  level: 'junior' | 'normal' | 'senior';
};

/**
 * Vennene til en bruker som `PlayerOption`-rader for kompis-hurtig-legg-til i
 * opprett-veiviseren (#369). Bare godkjente vennskap: en ubesvart forespørsel
 * gir verken plass i lista eller innsyn i handicap, og databasen slipper
 * heller ikke personen inn på rosteret (`is_invite_eligible`, 0252).
 * Admin-client fordi users-RLS
 * skjuler relasjoner du aldri har delt et spill med for en vanlig bruker — uten
 * dette ville de ikke vært i veiviserens spiller-liste. Ingen e-post (samme
 * personvern som #435).
 *
 * Throws when a read fails, so the page shows the error screen: an empty list means
 * «no friends yet», and the wizard drops players it cannot find from a saved draft.
 * The ids go in slices, since one address cannot hold a long list.
 */
export async function getFriendPlayerOptions(
  userId: string,
): Promise<PlayerOption[]> {
  const connectionIds = await readFriendIds(userId);
  if (connectionIds.length === 0) return [];

  const admin = getAdminClient();
  const users = await readInChunks(connectionIds, (slice) =>
    admin
      .from('users')
      .select('id, name, nickname, hcp_index, profile_completed_at, gender, level')
      .in('id', slice)
      .returns<FriendUserRow[]>(),
  );

  return users.map((u) => ({
    id: u.id,
    name: u.name,
    nickname: u.nickname ?? null,
    hcp_index: Number(u.hcp_index),
    pending: u.profile_completed_at === null,
    gender: u.gender,
    level: u.level,
  }));
}
