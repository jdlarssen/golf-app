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

const NOBODY_ENTERS = 'Flight 2 har bare gjester. Ingen kan føre slag for dem. Flytt noen med konto dit.';
const NOBODY_DELIVERS = 'I flight 2 er det bare gjester igjen, og ingen kan levere kortene. Flytt noen med konto dit.';

/**
 * Type B (#3174): the page names a flight where nobody has an account. A player who
 * withdrew during the round may still enter strokes for the flight, but not deliver.
 */
it.each([
  ['only guests in flight 2', { guests: ['p5', 'p6'] }, NOBODY_ENTERS],
  ['a player with an account there too', { guests: ['p6'] }, null],
  ['the one with an account withdrew during the round', { guests: ['p6'], withdrawn: 'p5', status: 'active' }, NOBODY_DELIVERS],
  ['a guest withdrew during the round', { guests: ['p5', 'p6'], withdrawn: 'p5', status: 'active' }, NOBODY_ENTERS],
  ['the one with an account withdrew before the start', { guests: ['p6'], withdrawn: 'p5' }, NOBODY_ENTERS],
] as { 0: string; 1: { guests: string[]; withdrawn?: string; status?: string }; 2: string | null }[])('%s', async (_what, { guests, withdrawn, status = 'scheduled' }, sentence) => {
  const game = {
    id: 'g1', name: 'Onsdagsrunden', status, game_mode: 'stableford', mode_config: null,
    scheduled_tee_off_at: null, timezone: 'Europe/Oslo', tee_interval_minutes: null, tournament_id: null,
    league_round_id: null, source_game_id: null, is_round_card: false, courses: null,
  };
  const rows = ['p1', 'p2', 'p3', 'p4', 'p5', 'p6', 'p7'].map((user_id, i) => ({
    user_id, flight_number: i < 4 || i === 6 ? 1 : 2, withdrawn_at: user_id === withdrawn ? '2027-01-02T10:00:00Z' : null, accepted_at: null,
    users: { name: `Spiller ${i + 1}`, nickname: null, hcp_index: 12, is_guest: guests.includes(user_id) },
  }));
  client.current = buildSupabaseMock([], {}, {
    byTable: { games: [{ data: game, error: null }], game_players: [{ data: rows, error: null }] },
  });
  render(await StartlistaPage({ params: Promise.resolve({ id: 'g1' }), searchParams: Promise.resolve({}) }));
  const shown = [NOBODY_ENTERS, NOBODY_DELIVERS].filter((text) => screen.queryByText(text));
  expect(shown).toEqual(sentence ? [sentence] : []);
});
