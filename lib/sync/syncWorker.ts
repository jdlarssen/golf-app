import {
  localDb,
  type ConflictRecord,
  type LocalScore,
  type LocalTeeShot,
  type SyncQueueItem,
  type TeeShotQueueItem,
} from './db';
import { getBrowserClient } from '@/lib/supabase/client';
import {
  isFutureClockError,
  isLockedCardError,
  lastErrorAfter,
  REFUSED_TEE_SHOT_ERROR,
  REFUSED_WRITE_ERROR,
  syncRetryDecision,
} from './classifyError';
import { SERVER_TEE_SHOT_COLUMNS } from './writeTeeShot';
import { currentDeviceUserId } from './currentUser';
import { isOwnerWipeBlocked } from './ownerWipeBlock';
import { interpretScoreReply, interpretUpsertReply } from './upsertReply';
import { lockedNotice, noticeAfterMerge, typedHereAfter } from './conflict';
import { isConfirmedLock, isTeamDelivery, LOCK_STATE_COLUMNS, type LockStateRow } from './lockedCard';
import { isOwnTeam, noticeForReplacedStroke, noticeForTeamDelivery } from './teamDelivered';

let inFlight = false;
// #2211: a call that lands while a drain is running used to return empty and
// leave its item to the next 30 s tick. Remember it and run once more.
let rerunRequested = false;

type DrainCounts = {
  pushed: number;
  rejected: number;
  errored: number;
  abandoned: number;
};

// K11-3 (#3042): when the last pass over the queue finished (ms). The early
// replies below (a drain already running, the owner-switch block) leave it, so
// a time after X proves every item had one more try after X. The app has the
// same signal (`getLastDrain`).
let lastDrainAt: number | null = null;

export function getLastDrainAt(): number | null {
  return lastDrainAt;
}

export async function drainQueue(): Promise<DrainCounts> {
  if (inFlight) {
    rerunRequested = true;
    return { pushed: 0, rejected: 0, errored: 0, abandoned: 0 };
  }
  // #1959: the owner-switch wipe failed — the queue is the previous user's.
  if (isOwnerWipeBlocked()) {
    return { pushed: 0, rejected: 0, errored: 0, abandoned: 0 };
  }
  inFlight = true;
  try {
    const counts = await drainOnce();
    lastDrainAt = Date.now();
    return counts;
  } catch (err: unknown) {
    // Audit 20.11 (p18): every caller fires this and forgets it (triggers,
    // the retry button, the hole and submit screens). A failing local read
    // (IndexedDB closed, quota) used to surface as an unhandled rejection —
    // and left the retry button disabled. Log it; the queue is untouched, so
    // the next trigger simply tries again.
    console.error('[sync] drain failed', err);
    return { pushed: 0, rejected: 0, errored: 0, abandoned: 0 };
  } finally {
    inFlight = false;
    if (rerunRequested) {
      rerunRequested = false;
      void drainQueue();
    }
  }
}

