'use client';

// De fire Dexie-live-queryene hull-flaten kjører, samlet på ett sted (#1716):
// kortene på hullet, mine førte hull, søsken-halvdelens førte hull (#1578) og
// sync-køen. Limet i hver hook testes i `holeLiveQueries.test.ts`;
// `HoleClient.test.tsx` mocker hookene ved navn (#2226).

import { useMemo } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { localDb, scoreKey, type LocalScore, type LocalTeeShot } from '@/lib/sync/db';
import { isLockedCardError } from '@/lib/sync/classifyError';
import { belongsToGame, isActiveForGame } from '@/lib/sync/queueScope';
import { scoredHoleNumbers, scoreOwnerUserIds } from '@/lib/games/scoreOwner';
import type { CardMode } from '@/lib/scoring/modes/types';
import type { ClientPlayer, HoleStripSibling } from './holeClientProps';

/** Et spillerkort med den live Dexie-verdien for gjeldende hull lagt på. */
export type HoleCard = ClientPlayer & {
  score: number | null;
  putts: number | null;
  /** `false` until Dexie has answered and the server's score, if any, is in. */
  loaded?: boolean;
  /** #3199: a minicup's line under the name («Møter deg · får 1 slag»). Unset elsewhere. */
  matchLine?: string | null;
};

/**
 * Live-query #1 — de lokale score-radene for kortene på gjeldende hull,
 * slått sammen med serverens spillerliste.
 */
export function useHoleCards(
  gameId: string,
  currentHole: number,
  players: ClientPlayer[],
): HoleCard[] {
  const scoreIds = useMemo(
    () => players.map((p) => scoreKey(gameId, p.userId, currentHole)),
    [gameId, currentHole, players],
  );
  const scoreIdsKey = scoreIds.join('|');

  const localRows = useLiveQuery<(LocalScore | undefined)[]>(
    () => localDb.scores.bulkGet(scoreIds),
    [scoreIdsKey],
  );

  return players.map((p, i) => {
    const row = localRows?.[i];
    const score = row?.strokes ?? null;
    const putts = row?.putts ?? null; // #939
    const loaded = localRows !== undefined && (row !== undefined || p.initialStrokes == null);
    return { ...p, score, putts, loaded };
  });
}

/**
 * Live-query #2 — #668 / #1352: WHICH of THIS player's holes are entered
 * locally, across the whole round rather than just the current screen. The
 * server snapshot (`myScoredHoles`) misses strokes that are still in the
 * offline queue, so a player who taps in every hole offline would never see
 * the submit CTA. Unioned with the server set below — the server side is the
 * floor (synced holes from earlier sessions Dexie may not hold), the local
 * side adds the unsynced delta. `scores` is unique on
 * (game_id, user_id, hole_number), so the union is never smaller than either
 * side: it can only reveal the CTA earlier, never hide one that used to show.
 * Since #1352 the set — not a count — is the single source for both the CTA
 * and the hole strip.
 *
 * #1577: mirrors the server select — the shared team row lives under the
 * captain's id, so a non-captain reads both ids and keeps the one that owns
 * each hole. Identical to the old single-id query whenever I own my rows.
 */
