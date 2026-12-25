import { beforeEach, describe, expect, it, vi } from 'vitest';
import { buildSupabaseMock } from '@/tests/serverActionMocks';

vi.mock('server-only', () => ({}));
const getGameMock = vi.fn();
vi.mock('@/lib/games/getGameByShortId', () => ({ getGameByShortId: () => getGameMock() }));
const factsMock = vi.fn();
vi.mock('@/lib/games/loadSignupFacts', () => ({ loadSignupFacts: () => factsMock() }));

import { afterWithdrawal } from './afterWithdrawal';

// Type A (#3192): when the withdrawal page may promise «du kan melde deg på igjen».

const GAME = { id: 'game-1', short_id: 'abc12345' };
const PLAYER = 'player-1';
const TURNED_DOWN = { user_id: PLAYER, status: 'rejected', decided_by_user_id: 'organiser' };

function ask(own: unknown, error: unknown = null) {
  return afterWithdrawal(buildSupabaseMock([{ data: own, error }] as never) as never, GAME, PLAYER);
}

beforeEach(() => {
  getGameMock.mockReset().mockResolvedValue({
    ...GAME,
    status: 'scheduled',
    registration_mode: 'manual_approval',
    registration_type: 'solo',
    game_mode: 'stableford',
    signups_closed_at: null,
    signup_deadline: null,
    let_friends_skip_gate: false,
  });
  factsMock.mockReset().mockResolvedValue({
    isAlreadyRegistered: true,
    requestView: 'none',
    hasPendingInvitation: false,
    isClubMember: false,
    viewerIsFriend: false,
    isFull: false,
  });
});

describe('afterWithdrawal', () => {
  it.each([
    ['no request', null],
    ['an approved request', { ...TURNED_DOWN, status: 'approved' }],
    ['their own no', { ...TURNED_DOWN, decided_by_user_id: PLAYER }],
  ])('%s → the request goes, and the player can sign up again', async (_label, own) => {
    expect(await ask(own)).toEqual({ requestStays: false, canSignUpAgain: true });
  });

  it.each([
    ['only teams with an invitation get in', { registration_mode: 'invite_only', registration_type: 'team' }],
    ['the form for a player alone is refused', { registration_mode: 'invite_only', registration_type: 'both', game_mode: 'best_ball' }],
    ['the signup is closed', { signups_closed_at: '2026-01-01T00:00:00Z' }],
  ])('no request, but %s → the organiser must add them', async (_label, over) => {
    getGameMock.mockResolvedValue({ ...(await getGameMock()), ...over });
    expect(await ask(null)).toEqual({ requestStays: false, canSignUpAgain: false });
  });

  it('turned down, and the round takes requests → stays, no way back in alone', async () => {
    expect(await ask(TURNED_DOWN)).toEqual({ requestStays: true, canSignUpAgain: false });
  });

  it('turned down, but the round signs players up directly → stays, can sign up again', async () => {
    getGameMock.mockResolvedValue({ ...(await getGameMock()), registration_mode: 'open' });
    expect(await ask(TURNED_DOWN)).toEqual({ requestStays: true, canSignUpAgain: true });
  });

  it('turned down, and the signup is closed → no way back in', async () => {
    getGameMock.mockResolvedValue({
      ...(await getGameMock()),
      registration_mode: 'open',
      signups_closed_at: '2026-01-01T00:00:00Z',
    });
    expect(await ask(TURNED_DOWN)).toEqual({ requestStays: true, canSignUpAgain: false });
  });

  it('turned down, and the facts cannot be read → stays, says nothing about signing up', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    factsMock.mockRejectedValue(new Error('boom'));
    expect(await ask(TURNED_DOWN)).toEqual({ requestStays: true, canSignUpAgain: null });
  });

  it('the game cannot be read → says nothing about signing up', async () => {
    getGameMock.mockResolvedValue(null);
    expect(await ask(null)).toEqual({ requestStays: false, canSignUpAgain: null });
  });

  it('a failed read of the request is logged, and answers neither', async () => {
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    expect(await ask(null, { message: 'boom' })).toEqual({ requestStays: null, canSignUpAgain: null });
    expect(errorSpy).toHaveBeenCalled();
  });
});
