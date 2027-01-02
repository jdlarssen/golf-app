import { isValidElement, type ReactElement, type ReactNode } from 'react';
import { beforeEach, expect, it, vi } from 'vitest';
import no from '@/messages/no.json';
import { createAdminClientMock } from '@/lib/supabase/testing/adminClientMock';

/**
 * #3174: which reason a signed-in player reads on a game in a cup. The rule is
 * `signupView` (lib/games/signupOffer.test.ts); this is the page's own part: an
 * invitation and a request on a round that matches read give no place.
 */

const { state } = vi.hoisted(() => ({
  state: { game: {}, matches: [] as object[], request: null as object | null, invitations: [] as object[], failing: '' },
}));
const fake = createAdminClientMock({
  tokens: {},
  respond: (op) => {
    if (op.table === state.failing) return { data: null, error: { message: `${op.table} did not answer` } };
    if (op.table === 'users') return { data: { profile_completed_at: 'T', email: 'kari@example.test', name: 'Kari Prøve' } };
    if (op.table === 'games') return { data: state.matches };
    if (op.table === 'game_registration_requests') return { data: state.request };
    return { data: op.table === 'invitations' ? state.invitations : null };
  },
});
vi.mock('@/lib/supabase/admin', () => ({ getAdminClient: () => fake.client }));
vi.mock('@/lib/supabase/server', () => ({
  getServerClient: async () => ({ auth: { getUser: async () => ({ data: { user: { id: 'kari' } } }) } }),
}));
vi.mock('@/lib/games/getGameByShortId', () => ({
  getGameByShortId: async () => ({
    id: 'g1', short_id: 'abc12345', name: 'Dag 1', status: 'scheduled', registration_mode: 'invite_only', registration_type: 'solo',
    game_mode: 'stableford', mode_config: { kind: 'stableford', team_size: 1 }, group_id: null, created_by: 'per', courses: null, tee_box: null,
    scheduled_tee_off_at: null, timezone: 'Europe/Oslo', prizes: [], entry_fee_kr: null, payment_link: null, ...state.game,
  }),
}));
vi.mock('@/lib/games/loadSignupFacts', () => ({ readSeatFacts: async () => ({ isFull: false, seats: null }) }));
vi.mock('@/lib/games/teamFriendPicker', () => ({ loadTeamFriendPicker: async () => ({ friends: [], friendLinkPath: null }) }));
vi.mock('@/lib/games/getGameSocialProof', () => ({ getGameSocialProof: async () => null }));

import SignupPage from './page';
import { RegistrationForm } from './RegistrationForm';
import { RequestSentView } from './RegisteredViews';
import { TeamRegistrationForm } from './TeamRegistrationForm';

function elements(node: ReactNode): ReactElement<Record<string, unknown>>[] {
  if (Array.isArray(node)) return node.flatMap(elements);
  if (!isValidElement<Record<string, unknown>>(node)) return [];
  return [node, ...elements(node.props.children as ReactNode)];
}
const open = async () =>
  elements(await SignupPage({ params: Promise.resolve({ shortId: 'abc12345' }), searchParams: Promise.resolve({}) } as never));
const says = (page: ReactElement<Record<string, unknown>>[], text: string) => page.some((el) => el.props.children === text);

const IN_CUP = { tournament_id: 'cup', is_round_card: false, source_game_id: null };
const PENDING = { id: 'r1', status: 'pending', team_request_id: null, is_team_captain: false, team_name: null };
const TEXT = no.signup;

beforeEach(() => {
  Object.assign(state, { game: IN_CUP, matches: [], request: null, invitations: [], failing: '' });
});

it.each([
  ['invited to an ordinary cup match', [], [{ id: 'i', invited_by: 'per' }], TEXT.inviteHasPendingBanner],
  ['not invited', [], [], TEXT.signupsClosedCupBanner],
  ['invited to a round that matches read', [{ id: 'm1' }], [{ id: 'i', invited_by: 'per' }], TEXT.signupsClosedCupBanner],
])('%s', async (_what, matches, invitations, text) => {
  Object.assign(state, { matches, invitations });
  const page = await open();
  expect([TEXT.inviteHasPendingBanner, TEXT.signupsClosedCupBanner].filter((t) => says(page, t))).toEqual([text]);
});