/** One pass over both queues; `drainQueue` owns the in-flight guard and the catch. */
async function drainOnce(): Promise<DrainCounts> {
  const queue = await localDb.syncQueue.orderBy('createdAt').toArray();
  // #2580: tee shots drain after the strokes, with the same rules.
  const teeShotQueue = await localDb.teeShotQueue.orderBy('createdAt').toArray();
  if (queue.length === 0 && teeShotQueue.length === 0)
    return { pushed: 0, rejected: 0, errored: 0, abandoned: 0 };

  const supabase = getBrowserClient();

  // #1368: who is logged in on THIS device. Read once per drain — the
  // conflict gate below needs it for every item.
  const currentUserId = await currentDeviceUserId();

  let pushed = 0;
  let rejected = 0;
  let errored = 0;
  let abandoned = 0;
  const settled = { abandoned: 0, 'server-wins': 0, errored: 0, 'edited-mid-flight': 0 };

  for (const listed of queue) {
    // Read again when its turn comes, and after the score: a merge may have replaced
    // the hole since the queue was listed, and took the item out in the same step.
    // The number is then another phone's, and must not be settled as typed here.
    const score = await localDb.scores.get(listed.scoreId);
    const item = await localDb.syncQueue.get(listed.id);
    if (!item) continue;

    // Quarantined (#668): a permanently-failing item we already gave up on.
    // Skip it so it never re-enters the retry loop; it stays in the queue as
    // a record of failure that SyncBanner surfaces to the player.
    if (item.abandonedAt) continue;

    if (!score) {
      // The hole may have been typed between the two reads above.
      await localDb.transaction('rw', localDb.scores, localDb.syncQueue, async () => {
        if (!(await localDb.scores.get(item.scoreId))) await localDb.syncQueue.delete(item.id);
      });
      continue;
    }

    const { data, error } = await supabase.rpc('upsert_score_if_newer', {
      p_game_id: score.gameId,
      p_user_id: score.userId,
      p_hole_number: score.holeNumber,
      // scores.strokes is a nullable column; null is a valid score-clear value.
      // Generated RPC arg type is non-null so we cast.
      p_strokes: score.strokes as number,
      p_entered_by: score.enteredBy,
      p_client_updated_at: score.clientUpdatedAt,
      // #939: putts rides the same LWW row. Cast like p_strokes — null/undefined
      // are both valid (the RPC param defaults to null). Always send the current
      // value so a stroke-only edit never nulls a stored putt count.
      p_putts: (score.putts ?? null) as number,
    });

    if (error) {
      // K11-1 (#3042): the phone's clock runs more than 5 minutes fast, and
      // 0109 refused the update. Waiting for real time to catch up kept the
      // stroke (and «Lever») stuck; restamp it with the server's time and send
      // it once more. Nothing to restamp from → retry as before.
      if (
        isFutureClockError(error.message) &&
        (await restampFromServer(item, score, error.message))
      ) {
        rerunRequested = true;
        errored++;
        continue;
      }
      // #668: a stuck item used to retry forever. Cap ONLY explicitly
      // permanent failures (RLS / constraint / malformed) — transient
      // network / auth / rate-limit / unknown errors keep retrying so a
      // genuinely-entered stroke is never dropped because the player was
      // offline.
      const decision = syncRetryDecision({
        attemptCount: item.attemptCount,
        errorMessage: error.message,
      });
      // #2211: a locked card (the INSERT's RLS violation, or the 0148
      // finished-game guard on an UPDATE) settles instead of just parking.
      if (decision === 'abandon' && isLockedCardError(error.message)) {
        settled[await settleLockedRefusal(
          item,
          score,
          error.message,
          currentUserId,
        )]++;
        continue;
      }
      const marked = await markScoreItemIfUnchanged(item, score, {
        attemptCount: item.attemptCount + 1,
        lastError: lastErrorAfter(item.lastError, error.message),
        ...(decision === 'abandon' ? { abandonedAt: new Date().toISOString() } : {}),
      });
      if (!marked) continue;
      if (decision === 'abandon') abandoned++;
      else errored++;
      continue;
    }

    const row = Array.isArray(data) ? data[0] : data;
    const reply = interpretScoreReply(row, score);

    // #2211: the card is locked (submitted / withdrawn / round not active).
    // RLS filtered the UPDATE to 0 rows and the RPC answered an all-NULL
    // row with no error — this used to be dequeued as success, and the
    // phone kept a number the server never took.
    if (reply === 'refused') {
      settled[await settleLockedRefusal(
        item,
        score,
        REFUSED_WRITE_ERROR,
        currentUserId,
      )]++;
      continue;
    }

    // Asked before the transaction: it may need the network.
    const conflict =
      reply === 'server-wins'
        ? await noticeForReplacedStroke(supabase, {
            existing: score,
            incomingStrokes: row.strokes,
            serverStamp: row.client_updated_at,
            currentUserId,
          })
        : null;

    // #1457: alt etter RPC-en skjer i én transaksjon MED ferskhets-sjekk.
    // Spilleren kan ha tastet videre på samme felt mens RPC-en var i lufta —
    // da har writeScore re-putt kø-elementet (samme id) for den NYERE
    // verdien. Uten sjekken slettet dequeue-en det nye elementet ubetinget,
    // køen så tom ut, og databasen beholdt mellomverdien til neste tasting.
    // Endret rad → rør ingenting; neste drain laster opp sluttverdien.
    const outcome = await localDb.transaction(
      'rw',
      localDb.scores,
      localDb.syncQueue,
      localDb.conflicts,
      async () => {
        const current = await localDb.scores.get(item.scoreId);
        if (!current || current.clientUpdatedAt !== score.clientUpdatedAt) {
          return 'edited-mid-flight' as const;
        }

        // #3174: a stroke entered on this phone is saved, so an older notice about
        // the hole is over. Is the item gone from the queue, the catch-up put
        // another phone's number here meanwhile, and its notice is unread.
        // Only the putts were typed: the notice is about the strokes, and stands.
        if (reply !== 'server-wins' && score.typedHere !== false && (await localDb.syncQueue.get(item.id))) {
          await localDb.conflicts.delete(item.scoreId);
        }

        if (reply === 'applied') {
          await localDb.scores.update(item.scoreId, {
            serverUpdatedAt: row.updated_at,
            // K11-1 (#3042): keep the stamp the server stored. It differs from
            // ours when 0251 replaced a far-future stamp with now(); keeping
            // ours would make every later, real correction look older.
            clientUpdatedAt: row.client_updated_at ?? current.clientUpdatedAt,
          });
          await localDb.syncQueue.delete(item.id);
          return 'applied' as const;
        }

        // The server kept a newer-or-equal entry (`interpretUpsertReply`):
        //
        // - 'server-wins': overwrite local with the server row (genuine LWW).
        // - 'kept-local': the same instant and number — the echo of a write that already
        //   landed but whose reply was lost, or a second tab draining the
        //   same item. Keep local, just dequeue.
        //
        // When server genuinely wins AND the local score was entered on this
        // device AND strokes actually differ, write a ConflictRecord so
        // SyncBanner can surface the silent overwrite (#688 Part 2).
        if (reply === 'server-wins') {
          const typedHere = await settleNotice(score, conflict, row.strokes);

          await localDb.scores.update(item.scoreId, {
            strokes: row.strokes,
            // #939: keep putts in sync with the server-wins row so a later
            // local edit merges the authoritative putt count, not a stale one.
            putts: row.putts ?? null,
            enteredBy: row.entered_by ?? current.enteredBy,
            clientUpdatedAt: row.client_updated_at,
            serverUpdatedAt: row.updated_at,
            typedHere,
          });
          await localDb.syncQueue.delete(item.id);
          return 'server-wins' as const;
        }

        // 'kept-local': keep local data as-is, just dequeue.
        await localDb.syncQueue.delete(item.id);
        return 'kept-local' as const;
      },
    );

    if (outcome === 'edited-mid-flight') continue;
    if (outcome === 'applied') pushed++;
    else if (outcome === 'server-wins') rejected++;
  }

  const tee = await drainTeeShots(teeShotQueue, currentUserId);

  return {
    pushed: pushed + tee.pushed,
    rejected: rejected + settled['server-wins'] + tee.rejected,
    errored: errored + settled.errored + tee.errored,
    abandoned: abandoned + settled.abandoned + tee.abandoned,
  };
}

