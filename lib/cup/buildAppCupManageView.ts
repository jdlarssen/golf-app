import { preferredName } from './computeCupPlayerPoints';
import type { AppCupFinishMatch, AppCupManageMatch, AppCupManageView, AppCupSwapCandidates } from './appCupManageView';
import { cupMatchStatusKey, cupMatchStatusValues } from './cupMatchStatusLabel';
import { remainingPartnerName } from './cupSoloPartner';
import { cupProgress } from './cupRoomRows';
import { withOtherGroup } from './otherGroups';
import { matchTitle } from './cupRoster';
import { leftBehindMatches } from './leftBehindMatches';
import { opensGamePage } from '@/lib/games/nonPlayerGameDoor';
import { isNotStartedCupMatch, isOpenForWithdrawal, losesItsPointsAtFinish } from './cupWithdrawalOutcome';
import { activeCupHosts, matchBlocksOneTapFinish } from './matchSubmissionStatus';
import { undecidedMatches } from './undecidedMatches';
import { unregisteredSideAwards } from './sideAwardsRegistered';
import type { CupSideReportsResult } from './cupSideReports';
import type { CupSwapCandidate } from './cupSwapCandidates';
import type { CupSnapshot } from './getCupSnapshot';

type Match = CupSnapshot['leaderboard']['matches'][number];

/** `cup.manage.mot`. The app has Norwegian text only. */
const VERSUS = 'mot';

/** The matches that give no points when it is finished now, as the app names them. */
const losingPoints = (matches: readonly Match[]) =>
  matches.filter(losesItsPointsAtFinish).map((match) => matchTitle(match.matchLabel, match.sides, VERSUS));

function hasWithdrawal(match: Match): boolean {
  return match.withdrawal != null || match.soloPlayOn != null;
}

function bundleOf(matches: readonly Match[], match: Match): Match[] {
  const root = match.sourceGameId ?? match.gameId;
  return matches.filter((other) => (other.sourceGameId ?? other.gameId) === root);
}

/** What the organiser must know about the matches before the round is finished (#3174). */
function matchesOnIt(matches: readonly Match[]): Pick<AppCupFinishMatch, 'matchesOnIt'> {
  const playing = matches.filter((match) => match.status === 'active').length;
  const neverStarted = losingPoints(matches);
  return playing + neverStarted.length > 0 ? { matchesOnIt: { playing, neverStarted } } : {};
}

/** The game itself, when it is a match, and the matches on it that have no result yet. */
function undecidedOn(matches: readonly Match[], gameId: string): Pick<AppCupFinishMatch, 'undecided'> {
  const undecided = undecidedMatches(
    matches.filter((match) => match.gameId === gameId || match.sourceGameId === gameId),
    { all: true, versus: VERSUS },
  );
  return undecided.length > 0 ? { undecided } : {};
}

/**
 * Why a bundle cannot be swapped, in the same order and with the same codes as
 * `validateMatchSwap`: the whole bundle must be scheduled, and a withdrawal frees
 * no seat (E6). A list for the screen. The guard in the swap is what decides.
 */
function swapBlock(bundle: readonly Match[]): AppCupSwapCandidates['blocked'] {
  if (bundle.some((match) => match.status !== 'scheduled')) return 'already_started';
  return bundle.some((match) => match.neverPlayed !== true && hasWithdrawal(match)) ? 'match_has_withdrawal' : null;
}

function nameLookup(snapshot: CupSnapshot, unknownLabel: string) {
  const names = new Map(
    [...snapshot.roster.team1, ...snapshot.roster.team2].map((player) => [
      player.userId,
      preferredName(player, unknownLabel),
    ]),
  );
  return (id: string) => names.get(id) ?? unknownLabel;
}

/**
 * The organiser's room (#2752), what the web's `CupManagement` and `CupMatchList`
 * show: who can be withdrawn or brought back, the matches that have not started,
 * and the play-on choice. A pure function of the snapshot, so a test reads the
 * same rules the screen gets. The gate is in the route.
 *
 * `sideReports` is what the matches reported for the side awards
 * (`loadCupSideReports`): read in the route, after the gate, with the admin
 * client, and passed through untouched so this stays a function of its input.
 */
