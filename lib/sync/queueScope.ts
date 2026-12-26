import { isLockedCardError } from './classifyError';
import type { QueueItemBase } from './db';

/**
 * Which round does a queued stroke belong to? (#1370)
 *
 * The Dexie sync queue is global — one queue for every round the player has
 * touched — but every surface that reports its status renders inside ONE round
 * (banner, hole page, submit screen). Without scoping, a stroke left behind by
 * yesterday's round tells today's round "1 stroke waiting" and locks «Lever».
 *
 * Deliberately Dexie-free so these rules are unit-testable without an
 * indexedDB shim, and deliberately NOT in `db.ts`: the key FORMAT stays owned
 * by `scoreKey` there — this module only consumes it.
 *
 * `syncQueue` carries no gameId index (`db.ts` stores `id, createdAt`), so the
 * filter is a JS prefix test on the score key rather than a Dexie `where`.
 */

/**
 * True when `scoreId` was written for `gameId`.
 *
 * `SyncQueueItem.scoreId` IS the score key `${gameId}:${userId}:${holeNumber}`
 * (`scoreKey` in db.ts; `writeScore` is the only writer). Both ids are uuids and
 * therefore colon-free, so testing the prefix WITH its trailing colon is exact:
 * a game id that happens to be a string-prefix of another can never match.
 */
export function belongsToGame(scoreId: string, gameId: string): boolean {
  return scoreId.startsWith(`${gameId}:`);
}

/**
 * #2580: the row key of a queue item, whichever queue it is in. Both keys have
 * three colon-free parts with the game first and the hole last, so
 * `belongsToGame` and the quarantine summary read both the same way. Here and
 * not in `db.ts`, so it stays Dexie-free (tests mock `db.ts` whole).
 */
export function queueItemKey(item: { scoreId: string } | { teeShotId: string }): string {
  return 'teeShotId' in item ? item.teeShotId : item.scoreId;
}

/**
 * #2580: the two functions below take either queue's item; `queueItemKey`
 * gives the score key or the tee-shot key `${gameId}:${teamNumber}:${holeNumber}`
 * (`teeShotKey`), so the same prefix test scopes both.
 */

/**
 * True for items that still retry (not quarantined by #668) AND belong to
 * `gameId` — the set that drives "N strokes waiting", the error copy, the
 * stuck-queue check and the retry button for the round on screen.
 *
 * Quarantined items are excluded here on purpose: they never drain, and
 * SyncBanner surfaces them through its own quarantine branch (#1369), which
 * intentionally sees the UNFILTERED queue so stranded strokes from other rounds
 * stay visible.
 */
export function isActiveForGame(item: QueueItemBase, gameId: string): boolean {
  return item.abandonedAt == null && belongsToGame(queueItemKey(item), gameId);
}

/**
 * True when a queued item must block submitting the scorecard.
 *
 * `blockingGameIds` is every game this delivery can freeze — this round, plus a
 * split-cup front9 sibling round on a back9 host (#1466: `submitScorecard`
 * marks the sibling delivered too). A frozen card makes RLS refuse the sync
 * RPC's write, and the sync worker quarantines the item (#2211,
 * `interpretUpsertReply`) — the stroke never reaches the server either way. So
 * a stroke queued for either game would be lost. Scoping the block naively to
 * the current gameId alone would reintroduce exactly the data loss the #668
 * block exists to prevent.
 *
 * Quarantined items never drain, so blocking on them would trap the player
 * forever — they are excluded.
 */
export function isBlockingItem(
  item: QueueItemBase,
  blockingGameIds: readonly string[],
): boolean {
  return (
    item.abandonedAt == null &&
    blockingGameIds.some((gameId) => belongsToGame(queueItemKey(item), gameId))
  );
}

