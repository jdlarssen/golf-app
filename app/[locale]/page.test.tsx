import { isValidElement, type ReactElement, type ReactNode } from 'react';
import { expect, it, vi } from 'vitest';
import no from '@/messages/no.json';

vi.mock('@/lib/auth/userId', () => ({ getProxyVerifiedUserId: async () => 'nina' }));
vi.mock('@/lib/supabase/server', () => ({ getServerClient: async () => ({}) }));

import Home from './page';

function elements(node: ReactNode): ReactElement<Record<string, unknown>>[] {
  if (Array.isArray(node)) return node.flatMap(elements);
  if (!isValidElement<Record<string, unknown>>(node)) return [];
  return [node, ...elements(node.props.children as ReactNode)];
}

// #3174: an invitee with a finished profile lands here from /complete-profile.
it.each([
  ['cup_round', no.onboarding.inviteNoticeCupRound],
  ['game_started', no.onboarding.inviteNoticeGameStarted],
  ['noe annet', undefined],
])('why the invitation gave no place: %s', async (flag, text) => {
  const page = elements(await Home({ searchParams: Promise.resolve({ invite_notice: flag }) }));
  expect(page.find((el) => el.props.testId === 'home-invite-notice')?.props.children).toBe(text);
});