/**
 * Audit 20.11 (p18): write a failed attempt onto the queue item only when the
 * row is still the one that was sent. While the RPC was in the air the player
 * may have typed again; `writeScore` then re-put the item (same id, attempt 0)
 * for the newer value. Stamping the stale failure on it — worst case the
 * quarantine stamp — kept the newer value from ever being sent. Same
 * freshness test as the success branch (#1457). Returns false when the row
 * moved on and nothing was written.
 */
async function markScoreItemIfUnchanged(
  item: SyncQueueItem,
  sent: LocalScore,
  patch: Pick<SyncQueueItem, 'attemptCount' | 'lastError'> & { abandonedAt?: string },
): Promise<boolean> {
  return localDb.transaction('rw', localDb.scores, localDb.syncQueue, async () => {
    const current = await localDb.scores.get(item.scoreId);
    if (!current || current.clientUpdatedAt !== sent.clientUpdatedAt) return false;
    // A new quarantine is never hidden by an older dismissal.
    await localDb.syncQueue.update(item.id, patch.abandonedAt ? { ...patch, dismissedAt: null } : patch);
    return true;
  });
}

type ServerScoreRow = {
  strokes: number | null;
  putts: number | null;
  entered_by: string;
  client_updated_at: string;
  updated_at: string;
};

