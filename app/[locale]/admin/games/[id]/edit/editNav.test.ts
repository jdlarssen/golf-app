import { describe, expect, it, vi } from 'vitest';

let read = false;
let doors: object = { start: true, time: true, closed: null };
vi.mock('@/lib/games/roundBundle', () => ({ hasMatchesOnIt: async () => read, scheduledDoors: async () => doors }));
vi.mock('@/lib/games/readCreatorStartBlock', () => ({ readCreatorStartBlock: async () => null }));
vi.mock('@/lib/supabase/admin', () => ({ getAdminClient: () => ({}) }));

const { buildEditNav, editViewOf } = await import('./editNav');

describe('editViewOf', () => {
  // #3174: a direct link to a part the overview does not show.
  it.each([
    ['spillere', 'spillere', 'overview'],
    ['pamelding', 'pamelding', 'overview'],
    ['navn-og-tid', 'navn-og-tid', 'navn-og-tid'],
    ['noe-annet', 'overview', 'overview'],
    [undefined, 'overview', 'overview'],
  ])('?del=%s opens %s, and %s on a round that matches read', async (del, alone, shared) => {
    read = false;
    expect(await editViewOf('g1', del, null)).toBe(alone);
    read = true;
    expect(await editViewOf('g1', del, null)).toBe(shared);
  });

  it('a ball in a knockout has every part but «Påmelding» (#3199)', async () => {
    read = false;
    const ball = { bracket: { size: 8, round: 1, ball: 1 } };
    expect(await editViewOf('g1', 'pamelding', ball)).toBe('overview');
    expect(await editViewOf('g1', 'spillere', ball)).toBe('spillere');
  });
});

// #3174: both edit routes build the overview here, so it offers the start the server allows.
it.each([
  ['a planned game', { start: true, time: true, closed: null }, 'Start runden nå', undefined],
  ['a match in a finished cup', { start: false, time: false, closed: 'cup_finished' }, undefined, 'Cupen ble avsluttet før matchen var spilt.'],
  ['a four-ball that waits for a choice', { start: false, time: true, closed: 'play_on_pending' }, undefined, 'Noen har trukket seg. Velg i cupen om makkeren skal spille alene.'],
  ['a match a withdrawal decided', { start: false, time: true, closed: 'decided_by_withdrawal' }, undefined, 'Matchen er allerede avgjort uten spill, fordi noen trakk seg. Den kan ikke startes.'],
])('%s: the start, or the reason there is none', async (_what, now, label, reason) => {
  doors = now;
  const nav = await buildEditNav({
    gameId: 'g1', playerRows: [], title: 'Kari mot Ola', baseHref: '/b', deleteHref: '/d', startlistHref: '/s', startAction: async () => {},
  });
  expect(nav.start?.label).toBe(label);
  expect(nav.startClosed).toBe(reason);
});