export function buildAppCupManageView(
  snapshot: CupSnapshot,
  opts: {
    unknownLabel: string;
    sideReports: CupSideReportsResult;
    /** Who asks: only some of those who run a cup may open its matches. */
    viewer: { id: string; isAdmin: boolean };
  },
): AppCupManageView {
  const { tournament, leaderboard, roster } = snapshot;
  const nameOf = nameLookup(snapshot, opts.unknownLabel);
  const active = tournament.status === 'active';

  // Withdrawn players stay in the matches' user ids, so a withdrawn player with a
  // match that has not started keeps the undo link (#1814).
  const notStarted = leaderboard.matches.filter((match) => isNotStartedCupMatch(match.status));
  const withMatch = new Set(
    notStarted.filter(isOpenForWithdrawal).flatMap((match) => [...(match.team1UserIds ?? []), ...(match.team2UserIds ?? [])]),
  );
  const rosterRow = (team: 1 | 2) => (player: (typeof roster.team1)[number]) => ({
    userId: player.userId,
    name: preferredName(player, opts.unknownLabel),
    team,
    withdrawn: player.withdrawn === true,
    canAct: active && withMatch.has(player.userId),
  });

  const leftBehind = new Set(leftBehindMatches(snapshot).map((match) => match.gameId));

  const matches = notStarted.map((match): AppCupManageMatch => {
    const left = leftBehind.has(match.gameId);
    const canOpen =
      left &&
      opensGamePage({
        viewerId: opts.viewer.id,
        viewerIsAdmin: opts.viewer.isAdmin,
        createdBy: match.createdBy ?? null,
        playerIds: [...(match.team1UserIds ?? []), ...(match.team2UserIds ?? [])],
      });
    const partnerName =
      match.soloPlayOn?.partnerName ?? remainingPartnerName(match, nameOf);
    const showChoice =
      active &&
      match.status === 'scheduled' &&
      isOpenForWithdrawal(match) &&
      match.gameMode === 'fourball_matchplay' &&
      hasWithdrawal(match) &&
      partnerName !== null;
    const values = cupMatchStatusValues(match, {
      nameOf,
      team1Name: tournament.team_1_name,
      team2Name: tournament.team_2_name,
    });
    const statusKey = cupMatchStatusKey({
      status: match.status,
      allScorecardsSubmitted: match.allScorecardsSubmitted ?? false,
      withdrawal: match.withdrawal,
      result: match.result,
    });
    return {
      gameId: match.gameId,
      label: match.matchLabel,
      side1: match.team1PlayerName,
      side2: match.team2PlayerName,
      status: match.playOnChoicePending === true && showChoice ? 'playOnPending' : statusKey,
      withdrawnName: values.name,
      walkoverTeam: values.team,
      canSwap: !left && match.neverPlayed !== true && swapBlock(bundleOf(leaderboard.matches, match)) === null,
      ...(canOpen && { canOpen: true as const }),
      choice: showChoice
        ? {
            partnerName: partnerName as string,
            pending: match.playOnChoicePending === true,
            playOn: match.soloPlayOn != null,
          }
        : null,
    };
  });

  return {
    id: tournament.id,
    name: tournament.name,
    status: tournament.status,
    team1Name: tournament.team_1_name,
    team2Name: tournament.team_2_name,
    players: [...roster.team1.map(rosterRow(1)), ...roster.team2.map(rosterRow(2))],
    matches,
    sideAwards: snapshot.sideAwards.map((award) =>
      award.kind === 'gir'
        ? {
            id: award.id,
            kind: 'gir',
            holeNumber: award.holeNumber,
            points: award.points,
            maxPerTeam: award.maxPerTeam,
            team1Count: award.team1Count,
            team2Count: award.team2Count,
          }
        : {
            id: award.id,
            kind: award.kind,
            holeNumber: award.holeNumber,
            points: award.points,
            slot: award.slot,
            slotCount: award.slotCount,
            winnerUserId: award.winnerUserId,
            noWinner: award.noWinner,
          },
    ),
    sideReports: opts.sideReports,
    finish: {
      progress: cupProgress(leaderboard),
      missingAwards: unregisteredSideAwards(snapshot.sideAwards).map((award) => ({
        kind: award.kind,
        holeNumber: award.holeNumber,
      })),
      activeMatches: activeCupHosts(snapshot).map((match) => ({
        gameId: match.gameId,
        label: match.matchLabel,
        side1: match.team1PlayerName,
        side2: match.team2PlayerName,
        blocksFinish: matchBlocksOneTapFinish(match),
        ...matchesOnIt(leaderboard.matches.filter((other) => other.sourceGameId === match.gameId)),
        ...undecidedOn(leaderboard.matches, match.gameId),
      })),
      unstarted: losingPoints(leaderboard.matches),
      undecided: undecidedMatches(leaderboard.matches, { all: true, versus: VERSUS }),
    },
  };
}

/**
 * Who can be swapped in one match, as `swapOptionsFor` on the web. The bundle (a
 * host and its derived matches, #1441 D3) comes from the snapshot: the organiser
 * can swap from any card in it, and a reserve may not stand in any match of it.
 * `null` when the match is not in this cup. The server's guard table
 * (`validateMatchSwap`) is still what decides, this is only the list.
 */
export function buildAppCupSwapCandidates(
  snapshot: CupSnapshot,
  args: {
    gameId: string;
    candidates: readonly CupSwapCandidate[];
    unknownLabel: string;
  },
): AppCupSwapCandidates | null {
  const { tournament, leaderboard } = snapshot;
  const match = leaderboard.matches.find((candidate) => candidate.gameId === args.gameId);
  if (!match) return null;
  const nameOf = nameLookup(snapshot, args.unknownLabel);

  const bundle = bundleOf(leaderboard.matches, match);
  const team1 = new Set(bundle.flatMap((other) => other.team1UserIds ?? []));
  const idsIn = (matches: readonly Match[]) => [
    ...new Set(matches.flatMap((other) => [...(other.team1UserIds ?? []), ...(other.team2UserIds ?? [])])),
  ];
  const inBundle = idsIn(bundle);

  return {
    gameId: match.gameId,
    label: match.matchLabel,
    side1: match.team1PlayerName,
    side2: match.team2PlayerName,
    blocked: swapBlock(bundle),
    bundled: bundle.length > 1,
    out: idsIn(bundle.filter((other) => other.neverPlayed !== true)).map((userId) => ({
      userId,
      name: nameOf(userId),
      teamName: team1.has(userId) ? tournament.team_1_name : tournament.team_2_name,
      team: team1.has(userId) ? 1 : 2,
    })),
    in: withOtherGroup(
      snapshot,
      match.sourceGameId ?? match.gameId,
      args.candidates
        .filter((candidate) => !candidate.pending && !inBundle.includes(candidate.id))
        .map(({ id, displayName, team }) => ({ userId: id, name: displayName, ...(team && { team }) })),
    ),
  };
}