/**
 * The server's row for the hole a queue item carries: one row, by game, player
 * and hole. `row: null` = the server has none; `ok: false` = the read failed.
 * Both refusal paths read it — the locked-card settle (#2211) and the
 * future-clock restamp (K11-1) — so it is one read site.
 */
async function readServerScore(
  score: LocalScore,
): Promise<{ ok: true; row: ServerScoreRow | null } | { ok: false }> {
  try {
    const { data, error } = await getBrowserClient()
      .from('scores')
      .select('strokes, putts, entered_by, client_updated_at, updated_at')
      .eq('game_id', score.gameId)
      .eq('user_id', score.userId)
      .eq('hole_number', score.holeNumber)
      .maybeSingle();
    if (error) return { ok: false };
    return { ok: true, row: data };
  } catch {
    return { ok: false };
  }
}

/**
 * K11-1 (#3042): after 0109's future-clock refusal, give the row the server's
 * stamp + 1 ms — strictly newer than the server row, so the RPC applies it, and
 * no longer ahead of the server clock. The value is unchanged; only its order
 * against a correction from another phone in the same millisecond moves.
 * Written in one transaction with the freshness test (#1457), on the row and on
 * the queue item's `createdAt`. False when nothing was restamped: the server row
 * could not be read, has no usable stamp, would not move the stamp back, or the
 * row was edited while the RPC was in the air.
 */
async function restampFromServer(
  item: SyncQueueItem,
  sent: LocalScore,
  lastError: string,
): Promise<boolean> {
  const read = await readServerScore(sent);
  if (!read.ok || !read.row) return false;
  const next = Date.parse(read.row.client_updated_at) + 1;
  // Compare instants (#2211). An unparseable stamp is NaN and fails this too.
  if (!(next < Date.parse(sent.clientUpdatedAt))) return false;
  const restamp = new Date(next).toISOString();

  return localDb.transaction('rw', localDb.scores, localDb.syncQueue, async () => {
    const current = await localDb.scores.get(item.scoreId);
    if (!current || current.clientUpdatedAt !== sent.clientUpdatedAt) return false;
    await localDb.scores.update(item.scoreId, { clientUpdatedAt: restamp });
    await localDb.syncQueue.update(item.id, {
      createdAt: restamp,
      attemptCount: item.attemptCount + 1,
      lastError,
    });
    return true;
  });
}

/** `markScoreItemIfUnchanged` for the tee-shot queue (#2580). */
async function markTeeShotItemIfUnchanged(
  item: TeeShotQueueItem,
  sent: LocalTeeShot,
  patch: Pick<TeeShotQueueItem, 'attemptCount' | 'lastError'> & { abandonedAt?: string },
): Promise<boolean> {
  return localDb.transaction('rw', localDb.teeShots, localDb.teeShotQueue, async () => {
    const current = await localDb.teeShots.get(item.teeShotId);
    if (!current || current.clientUpdatedAt !== sent.clientUpdatedAt) return false;
    await localDb.teeShotQueue.update(item.id, patch.abandonedAt ? { ...patch, dismissedAt: null } : patch);
    return true;
  });
}

/**
 * #2211: settle a write the server refused because the card is locked. A
 * locked card shows what the card actually holds, and the notice explains why
 * the change did not make it.
 *
 * - No session: a lost session produces exactly the same RLS error as a
 *   locked card (the RPC sees no row as anon and falls through to the INSERT).
 *   Deleting on that would break the core invariant in `classifyError.ts` —
 *   an expired session never deletes strokes — so only count the attempt and
 *   retry after the next login.
 * - The server read fails: count the attempt, keep the item. A refusal is
 *   never quarantined before the phone has matched the server.
 * - The row was edited while the RPC was in the air (#1457): touch nothing.
 *   `writeScore` already re-queued it for the newer value.
 * - Otherwise: local row ← server row (or deleted when the server has none,
 *   a refused first stroke). The item leaves the queue, and the notice is a
 *   ConflictRecord with the typed number and the card's (`lockedNotice`).
 * - Only the putts differ: no ConflictRecord, which is about strokes. The item is
 *   quarantined, and the quarantine banner is the notice.
 * - #3174: a card locked because the reader's own team has delivered
 *   (`isTeamDelivery`, `isOwnTeam`): the ConflictRecord says so.
 */
