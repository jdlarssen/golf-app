import { Children, type ReactNode } from 'react';
import { expect, it, vi } from 'vitest';
import { buildMiniCupConfig } from '@/lib/games/miniCup';
import { buildSupabaseMock } from '@/tests/serverActionMocks';
import { findElement as find } from '@/tests/findElement';

/**
 * The wiring from the page to the queue gate (#3174): the gate needs my team and
 * the round's `mode_config` to know which holes the team shares. The rule is
 * `queueGateCards` (lib/games/teamDelivery.test.ts), and what the button does with
 * the list is SubmitForm.test.tsx.
 */

const { state, cards, sibling, front } = vi.hoisted(() => ({
  state: { mySubmittedAt: null as string | null, cup: null as string | null, isKnockout: false, back9: false },
  cards: vi.fn(),
  sibling: vi.fn(async () => null as unknown),
  front: vi.fn(async () => new Map()),
}));

const player = (user_id: string, submitted_at: string | null) => ({
  user_id, submitted_at, team_number: 1, flight_number: 1, withdrawn_at: null,
  course_handicap: 10, tee_gender: 'mens', tee_box: null, users: { name: user_id },
});

vi.mock('next/server', () => ({ after: () => undefined }));
vi.mock('next-intl/server', () => ({ getLocale: async () => 'no', getTranslations: async () => (key: string, values?: object) => (key.startsWith('missingFor') || key === 'confirmOthers' ? `${key} ${Object.values(values ?? {}).join(' ')}` : key) }));
vi.mock('@/i18n/navigation', () => ({
  Link: () => null,
  useRouter: () => ({}),
  redirect: ({ href }: { href: string }) => {
    throw new Error(`redirect ${href}`);
  },
}));
vi.mock('@/lib/supabase/server', () => ({
  getServerClient: async () =>
    buildSupabaseMock([], {}, {
      byTable: {
        games: [{ data: { courses: { name: 'Bane' }, tee_boxes: null }, error: null }],
        course_holes: [{ data: [{ hole_number: 1, par_mens: 4, par_ladies: 4, par_juniors: 4, stroke_index: 1 }], error: null }],
        scores: [{ data: [], error: null }],
      },
    }),
}));
vi.mock('@/lib/auth/userId', () => ({ getProxyVerifiedUserId: async () => 'me' }));
vi.mock('@/lib/auth/profileGate', () => ({ isProfileIncomplete: async () => false }));
vi.mock('@/lib/notifications/markRead', () => ({ markReadOnVisit: vi.fn() }));
vi.mock('@/lib/league/setFlightMarkerCore', () => ({ loadMarkerChoice: async () => null }));
vi.mock('@/lib/games/loadFlightDelivery', () => ({ loadFlightDeliveryCards: cards }));
vi.mock('@/lib/games/segmentSibling', () => ({ findSegmentSibling: sibling }));
vi.mock('@/lib/supabase/admin', () => ({ getAdminClient: () => ({}) }));
vi.mock('@/lib/games/segmentCards', () => ({ segmentCards: front }));
vi.mock('./actions', () => ({ submitScorecard: vi.fn() }));
vi.mock('./SubmitForm', () => ({ SubmitForm: () => null }));
vi.mock('@/lib/games/getGameWithPlayers', () => ({
  getGameWithPlayers: async () => ({
    game: {
      id: 'g1', name: 'Runde 1', status: 'active', course_id: 'c1', created_by: 'org', tournament_id: state.cup, is_round_card: !state.isKnockout, source_game_id: null,
      game_mode: state.isKnockout ? 'mini_cup' : 'solo_strokeplay', hole_from: state.back9 ? 10 : 1, hole_to: 18,
      mode_config: state.isKnockout ? buildMiniCupConfig() : { kind: 'solo_strokeplay', team_size: 1, team_ball: [{ from: 17, to: 18, format: 'foursomes_matchplay' }] },
    },
    players: [player('me', state.mySubmittedAt), player('makker', null)],
  }),
}));

import SubmitPage from './page';
import { Banner } from '@/components/ui/Banner';
import { SubmitForm } from './SubmitForm';

it.each([
  ['my own card', null, [], ['me', 'makker:17', 'makker:18']],
  ['only a flightmate\'s card is left', '2026-12-25T12:00:00Z', [{ userId: 'gjest', name: 'Gjest', isGuest: true, missingHoles: 0 }], ['me', 'gjest', 'makker:17', 'makker:18']],
])('%s: the gate gets the holes my team shares', async (_label, submittedAt, flightCards, expected) => {
  state.mySubmittedAt = submittedAt;
  cards.mockResolvedValue(flightCards);
  const page = await SubmitPage({ params: Promise.resolve({ id: 'g1' }), searchParams: Promise.resolve({}) });
  // The body is an async server component, so call it as React would.
  const body = find(page, (element) => 'flightCards' in element.props || 'deliveredUserIds' in element.props)!;
  const content = await (body.type as (props: unknown) => Promise<ReactNode>)(body.props);
  expect(find(content, (element) => element.type === SubmitForm)!.props.deliveredUserIds).toEqual(expected);
});