export function useMyScoredHoles(args: {
  gameId: string;
  cardMode: CardMode;
  myUserId: string;
  myTeamScoreOwnerId: string | null;
  /** #2067, #3174: teammates whose rows fold onto the owner (`formerTeamRowOwnerIds`). */
  myFormerTeamRowOwnerIds: readonly string[];
  myScoredHoles: number[];
}): Set<number> {
  const {
    gameId,
    cardMode,
    myUserId,
    myTeamScoreOwnerId,
    myFormerTeamRowOwnerIds,
    myScoredHoles,
  } = args;
  const formerOwnerKey = myFormerTeamRowOwnerIds.join('|');
  const scoredHoleOwnerIds = useMemo(
    () =>
      scoreOwnerUserIds(
        cardMode,
        myUserId,
        myTeamScoreOwnerId,
        formerOwnerKey === '' ? [] : formerOwnerKey.split('|'),
      ),
    [cardMode, myUserId, myTeamScoreOwnerId, formerOwnerKey],
  );
  const scoredHoleOwnerKey = scoredHoleOwnerIds.join('|');
  const localScoredRows = useLiveQuery(
    () =>
      localDb.scores
        .where('[gameId+userId]')
        .anyOf(scoredHoleOwnerIds.map((ownerId) => [gameId, ownerId]))
        .filter((r) => r.strokes != null)
        .toArray(),
    [gameId, scoredHoleOwnerKey],
  );
  // The id list is the fetch; `scoredHoleNumbers` is the rule. Applying it out
  // here rather than inside the Dexie callback means a captain's row only counts
  // on the holes where the mode actually collapses — patsome's 4BBB half stays
  // mine even though the same round's foursomes half is the team's.
  return new Set<number>([
    ...myScoredHoles,
    ...scoredHoleNumbers(
      localScoredRows,
      cardMode,
      myUserId,
      myTeamScoreOwnerId,
      myFormerTeamRowOwnerIds,
    ),
  ]);
}

/**
 * #3174: when this phone entered each of my holes today, in this game and in the
 * other half of a split cup day. The server's times are from when the page was
 * opened, and strokes entered without network are only here.
 */
export function useLocalEntered(args: {
  gameId: string;
  cardMode: CardMode;
  myUserId: string;
  myTeamScoreOwnerId: string | null;
  holeStripSibling: HoleStripSibling | null;
}): { hole_number: number; client_updated_at: string }[] {
  const { gameId, cardMode, myUserId, myTeamScoreOwnerId, holeStripSibling } = args;
  const keys = scoreOwnerUserIds(cardMode, myUserId, myTeamScoreOwnerId).map((id) => [gameId, id]);
  if (holeStripSibling) {
    const { gameId: other, gameMode, teamOwnerId } = holeStripSibling;
    keys.push(...scoreOwnerUserIds(gameMode, myUserId, teamOwnerId).map((id) => [other, id]));
  }
  const rows = useLiveQuery<LocalScore[]>(
    () => localDb.scores.where('[gameId+userId]').anyOf(keys).filter((r) => r.strokes != null).toArray(),
    [keys.join('|')],
  );
  return (rows ?? []).map((r) => ({ hole_number: r.holeNumber, client_updated_at: r.clientUpdatedAt }));
}

/**
 * Live-query #3 — #1578: the same set as `useMyScoredHoles`, for the OTHER
 * half of a split cup day. The Dexie index `[gameId+userId]` is global across
 * games, so this is that query with the sibling's id — and the sibling's own
 * mode/owner decide who holds each row over there. When the server couldn't
 * read that half we keep null all the way to the strip: a partial local-only
 * set would mark synced-but-not-on-this-device holes as «missing», which is
 * exactly the false accusation the fallback exists to avoid.
 */
export function useSiblingScoredHoles(args: {
  holeStripSibling: HoleStripSibling | null;
  myUserId: string;
}): ReadonlySet<number> | null {
  const { holeStripSibling, myUserId } = args;
  const siblingGameId = holeStripSibling?.gameId ?? null;
  const siblingGameMode = holeStripSibling?.gameMode ?? null;
  const siblingTeamOwnerId = holeStripSibling?.teamOwnerId ?? null;
  const siblingFormerKey = (holeStripSibling?.formerTeamRowOwnerIds ?? []).join('|');
  const siblingOwnerIds = useMemo(
    () =>
      siblingGameMode == null
        ? []
        : scoreOwnerUserIds(
            siblingGameMode,
            myUserId,
            siblingTeamOwnerId,
            siblingFormerKey === '' ? [] : siblingFormerKey.split('|'),
          ),
    [siblingGameMode, myUserId, siblingTeamOwnerId, siblingFormerKey],
  );
  const siblingOwnerKey = siblingOwnerIds.join('|');
  const siblingLocalScoredRows = useLiveQuery<LocalScore[]>(
    () =>
      siblingGameId == null || siblingOwnerIds.length === 0
        ? Promise.resolve<LocalScore[]>([])
        : localDb.scores
            .where('[gameId+userId]')
            .anyOf(siblingOwnerIds.map((ownerId) => [siblingGameId, ownerId]))
            .filter((r) => r.strokes != null)
            .toArray(),
    [siblingGameId, siblingOwnerKey],
  );
  if (holeStripSibling == null || holeStripSibling.scoredHoles == null) {
    return null;
  }
  return new Set<number>([
    ...holeStripSibling.scoredHoles,
    ...scoredHoleNumbers(
      siblingLocalScoredRows,
      holeStripSibling.gameMode,
      myUserId,
      holeStripSibling.teamOwnerId,
      holeStripSibling.formerTeamRowOwnerIds,
    ),
  ]);
}