async function settleLockedRefusal(
  item: SyncQueueItem,
  score: LocalScore,
  lastError: string,
  currentUserId: string | null,
): Promise<'abandoned' | 'server-wins' | 'errored' | 'edited-mid-flight'> {
  const keepForRetry = async () => {
    const marked = await markScoreItemIfUnchanged(item, score, {
      attemptCount: item.attemptCount + 1,
      lastError,
    });
    return marked ? ('errored' as const) : ('edited-mid-flight' as const);
  };

  if (currentUserId == null) return keepForRetry();

  const read = await readServerScore(score);
  if (!read.ok) return keepForRetry();
  const serverRow = read.row;

  // p18: settling replaces the local stroke — with the server's row, or by
  // deleting it when the server has none. Do either only when the lock is
  // confirmed (`isConfirmedLock`); a refusal that is not a lock (the device
  // may no longer score for a flight-mate) keeps the unsent stroke, «not
  // sent», and tries again.
  let teamDelivered: boolean;
  let withdrawn: boolean;
  try {
    const { data, error } = await getBrowserClient()
      .from('game_players')
      .select(LOCK_STATE_COLUMNS)
      .eq('game_id', score.gameId)
      .eq('user_id', score.userId)
      .maybeSingle();
    const lock = data as LockStateRow | null;
    if (error || !isConfirmedLock(lock)) return keepForRetry();
    withdrawn = lock.withdrawn_at != null;
    teamDelivered =
      isTeamDelivery(lock, score.holeNumber) && (await isOwnTeam(getBrowserClient(), score, currentUserId));
  } catch {
    return keepForRetry();
  }
  const replaced = { existing: score, incomingStrokes: serverRow?.strokes ?? null, currentUserId };
  // #3174: settled like a stroke the team lock refused (0279).
  const notice = teamDelivered
    ? noticeForTeamDelivery(replaced)
    : lockedNotice(replaced, withdrawn ? 'withdrawn' : 'closed');
  const onlyPuttsLost =
    !teamDelivered && notice == null && (score.putts ?? null) !== (serverRow?.putts ?? null);

  return localDb.transaction(
    'rw',
    localDb.scores,
    localDb.syncQueue,
    localDb.conflicts,
    async () => {
      const current = await localDb.scores.get(item.scoreId);
      if (!current || current.clientUpdatedAt !== score.clientUpdatedAt) {
        return 'edited-mid-flight' as const;
      }
      const typedHere = await settleNotice(score, notice, replaced.incomingStrokes);
      await takeServerScore(item.scoreId, serverRow, typedHere);
      if (onlyPuttsLost) {
        await localDb.syncQueue.update(item.id, {
          attemptCount: item.attemptCount + 1,
          lastError,
          abandonedAt: new Date().toISOString(),
          dismissedAt: null,
        });
        return 'abandoned' as const;
      }
      await localDb.syncQueue.delete(item.id);
      return 'server-wins' as const;
    },
  );
}

/** The hole's notice after the server's number replaced `sent`, and the row's new mark. Inside a transaction. */
async function settleNotice(sent: LocalScore, fresh: ConflictRecord | null, strokes: number | null): Promise<boolean | undefined> {
  const notice = noticeAfterMerge(await localDb.conflicts.get(sent.id), fresh, sent, strokes, true);
  if (notice === 'over') await localDb.conflicts.delete(sent.id);
  else if (notice) await localDb.conflicts.put(notice);
  return typedHereAfter(sent, strokes, notice);
}

/** Local row ← the server's row, or gone when the server has none. Inside a transaction. */
async function takeServerScore(scoreId: string, row: ServerScoreRow | null, typedHere?: boolean): Promise<void> {
  if (!row) return localDb.scores.delete(scoreId);
  await localDb.scores.update(scoreId, {
    strokes: row.strokes,
    putts: row.putts ?? null,
    enteredBy: row.entered_by,
    clientUpdatedAt: row.client_updated_at,
    serverUpdatedAt: row.updated_at,
    typedHere,
  });
}

/** `takeServerScore` for a tee shot (#2580). */
async function takeServerTeeShot(teeShotId: string, row: ServerTeeShot | null): Promise<void> {
  if (!row) return localDb.teeShots.delete(teeShotId);
  await localDb.teeShots.update(teeShotId, {
    teeShotBy: row.tee_shot_by,
    enteredBy: row.entered_by,
    clientUpdatedAt: row.client_updated_at,
    serverUpdatedAt: row.updated_at,
  });
}

