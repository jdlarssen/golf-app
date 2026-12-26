import 'server-only';
import { getAdminClient } from '@/lib/supabase/admin';
import { selectAllRowsResult } from '@/lib/supabase/selectAllRows';
import { readFriendIds } from '@/lib/friends/getFriendIds';
import { getBlockedPairIds } from '@/lib/moderation/blockedPairs';
import { formatPublicName } from '@/lib/names/formatPublicName';
import { notify } from '@/lib/notifications/notify';
import type { NotificationPayload } from '@/lib/notifications/types';
import { BOARD_USER_COLUMNS, leftOffTheBoards, type BoardUser } from '@/lib/stats/boardPlayers';
import { getRareShotOptOuts } from '@/lib/stats/rareShotOptOuts';
import { readBragRound } from '@/lib/games/notifyAchievementUnlocks';
import { readLeague } from '@/lib/games/notifyFriendsOfAchievements';
import {
  achievementRecipients,
  rareShotMoments,
  rareShotRecipients,
} from '@/lib/games/friendAchievements';
import { withoutToldShots } from '@/lib/games/toldShots';

const LOG = '[notifyEveryoneOfRareShots]';

/**
 * At most this many `notify` calls run at once. A notice to everyone is one
 * insert, one read and one push per user, and the list grows with Tørny (the
 * «Observert» finding from #2800: no limit at all).
 */
export const RARE_SHOT_NOTIFY_CONCURRENCY = 10;

type ScorerRow = BoardUser & { id: string; name: string | null; nickname: string | null };
/** The public name and who stands on the boards; never the private columns (#2207). */
const SCORER_COLUMNS = `id, name, nickname, ${BOARD_USER_COLUMNS}`;

/**
 * Best-effort (#2894): when a game is finished, tells everyone in Tørny about
 * each player's gross hole-in-one and albatross (`rareShotMoments`, the same
 * shots as Æreslista). One `rare_shot_shared` notice per player per recipient,
 * with every such hole of the round in it; who gets one is
 * `rareShotRecipients`. Inbox and push only, no mail. The name is the public
 * form («Marte L.»).
 *
 * Nothing is told about a player who turned off «Del sjeldne slag med alle»
 * (`share_rare_shots`), or who is a guest or deleted (`leftOffTheBoards`).
 *
 * A round finished again tells only the shots it has not told
 * (`withoutToldShots`).
 *
 * Runs once per finish, inside the finish pipeline's claim, as the last step of
 * the tail (after the weekly repeat). It never throws and fails closed: a failed
 * read of the opt-outs, the earlier notices, the players, the league or the user list sends
 * nothing, and a failed read of one player's friends or blocks costs only that
 * player's notices. One failed `notify` never stops the others. Returns the
 * number of `notify` calls that did not throw.
 */
