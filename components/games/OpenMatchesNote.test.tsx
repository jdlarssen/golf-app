// Type B: the line on the pages that finish a knockout (#3199), and what it reads.
// The sentences are locked in `lib/knockout/openMatches.test.ts`.
import { readFileSync } from 'node:fs';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { buildSupabaseMock } from '@/tests/serverActionMocks';

const { client } = vi.hoisted(() => ({ client: { current: null as unknown } }));
vi.mock('@/lib/supabase/admin', () => ({ getAdminClient: () => client.current }));
vi.mock('@/lib/scoring/buildModeResultForGame', () => ({ buildModeResultForGame: vi.fn() }));
vi.mock('./RefreshWhenSent', () => ({ RefreshWhenSent: ({ gameId }: { gameId: string }) => <i data-testid="refresh">{gameId}</i> }));
vi.mock('@/lib/knockout/readKnockout', () => ({ readGames: vi.fn(), readKnockout: vi.fn() }));

import { miniCupRound } from '@/lib/games/__fixtures__/miniCupRound';
import { buildKnockoutBallConfig, buildMiniCupConfig } from '@/lib/games/miniCup';
import { stampNewGameModeConfig } from '@/lib/games/modeConfigEdit';
import { readGames, readKnockout } from '@/lib/knockout/readKnockout';
import { drawnKnockout } from '@/lib/knockout/testing/drawnKnockout';
import { buildModeResultForGame } from '@/lib/scoring/buildModeResultForGame';
import type { GameMode } from '@/lib/scoring/modes/types';
import { OpenMatchesNote } from './OpenMatchesNote';

const FOUR = buildMiniCupConfig();
const BALL_B = buildKnockoutBallConfig({ bracket: { size: 8, round: 1, ball: 2 } });
const game = (config: typeof FOUR) => vi.mocked(readGames).mockResolvedValue([{ id: 'r1-2', game_mode: 'mini_cup', course_id: 'c1', mode_config: stampNewGameModeConfig(config) }] as never);

async function note(gameMode: GameMode = 'mini_cup') {
  render(<>{await OpenMatchesNote({ gameId: 'r1-2', gameMode })}</>);
  return screen.queryByTestId('open-matches')?.textContent ?? null;
}

describe('OpenMatchesNote', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    client.current = buildSupabaseMock([{ data: { knockout_id: 'k1' }, error: null }]);
  });

  it('four players: names the finals without a winner', async () => {
    game(FOUR);
    vi.mocked(buildModeResultForGame).mockResolvedValue(miniCupRound({ through: 12 }));
    expect(await note()).toBe('Finalen og bronsefinalen har ingen vinner ennå. Avslutter du nå, står de uten vinner.');
    expect(readKnockout).not.toHaveBeenCalled();
  });

  it('four players: nothing when both finals have a winner', async () => {
    game(FOUR);
    vi.mocked(buildModeResultForGame).mockResolvedValue(miniCupRound());
    expect(await note()).toBeNull();
  });

  it('eight or sixteen: asks the whole knockout', async () => {
    game(BALL_B);
    vi.mocked(readKnockout).mockResolvedValue(drawnKnockout({ b: { lacks: { Finn: [17, 18], Eva: [18] }, status: 'active' } }));
    expect(await note()).toBe('Semifinalen har ingen vinner ennå. Avslutter du nå, kan du avgjøre den etterpå.');
    expect(readKnockout).toHaveBeenCalledWith('k1');
    // A stroke that was still on its way can give the match a winner.
    expect(screen.getByTestId('refresh')).toHaveTextContent('r1-2');
  });

  it('says nothing when a read failed, and the page still opens', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    game(BALL_B);
    vi.mocked(readKnockout).mockRejectedValue(new Error('network'));
    expect(await note()).toBeNull();
    expect(log).toHaveBeenCalled();
    log.mockRestore();
  });

  it('reads nothing in another format', async () => {
    expect(await note('stableford')).toBeNull();
    expect(readGames).not.toHaveBeenCalled();
  });
});

// The pages are async server components with many reads; the line itself is
// tested above. This only locks that each of them asks for it.
describe('the pages that finish a round', () => {
  it.each([
    'app/[locale]/games/[id]/avslutt/page.tsx',
    'app/[locale]/admin/games/[id]/avslutt/page.tsx',
    'app/[locale]/admin/games/[id]/avslutt-likevel/page.tsx',
    'app/[locale]/admin/games/[id]/_pult/EndGameBar.tsx',
  ])('%s', (path) => {
    expect(readFileSync(path, 'utf8')).toContain('<OpenMatchesNote');
  });
});
