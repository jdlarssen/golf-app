import type { LocalScore, SyncQueueItem } from './db';
import { isLockedCardError } from './classifyError';
import { isActiveForGame } from './queueScope';
import { playerShortName } from '../names/playerName';

/**
 * Strokes the server refuses for another player while that card is still open:
 * the reader may no longer score for them (moved to another flight, taken off
 * the round). Such a stroke stays in the queue and is tried again, but waiting
 * does not send it. The number on this phone is the only copy, so the banner
 * and the app's sheet name the player, the holes and the numbers.
 *
 * Read-only and Dexie-free like `queueScope.ts`. Shared by the web banner
 * (`components/sync/SyncBanner.tsx`) and the app (`SyncBanner`, `SyncSheet`).
 */

/** A player in the round on screen, as the notices need them. */
export interface SyncPerson {
  userId: string;
  name: string;
  /** Delivered, withdrawn or the round is not active: a refusal is then the lock, settled by the drain (#2211). */
  locked: boolean;
}

/**
 * The round's players for the notices. The first name, or the full one when two
 * share it. Without a
 * name it is empty, and the notice says «a flight-mate» instead.
 */
export function syncPeople(
  players: readonly {
    user_id: string;
    name: string | null | undefined;
    nickname?: string | null | undefined;
    submitted_at: string | null;
    withdrawn_at: string | null;
  }[],
  gameStatus: string,
): SyncPerson[] {
  return players.map((p) => ({
    userId: p.user_id,
    name: playerShortName(p, players.filter((o) => o !== p).map((o) => o.name)) ?? '',
    locked: gameStatus !== 'active' || p.submitted_at != null || p.withdrawn_at != null,
  }));
}

/**
 * `syncPeople` for the web layout, which reads the round past RLS and stands around
 * every page under it, also the ones that answer «not found». Names go only to the
 * players and the organiser, and only once the round has started: before that there
 * are no strokes to tell about.
 */
export function peopleForViewer(
  gwp: {
    game: { status: string; created_by: string | null };
    players: readonly {
      user_id: string;
      users: { name: string | null; nickname: string | null } | null;
      submitted_at: string | null;
      withdrawn_at: string | null;
    }[];
  } | null,
  viewerId: string | null,
): SyncPerson[] {
  if (!gwp || viewerId == null) return [];
  const { game, players } = gwp;
  const inRound = game.created_by === viewerId || players.some((p) => p.user_id === viewerId);
  if (!inRound || (game.status !== 'active' && game.status !== 'finished')) return [];
  return syncPeople(
    players.map((p) => ({ ...p, name: p.users?.name, nickname: p.users?.nickname })),
    game.status,
  );
}

export interface RefusedStroke {
  holeNumber: number;
  /** Null: the hole was cleared (or only putts were entered). */
  strokes: number | null;
  putts: number | null;
}

export interface RefusedPlayer {
  userId: string;
  strokes: RefusedStroke[];
}

/** The player a stroke item is for. The key is `${gameId}:${userId}:${hole}` (`scoreKey`). */
function playerOf(item: SyncQueueItem): string {
  return item.scoreId.split(':')[1] ?? '';
}

/**
 * The items for players the reader can no longer score for in `gameId`. One
 * refused stroke says it for the whole card, so a hole typed since (not tried
 * yet), or one whose last try met no network, is included too.
 *
 * Not included: the reader's own card, a card known to be locked, and anything
 * while nobody is signed in (`viewerId` null): a lost session gets the same
 * refusal (`settleLockedRefusal`).
 */
export function refusedItems(
  items: readonly SyncQueueItem[],
  {
    gameId,
    viewerId,
    people = [],
  }: { gameId: string; viewerId: string | null; people?: readonly SyncPerson[] },
): SyncQueueItem[] {
  if (viewerId == null) return [];
  const active = items.filter((item) => isActiveForGame(item, gameId));
  const players = new Set(
    active
      .filter((item) => isLockedCardError(item.lastError))
      .map(playerOf)
      .filter((id) => id !== viewerId && !people.some((p) => p.userId === id && p.locked)),
  );
  return active.filter((item) => players.has(playerOf(item)));
}

/** The refused strokes with their numbers: one entry per player, holes in order. */
export function refusedPlayers(
  refused: readonly SyncQueueItem[],
  scores: readonly LocalScore[],
): RefusedPlayer[] {
  const byId = new Map(scores.map((score) => [score.id, score]));
  const players = new Map<string, RefusedStroke[]>();
  for (const item of refused) {
    // No local row: nothing to show, and the next drain drops the item.
    const score = byId.get(item.scoreId);
    if (!score) continue;
    const strokes = players.get(score.userId) ?? [];
    strokes.push({ holeNumber: score.holeNumber, strokes: score.strokes, putts: score.putts ?? null });
    players.set(score.userId, strokes);
  }
  return [...players].map(([userId, strokes]) => ({
    userId,
    strokes: strokes.sort((a, b) => a.holeNumber - b.holeNumber),
  }));
}