export async function notifyEveryoneOfRareShots(gameId: string): Promise<number> {
  try {
    const round = await readBragRound(gameId, 'notifyEveryoneOfRareShots');
    if (!round) return 0;

    const game = { mode: round.game.game_mode, derived: round.game.source_game_id != null };
    const scorers = round.players
      .map((p) => ({ userId: p.userId, moments: rareShotMoments(p.holes, game) }))
      .filter((p) => p.moments.length > 0);
    if (scorers.length === 0) return 0;

    // Throws on a failed read: nobody is shared before we know who said no.
    const optOuts = await getRareShotOptOuts();
    const willing = scorers.filter((s) => !optOuts.has(s.userId));
    if (willing.length === 0) return 0;

    const admin = getAdminClient();
    const sharing = await withoutToldShots(admin, 'rare_shot_shared', gameId, willing);
    if (sharing.length === 0) return 0;
    const [courseRes, scorersRes, league, everyoneRes] = await Promise.all([
      admin
        .from('courses')
        .select('name')
        .eq('id', round.game.course_id)
        .maybeSingle<{ name: string }>(),
      admin
        .from('users')
        .select(SCORER_COLUMNS)
        .in(
          'id',
          sharing.map((s) => s.userId),
        )
        .returns<ScorerRow[]>(),
      readLeague(admin, round.game.league_round_id),
      selectAllRowsResult(
        (from, to) =>
          admin
            .from('users')
            .select('id')
            .eq('is_guest', false)
            .is('deleted_at', null)
            .order('id')
            .range(from, to)
            .returns<{ id: string }[]>(),
        'notifyEveryoneOfRareShots users',
      ),
    ]);
    // A missing course only costs the card its course (#583).
    if (courseRes.error) console.error(`${LOG} course fetch failed`, { gameId, error: courseRes.error });
    if (scorersRes.error) {
      console.error(`${LOG} players fetch failed`, { gameId, error: scorersRes.error });
      return 0;
    }
    if (everyoneRes.data === null) {
      console.error(`${LOG} users fetch failed`, { gameId, error: everyoneRes.error });
      return 0;
    }
    const courseName = courseRes.data?.name?.trim() || null;
    const scorerById = new Map((scorersRes.data ?? []).map((u) => [u.id, u]));
    const everyoneIds = everyoneRes.data.map((u) => u.id);

    const perScorer = await Promise.allSettled(
      sharing.map(async (scorer) => {
        const user = scorerById.get(scorer.userId);
        if (!user || leftOffTheBoards(user)) return [];
        // Both throw: without them we cannot tell who already hears it or who
        // must not, so that player's notices are not sent.
        const [friendIds, blockedIds] = await Promise.all([
          readFriendIds(scorer.userId),
          getBlockedPairIds(scorer.userId),
        ]);
        const friendRecipientIds = achievementRecipients({
          playerId: scorer.userId,
          leagueMemberIds: league?.memberIds ?? null,
          friendIds,
          gamePlayerIds: round.rosterIds,
        }).map((r) => r.userId);
        const payload: NotificationPayload<'rare_shot_shared'> = {
          game_id: gameId,
          player_id: scorer.userId,
          player_name: formatPublicName(user),
          course_name: courseName,
          moments: scorer.moments.map((m) => ({ kind: m.kind, hole_number: m.holeNumber })),
        };
        return rareShotRecipients({
          playerId: scorer.userId,
          everyoneIds,
          gamePlayerIds: round.rosterIds,
          friendRecipientIds,
          blockedIds,
        }).map((userId) => ({ userId, payload }));
      }),
    );

    const sends: Array<{ userId: string; payload: NotificationPayload<'rare_shot_shared'> }> = [];
    for (const r of perScorer) {
      if (r.status === 'fulfilled') sends.push(...r.value);
      else console.error(`${LOG} recipients failed`, { gameId, reason: r.reason });
    }

    const results = await settleWithLimit(
      sends.map(({ userId, payload }) => () => notify({ userId, kind: 'rare_shot_shared', payload })),
      RARE_SHOT_NOTIFY_CONCURRENCY,
    );
    let sent = 0;
    for (const r of results) {
      if (r.status === 'fulfilled') sent += 1;
      else console.error(`${LOG} notify failed`, { gameId, reason: r.reason });
    }
    return sent;
  } catch (err) {
    console.error(`${LOG} failed`, { gameId, err });
    return 0;
  }
}

/** `Promise.allSettled` over `tasks`, with at most `limit` running at once. */
async function settleWithLimit<T>(
  tasks: ReadonlyArray<() => Promise<T>>,
  limit: number,
): Promise<PromiseSettledResult<T>[]> {
  const results: PromiseSettledResult<T>[] = new Array(tasks.length);
  let next = 0;
  const worker = async () => {
    while (next < tasks.length) {
      const i = next++;
      try {
        results[i] = { status: 'fulfilled', value: await tasks[i]() };
      } catch (reason) {
        results[i] = { status: 'rejected', reason };
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, tasks.length) }, worker));
  return results;
}
