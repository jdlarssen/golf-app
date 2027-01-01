import { beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * #3199: the room says «finnes ikke» to someone without a role in the cup, and
 * shows the error screen when it could not read whether they have one.
 */
vi.mock('next/navigation', async (importOriginal) => ({
  ...(await importOriginal<typeof import('next/navigation')>()),
  notFound: () => {
    throw new Error('NEXT_NOT_FOUND');
  },
}));
vi.mock('next-intl/server', () => ({ getTranslations: async () => (k: string) => k }));
const load = vi.hoisted(() => vi.fn());
vi.mock('@/lib/cup/lineupData', () => ({ loadCupLineupBoard: load }));

import { CupLineupRoom } from './CupLineupRoom';

const CUP = '6f1c2a3b-4d5e-4f60-8a71-92b3c4d5e6f7';
const open = (tournamentId = CUP) => CupLineupRoom({ tournamentId, variant: 'club', groupId: 'klubb-1' });

beforeEach(() => vi.clearAllMocks());

describe('CupLineupRoom', () => {
  it.each(['none', 'organizer'])('the access could not be read (role so far: %s) → throws', async (kind) => {
    load.mockResolvedValue({ access: { role: { kind }, readFailed: true } });
    await expect(open()).rejects.toThrow('lineup access read failed');
  });

  it.each([
    ['no role in the cup', { access: { role: { kind: 'none' }, readFailed: false } }],
    ['no such cup', null],
  ])('%s → «finnes ikke», as before', async (_what, board) => {
    load.mockResolvedValue(board);
    await expect(open()).rejects.toThrow('NEXT_NOT_FOUND');
  });

  it('a link that is not an id → «finnes ikke», without reading', async () => {
    await expect(open('not-a-uuid')).rejects.toThrow('NEXT_NOT_FOUND');
    expect(load).not.toHaveBeenCalled();
  });
});