/** #3174: a guest on a round card can go in with holes left; the button then asks first. */
it('a guest with holes left: the page says so, and the form asks', async () => {
  state.mySubmittedAt = '2026-12-25T12:00:00Z';
  state.cup = 'cup';
  cards.mockResolvedValue([{ userId: 'gjest', name: 'Gjest', isGuest: true, missingHoles: 2 }]);
  const page = await SubmitPage({ params: Promise.resolve({ id: 'g1' }), searchParams: Promise.resolve({}) });
  expect(cards).toHaveBeenLastCalledWith('g1', 'me', expect.objectContaining({ is_round_card: true }));
  const body = find(page, (element) => 'deliveredUserIds' in element.props)!;
  const content = await (body.type as (props: unknown) => Promise<ReactNode>)(body.props);
  expect(find(content, (element) => element.type === SubmitForm)!.props).toMatchObject({
    missingHoles: 2,
    alsoFor: ['gjest'],
    confirmText: 'confirmOthers Gjest\n\nmissingFor Gjest 2\nmissingForAfter 2\n\nemptyHoleInMatch',
  });
  expect(find(content, (element) => element.props.testId === 'flight-missing-holes')).not.toBeNull();
});

it('full cards and guests with holes left have a button each', async () => {
  state.mySubmittedAt = '2026-12-25T12:00:00Z';
  state.cup = 'cup';
  cards.mockResolvedValue([
    { userId: 'tuva', name: 'Tuva', isGuest: true, missingHoles: 1 },
    { userId: 'even', name: 'Even', isGuest: false, missingHoles: 0 },
    { userId: 'aksel', name: 'Aksel', isGuest: true, missingHoles: 2 },
  ]);
  const page = await SubmitPage({ params: Promise.resolve({ id: 'g1' }), searchParams: Promise.resolve({}) });
  const body = find(page, (element) => 'deliveredUserIds' in element.props)!;
  const content = await (body.type as (props: unknown) => Promise<ReactNode>)(body.props);
  const forms: Record<string, unknown>[] = [];
  find(content, (element) => {
    if (element.type === SubmitForm) forms.push(element.props);
    return false;
  });
  expect(forms.map((form) => [form.alsoFor, form.missingHoles])).toEqual([
    [['even'], 0],
    [['tuva', 'aksel'], 3],
  ]);
  expect(forms[0]!.confirmText).toBeUndefined();
  expect(forms.map((form) => form.emptyHolesOk)).toEqual([[], ['tuva', 'aksel']]);
  // One line per player, so a hole the team shares is not added up twice.
  expect(forms[1]!.confirmText).toContain('missingFor Tuva 1\nmissingFor Aksel 2');
});

/** #3174: the same sentence twice says nothing about how many it is. */
it('two guests with the same name and as many holes left share one sentence', async () => {
  state.mySubmittedAt = '2026-12-25T12:00:00Z';
  state.cup = 'cup';
  cards.mockResolvedValue([
    { userId: 'a1', name: 'Anna', isGuest: true, missingHoles: 2 },
    { userId: 'bo', name: 'Bo', isGuest: true, missingHoles: 2 },
    { userId: 'a2', name: 'Anna', isGuest: true, missingHoles: 2 },
    { userId: 'a3', name: 'Anna', isGuest: true, missingHoles: 1 },
  ]);
  const page = await SubmitPage({ params: Promise.resolve({ id: 'g1' }), searchParams: Promise.resolve({}) });
  const body = find(page, (element) => 'deliveredUserIds' in element.props)!;
  const content = await (body.type as (props: unknown) => Promise<ReactNode>)(body.props);
  expect(find(content, (element) => element.type === SubmitForm)!.props.confirmText).toContain(
    'missingForEach Anna og Anna 2\nmissingFor Bo 2\nmissingFor Anna 1\nmissingForAfter 7',
  );
});

/** #3174, #3199: on a card in a cup or a knockout, an empty hole can leave a match without a winner. */
it.each([
  ['a cup', 'cup', false, 'emptyHoleInMatch'],
  ['a knockout', null, true, 'emptyHoleInMatch'],
  ['no cup', null, false, undefined],
])('a missing hole, %s', async (_label, cup, isKnockout, note) => {
  state.mySubmittedAt = null;
  state.cup = cup;
  state.isKnockout = isKnockout;
  cards.mockResolvedValue([]);
  const page = await SubmitPage({ params: Promise.resolve({ id: 'g1' }), searchParams: Promise.resolve({}) });
  const body = find(page, (element) => 'flightCards' in element.props)!;
  const content = await (body.type as (props: unknown) => Promise<ReactNode>)(body.props);
  expect(find(content, (element) => element.type === SubmitForm)!.props).toMatchObject({ missingHoles: 1 });
  expect(find(content, (element) => element.type === SubmitForm)!.props.matchNote).toBe(note);
  const banner = find(content, (element) => element.type === Banner)!;
  expect(Children.toArray(banner.props.children as ReactNode).join('').trim()).toBe(`missingHolesBanner${note ? ` ${note}` : ''}`);
});

