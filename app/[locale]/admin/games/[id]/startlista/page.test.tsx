import { expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { buildSupabaseMock } from '@/tests/serverActionMocks';

const { client } = vi.hoisted(() => ({ client: { current: null as unknown } }));
vi.mock('@/lib/supabase/server', () => ({ getServerClient: async () => client.current }));
vi.mock('@/lib/supabase/admin', () => ({ getAdminClient: () => client.current }));
vi.mock('@/lib/admin/auth', () => ({ requireAdminOrCreator: async () => ({ userId: 'org', isAdmin: false }) }));
vi.mock('@/i18n/navigation', () => ({ redirect: vi.fn(), Link: 'a' }));
vi.mock('@/components/ui/AdminShell', () => ({ AdminShell: 'main' }));
vi.mock('../signups/SignupsHeader', () => ({ SignupsHeader: () => null }));
vi.mock('./StartlistaClient', () => ({ StartlistaClient: () => null, SuggestFlightsForm: () => null }));

import StartlistaPage from './page';

/** Type B (#3174): the page names a flight where nobody has an account. */
it.each([
  ['only guests in flight 2', ['p5', 'p6'], true],
  ['a player with an account there too', ['p6'], false],
])('%s', async (_what, guests, warns) => {
  const game = {
    id: 'g1', name: 'Onsdagsrunden', status: 'scheduled', game_mode: 'stableford', mode_config: null,
    scheduled_tee_off_at: null, timezone: 'Europe/Oslo', tee_interval_minutes: null, tournament_id: null,
    league_round_id: null, source_game_id: null, is_round_card: false, courses: null,
  };
  const rows = ['p1', 'p2', 'p3', 'p4', 'p5', 'p6'].map((user_id, i) => ({
    user_id, flight_number: i < 4 ? 1 : 2, withdrawn_at: null, accepted_at: null,
    users: { name: `Spiller ${i + 1}`, nickname: null, hcp_index: 12, is_guest: guests.includes(user_id) },
  }));
  client.current = buildSupabaseMock([], {}, {
    byTable: { games: [{ data: game, error: null }], game_players: [{ data: rows, error: null }] },
  });
  render(await StartlistaPage({ params: Promise.resolve({ id: 'g1' }), searchParams: Promise.resolve({}) }));
  const note = screen.queryByText('Flight 2 har bare gjester. Ingen kan føre slag for dem. Flytt noen med konto dit.');
  expect(note !== null).toBe(warns);
});
