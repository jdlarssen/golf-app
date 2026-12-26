import { isValidElement, type ReactNode } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { GameHistoryRow } from '@/components/stats/GameHistoryRow';
import { buildSupabaseMock } from '@/tests/serverActionMocks';

const { client } = vi.hoisted(() => ({ client: { current: null as unknown } }));
vi.mock('@/lib/supabase/server', () => ({ getServerClient: async () => client.current }));
vi.mock('@/lib/auth/userId', () => ({ getProxyVerifiedUserId: async () => 'selma' }));
// Only the rounds tab: the other one holds async server components.
vi.mock('@/components/stats/HistorikkTabs', () => ({
  HistorikkTabs: ({ roundsContent }: { roundsContent: ReactNode }) => roundsContent,
}));
// The link to the year review opens on a date, and the test must not.
vi.mock('@/lib/kavalkade/release', async (actual) => ({
  ...(await actual<typeof import('@/lib/kavalkade/release')>()),
  isKavalkadeOpen: () => false,
}));
vi.mock('@/lib/notifications/markRead', () => ({ markReadOnVisit: vi.fn() }));
vi.mock('next/server', () => ({ after: vi.fn() }));

import HistorikkPage from './page';

/** Every history row in the page, also the ones handed to the tabs as a prop. */
function rowsIn(node: ReactNode): Parameters<typeof GameHistoryRow>[0][] {
  if (Array.isArray(node)) return node.flatMap(rowsIn);
  if (!isValidElement<Record<string, ReactNode>>(node)) return [];
  if (node.type === GameHistoryRow) return [node.props as Parameters<typeof GameHistoryRow>[0]];
  return Object.values(node.props).flatMap(rowsIn);
}

const strokesOf = (game_id: string, strokes: number) =>
  Array.from({ length: 18 }, (_, i) => ({ game_id, hole_number: i + 1, strokes, putts: null }));

const round = (id: string, day: number, mode_config: Record<string, unknown>, is_round_card = false, game_mode = 'solo_strokeplay') => ({
  game_id: id,
  tee_gender: 'mens',
  tee_box_id: null,
  course_handicap: 10,
  full_course_handicap: 10,
  result_summary: null,
  score_differential: null,
  games: {
    id,
    name: id,
    scheduled_tee_off_at: `2026-12-0${day}T09:00:00.000Z`,
    ended_at: null,
    game_mode,
    mode_config: { kind: game_mode, team_size: 1, ...mode_config },
    course_id: null,
    tee_box_id: null,
    source_game_id: null,
    is_round_card,
    league_round_id: null,
    courses: null,
  },
});

// #3174: on the holes where the team shared a ball, the strokes are the team's.
// The rest is a part of a round, so the row has no total. The scorecard has no
// board either, also after the cup is deleted (the flag is gone by then).
describe('a round on a cup group\'s scorecard in the history', () => {
  it('has no total and no board, while an ordinary round has both', async () => {
    const strokes = ['card', 'own', 'own-ball-card'].flatMap((id) => strokesOf(id, 5));
    const mock = buildSupabaseMock([], {}, {
      byTable: {
        game_players: [
          {
            data: [
              round('card', 2, { team_ball: [{ from: 1, to: 9, format: 'foursomes_matchplay' }] }),
              round('own', 1, {}),
              round('own-ball-card', 3, {}, true),
            ],
            error: null,
          },
        ],
        scores: [{ data: strokes, error: null }],
      },
    });

    client.current = mock;
    const rows = rowsIn(await HistorikkPage());
    expect(JSON.stringify(mock.__fromCalls)).toContain('is_round_card');
    expect(rows.map(({ href, brutto, nettoLabel }) => ({ href, brutto, netto: nettoLabel !== null }))).toEqual([
      { href: '/games/own-ball-card', brutto: 90, netto: true },
      { href: '/games/card', brutto: null, netto: false },
      { href: '/games/own/leaderboard?from=/profile/historikk', brutto: 90, netto: true },
    ]);
  });
});

// #3199: a minicup gives strokes per match. The rule itself is Type A in
// `lib/games/roundScore.test.ts`; this proves the page asks it.
describe('a minicup in the history', () => {
  it('has brutto and no netto, and a stableford round has both', async () => {
    client.current = buildSupabaseMock([], {}, {
      byTable: {
        game_players: [
          { data: [round('cup', 2, {}, false, 'mini_cup'), round('stf', 1, {}, false, 'stableford')], error: null },
        ],
        scores: [{ data: [...strokesOf('cup', 5), ...strokesOf('stf', 6)], error: null }],
      },
    });
    render(await HistorikkPage());

    const rowOf = (id: string) =>
      screen.getAllByRole('link').find((a) => a.getAttribute('href')?.startsWith(`/games/${id}/`))!.textContent;
    expect(rowOf('stf')).toContain('108');
    expect(rowOf('stf')).toMatch(/98 netto/i);
    expect(rowOf('cup')).toContain('90');
    expect(rowOf('cup')).not.toMatch(/netto/i);
  });
});
