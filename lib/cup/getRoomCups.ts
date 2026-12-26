import 'server-only';
import { allSettledInBatches } from '@/lib/async/allSettledInBatches';
import { getAdminClient } from '@/lib/supabase/admin';
import type { getMyCupIds } from './myCups';
import { buildCupLive, liveProgress } from './cupLive';
import { getCupSnapshot } from './getCupSnapshot';
import { cupProgress, latestFinishedCups, splitCupsForRoom } from './cupRoomRows';

/** One cup row in the Klubbhus room, before the view builds its link and line. */
export type RoomCupRead = {
  id: string;
  name: string;
  /** #2752: the app says «Ikke startet ennå» on a draft. */
  status: 'draft' | 'active' | 'finished';
  created_by: string;
  group_id: string | null;
  /** In the roster or played a match; `false` = you only created it. */
  playing: boolean;
  /**
   * «X av N kamper spilt» from the cup snapshot; `null` = no snapshot: the
   * read failed, the cup was gone by the time it ran, or a skipped draft.
   */
  progress: { played: number; total: number } | null;
  /**
   * #3174: the same line as the app's cup room, which counts a decided match in
   * a built round while the round is played. The web's cup page does not.
   */
  liveProgress: { played: number; total: number } | null;
};

/** Each snapshot is several reads, and Home asks for all of them on every visit. */
const CUPS_AT_A_TIME = 5;

type CupStatusRow = {
  finished_at: string | null;
  id: string;
  name: string;
  status: 'draft' | 'active' | 'finished';
  created_by: string;
  group_id: string | null;
};

/**
 * The Klubbhus room's cups (#2493): every cup you are part of that is not
 * finished, with its progress, and how many are finished. Takes the answer of
 * `getMyCupIds`, which the room reads once (#2494 also needs it to tell a new
 * player).
 *
 * Status is read FIRST, so a finished cup never builds a snapshot. Each
 * snapshot is read on its own (`allSettled`): one that fails marks that cup's
 * row, not the whole section (#2490). So does a snapshot that comes back
 * empty (the cup was deleted between the two reads): the row must not say
 * «ingen kamper ennå» about a cup it could not read. A failed read of the ids
 * or the status fails the section.
 */
export async function getRoomCups(
  idsRes: Awaited<ReturnType<typeof getMyCupIds>>,
  unknownLabel: string,
  /** The app's Home says «Ikke startet ennå» on a draft, without numbers. */
  { skipDrafts = false } = {},
): Promise<
  | {
      ok: true;
      live: RoomCupRead[];
      finishedCount: number;
      /** #2752: the latest finished cups, newest first, for the app's Home. */
      recentFinished: { id: string; name: string }[];
    }
  | { ok: false }
> {
  if (!idsRes.ok) return { ok: false };
  if (idsRes.ids.length === 0) return { ok: true, live: [], finishedCount: 0, recentFinished: [] };

  // Service role. Gate: `idsRes.ids` are the viewer's own cup rows
  // (`getMyCupIds`). A club cup's participant who is not a club member cannot
  // read the cup under RLS, so the request client would drop it (same authz
  // shape as /admin/cup).
  const { data, error } = await getAdminClient()
    .from('tournaments')
    .select('id, name, status, created_by, group_id, finished_at')
    .in('id', idsRes.ids)
    .order('created_at', { ascending: false })
    .returns<CupStatusRow[]>();
  if (error || !data) {
    console.error('[getRoomCups] status', error);
    return { ok: false };
  }

  const { live, finishedCount } = splitCupsForRoom(data);
  // Service role inside `getCupSnapshot`. Gate: the same own cup ids, and only
  // the ones that are not finished.
  const snapshots = await allSettledInBatches(
    live,
    async (cup) => (skipDrafts && cup.status === 'draft' ? null : getCupSnapshot(cup.id, unknownLabel)),
    CUPS_AT_A_TIME,
  );
  const playing = new Set(idsRes.playing);
  return {
    ok: true,
    finishedCount,
    recentFinished: latestFinishedCups(data),
    live: live.map((cup, i) => {
      const snap = snapshots[i];
      if (snap.status === 'rejected') console.error('[getRoomCups] snapshot', cup.id, snap.reason);
      const snapshot = snap.status === 'fulfilled' ? snap.value : null;
      return {
        id: cup.id,
        name: cup.name,
        status: cup.status,
        created_by: cup.created_by,
        group_id: cup.group_id,
        playing: playing.has(cup.id),
        progress: snapshot ? cupProgress(snapshot.leaderboard) : null,
        liveProgress: snapshot ? liveProgress(buildCupLive(snapshot, { userId: '', unknownLabel })) : null,
      };
    }),
  };
}
