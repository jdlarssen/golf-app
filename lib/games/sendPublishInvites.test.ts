import { describe, it, expect, vi, beforeEach } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '@/lib/database.types';

// The core is the system boundary here: its own tests cover what one address does.
const coreMock = vi.fn();
vi.mock('@/lib/games/inviteToGame', () => ({
  inviteEmailToGameCore: (...args: unknown[]) => coreMock(...args),
}));

// K10-1 (#3042): the organiser's co-players, read once per publish.
const coPlayerIdsMock = vi.fn(async (_userId: string) => ['friend-1']);
vi.mock('@/lib/users/getCoPlayerIds', () => ({
  getCoPlayerIds: (userId: string) => coPlayerIdsMock(userId),
}));

const client = { tag: 'request-client' } as unknown as SupabaseClient<Database>;

function params(emails: string[]) {
  return {
    client,
    gameId: 'game-1',
    inviterUserId: 'organiser-1',
    inviterName: 'Ola',
    isAdmin: false,
    emails,
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
});

describe('sendPublishInvites', () => {
  it('sends nothing for no addresses', async () => {
    const { sendPublishInvites } = await import('./sendPublishInvites');
    await expect(sendPublishInvites(params([]))).resolves.toEqual({ failed: 0 });
    expect(coreMock).not.toHaveBeenCalled();
  });

  it("passes the caller's client, isAdmin and inviter on for each address", async () => {
    coreMock.mockResolvedValue({ ok: true, kind: 'sent', email: 'x' });
    const { sendPublishInvites } = await import('./sendPublishInvites');

    await sendPublishInvites(params(['a@example.com', 'b@example.com']));

    expect(coreMock).toHaveBeenCalledTimes(2);
    for (const [call] of coreMock.mock.calls) {
      expect(call).toMatchObject({
        gameId: 'game-1',
        inviterUserId: 'organiser-1',
        inviterName: 'Ola',
        isAdmin: false,
      });
      expect(call.client).toBe(client);
      expect('viewer' in call).toBe(false);
    }
    expect(coreMock.mock.calls.map(([c]) => c.rawEmail)).toEqual(['a@example.com', 'b@example.com']);
  });

  it('reads the co-players once for all addresses and hands them to the core (K10-1)', async () => {
    coreMock.mockResolvedValue({ ok: true, kind: 'sent', email: 'x' });
    const { sendPublishInvites } = await import('./sendPublishInvites');

    await sendPublishInvites(params(['a@example.com', 'b@example.com', 'c@example.com']));

    expect(coPlayerIdsMock).toHaveBeenCalledTimes(1);
    expect(coPlayerIdsMock).toHaveBeenCalledWith('organiser-1');
    for (const [call] of coreMock.mock.calls) {
      expect(call.coPlayerIds).toEqual(new Set(['friend-1']));
    }
  });

  it('an admin knows every account, so no co-player lookup runs', async () => {
    coreMock.mockResolvedValue({ ok: true, kind: 'added', email: 'x' });
    const { sendPublishInvites } = await import('./sendPublishInvites');

    await sendPublishInvites({ ...params(['a@example.com']), isAdmin: true });

    expect(coPlayerIdsMock).not.toHaveBeenCalled();
    expect(coreMock.mock.calls[0]![0].coPlayerIds).toBeUndefined();
  });

  it('counts refusals and rejected promises as failures, and never throws', async () => {
    coreMock
      .mockResolvedValueOnce({ ok: true, kind: 'added', email: 'a@example.com' })
      .mockResolvedValueOnce({ ok: false, reason: 'disposable_email' })
      .mockRejectedValueOnce(new Error('network'));
    const { sendPublishInvites } = await import('./sendPublishInvites');

    await expect(
      sendPublishInvites(params(['a@example.com', 'b@example.com', 'c@example.com'])),
    ).resolves.toEqual({ failed: 2 });
  });
});