/**
 * Live-query #4 — #754: count non-abandoned items in the sync queue so
 * SyncStatusLine can show a "waiting for network" state while scores are
 * queued but unsynced. #1370: scoped to THIS round — the queue is global, so
 * an unsynced stroke from another round used to show up here as "waiting".
 * The whole queue is read in one go and filtered in JS: syncQueue has no
 * gameId index (db.ts).
 */
export function usePendingSyncCount(gameId: string): number {
  // #2580: tee shots waiting in their own queue count too.
  const queued = useLiveQuery(async () => {
    const [strokes, teeShots] = await Promise.all([
      localDb.syncQueue.toArray(),
      localDb.teeShotQueue.toArray(),
    ]);
    return [...strokes, ...teeShots];
  }, []);
  return (queued ?? []).filter(
    (item) => item != null && isActiveForGame(item, gameId),
  ).length;
}

/**
 * Live-query #5 — #2580: the game's tee-shot choices from Dexie, filled by
 * catch-up and realtime (`RealtimeMount`) and by the picker's own writes. Read
 * like the strokes, never through `getGameWithPlayers`, so a choice made in the
 * app needs no cache revalidation. `undefined` until Dexie has answered.
 */
export function useTeamTeeShots(gameId: string): LocalTeeShot[] | undefined {
  return useLiveQuery(
    () => localDb.teeShots.where('gameId').equals(gameId).toArray(),
    [gameId],
  );
}

/**
 * Live-query #6 — #2580: how many of the game's tee-shot choices the sync has
 * given up on (the server refused them, or the retries ran out). The picker
 * refreshes the page when the number grows: a refusal usually means the team's
 * delivery changed, and the server-rendered delivery state must catch up.
 * `undefined` until Dexie has answered.
 */
export function useGivenUpTeeShotCount(gameId: string): number | undefined {
  const items = useLiveQuery(() => localDb.teeShotQueue.toArray(), []);
  if (items === undefined) return undefined;
  return items.filter((item) => item.abandonedAt != null && belongsToGame(item.teeShotId, gameId)).length;
}

/**
 * #3174: when the server last refused a stroke in this round because a card is
 * delivered (ISO, '' for never): my own team's is a notice, any other card's stands
 * in quarantine. `undefined` until Dexie has answered.
 */
export function useLastDeliveredRefusal(gameId: string): string | undefined {
  return useLiveQuery(async () => {
    const notices = await localDb.conflicts.where('gameId').equals(gameId).toArray();
    const items = await localDb.syncQueue.toArray();
    return [
      ...notices.filter((notice) => notice.teamDelivered).map((notice) => notice.resolvedAt),
      ...items
        .filter((item) => belongsToGame(item.scoreId, gameId) && isLockedCardError(item.lastError))
        .map((item) => item.abandonedAt ?? ''),
    ].reduce((last, at) => (at > last ? at : last), '');
  }, [gameId]);
}

/** #3209: how many of the game's strokes the sync has given up on. `undefined` until Dexie has answered. */
export function useGivenUpStrokeCount(gameId: string): number | undefined {
  const items = useLiveQuery(() => localDb.syncQueue.toArray(), []);
  return items?.filter((item) => item.abandonedAt != null && belongsToGame(item.scoreId, gameId)).length;
}