/** #3174: on a split cup day the delivery locks the game with holes 1–9 too, so its empty holes count in the question. */
it.each([
  ['none of 1–9 played', null, [], 9, 'active'],
  ['two of 1–9 left', null, [1, 2, 3, 4, 5, 6, 7], 2, 'active'],
  ['all of 1–9 played', null, [1, 2, 3, 4, 5, 6, 7, 8, 9], 0, 'active'],
  ['1–9 already delivered', '2026-12-25T10:00:00Z', [], 0, 'active'],
  ['the organiser finished 1–9', null, [], 0, 'finished'],
])('holes 10–18 of a split cup day, %s', async (_label, mySubmittedAt, filled, missingHoles, status) => {
  Object.assign(state, { mySubmittedAt: null, cup: 'cup', isKnockout: false, back9: true });
  cards.mockResolvedValue([]);
  sibling.mockResolvedValueOnce({ gameId: 'front', gameMode: 'greensome_matchplay', holeSegment: 'front9', mySubmittedAt, myTeamNumber: 1, status });
  front.mockResolvedValue(new Map([['me', { filled: new Map(filled.map((hole) => [hole, 0])), newestAt: 0 }]]));
  const page = await SubmitPage({ params: Promise.resolve({ id: 'g1' }), searchParams: Promise.resolve({}) });
  const body = find(page, (element) => 'flightCards' in element.props)!;
  const content = await (body.type as (props: unknown) => Promise<ReactNode>)(body.props);
  state.back9 = false;
  // The course in this test has only hole 1, so this game has no holes of its own to miss.
  expect(find(content, (element) => element.type === SubmitForm)!.props).toMatchObject({ missingHoles });
});

/** #3174: on a split cup day the guests' cards go along, and the page names them before the tap. */
it.each([
  ['my own card', null, 'flight.submitButton'],
  ['only the guest is left', '2026-12-25T12:00:00Z', 'submitOthersButton'],
])('a guest on a split cup day, %s: named, and the strokes of both halves come first', async (_label, mySubmittedAt, label) => {
  Object.assign(state, { mySubmittedAt, cup: 'cup', isKnockout: false, back9: true });
  cards.mockResolvedValue([{ userId: 'gjest', name: 'Gjest', isGuest: true, missingHoles: 0 }]);
  sibling.mockResolvedValue({ gameId: 'front', gameMode: 'greensome_matchplay', holeSegment: 'front9', mySubmittedAt, myTeamNumber: 1, status: 'active' });
  const page = await SubmitPage({ params: Promise.resolve({ id: 'g1' }), searchParams: Promise.resolve({}) });
  const body = find(page, (element) => 'flightCards' in element.props || 'deliveredUserIds' in element.props)!;
  const content = await (body.type as (props: unknown) => Promise<ReactNode>)(body.props);
  state.back9 = false;
  sibling.mockResolvedValue(null);
  const form = find(content, (element) => element.type === SubmitForm)!.props;
  expect(form).toMatchObject({ alsoFor: ['gjest'], blockingGameIds: ['g1', 'front'], label });
  // The delivery locks a whole team's card on 1–9, so every stroke in the queue counts.
  expect(form.deliveredUserIds).toBeUndefined();
  const notice = find(content, (element) => Array.isArray(element.props.cards))!;
  const banner = await (notice.type as (props: unknown) => Promise<ReactNode>)(notice.props);
  expect(find(banner, (element) => element.props.testId === 'flight-delivery')).not.toBeNull();
});

/** #1466, #3174: the delivery writes nothing in a finished game, so the page does not say it covers the whole round. */
it.each([
  ['active', true],
  ['finished', false],
])('holes 1–9 are %s: «the whole round» stands: %s', async (status, stands) => {
  Object.assign(state, { mySubmittedAt: null, cup: 'cup', isKnockout: false, back9: true });
  cards.mockResolvedValue([]);
  sibling.mockResolvedValueOnce({ gameId: 'front', gameMode: 'greensome_matchplay', holeSegment: 'front9', mySubmittedAt: null, myTeamNumber: 1, status });
  const page = await SubmitPage({ params: Promise.resolve({ id: 'g1' }), searchParams: Promise.resolve({}) });
  const body = find(page, (element) => 'flightCards' in element.props)!;
  const content = await (body.type as (props: unknown) => Promise<ReactNode>)(body.props);
  state.back9 = false;
  expect(find(content, (element) => element.props.testId === 'whole-round-notice') != null).toBe(stands);
});
