import { render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const answer = vi.fn();
const from = vi.fn(() => ({ select: () => ({ eq: () => ({ maybeSingle: answer }) }) }));
vi.mock('@/lib/supabase/server', () => ({ getServerClient: async () => ({ from }) }));

import { KnockoutLink } from './KnockoutLink';

// Type B (#3199). Which rows the reader gets is the database's own rule.
const BALL = { bracket: { size: 8, round: 1, ball: 1 } };
const link = async (modeConfig: unknown) => render(<>{await KnockoutLink({ gameId: 'g1', modeConfig })}</>);

beforeEach(() => vi.clearAllMocks());

describe('KnockoutLink', () => {
  it('goes from a ball to the whole knockout', async () => {
    answer.mockResolvedValue({ data: { knockout_id: 'k1' }, error: null });
    await link(BALL);
    expect(screen.getByRole('link', { name: 'Se hele sluttspillet' })).toHaveAttribute('href', '/sluttspill/k1');
  });

  it('is not there for somebody who gets no row', async () => {
    answer.mockResolvedValue({ data: null, error: null });
    await link(BALL);
    expect(screen.queryByRole('link')).toBeNull();
  });

  it('leaves the page about the ball standing when it cannot be read', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    answer.mockResolvedValue({ data: null, error: { message: 'timeout' } });
    await link(BALL);
    expect(screen.queryByRole('link')).toBeNull();
    expect(log).toHaveBeenCalledOnce();
  });

  it('does not ask about a round that is not in a knockout', async () => {
    await link({ kind: 'mini_cup' });
    expect(from).not.toHaveBeenCalled();
  });
});
