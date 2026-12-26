import { describe, it, expect, vi, beforeEach } from 'vitest';
import { buildSupabaseMock } from '@/tests/serverActionMocks';

/**
 * Audit 2026-11-20: a cup finishes only from in progress. A draft cup was never
 * played, so finishing it would crown nobody and send the «cup finished»
 * notice to every participant. The flip itself carries `status = 'active'`.
 */

const snapshotMock = vi.fn();
vi.mock('./getCupSnapshot', () => ({ getCupSnapshot: (...a: unknown[]) => snapshotMock(...a) }));
const endGameMock = vi.fn(async () => ({ ok: true }));
vi.mock('@/lib/games/endGameCore', () => ({ endGameCore: (...a: unknown[]) => endGameMock(...(a as [])) }));
const notifyFinishedMock = vi.fn(async () => new Map<string, boolean>());
vi.mock('@/lib/notifications/events', () => ({
  notifyParticipantsCupFinished: (...a: unknown[]) => notifyFinishedMock(...(a as [])),
}));
vi.mock('./tournamentParticipants', () => ({ loadTournamentParticipantEmails: vi.fn(async () => []) }));
vi.mock('@/lib/mail/cupFinishedNotification', () => ({ sendCupFinishedNotification: vi.fn() }));

function snapshot(status: string, roundCards: unknown[] = [], matches: unknown[] = []) {
  return {
    tournament: { id: 'cup-1', name: 'Ryder Cup', status },
    sideAwards: [],
    roundCards,
    leaderboard: { matches, team1Points: 0, team2Points: 0 },
  };
}

const args = {
  tournamentId: 'cup-1',
  actor: { id: 'u1', name: 'Arrangør' },
  allowMissing: false,
  unknownLabel: 'Ukjent',
};

beforeEach(() => {
  vi.clearAllMocks();
});

describe('finishTournamentCore — only an active cup finishes', () => {
  it('a draft cup: not_started, nothing written, no notice', async () => {
    snapshotMock.mockResolvedValue(snapshot('draft'));
    const admin = buildSupabaseMock([]);
    const writer = buildSupabaseMock([]);
    const { finishTournamentCore } = await import('./finishTournamentCore');

    const result = await finishTournamentCore(admin as never, writer as never, args);

    expect(result).toEqual({ ok: false, error: 'not_started' });
    expect(writer.__fromCalls.filter((c) => c.method === 'update')).toHaveLength(0);
    expect(notifyFinishedMock).not.toHaveBeenCalled();
  });

  it('an active cup: the flip is bound to status active', async () => {
    snapshotMock.mockResolvedValue(snapshot('active'));
    const admin = buildSupabaseMock([]);
    const writer = buildSupabaseMock([{ data: [{ id: 'cup-1' }], error: null }]);
    const { finishTournamentCore } = await import('./finishTournamentCore');

    const result = await finishTournamentCore(admin as never, writer as never, args);

    expect(result).toEqual({ ok: true, alreadyFinished: false });
    const statusEq = writer.__fromCalls.filter(
      (c) => c.table === 'tournaments' && c.method === 'eq' && c.args[0] === 'status',
    );
    expect(statusEq.map((c) => c.args[1])).toEqual(['active']);
    expect(notifyFinishedMock).toHaveBeenCalledTimes(1);
  });
});

/**
 * #3174: the round card is no match, so it is not on the leaderboard. It is
 * still the host the group's matches follow, so finishing the cup ends it.
 */
describe('finishTournamentCore — round cards', () => {
  const card = (gameId: string, submitted: boolean) => ({
    gameId,
    status: 'active',
    sourceGameId: null,
    isRoundCard: true,
    allScorecardsSubmitted: submitted,
    allPlayersWithdrawn: false,
  });
  const derived = {
    gameId: 'singel',
    status: 'active',
    sourceGameId: 'kort-1',
    allScorecardsSubmitted: true,
    allPlayersWithdrawn: false,
  };

  it('ends the round card and leaves the matches to follow it', async () => {
    snapshotMock.mockResolvedValueOnce(snapshot('active', [card('kort-1', true)], [derived]));
    snapshotMock.mockResolvedValue(snapshot('active'));
    const writer = buildSupabaseMock([{ data: [{ id: 'cup-1' }], error: null }]);
    const { finishTournamentCore } = await import('./finishTournamentCore');

    const result = await finishTournamentCore(buildSupabaseMock([]) as never, writer as never, args);

    expect(result.ok).toBe(true);
    expect(endGameMock.mock.calls.map((c) => (c as unknown[])[1])).toEqual(['kort-1']);
  });

  // The round is finished, and the write that finishes its matches failed.
  it('a match left open stops the cup, and the next try finishes it and names the winner', async () => {
    const done = { ...card('kort-1', true), status: 'finished' };
    const afterwards = snapshot('active', [done], [{ ...derived, status: 'finished' }]);
    snapshotMock
      .mockResolvedValueOnce(snapshot('active', [card('kort-1', true)], [derived]))
      .mockResolvedValueOnce(snapshot('active', [done], [derived]))
      .mockResolvedValueOnce(snapshot('active', [done], [derived]))
      .mockResolvedValueOnce({ ...afterwards, leaderboard: { ...afterwards.leaderboard, team2Points: 3 } });
    const { finishTournamentCore } = await import('./finishTournamentCore');
    const writer = buildSupabaseMock([{ data: [{ id: 'cup-1' }], error: null }]);

    expect(await finishTournamentCore(buildSupabaseMock([]) as never, writer as never, args)).toEqual({ ok: false, error: 'match_finish_failed' });
    expect(writer.__fromCalls).toHaveLength(0);
    expect(notifyFinishedMock).not.toHaveBeenCalled();

    expect(await finishTournamentCore(buildSupabaseMock([]) as never, writer as never, args)).toEqual({ ok: true, alreadyFinished: false });
    expect(endGameMock.mock.calls.map((c) => (c as unknown[])[1])).toEqual(['kort-1', 'singel']);
    expect(writer.__fromCalls.find((c) => c.method === 'update')!.args[0]).toMatchObject({ winner_team: 2 });
  });

  it('a round card that is not handed in stops the finish', async () => {
    snapshotMock.mockResolvedValue(
      snapshot('active', [card('kort-1', true), card('kort-2', false)], [derived]),
    );
    const { finishTournamentCore } = await import('./finishTournamentCore');

    const result = await finishTournamentCore(
      buildSupabaseMock([]) as never,
      buildSupabaseMock([]) as never,
      args,
    );

    expect(result).toEqual({ ok: false, error: 'matches_not_submitted' });
    expect(endGameMock).not.toHaveBeenCalled();
  });
});
