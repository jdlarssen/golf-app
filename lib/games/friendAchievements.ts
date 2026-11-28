import { underParMoment, type HoleScore } from '@/lib/stats/achievements';
import { modeCollapsesToTeamCard, type GameMode } from '@/lib/scoring/modes/types';
import { countsForBirdies } from '@/lib/stats/seasonBirdies';
import { isAereslisteKind, type AereslisteKind } from '@/lib/stats/aeresliste';

/**
 * The rules behind the `friend_achievement` notice (#2800) and the
 * `rare_shot_shared` notice to everyone (#2894). Pure and I/O-free (Type A);
 * the senders are `notifyFriendsOfAchievements` and `notifyEveryoneOfRareShots`.
 */

export type FriendWorthyKind = 'hole_in_one' | 'albatross' | 'eagle';
export type FriendWorthyMoment = { kind: FriendWorthyKind; holeNumber: number };

/**
 * A player's gross hole-in-one, albatross and eagle holes in one round, sorted
 * by hole. Built on `underParMoment`, so a hole-in-one is never an eagle as
 * well, and a birdie is never told. A hole where the team plays one ball
 * (`modeCollapsesToTeamCard`: scramble, foursomes, patsome from hole 7) is
 * skipped: the row sits on the captain, but the stroke is the team's, and the
 * owner asked for the player's own ball only.
 */
export function friendWorthyMoments(holes: HoleScore[], mode: GameMode): FriendWorthyMoment[] {
  const moments: FriendWorthyMoment[] = [];
  for (const h of holes) {
    if (h.strokes == null || modeCollapsesToTeamCard(mode, h.holeNumber)) continue;
    const kind = underParMoment(h.strokes, h.par);
    if (kind === 'hole_in_one' || kind === 'albatross' || kind === 'eagle') {
      moments.push({ kind, holeNumber: h.holeNumber });
    }
  }
  return moments.sort((a, b) => a.holeNumber - b.holeNumber);
}

/** One person to tell; `inLeague` gives them the league link instead of Venner. */
export type AchievementRecipient = { userId: string; inLeague: boolean };

/**
 * Who is told (the owner's answer 11.11): the player's friends always, and in
 * a league round every league player as well, friend or not. Each person once:
 * a friend who is also in the league gets one notice, with the league link.
 * Never the player, and never anyone on the game's roster: they were there.
 * The one home of this rule.
 */
export function achievementRecipients(input: {
  playerId: string;
  /** The league's players when the game is a league round, else `null`. */
  leagueMemberIds: readonly string[] | null;
  friendIds: readonly string[];
  gamePlayerIds: readonly string[];
}): AchievementRecipient[] {
  const league = new Set(input.leagueMemberIds ?? []);
  const there = new Set([input.playerId, ...input.gamePlayerIds]);
  return [...new Set([...input.friendIds, ...league])]
    .filter((id) => !there.has(id))
    .map((userId) => ({ userId, inLeague: league.has(userId) }));
}

/** A shot told to everyone: hole-in-one or albatross, never eagle (the owner's answer 1). */
export type RareShotMoment = { kind: AereslisteKind; holeNumber: number };

/**
 * A player's shots that everyone in Tørny is told about (#2894): the friends'
 * moments, kept to hole-in-one and albatross, and only in a game that counts
 * for birdies (`countsForBirdies`: no scramble, foursomes, patsome or derived
 * game). That is the rule Æreslista and the «Sjeldne slag» card count by, so
 * nobody is told about a shot the list does not have.
 */
export function rareShotMoments(
  holes: HoleScore[],
  game: { mode: GameMode; derived: boolean },
): RareShotMoment[] {
  if (!countsForBirdies({ id: '', gameMode: game.mode, courseId: null, derived: game.derived })) {
    return [];
  }
  return friendWorthyMoments(holes, game.mode).flatMap((m) =>
    isAereslisteKind(m.kind) ? [{ kind: m.kind, holeNumber: m.holeNumber }] : [],
  );
}

/**
 * Who is told about a player's shot (#2894): everyone in Tørny, each person
 * once, except the player, anyone on the game's roster (they were there),
 * anyone who gets `friend_achievement` about the same player (they already
 * hear it), and anyone with a block with the player, in either direction: a
 * block ends the friendship and hides what the other made (#3019). The one
 * home of this rule; whether the player shares at all is the sender's check.
 */
export function rareShotRecipients(input: {
  playerId: string;
  /** Everyone who may be told: not a guest, not deleted. */
  everyoneIds: readonly string[];
  gamePlayerIds: readonly string[];
  /** Who gets `friend_achievement` about the same player (`achievementRecipients`). */
  friendRecipientIds: readonly string[];
  blockedIds: ReadonlySet<string>;
}): string[] {
  const left = new Set([input.playerId, ...input.gamePlayerIds, ...input.friendRecipientIds]);
  return [...new Set(input.everyoneIds)].filter((id) => !left.has(id) && !input.blockedIds.has(id));
}
