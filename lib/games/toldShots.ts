import 'server-only';
import type { getAdminClient } from '@/lib/supabase/admin';
import type { NotableMoment } from '@/lib/stats/achievements';
import type { FriendWorthyMoment } from '@/lib/games/friendAchievements';
import type { NotificationPayload } from '@/lib/notifications/types';

/**
 * A shot is told once. A reopened round runs the whole finish again
 * (`reopenGame` clears `finish_pipeline_at`), so each sender asks here what the
 * round has already told, and sends only the rest. A shot is known by the
 * round, the player, the kind and the hole; who got the notice does not matter,
 * so nobody hears about an old shot because they joined later. A notice the
 * recipient has hidden still counts: the row is there.
 *
 * Both reads throw when they fail, and the senders then send nothing: a missing
 * notice is better than the same one twice, the choice the finish pipeline
 * makes everywhere.
 */
type AdminClient = ReturnType<typeof getAdminClient>;

/**
 * The notices that have told a shot, per sender. Someone who heard it as one of
 * everyone and then became a friend has heard it. Not the other way: the friends'
 * notice goes out just before the one to everyone, in the same finish.
 */
const TOLD_BY = {
  friend_achievement: ['friend_achievement', 'rare_shot_shared'],
  rare_shot_shared: ['rare_shot_shared'],
} as const;

/**
 * The scorers with the shots the round has not told yet (`TOLD_BY`); a scorer
 * with none left is gone. Shots are rare, so it is one small question per shot,
 * not a read of every notice: `rare_shot_shared` has one row per user.
 */
export async function withoutToldShots<M extends FriendWorthyMoment>(
  admin: AdminClient,
  kind: keyof typeof TOLD_BY,
  gameId: string,
  scorers: ReadonlyArray<{ userId: string; moments: M[] }>,
): Promise<Array<{ userId: string; moments: M[] }>> {
  const isTold = async (playerId: string, m: M): Promise<boolean> => {
    const { data, error } = await admin
      .from('notifications')
      .select('id')
      .in('kind', TOLD_BY[kind])
      .contains('payload', {
        game_id: gameId,
        player_id: playerId,
        moments: [{ kind: m.kind, hole_number: m.holeNumber }],
      })
      .limit(1);
    if (error) throw error;
    return (data ?? []).length > 0;
  };
  const left = await Promise.all(
    scorers.map(async ({ userId, moments }) => {
      const told = await Promise.all(moments.map((m) => isTold(userId, m)));
      return { userId, moments: moments.filter((_, i) => !told[i]) };
    }),
  );
  return left.filter((s) => s.moments.length > 0);
}

type ToldMoment = NotificationPayload<'achievement_unlocked'>['moments'][number];

/** Per player: the moments their own notices about the round have told. */
export async function readToldMoments(
  admin: AdminClient,
  gameId: string,
): Promise<Map<string, ToldMoment[]>> {
  const { data, error } = await admin
    .from('notifications')
    .select('user_id, payload')
    .eq('kind', 'achievement_unlocked')
    .eq('payload->>game_id', gameId)
    .returns<{ user_id: string; payload: NotificationPayload<'achievement_unlocked'> }[]>();
  if (error) throw error;
  const told = new Map<string, ToldMoment[]>();
  for (const { user_id, payload } of data ?? []) {
    told.set(user_id, [...(told.get(user_id) ?? []), ...payload.moments]);
  }
  return told;
}

/**
 * The moments not told yet. A turkey that shares a hole with a told one is the
 * same run of birdies. A notice from before the holes were stored says only how
 * many, so that many of the kind count as told.
 */
export function untoldMoments(
  moments: readonly NotableMoment[],
  told: readonly ToldMoment[],
): NotableMoment[] {
  return moments.flatMap(({ kind, times }) => {
    const same = told.filter((t) => t.kind === kind);
    const toldHoles = new Set(same.flatMap((t) => t.hole_numbers ?? []));
    const withoutHoles = same.reduce((n, t) => n + (t.hole_numbers ? 0 : t.count), 0);
    const left = times.filter((holes) => !holes.some((h) => toldHoles.has(h))).slice(withoutHoles);
    return left.length > 0 ? [{ kind, times: left }] : [];
  });
}