// The inbox holds nothing about an open invitation; the link in the e-mail does.
it.each([
  ['an ordinary cup match', IN_CUP],
  ['an ordinary game for invited players', {}],
])('an open invitation to %s: the way in is the e-mail, and no link to the inbox', async (_what, links) => {
  Object.assign(state, { game: links, invitations: [{ id: 'i', invited_by: 'per' }] });
  const page = await open();
  expect(says(page, TEXT.inviteHasPendingBanner)).toBe(true);
  expect(TEXT.inviteHasPendingBanner).toMatch(/lenken i e-posten/);
  expect(page.filter((el) => el.props.href === '/innboks')).toEqual([]);
});

it('a request on a round that matches read: the players are set in the cup, and no answer is promised', async () => {
  Object.assign(state, { matches: [{ id: 'm1' }], request: PENDING });
  const page = await open();
  expect(says(page, TEXT.signupsClosedCupBanner)).toBe(true);
  expect(page.some((el) => el.type === RequestSentView)).toBe(false);
});

it.each([
  ['an ordinary game with a waiting list', {}, true],
  ['a cup match', IN_CUP, false],
])('a request on %s: the receipt, and a place from the waiting list promised: %s', async (_what, links, waitlist) => {
  Object.assign(state, { game: { registration_mode: 'open', waitlist_enabled: true, ...links }, request: PENDING });
  expect((await open()).find((el) => el.type === RequestSentView)?.props.waitlist).toBe(waitlist);
});

// #3192: nobody can answer the captain once the signup is closed or the round
// has started, so the page says that and keeps the way to the team.
const TEAM_ROUND = { registration_mode: 'manual_approval', registration_type: 'team', game_mode: 'texas_scramble', mode_config: { kind: 'texas_scramble', team_size: 2 } };
it.each([
  ['open', {}, TEXT.captainInvitedBanner],
  ['closed by hand', { signups_closed_at: '2026-12-01T10:00:00Z' }, TEXT.signupsClosedBanner],
  ['past the deadline', { signup_deadline: '2026-12-01T10:00:00Z' }, 'signups-closed-deadline'],
  ['in a cup', IN_CUP, TEXT.signupsClosedCupBanner],
  ['started', { status: 'active' }, 'signup-locked'],
])('a teammate who has not answered, on a round that is %s', async (_what, game, expected) => {
  Object.assign(state, { game: { ...TEAM_ROUND, ...game }, request: { ...PENDING, team_request_id: 'captain' } });
  const page = await open();
  const shown = [TEXT.captainInvitedBanner, TEXT.signupsClosedBanner, TEXT.signupsClosedCupBanner].filter((t) => says(page, t));
  const ids = ['signups-closed-deadline', 'signup-locked'].filter((id) => page.some((el) => el.props.testId === id));
  expect([...shown, ...ids]).toEqual([expected]);
  expect(page.some((el) => el.props.href === '/signup/abc12345/team')).toBe(true);
});

// #3199: a read that fails shows the error screen. Before, an invited player or
// a club member read that the round needs an invitation, and one already in got the form.
it.each(['group_members', 'invitations', 'game_players', 'game_registration_requests'])('%s does not answer: the page throws', async (failing) => {
  Object.assign(state, { game: { group_id: 'klubb' }, failing });
  await expect(open()).rejects.toMatchObject({ message: `${failing} did not answer` });
});

// #3192: only the organiser can let the player in, so the page says that and shows no form.
const TURNED_DOWN = { ...PENDING, game_id: 'g1', user_id: 'kari', status: 'rejected', decided_by_user_id: 'per' };
const WITHDREW_TEAM = { ...TURNED_DOWN, status: 'withdrawn', is_team_captain: true, decided_by_user_id: null };
it.each([
  ['the organiser said no, on a round that asks', { registration_mode: 'manual_approval' }, TURNED_DOWN, TEXT.errors.request_rejected],
  ['the organiser said no, on a round for invited players', {}, TURNED_DOWN, TEXT.errors.request_rejected],
  ['the organiser said no, on a round with teams', TEAM_ROUND, TURNED_DOWN, TEXT.errors.request_rejected],
  ['the captain withdrew the team', TEAM_ROUND, WITHDREW_TEAM, TEXT.errors.organiser_must_add],
  ['the player took the request back', { registration_mode: 'manual_approval' }, { ...TURNED_DOWN, status: 'withdrawn', decided_by_user_id: null }, null],
  ['the round is open', { registration_mode: 'open' }, TURNED_DOWN, null],
])('%s', async (_what, game, request, text) => {
  Object.assign(state, { game, request });
  const page = await open();
  const shown = [TEXT.errors.request_rejected, TEXT.errors.organiser_must_add].filter((t) => says(page, t));
  expect(shown).toEqual(text ? [text] : []);
  expect(page.some((el) => el.type === RegistrationForm || el.type === TeamRegistrationForm)).toBe(text === null);
});
