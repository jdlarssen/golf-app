import { render, screen } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';
import no from '@/messages/no.json';
import { buildSupabaseMock } from '@/tests/serverActionMocks';

/**
 * #3174: an invitation that gave no place is used up at login, and the player is
 * told why here (`invite_notice`, from `afterLogin`). With a finished profile the
 * page sends the player home, and the notice goes along.
 */

const { state } = vi.hoisted(() => ({ state: { completedAt: null as string | null } }));
const db = vi.hoisted(() => ({ current: null as unknown }));
vi.mock('next/navigation', () => ({
  redirect: (url: string) => {
    throw new Error(`redirect ${url}`);
  },
}));
vi.mock('@/lib/auth/userId', () => ({ getProxyVerifiedUserId: async () => 'nina' }));
vi.mock('@/lib/supabase/server', () => ({ getServerClient: async () => db.current }));
vi.mock('@/components/ui/AppShell', () => ({ AppShell: ({ children }: { children: React.ReactNode }) => <>{children}</> }));
vi.mock('./actions', () => ({ completeProfile: vi.fn() }));
vi.mock('./OnboardingFields', () => ({ OnboardingFields: () => null }));

import CompleteProfile from './page';

const open = (query: Record<string, string>) => CompleteProfile({ searchParams: Promise.resolve(query) });

beforeEach(() => {
  state.completedAt = null;
  db.current = buildSupabaseMock([], {}, {
    byTable: { users: [{ get data() { return { profile_completed_at: state.completedAt }; }, error: null }] },
  });
});

it.each([
  ['cup_round', no.onboarding.inviteNoticeCupRound],
  ['game_started', no.onboarding.inviteNoticeGameStarted],
])('without a finished profile: %s is said on the page', async (flag, text) => {
  render(await open({ invite_notice: flag }));
  expect(screen.getByText(text)).toBeInTheDocument();
});

it('the profile cannot be read: the error screen, never an empty form', async () => {
  db.current = buildSupabaseMock([], {}, { byTable: { users: [{ data: null, error: { message: 'nede' } }] } });
  await expect(open({ next: '/games/g1' })).rejects.toMatchObject({ message: 'nede' });
});

it.each([
  ['the notice goes home', { invite_notice: 'cup_round' }, '/?invite_notice=cup_round'],
  ['an unknown flag is dropped', { invite_notice: 'noe annet' }, '/'],
  ['a place to go is kept', { next: '/games/g1' }, '/games/g1'],
])('with a finished profile: %s', async (_what, query, target) => {
  state.completedAt = '2026-01-01T00:00:00Z';
  await expect(open(query)).rejects.toThrow(`redirect ${target}`);
  const calls = (db.current as ReturnType<typeof buildSupabaseMock>).__fromCalls;
  expect(calls.some((c) => ['insert', 'update', 'delete', 'upsert'].includes(c.method))).toBe(false);
});
