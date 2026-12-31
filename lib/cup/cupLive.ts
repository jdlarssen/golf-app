import { playerShortName } from '@/lib/names/playerName';
import type { CardMode } from '@/lib/scoring/modes/types';
import type { AppCupLive, AppCupLiveGroup, AppCupLiveMatch } from './appCupView';
import { cupMatchDecision, type CupMatchSummary } from './computeCupLeaderboard';
import type { CupSnapshot } from './getCupSnapshot';
import {
  completeHoles,
  latestCompleteHole,
  roundPoints,
  standingAtLatestHole,
  type MatchStanding,
  type RoundCardMatch,
  type StandingHole,
  type StandingScore,
} from './matchStanding';
import { holesText, roundMatchTypeLabel } from './roundMatchText';

/**
 * A built cup round while it is played (#3174): the groups, how every match
 * stands, and the points the decided ones give. Pure; `buildAppCupView` puts
 * the answer on the wire.
 *
 * `open` is the one rule that lets a standing out before the cup is finished.
 * It is true only when every match in the cup reads a round card and none of
 * them is hidden. A cup with an ordinary or a hidden match keeps the rule from
 * #1468: no points until the organiser ends it. The groups still go out, so 81
 * matches are never one long list.
 */

/** One group's scorecard, with the matches that read it. */
export type CupRound = {
  gameId: string;
  label: string | null;
  /** Who owns the scores: the team on the holes with team ball. */
  mode: CardMode;
  players: {
    userId: string;
    team: number | null;
    name: string | null;
    nickname: string | null;
    withdrawnAt: string | null;
    submittedAt?: string | null;
    /** The card keeps `withdrawnAt`, but the player is back in the cup (`wasUndone`). */
    withdrawalUndone?: boolean;
  }[];
  holes: StandingHole[];
  scores: StandingScore[];
  matches: RoundCardMatch[];
};

/** The points a match gives now: decided on the course, or by the organiser. */
function pointsNow(
  summary: CupMatchSummary,
  match: RoundCardMatch,
  standing: MatchStanding,
): { team1: number; team2: number } | null {
  if (cupMatchDecision(summary)) return { team1: summary.pointsTeam1, team2: summary.pointsTeam2 };
  // «Avslutt likevel» stopped it before it was decided: no result, no points.
  if (summary.status !== 'active' || standing.state !== 'decided') return null;
  if (standing.winnerSide === 'tied') return { team1: match.tiePoints, team2: match.tiePoints };
  return standing.winnerSide === 1
    ? { team1: match.winPoints, team2: 0 }
    : { team1: 0, team2: match.winPoints };
}

/** «3 av 6 matcher spilt» while a built round is played; `null` = the ordinary count. */
export function liveProgress(
  live: AppCupLive | null,
): { played: number; total: number } | null {
  return live?.score
    ? { played: live.score.decided, total: Object.keys(live.matches).length }
    : null;
}

export function buildCupLive(
  snapshot: Pick<CupSnapshot, 'rounds' | 'leaderboard'>,
  opts: { userId: string; unknownLabel: string },
): AppCupLive | null {
  const { rounds, leaderboard } = snapshot;
  if (rounds.length === 0) return null;
  const summaries = new Map(leaderboard.matches.map((match) => [match.gameId, match]));
  const inRounds = rounds.flatMap((round) => round.matches);
  const open =
    inRounds.length === leaderboard.matches.length &&
    inRounds.every((match) => match.scoreVisibility !== 'reveal');

  const matches: Record<string, AppCupLiveMatch> = {};
  const groups = rounds.map((round, group): AppCupLiveGroup => {
    const names = round.players.map(
      (player) =>
        playerShortName(
          player,
          round.players.filter((other) => other !== player).map((other) => other.name),
        ) ?? opts.unknownLabel,
    );
    const nameOf = new Map(round.players.map((player, i) => [player.userId, names[i]!]));
    const seat = (userId: string) => round.players.findIndex((player) => player.userId === userId);
    const complete = completeHoles(round.scores, round.players, round.mode);
    const through = latestCompleteHole(round.scores, complete);
    const total = { team1: 0, team2: 0 };
    for (const match of round.matches) {
      const summary = summaries.get(match.id);
      if (!summary) continue;
      const { standing, now } = standingAtLatestHole(match, round.holes, round.scores, complete);
      const points = pointsNow(summary, match, standing);
      total.team1 += points?.team1 ?? 0;
      total.team2 += points?.team2 ?? 0;
      const side = (team: 1 | 2) =>
        // The group's order, so the partners stand in the same order in every match.
        [...match.players]
          .filter((p) => p.team === team)
          .sort((a, b) => seat(a.userId) - seat(b.userId))
          .map((p) => nameOf.get(p.userId) ?? opts.unknownLabel)
          .join(' / ');
      matches[match.id] = {
        group,
        type: roundMatchTypeLabel(match.gameMode),
        holes: holesText(match.holes),
        firstHole: match.holes.from,
        lastHole: match.holes.to,
        side1: side(1),
        side2: side(2),
        winPoints: match.winPoints,
        ...(open && now && { standingNow: true }),
        // `summary.status`: the round card can be finished with the match undecided.
        standing: open && summary.status !== 'draft' && summary.status !== 'scheduled' ? standing : null,
        points: open ? points : null,
      };
    }
    return {
      label: round.label ?? `Gruppe ${group + 1}`,
      names,
      through: open ? through : null,
      points: open ? { team1: roundPoints(total.team1), team2: roundPoints(total.team2) } : null,
      mine: round.players.some((p) => p.userId === opts.userId),
      gameId: round.gameId,
    };
  });

  const sum = (team: 'team1' | 'team2') =>
    roundPoints(groups.reduce((n, group) => n + (group.points?.[team] ?? 0), 0) + leaderboard.sideAwardPoints[team]);
  return {
    groups,
    matches,
    score: open
      ? {
          team1: sum('team1'),
          team2: sum('team2'),
          decided: Object.values(matches).filter((match) => match.points !== null).length,
        }
      : null,
  };
}
