import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '@/lib/database.types';

export type TeeRemovalPlan =
  | { ok: true; hardDelete: string[]; archive: string[] }
  | { ok: false };

/**
 * Which saved tees a course save removes, and how (#3104 B4). A tee that is
 * active on the course but missing from the form is removed: hard-deleted when
 * no round uses it, archived (`archived_at`) when one does — as the round's
 * tee or, #3105, as one player's own tee — so the history of those rounds
 * keeps its tee. Archived tees are already out of the form and
 * are left alone, so a save never «removes» them again. So are proposed tees
 * (#3104 19.12, 0268): a round may already play one, and its own proposal
 * decides it, so neither another proposal's approval nor a save removes it.
 *
 * The one home of the split: the admin's edit, the creator's own fix and the
 * approval of a proposal all pass its two lists to `update_course_with_layout`
 * (or `approve_course_proposal`). `client` reads as the caller; an admin sees
 * every round, and on an unfixed course every round is the creator's own
 * (0265 fixes the course the moment someone else plays it).
 *
 * A failed read is `{ ok: false }`; the caller answers `db_load`.
 */
export async function planTeeRemovals(
  client: SupabaseClient<Database>,
  courseId: string,
  keptTeeIds: ReadonlyArray<string>,
): Promise<TeeRemovalPlan> {
  const { data: existingTees, error: existingTeesError } = await client
    .from('tee_boxes')
    .select('id')
    .eq('course_id', courseId)
    .is('archived_at', null)
    .is('proposed_at', null);
  if (existingTeesError) {
    console.error('[planTeeRemovals] existing tees read failed', existingTeesError);
    return { ok: false };
  }

  const kept = new Set(keptTeeIds);
  const toRemove = (existingTees ?? []).map((t) => t.id).filter((id) => !kept.has(id));
  if (toRemove.length === 0) return { ok: true, hardDelete: [], archive: [] };

  // #3105: a player's own tee (game_players.tee_box_id) is in use too. A
  // hard delete would send the player back to the round's tee without a word
  // (the FK sets it null), or fail on the tee guard once the round has started.
  const [gameRefs, playerRefs] = await Promise.all([
    client.from('games').select('tee_box_id').in('tee_box_id', toRemove),
    client.from('game_players').select('tee_box_id').in('tee_box_id', toRemove),
  ]);
  if (gameRefs.error || playerRefs.error) {
    console.error('[planTeeRemovals] tee refs read failed', gameRefs.error ?? playerRefs.error);
    return { ok: false };
  }
  const inUse = new Set(
    [...(gameRefs.data ?? []), ...(playerRefs.data ?? [])]
      .map((r) => r.tee_box_id)
      .filter((id): id is string => id !== null),
  );
  return {
    ok: true,
    hardDelete: toRemove.filter((id) => !inUse.has(id)),
    archive: toRemove.filter((id) => inUse.has(id)),
  };
}