/**
 * K11-2 (#3042): can this item still reach the server by waiting? The gate in
 * front of an action that locks cards (finishing a round, a cup or a cup
 * match, and withdrawing a player) counts only such items.
 *
 * - Quarantined (#668): never drains.
 * - Refused as its last attempt (`isLockedCardError`: the RPC's all-NULL row
 *   or an RLS refusal): the server said no, and waiting changes nothing. The
 *   phone may have lost the right to write for a mate (the mate moved to
 *   another flight). Holding the lock back for it would hold it back
 *   for good. Once the card is locked, the drain settles it as a confirmed lock
 *   (#2211), and the banner explains it.
 *
 * The gate drains the queue before it reads, so a refused item has had one
 * more try first. That try may have met no network, and the refusal still
 * stands then (`lastErrorAfter`). `isBlockingItem` keeps its own rule: «Lever scorekort»
 * still waits for every item that is not quarantined.
 */
export function canStillReachServer(item: QueueItemBase): boolean {
  return item.abandonedAt == null && !isLockedCardError(item.lastError);
}

/**
 * K11-2 (#3042): true when the item must hold back an action that locks every
 * card in `gameIds` — finishing the round, the cup or a cup match, and
 * «Trekk meg». Withdrawing locks the player's own card, so their own strokes
 * must be out first. Strokes for the mates still go through afterwards
 * (`can_enter_strokes_for`, 0286), but the button waits for the whole game: the
 * player then leaves the round with nothing unsent.
 */
export function isBlockingLock(
  item: QueueItemBase,
  gameIds: readonly string[],
): boolean {
  return (
    canStillReachServer(item) &&
    gameIds.some((gameId) => belongsToGame(queueItemKey(item), gameId))
  );
}

/**
 * K11-3 (#3042): true when the item must hold back «Lever scorekort» once a
 * drain has finished since the screen got focus (before that, the screens use
 * `isBlockingItem`: every item had one more try first).
 *
 * `deliveredUserIds` holds what the delivery locks: my card and the cards in
 * `alsoFor`, and the holes my team shares on a teammate's row, written
 * `player:hole` (#3174). An item for one of them blocks as in `isBlockingItem`,
 * refused or not: the server takes a card with holes missing (#1793), so a refused
 * correction on a card that is delivered must never drop out silently. A tee shot blocks for
 * the whole game, as in `isBlockingItem`: the key carries the team, and the
 * delivery can lock the team card. A stroke for any other player blocks only
 * while it can still reach the server: a refusal there (the phone lost the
 * right to write for that player) never drains by waiting, and the delivery
 * does not lock that card.
 *
 * Team formats where the delivery locks the whole team keep `isBlockingItem`:
 * the set of cards is not `[me, ...alsoFor]` there.
 */
export function isBlockingDelivery(
  item: QueueItemBase,
  blockingGameIds: readonly string[],
  deliveredUserIds: readonly string[],
): boolean {
  return (
    isBlockingItem(item, blockingGameIds) &&
    ('teeShotId' in item ||
      deliveredUserIds.some((card) =>
        blockingGameIds.some((gameId) => `${item.scoreId}:`.startsWith(`${gameId}:${card}:`)),
      ) ||
      canStillReachServer(item))
  );
}

/**
 * K11-2 (#3042): does the item touch `userId`'s card in `gameIds`? The key
 * alone, without the reachability rule: the gate in front of the organiser
 * withdrawing another player narrows with it, and decides itself when a refusal
 * stops counting (`useQueueGate`). A stroke key carries the player
 * (`${gameId}:${userId}:${hole}`); a tee-shot key carries the team, and the shot
 * may name the withdrawn player, so a tee shot counts for the whole game, as in
 * `isBlockingItem`.
 */
export function belongsToPlayer(
  item: QueueItemBase,
  gameIds: readonly string[],
  userId: string,
): boolean {
  if ('teeShotId' in item) {
    return gameIds.some((gameId) => belongsToGame(item.teeShotId, gameId));
  }
  return gameIds.some((gameId) => item.scoreId.startsWith(`${gameId}:${userId}:`));
}

/**
 * K11-2b (#3042): the games whose queued strokes an action that locks
 * `game`'s cards waits for: the game itself and, for a derived cup match, its
 * host. A derived match keeps its strokes under the host (`source_game_id`,
 * #1441), as the app's `scoresGameId` says.
 */
export function lockScopeGameIds(game: { id: string; source_game_id: string | null }): string[] {
  return game.source_game_id == null ? [game.id] : [game.id, game.source_game_id];
}