/**
 * The player removes the notice about quarantined items. Each leaves the queue, so
 * «Logg ut» does not count it, and the hole takes the server's value in the same
 * step: a hole never looks sent with a number the server does not have. A refusal
 * on a locked card has done that already. False when the server could not be asked
 * about one or more: those stay, with the notice. An item typed again since is not
 * quarantined any more, and stays.
 */
export async function discardUnsent(items: readonly (SyncQueueItem | TeeShotQueueItem)[]): Promise<boolean> {
  const signedIn = (await currentDeviceUserId()) != null;
  let all = true;
  for (const item of items) {
    const settled = isLockedCardError(item.lastError);
    if ('teeShotId' in item) {
      const shot = await localDb.teeShots.get(item.teeShotId);
      const read = settled || !shot ? null : signedIn ? await readServerTeeShot(shot) : { ok: false as const };
      if (read && !read.ok) {
        all = false;
        continue;
      }
      await localDb.transaction('rw', localDb.teeShots, localDb.teeShotQueue, async () => {
        if ((await localDb.teeShotQueue.get(item.id))?.abandonedAt == null) return;
        if (read) await takeServerTeeShot(item.teeShotId, read.row);
        await localDb.teeShotQueue.delete(item.id);
      });
      continue;
    }
    const score = await localDb.scores.get(item.scoreId);
    const read = settled || !score ? null : signedIn ? await readServerScore(score) : { ok: false as const };
    if (read && !read.ok) {
      all = false;
      continue;
    }
    await localDb.transaction('rw', localDb.scores, localDb.syncQueue, async () => {
      if ((await localDb.syncQueue.get(item.id))?.abandonedAt == null) return;
      if (read) await takeServerScore(item.scoreId, read.row);
      await localDb.syncQueue.delete(item.id);
    });
  }
  return all;
}

type ServerTeeShot = {
  tee_shot_by: string | null;
  entered_by: string;
  client_updated_at: string;
  updated_at: string;
};

/** `readServerScore` for a tee shot (#2580). */
async function readServerTeeShot(
  shot: LocalTeeShot,
): Promise<{ ok: true; row: ServerTeeShot | null } | { ok: false }> {
  try {
    const { data, error } = await getBrowserClient()
      .from('team_tee_shots')
      .select(SERVER_TEE_SHOT_COLUMNS)
      .eq('game_id', shot.gameId)
      .eq('team_number', shot.teamNumber)
      .eq('hole_number', shot.holeNumber)
      .maybeSingle();
    if (error) return { ok: false };
    return { ok: true, row: data };
  } catch {
    return { ok: false };
  }
}

/**
 * #2580: the tee-shot branch of the drain. Same retry, quarantine and refusal
 * rules as the strokes: a permanent error is quarantined after
 * MAX_PERMANENT_ATTEMPTS, a transient one retries, and a refusal (the RPC's
 * all-NULL row) puts the local row back to the server's and quarantines the
 * item so the banner explains it. Nothing is dropped in silence.
 */
