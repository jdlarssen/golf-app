import type { ReactNode } from 'react';
import { render, screen } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';
import { buildSupabaseMock } from '@/tests/serverActionMocks';
import { findElement } from '@/tests/findElement';

/**
 * #3174: the wiring from my strokes to the hole «back to hole N» opens. The rule
 * is `nextUnfilledHole` (lib/games/nextHole.test.ts), the same as the button on
 * the round page.
 */
const { state } = vi.hoisted(() => ({
  state: { holes: [] as number[], range: { from: 1, to: 18 }, startType: 'first_tee', mode: 'solo_strokeplay', mateDelivered: false, strokes: 4, mateStrokes: null as number | null },
}));

const player = (user_id: string, submitted_at: string | null) => ({
  user_id, submitted_at, approved_at: null, team_number: 1, flight_number: 1, withdrawn_at: null,
  course_handicap: 10, tee_gender: 'mens', tee_box: null, users: { name: user_id, nickname: null },
});

vi.mock('next-intl/server', () => ({ getLocale: async () => 'no', getTranslations: async () => (key: string) => key }));
vi.mock('@/i18n/navigation', () => ({
  Link: () => null,
  useRouter: () => ({}),
  redirect: ({ href }: { href: string }) => {
    throw new Error(`redirect ${href}`);
  },
}));
const client = () =>
  buildSupabaseMock([], {}, {
    byTable: {
      courses: [{ data: { name: 'Bane' }, error: null }],
      course_holes: [{ data: Array.from({ length: 18 }, (_, i) => ({ hole_number: i + 1, par_mens: 4, par_ladies: 4, par_juniors: 4, stroke_index: i + 1 })), error: null }],
      scores: [{
        data: state.holes.flatMap((hole_number) => [
          { user_id: 'a-me', hole_number, strokes: state.strokes },
          ...(state.mateStrokes === null ? [] : [{ user_id: 'b-mate', hole_number, strokes: state.mateStrokes }]),
        ]),
        error: null,
      }],
    },
  });
vi.mock('@/lib/supabase/server', () => ({ getServerClient: async () => client() }));
vi.mock('@/lib/supabase/admin', () => ({ getAdminClient: () => client() }));
vi.mock('@/lib/auth/userId', () => ({ getProxyVerifiedUserId: async () => 'a-me' }));
vi.mock('@/lib/auth/profileGate', () => ({ isProfileIncomplete: async () => false }));
vi.mock('@/lib/games/getGameWithPlayers', () => ({
  getGameWithPlayers: async () => ({
    game: {
      id: 'g1', name: 'Runde 1', status: 'active', course_id: 'c1', created_by: 'org', tournament_id: null, is_round_card: false, source_game_id: null,
      game_mode: state.mode, hole_from: state.range.from, hole_to: state.range.to, start_type: state.startType, score_visibility: 'live', tee_box: { name: 'Gul' },
      mode_config: { kind: state.mode, team_size: 2, teams_count: 2 },
    },
    players: [player('a-me', null), player('b-mate', state.mateDelivered ? '2027-01-01T10:00:00Z' : null)],
  }),
}));

import ScorecardPage from './page';
import { LinkButton } from '@/components/ui/Button';

const upTo = (from: number, to: number) => Array.from({ length: to - from + 1 }, (_, i) => from + i);

beforeEach(() => {
  Object.assign(state, { holes: [], range: { from: 1, to: 18 }, startType: 'first_tee', mode: 'solo_strokeplay', mateDelivered: false, strokes: 4, mateStrokes: null });
});

it.each<[string, Partial<typeof state>, number]>([
  ['no strokes yet', {}, 1],
  ['from hole 1, holes 1–4 played', { holes: upTo(1, 4) }, 5],
  ['from hole 10, holes 10–18 played', { holes: upTo(10, 18) }, 1],
  ['from hole 10, and holes 1–3 too', { holes: [...upTo(1, 3), ...upTo(10, 18)] }, 4],
  ['shotgun from hole 15', { holes: [15, 16, 17, 18, 1], startType: 'shotgun' }, 2],
  ['holes 10–18 only, none played', { range: { from: 10, to: 18 } }, 10],
  ['a full card stays on the last hole', { holes: upTo(1, 18) }, 18],
  ['patsome, a teammate has delivered: not a hole that locked', { mode: 'patsome', mateDelivered: true, holes: [1, 2, 4, 5, 6] }, 3],
])('the button goes to the next open hole: %s', async (_label, round, hole) => {
  Object.assign(state, round);
  const page = await ScorecardPage({ params: Promise.resolve({ id: 'g1' }) });
  const table = findElement(page, (element) => 'layout' in element.props)!;
  const content = await (table.type as (props: unknown) => Promise<ReactNode>)(table.props);
  expect(findElement(content, (element) => element.type === LinkButton)!.props.href).toBe(`/games/g1/holes/${hole}`);
});

it('points below zero have the minus sign the boards have, on the hole, in the total and for the team (#3209)', async () => {
  Object.assign(state, { mode: 'modified_stableford', holes: [1], strokes: 8, mateStrokes: 6 });
  const page = await ScorecardPage({ params: Promise.resolve({ id: 'g1' }) });
  const table = findElement(page, (element) => 'layout' in element.props)!;
  const content = await (table.type as (props: unknown) => Promise<ReactNode>)(table.props);
  render(findElement(content, (element) => 'scoresByUserHole' in element.props && 'pointsFn' in element.props)!);
  expect(screen.getByTestId('scorecard-b-points-1-a-me')).toHaveTextContent(/^−3$/);
  expect(screen.getByTestId('scorecard-b-total-points-a-me')).toHaveTextContent(/^−3$/);
  // The team counts its best ball: the mate's bogey.
  expect(screen.getByTestId('scorecard-b-team-total')).toHaveTextContent(/^−1$/);
});
