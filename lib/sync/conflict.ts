import type { ConflictRecord, LocalScore } from './db';

export interface ConflictInput {
  localClientUpdatedAt: string; // ISO timestamp
  serverClientUpdatedAt: string;
}

export type ConflictResolution = 'local-wins' | 'server-wins' | 'equal';

/**
 * The `scores` columns a client pulls to merge server rows into its local
 * store: the web catch-up (`catchUp.ts`) and the app seed
 * (`native/app/src/data/seedScores.ts`) read the same shape. Kept as a
 * literal type (no `: string`) so supabase-js still infers the row type at
 * every `.select(SERVER_SCORE_COLUMNS)`.
 */
export const SERVER_SCORE_COLUMNS =
  'game_id, user_id, hole_number, strokes, putts, entered_by, client_updated_at, updated_at';

/**
 * Compares INSTANTS, not strings (#2211). The local stamp comes from
 * `toISOString()` (`…:00.123Z`); PostgREST echoes timestamptz as
 * `…:00.123+00:00` (or `…:00+00:00` on whole seconds). As strings 'Z' and '.'
 * sort after '+', so the same instant read as 'local-wins'. An unparseable
 * stamp compares false both ways and lands on 'equal', like null always did.
 */
export function resolveConflict(input: ConflictInput): ConflictResolution {
  const local = Date.parse(input.localClientUpdatedAt);
  const server = Date.parse(input.serverClientUpdatedAt);
  if (local > server) return 'local-wins';
  if (local < server) return 'server-wins';
  return 'equal';
}

export interface ConflictRecordInput {
  /** The local row about to be replaced by a server value. */
  existing: LocalScore;
  /** Strokes on the incoming server row. */
  incomingStrokes: number | null;
  /** Who is logged in on THIS device; null when the session lookup failed. */
  currentUserId: string | null;
}

/**
 * The one home for "does this overwrite deserve a notice?" (#1611).
 *
 * Both paths that let a server value replace a local one call this: the drain
 * (`syncWorker`, the offline case) and the server→local merge
 * (`mergeServerScore`, realtime / catch-up / hole seed). The rule used to live
 * only in the drain, so the online case overwrote in silence — a second copy
 * of the comparison is exactly the bug, so it gets one definition (trap 4).
 *
 * Two conditions, both inherited unchanged from #688/#1368:
 * - strokes actually differ (a putts-only change is not worth a notice), and
 * - the number being replaced was typed on THIS device. That is
 *   `enteredBy === currentUserId`, not `enteredBy === userId`: keeping score
 *   for a flight-mate (marker role) writes rows with enteredBy = you and
 *   userId = the mate, so the old comparison never matched and the mate's
 *   device could wipe your number in silence. Without a session we cannot
 *   tell who "you" are, so we keep the pre-#1368 proxy — it only ever matches
 *   a player's own rows, which is also why such a record is own-score.
 */
export function conflictRecordFor({
  existing,
  incomingStrokes,
  currentUserId,
}: ConflictRecordInput): ConflictRecord | null {
  const strokesChanged = existing.strokes !== incomingStrokes;
  const enteredOnThisDevice =
    currentUserId != null
      ? existing.enteredBy === currentUserId
      : existing.enteredBy === existing.userId;

  if (!strokesChanged || !enteredOnThisDevice) return null;
  return recordOf({ existing, incomingStrokes, currentUserId });
}

function recordOf({ existing, incomingStrokes, currentUserId }: ConflictRecordInput): ConflictRecord {
  return {
    id: existing.id,
    gameId: existing.gameId,
    userId: existing.userId,
    holeNumber: existing.holeNumber,
    localStrokes: existing.strokes,
    serverStrokes: incomingStrokes,
    resolvedAt: new Date().toISOString(),
    forOwnScore: currentUserId == null || existing.userId === currentUserId,
  };
}

/**
 * The notice when a locked card refused a stroke from the queue. A stroke in the
 * queue was typed on this phone, so `entered_by` is not asked. Null when the card
 * already has the same number.
 */
export function lockedNotice(input: ConflictRecordInput, locked: 'closed' | 'withdrawn'): ConflictRecord | null {
  return input.existing.strokes === input.incomingStrokes ? null : { ...recordOf(input), locked };
}

/**
 * A notice says what the server has now, so it follows when a merge brings a newer
 * number. The new record, `'over'` when the server got the number the player typed,
 * or null when the merge does not concern `stored`. A number typed here since
 * (`typedSince`: the hole waits in the queue, or `existing` differs from the
 * notice) is a new loss: `fresh` is its notice. Did the server get that number, the
 * old notice is over too.
 */
export function noticeAfterMerge(
  stored: ConflictRecord | undefined,
  fresh: ConflictRecord | null,
  existing: LocalScore | undefined,
  incomingStrokes: number | null,
  typedSince: boolean,
): ConflictRecord | 'over' | null {
  if (stored && typedSince && existing?.strokes === incomingStrokes) return 'over';
  if (!stored || typedSince || (existing?.strokes ?? null) !== stored.serverStrokes) return fresh;
  return stored.localStrokes === incomingStrokes ? 'over' : { ...stored, serverStrokes: incomingStrokes };
}