async function drainTeeShots(
  queue: readonly TeeShotQueueItem[],
  currentUserId: string | null,
): Promise<{ pushed: number; rejected: number; errored: number; abandoned: number }> {
  const counts = { pushed: 0, rejected: 0, errored: 0, abandoned: 0 };
  if (queue.length === 0) return counts;
  const supabase = getBrowserClient();

  for (const item of queue) {
    if (item.abandonedAt) continue;

    const shot = await localDb.teeShots.get(item.teeShotId);
    if (!shot) {
      await localDb.teeShotQueue.delete(item.id);
      continue;
    }

    const { data, error } = await supabase.rpc('set_team_tee_shot_if_newer', {
      p_game_id: shot.gameId,
      p_team_number: shot.teamNumber,
      p_hole_number: shot.holeNumber,
      // Null clears the choice; the generated arg type is non-null, so cast.
      p_tee_shot_by: shot.teeShotBy as string,
      p_client_updated_at: shot.clientUpdatedAt,
    });

    if (error) {
      const decision = syncRetryDecision({
        attemptCount: item.attemptCount,
        errorMessage: error.message,
      });
      const marked = await markTeeShotItemIfUnchanged(item, shot, {
        attemptCount: item.attemptCount + 1,
        lastError: error.message,
        ...(decision === 'abandon' ? { abandonedAt: new Date().toISOString() } : {}),
      });
      if (!marked) continue;
      if (decision === 'abandon') counts.abandoned++;
      else counts.errored++;
      continue;
    }

    const row = Array.isArray(data) ? data[0] : data;
    const reply = interpretUpsertReply(row, shot.clientUpdatedAt);

    if (reply === 'refused') {
      const settled = await settleRefusedTeeShot(item, shot, currentUserId);
      if (settled === 'abandoned') counts.abandoned++;
      else if (settled === 'errored') counts.errored++;
      continue;
    }

    // #1457: the team may have tapped again while the RPC was in the air;
    // writeTeeShot then re-queued the newer value under the same id.
    const outcome = await localDb.transaction('rw', localDb.teeShots, localDb.teeShotQueue, async () => {
      const current = await localDb.teeShots.get(item.teeShotId);
      if (!current || current.clientUpdatedAt !== shot.clientUpdatedAt) {
        return 'edited-mid-flight' as const;
      }
      if (reply === 'applied') {
        await localDb.teeShots.update(item.teeShotId, { serverUpdatedAt: row.updated_at });
        await localDb.teeShotQueue.delete(item.id);
        return 'applied' as const;
      }
      if (reply === 'server-wins') {
        await localDb.teeShots.update(item.teeShotId, {
          teeShotBy: row.tee_shot_by,
          enteredBy: row.entered_by,
          clientUpdatedAt: row.client_updated_at,
          serverUpdatedAt: row.updated_at,
        });
        await localDb.teeShotQueue.delete(item.id);
        return 'server-wins' as const;
      }
      await localDb.teeShotQueue.delete(item.id);
      return 'kept-local' as const;
    });

    if (outcome === 'applied') counts.pushed++;
    else if (outcome === 'server-wins') counts.rejected++;
  }

  return counts;
}

/**
 * #2580: settle a tee shot the RPC refused. As `settleLockedRefusal`: without
 * a session, or when the server read fails, count the attempt and keep the
 * item; otherwise the local row goes back to the server's (or is deleted when
 * the server has none) and the item is quarantined with REFUSED_TEE_SHOT_ERROR,
 * which the banner reads as locked.
 */
async function settleRefusedTeeShot(
  item: TeeShotQueueItem,
  shot: LocalTeeShot,
  currentUserId: string | null,
): Promise<'abandoned' | 'errored' | 'edited-mid-flight'> {
  const keepForRetry = async () => {
    const marked = await markTeeShotItemIfUnchanged(item, shot, {
      attemptCount: item.attemptCount + 1,
      lastError: REFUSED_TEE_SHOT_ERROR,
    });
    return marked ? ('errored' as const) : ('edited-mid-flight' as const);
  };

  if (currentUserId == null) return keepForRetry();

  const read = await readServerTeeShot(shot);
  if (!read.ok) return keepForRetry();

  return localDb.transaction('rw', localDb.teeShots, localDb.teeShotQueue, async () => {
    const current = await localDb.teeShots.get(item.teeShotId);
    if (!current || current.clientUpdatedAt !== shot.clientUpdatedAt) {
      return 'edited-mid-flight' as const;
    }
    await takeServerTeeShot(item.teeShotId, read.row);
    await localDb.teeShotQueue.update(item.id, {
      attemptCount: item.attemptCount + 1,
      lastError: REFUSED_TEE_SHOT_ERROR,
      abandonedAt: new Date().toISOString(),
      dismissedAt: null,
    });
    return 'abandoned' as const;
  });
}

// Client-side bootstrap: start listening to online events and a fallback interval.
let started = false;
export function startSyncListener() {
  if (typeof window === 'undefined' || started) return;
  started = true;
  window.addEventListener('online', () => {
    void drainQueue();
  });
  window.addEventListener('focus', () => {
    void drainQueue();
  });
  setInterval(() => {
    void drainQueue();
  }, 30_000);
  // Try once on bootstrap.
  void drainQueue();
}
