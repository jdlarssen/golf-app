import { readFileSync } from 'node:fs';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { buildSupabaseMock } from '@/tests/serverActionMocks';

const { client } = vi.hoisted(() => ({ client: { current: null as unknown } }));
vi.mock('@/lib/supabase/admin', () => ({ getAdminClient: () => client.current }));
const { result } = vi.hoisted(() => ({ result: { current: null as unknown } }));
vi.mock('@/lib/scoring/buildModeResultForGame', () => ({
  buildModeResultForGame: vi.fn(async () => {
    if (result.current instanceof Error) throw result.current;
    return result.current;
  }),
}));

import { buildModeResultForGame } from '@/lib/scoring/buildModeResultForGame';
import { miniCupRound } from '@/lib/games/__fixtures__/miniCupRound';
import { MissingChoicesNote } from './MissingChoicesNote';

const wolfRows = (...missing: number[]) => ({
  kind: 'wolf',
  holes: Array.from({ length: 18 }, (_, i) => ({
    holeNumber: i + 1,
    wolfUserId: 'kari',
    choice: missing.includes(i + 1) ? null : 'lone',
  })),
});
const strokes = Array.from({ length: 18 }, (_, i) => ({ hole_number: i + 1, strokes: 4 }));

async function note(gameMode: 'wolf' | 'skins' | 'mini_cup' = 'wolf') {
  const element = await MissingChoicesNote({ gameId: crypto.randomUUID(), gameMode });
  render(<>{element}</>);
  return screen.queryByTestId('missing-choices')?.textContent ?? null;
}

describe('MissingChoicesNote', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    client.current = buildSupabaseMock([
      { data: { id: 'g', game_mode: 'wolf' }, error: null },
      { data: strokes, error: null },
      {
        data: [
          { user_id: 'kari', users: { name: 'Kari Prøve', nickname: null } },
          { user_id: 'ola', users: { name: 'Ola Prøve', nickname: null } },
        ],
        error: null,
      },
    ]);
  });

  it('names the wolf of the one hole without a choice', async () => {
    result.current = wolfRows(5);
    expect(await note()).toBe('Hull 5 mangler Wolf-valget til Kari. Hullet gir ingen poeng.');
  });

  it('lists several holes', async () => {
    result.current = wolfRows(5, 9, 14);
    expect(await note()).toBe('Hull 5, 9 og 14 mangler Wolf-valget. Hullene gir ingen poeng.');
  });

  // #3199: the same note tells that a final has no winner yet.
  it('names the finals without a winner in a minicup, and is quiet when both have one', async () => {
    result.current = miniCupRound({ through: 12 });
    expect(await note('mini_cup')).toBe(
      'Finalen og bronsefinalen har ingen vinner ennå. Avslutter du nå, står de uten vinner.',
    );
  });

  it('a minicup where both finals are won: nothing', async () => {
    result.current = miniCupRound();
    expect(await note('mini_cup')).toBeNull();
  });

  it('says nothing when the choices could not be read, and the page still opens', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    result.current = new Error('network');
    expect(await note()).toBeNull();
    expect(log).toHaveBeenCalled();
    log.mockRestore();
  });

  it('reads nothing for a format without choices', async () => {
    expect(await note('skins')).toBeNull();
    expect(buildModeResultForGame).not.toHaveBeenCalled();
  });
});

// The pages are async server components with many reads; the line itself is
// tested above. This only locks that each of them asks for it.
describe('the pages that finish or deliver a round', () => {
  it.each([
    ['app/[locale]/games/[id]/avslutt/page.tsx', '<MissingChoicesNote'],
    ['app/[locale]/admin/games/[id]/avslutt/page.tsx', '<MissingChoicesNote'],
    ['app/[locale]/admin/games/[id]/avslutt-likevel/page.tsx', '<MissingChoicesNote'],
    ['app/[locale]/admin/games/[id]/_pult/EndGameBar.tsx', '<MissingChoicesNote'],
    ['app/[locale]/games/[id]/submit/page.tsx', 'missingChoices={missingChoices}'],
  ])('%s', (path, usage) => {
    expect(readFileSync(path, 'utf8')).toContain(usage);
  });
});
