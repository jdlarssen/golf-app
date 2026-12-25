import type { CardMode } from '@/lib/scoring/modes/types';
import { modeCollapsesToTeamCard, sharesBallOnSomeHole } from '@/lib/scoring/modes/types';
import { foldRowsOntoOwner } from '@/lib/scoring/context/foldTeamRows';

/**
 * Who owns the `scores` row for ONE hole, seen from the viewer's seat (#1577).
 *
 * In the team-collapsed modes (scramble family, alternate-shot matchplay,
 * patsome from hole 7) the whole team taps into a single row owned by the
 * captain — `teamScoreOwnerId` in `./teamCaptain.ts` picks them. Everywhere
 * else the viewer owns their own row.
 *
 * The question is per HOLE, not per game: patsome plays 4BBB on holes 1-6
 * (own ball, own row) and foursomes on 7-18 (shared row). Asking once per
 * round and applying the answer to every hole would count the wrong rows on
 * one of the halves — which is why the completion sets that drive the
 * deliver-CTA call this per row rather than filtering on a flat id set.
 *
 * `teamOwnerId` is `null` when the viewer has no team, when the roster came
 * back empty, or when every member withdrew. All three mean the same thing
 * here: fall back to the viewer's own rows, exactly as before #1577.
 */
export function scoreOwnerForHole(
  mode: CardMode,
  holeNumber: number,
  viewerId: string,
  teamOwnerId: string | null,
): string {
  return teamOwnerId != null && modeCollapsesToTeamCard(mode, holeNumber)
    ? teamOwnerId
    : viewerId;
}

/**
 * The distinct `user_id`s a completion query has to ask for — the viewer, plus
 * the captain when this round ever collapses onto their row (#1577), plus the
 * team's former row owners (#2067: a captain who deleted their account
 * mid-round still holds the holes entered before that; the readers below fold
 * them in).
 *
 * Deliberately wider than `scoreOwnerForHole`: a query runs once for the whole
 * round, so it must cover both halves of a patsome round even though each
 * individual hole has exactly one owner. Callers narrow the result per row
 * with `scoreOwnerForHole` — the id list is the fetch, that call is the rule.
 *
 * `sharesBallOnSomeHole` answers «does this round ever collapse»: patsome and a
 * round card with team ball (#3174) are the two whose answer varies by hole.
 */
export function scoreOwnerUserIds(
  mode: CardMode,
  viewerId: string,
  teamOwnerId: string | null,
  formerOwnerIds: readonly string[] = [],
): string[] {
  if (teamOwnerId == null || !sharesBallOnSomeHole(mode)) return [viewerId];
  return [...new Set([viewerId, teamOwnerId, ...formerOwnerIds])];
}

/**
 * The minimum a score row must carry for us to ask who owns it. `strokes` is
 * optional: rows without it count as entered (the caller filtered on strokes),
 * rows with `strokes: null` do not — that only matters when a former owner's
 * row competes with the owner's (#2067).
 */
export type ScoredHoleRow = {
  holeNumber: number;
  userId: string;
  strokes?: number | null;
};

/**
 * Rows fetched with `scoreOwnerUserIds` → the hole numbers the viewer actually
 * has a score on. The id list is the fetch, this is the rule: each row survives
 * only if it belongs to the id that owns THAT hole, so a captain's shared row
 * counts on the collapsed holes and the viewer's own row on the rest.
 *
 * Same shape for both sides of the sync line — the server passes PostgREST rows
 * (mapped to camelCase) and the client passes Dexie rows — so the hole strip
 * cannot end up with one semantics online and another offline (#1578).
 *
 * Never deduplicates (the filtering itself lives in `ownedScoreRows` below):
 * `scores` is unique on (game_id, user_id, hole_number) and exactly one id owns
 * each hole, so a hole can appear at most once.
 */
export function scoredHoleNumbers(
  rows: readonly (ScoredHoleRow | null | undefined)[] | null | undefined,
  mode: CardMode,
  viewerId: string,
  teamOwnerId: string | null,
  formerOwnerIds: readonly string[] = [],
): number[] {
  return ownedScoreRows(rows, mode, viewerId, teamOwnerId, formerOwnerIds).map(
    (r) => r.holeNumber,
  );
}

/**
 * The same rule, keeping the rows instead of projecting to hole numbers —
 * for callers that render the surviving rows (the submit review page reads
 * strokes/entered_by off them). Generic so the input rows come back
 * unnarrowed (#1715).
 *
 * With `formerOwnerIds` (#2067) the former owners' shared-hole rows are first
 * folded onto the owner (`foldRowsOntoOwner`): the owner's row wins when it
 * has strokes. A folded row comes back as a copy with `userId` set to the
 * owner; every other row is the same object.
 */
export function ownedScoreRows<T extends ScoredHoleRow>(
  rows: readonly (T | null | undefined)[] | null | undefined,
  mode: CardMode,
  viewerId: string,
  teamOwnerId: string | null,
  formerOwnerIds: readonly string[] = [],
): T[] {
  const present = (rows ?? []).filter((r): r is T => r != null);
  return foldRowsOntoOwner(present, mode, teamOwnerId, formerOwnerIds).filter(
    (r) =>
      r.userId === scoreOwnerForHole(mode, r.holeNumber, viewerId, teamOwnerId),
  );
}

/** The roster fields `sharedCardUserIds` needs — a plain `game_players` read. */
export type SharedCardRosterRow = {
  user_id: string;
  team_number: number | null;
  withdrawn_at: string | null;
};

/**
 * The players whose cards read the same shared rows as `userId`'s card (#2213).
 * Reopening a card — a peer's rejection or the organizer's «Åpne for
 * redigering» — has to reopen all of them: the hole page locks the team card
 * while ANY member still stands as submitted (`anyTeamMemberSubmitted`), and
 * the scores write policies refuse a row whose owner is submitted. Reopening
 * only the one card would leave the team unable to correct anything.
 *
 * `[userId]` unless the round ever collapses onto the captain's row (as in
 * `scoreOwnerUserIds`) and the player has a team; then every ACTIVE
 * member of that team, plus `userId` itself (the card asked for is always
 * reopened, as before #2213). Withdrawn teammates stay out: their rows are
 * frozen and nobody writes to them again.
 *
 * Deliberately wider than the delivery set. `submitScorecardCore` cascades a
 * delivery only for `isScrambleFamily || isAlternateShotMatchplay`, because a
 * patsome player delivers their own card, and so does a player on a round card
 * with team ball (#3174). But the shared holes live on the captain's row, so
 * correcting one of them needs the captain's card open too.
 */
export function sharedCardUserIds(
  mode: CardMode,
  roster: readonly SharedCardRosterRow[],
  userId: string,
): string[] {
  if (!sharesBallOnSomeHole(mode)) return [userId];
  const team = roster.find((p) => p.user_id === userId)?.team_number;
  if (team == null) return [userId];
  return roster
    .filter(
      (p) =>
        p.team_number === team &&
        (p.withdrawn_at == null || p.user_id === userId),
    )
    .map((p) => p.user_id);
}
