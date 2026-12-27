import { describe, expect, it, vi } from 'vitest';

let read = false;
vi.mock('@/lib/games/roundBundle', () => ({ hasMatchesOnIt: async () => read }));
vi.mock('@/lib/supabase/admin', () => ({ getAdminClient: () => ({}) }));

const { editViewOf } = await import('./editNav');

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
