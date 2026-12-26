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
 * - the number being replaced was typed on THIS device: the row says so
 *   (`typedHere`). A row from before that field falls back to
 *   `enteredBy === currentUserId`, and without a session to the pre-#1368 proxy
 *   `enteredBy === userId`, which only ever matches a player's own rows.
 */
export function conflictRecordFor({
  existing,
  incomingStrokes,
  currentUserId,
}: ConflictRecordInput): ConflictRecord | null {
  const strokesChanged = existing.strokes !== incomingStrokes;
  const enteredOnThisDevice =
    existing.typedHere ??
    (currentUserId != null
      ? existing.enteredBy === currentUserId
      : existing.enteredBy === existing.userId);

  if (!strokesChanged || !enteredOnThisDevice) return null;
  return recordOf({ existing, incomingStrokes, currentUserId });
}

/** Who holds this phone. A lost session does not hide it when the number was typed here. */
export function readerOf({ existing, currentUserId }: Pick<ConflictRecordInput, 'existing' | 'currentUserId'>): string | null {
  return currentUserId ?? (existing.typedHere ? existing.enteredBy : null);
}

function recordOf({ existing, incomingStrokes, currentUserId }: ConflictRecordInput): ConflictRecord {
  const reader = readerOf({ existing, currentUserId });
  return {
    id: existing.id,
    gameId: existing.gameId,
    userId: existing.userId,
    holeNumber: existing.holeNumber,
    localStrokes: existing.strokes,
    serverStrokes: incomingStrokes,
    resolvedAt: new Date().toISOString(),
    forOwnScore: reader == null || existing.userId === reader,
  };
}

/**
 * The notice when a locked card refused a stroke from the queue. A stroke in the
 * queue was typed on this phone, so `entered_by` is not asked. Null when the card
 * already has the same number, or when only the putts were typed.
 */
export function lockedNotice(input: ConflictRecordInput, locked: 'closed' | 'withdrawn'): ConflictRecord | null {
  const mine = input.existing.typedHere !== false && input.existing.strokes !== input.incomingStrokes;
  return mine ? { ...recordOf(input), locked } : null;
}

/**
 * A notice says what the server has now, so it follows when a merge brings a newer
 * number. The new record, `'over'` when the server got the number the player typed,
 * or null when the merge does not concern `stored`. A number typed here since (the
 * hole waits in the queue with more than putts, or `existing` differs from the
 * notice) is a new loss: `fresh` is its notice. Did the server get that number, the
 * old notice is over too.
 */
export function noticeAfterMerge(
  stored: ConflictRecord | undefined,
  fresh: ConflictRecord | null,
  existing: LocalScore | undefined,
  incomingStrokes: number | null,
  waiting: boolean,
): ConflictRecord | 'over' | null {
  const typedSince = waiting && existing?.typedHere !== false;
  if (stored && typedSince && existing?.strokes === incomingStrokes) return 'over';
  if (!stored || typedSince || (existing?.strokes ?? null) !== stored.serverStrokes) return fresh;
  return stored.localStrokes === incomingStrokes ? 'over' : { ...stored, serverStrokes: incomingStrokes };
}

/** The row's mark after the server's number: it follows the number the player typed. `notice` is `noticeAfterMerge`'s answer. */
export function typedHereAfter(existing: LocalScore | undefined, strokes: number | null, notice: ConflictRecord | 'over' | null): boolean | undefined {
  return existing?.strokes === strokes ? existing.typedHere : notice === 'over';
}
