import type { LeagueSnapshot } from './getLigaSnapshot';
import type { AppLeagueParticipantDetails, AppLeagueSurvey, AppLeagueView } from './appLeagueView';
import { participantShareUrl } from './joinCode';
import { leagueSelfServiceState } from './selfService';
import { normalizeSimSettings } from './simSettings';
import { leagueTable } from './standingsFormat';
import type { LeagueFormat, LeagueScoring, LeagueStatus, StandingsModel } from './types';
import { playerName } from '../names/playerName';

const SCORINGS: readonly LeagueScoring[] = ['net', 'gross', 'both'];
const MODELS: readonly StandingsModel[] = ['total', 'average', 'best_n', 'points'];
const STATUSES: readonly LeagueStatus[] = ['draft', 'active', 'finished'];

/**
 * The app's league page from the same snapshot the web page renders (#2638),
 * so the table and the settings have one home (`getLigaSnapshot`). Pure: the
 * route has already loaded the snapshot and passed the viewer gate.
 *
 * `details` is the full name and HCP per participant, which the route reads
 * only for a caller who is a participant; without it both stay null.
 *
 * `isClubMember` comes from `canViewLeague`, which answers false for a caller
 * who is already a participant. That is harmless here: `canJoin` needs
 * `!isParticipant` and `canLeave` does not read membership (#2839).
 *
 * `canOpenCards` comes from `canOpenLeagueCards`. Without it a cell carries no
 * flight (`gameId: null`), so the app links no card the gate would refuse.
 * The wire is unchanged, so every app build follows it.
 *
 * `survey` (#3044) is read by the route, for a participant only.
 */
export function buildAppLeagueView(
  snapshot: LeagueSnapshot,
  userId: string,
  details: ReadonlyMap<string, AppLeagueParticipantDetails> | null = null,
  isClubMember = false,
  canOpenCards = false,
  survey: AppLeagueSurvey | null = null,
): AppLeagueView {
  const { league, rounds, participants, standings } = snapshot;
  const scoring = SCORINGS.find((s) => s === league.scoring) ?? 'net';
  const table = leagueTable(standings, scoring);
  const mine = participants.find((p) => p.userId === userId);
  const isParticipant = mine !== undefined;
  const status = STATUSES.find((s) => s === league.status) ?? 'draft';
  // The web page's rule (#452), so the app shows the same buttons (#2839).
  const { canJoin, canLeave } = leagueSelfServiceState({
    groupId: league.group_id,
    status,
    isClubMember,
    isParticipant,
    hasPlayed: mine?.hasPlayed ?? false,
  });

  return {
    league: {
      id: league.id,
      name: league.name,
      status,
      // DB CHECK (0087) allows the three formats only.
      format: league.format as LeagueFormat,
      scoring,
      standingsModel: MODELS.find((m) => m === league.standings_model) ?? 'total',
      bestN: league.best_n_count,
      isSimulator: league.is_simulator,
      simSettings: normalizeSimSettings(league.sim_settings),
      seasonStart: league.season_start,
      seasonEnd: league.season_end,
      hcpAllowancePct: league.hcp_allowance_pct,
      hcpMaxStrokes: league.hcp_max_strokes,
      shareUrl: participantShareUrl(league, isParticipant),
    },
    rounds: rounds.map((r) => ({
      id: r.id,
      label: r.label,
      sequence: r.sequence,
      opensAt: r.opensAt,
      closesAt: r.closesAt,
      ready: r.courseId !== null && r.teeBoxId !== null,
      teeName: r.teeName,
      courseName: r.courseName,
      delivered: r.deliveredUserIds,
      notCounting: r.notCountingUserIds,
      inProgress: r.inProgressUserIds,
      awaitingMarker: r.awaitingMarker,
      simSettings: r.simSettings,
      overriddenKeys: r.overriddenKeys,
      settingsLocked: r.settingsLocked,
    })),
    participants: participants.map((p) => ({
      userId: p.userId,
      name: playerName(p),
      fullName: details?.get(p.userId)?.fullName ?? null,
      hcpIndex: details?.get(p.userId)?.hcpIndex ?? null,
    })),
    standings: (table?.rows ?? []).map((row) => ({
      userId: row.userId,
      rank: row.rank,
      value: row.value,
      ranked: row.ranked,
      roundsPlayed: row.roundsPlayed,
      perRound: row.perRound.map((c) => ({
        roundId: c.roundId,
        value: c.value,
        points: c.points,
        penalised: c.penalised,
        gameId: canOpenCards ? c.gameId : null,
      })),
    })),
    me: {
      userId,
      isParticipant,
      isOrganizer: league.created_by === userId,
      canJoin,
      canLeave,
      ...(survey ? { survey: { state: survey.state, closesAt: survey.closesAt } } : {}),
    },
  };
}
