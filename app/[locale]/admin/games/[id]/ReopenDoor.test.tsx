import { render, screen } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { createAdminClientMock } from '@/lib/supabase/testing/adminClientMock';

const { round } = vi.hoisted(() => ({ round: { status: 'finished' } }));
vi.mock('@/lib/supabase/admin', () => ({
  getAdminClient: () => createAdminClientMock({ tokens: {}, respond: () => ({ data: { status: round.status }, error: null }) }).client,
}));
vi.mock('./ReopenGameButton', () => ({ ReopenGameButton: () => <button type="button">Gjenåpne</button> }));

import { ReopenDoor } from './ReopenDoor';

const CUP = 'Cupen er avsluttet. Spillet kan ikke startes eller gjenåpnes.';
const ROUND = 'Runden matchen hører til, er ferdig. Gjenåpne runden, så åpnes matchen også.';

it.each([
  ['a match in a finished cup', 'round-1', 'finished', 'finished', CUP],
  ['the round of a finished cup', null, 'finished', 'finished', CUP],
  ['a match on a finished round in a cup being played', 'round-1', 'active', 'finished', ROUND],
  ['a match whose round is being played', 'round-1', 'active', 'active', null],
  ['a game outside a cup', null, undefined, 'finished', null],
])('%s', async (_what, source_game_id, cup, roundIs, text) => {
  round.status = roundIs;
  render(await ReopenDoor({ game: { source_game_id, tournament: cup ? { status: cup } : null }, reopenAction: vi.fn() }));
  if (text) expect(screen.getByText(text)).toBeInTheDocument();
  expect(screen.queryByRole('button') === null).toBe(text !== null);
  // Only the round can be opened, so the sentence leads there.
  expect(screen.queryByRole('link', { name: 'Gå til runden' })?.getAttribute('href')).toBe(text === ROUND ? '/admin/games/round-1' : undefined);
});
