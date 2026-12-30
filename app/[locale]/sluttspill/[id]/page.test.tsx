import { render, screen, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { drawnKnockout } from '@/lib/knockout/testing/drawnKnockout';
import type { KnockoutView } from '@/lib/knockout/view';

// The page for a whole knockout (#3199). Who gets it, and what stands on it for a
// player and for the organiser. The sentences have their own suites (`listText.test.ts`,
// `treeText.test.ts`), and so has the tree (`KnockoutTree.test.tsx`).

class NotFound extends Error {}
vi.mock('next/navigation', () => ({
  useRouter: () => ({ back: vi.fn(), prefetch: vi.fn() }),
  notFound: () => {
    throw new NotFound('NEXT_NOT_FOUND');
  },
}));

const ID = '6f1c2a3b-4d5e-4f60-8a71-92b3c4d5e6f7';
const viewer = vi.fn<() => Promise<string | null>>();
const canView = vi.fn();
const readKnockout = vi.fn<(id: string) => Promise<KnockoutView | null>>();
const isGlobalAdmin = vi.fn<(id: string) => Promise<boolean>>();
vi.mock('@/lib/auth/userId', () => ({ getProxyVerifiedUserId: () => viewer() }));
vi.mock('@/lib/supabase/server', () => ({ getServerClient: async () => ({ rpc: canView }) }));
vi.mock('@/lib/knockout/readKnockout', () => ({ readKnockout: (id: string) => readKnockout(id) }));
vi.mock('@/lib/knockout/knockoutRoute', () => ({ isGlobalAdmin: (id: string) => isGlobalAdmin(id) }));

import KnockoutPage from './page';

const open = (id = ID) => KnockoutPage({ params: Promise.resolve({ id }) });
const show = async () => render(await open());

beforeEach(() => {
  vi.clearAllMocks();
  // The tree measures itself: a phone.
  vi.stubGlobal('matchMedia', () => ({ matches: false }));
  vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} });
  viewer.mockResolvedValue('Anna');
  canView.mockResolvedValue({ data: true, error: null });
  readKnockout.mockResolvedValue({ ...drawnKnockout(), createdBy: 'Ragna' });
  isGlobalAdmin.mockResolvedValue(false);
});

describe('who gets the page', () => {
  it('asks as the reader, and shows the knockout to somebody who may see it', async () => {
    await show();
    expect(canView).toHaveBeenCalledWith('can_view_knockout', { p_knockout_id: ID });
    expect(screen.getByRole('heading', { level: 1 })).toBeInTheDocument();
  });

  it.each([
    ['somebody outside it', () => canView.mockResolvedValue({ data: false, error: null })],
    ['somebody who is not logged in', () => viewer.mockResolvedValue(null)],
  ])('is not found for %s, and nothing is read', async (_who, arrange) => {
    arrange();
    await expect(open()).rejects.toThrow(NotFound);
    expect(readKnockout).not.toHaveBeenCalled();
  });

  it('gives the same answer for one that does not exist', async () => {
    readKnockout.mockResolvedValue(null);
    await expect(open()).rejects.toThrow(NotFound);
  });

  it('is not found for a broken link, before anything is asked', async () => {
    await expect(open('not-a-uuid')).rejects.toThrow(NotFound);
    expect(canView).not.toHaveBeenCalled();
  });

  it('asks for the id as the database writes it, so a link in capitals works too', async () => {
    render(await open(ID.toUpperCase()));
    expect(canView).toHaveBeenCalledWith('can_view_knockout', { p_knockout_id: ID });
    expect(readKnockout).toHaveBeenCalledWith(ID);
  });

  it('is an error, not «not found», when nobody can say who may see it', async () => {
    canView.mockResolvedValue({ data: null, error: { message: 'timeout' } });
    await expect(open()).rejects.toThrow('timeout');
    expect(readKnockout).not.toHaveBeenCalled();
  });
});

describe('what stands on it', () => {
  const drawn = (over: Parameters<typeof drawnKnockout>[0], more: Partial<KnockoutView> = {}) =>
    readKnockout.mockResolvedValue({ ...drawnKnockout(over), createdBy: 'Ragna', ...more });
  /** Ball A is finished, and nobody won Anna's match: Dina has no score on hole 9. */
  const OPEN_BALL_A = { a: { lacks: { Dina: [1, 2, 3, 4, 5, 6, 7, 8, 9] } } };

  it('has the match of the reader, the tree, and the matches for places', async () => {
    drawn({});
    await show();
    expect(screen.getByRole('heading', { level: 1, name: 'Helgecupen' })).toBeInTheDocument();
    expect(screen.getByTestId('knockout-top')).toHaveTextContent('Du møter');
    const tree = screen.getByTestId('knockout-tree');
    expect(within(tree).getAllByRole('heading').map((h) => h.textContent)).toEqual(['Kvartfinaler', 'Semifinaler', 'Finale']);
    expect(within(tree).getAllByRole('listitem')).toHaveLength(4 + 2 + 1);
    expect(screen.getByRole('heading', { name: 'Matchene om plass' })).toBeInTheDocument();
    expect(screen.getByTestId('knockout-placings')).toHaveTextContent('Plasskampene i runde 1');
  });

  it('says that the clock is local when the knockout is in another time zone', async () => {
    drawn({});
    const norway = await show();
    expect(norway.container).toHaveTextContent('kl. 09:20');
    expect(norway.container).not.toHaveTextContent('lokal tid');
    norway.unmount();

    const { balls } = drawnKnockout();
    drawn({}, { balls: balls.map((ball) => ({ ...ball, timeZone: 'Atlantic/Canary' })) });
    expect((await show()).container).toHaveTextContent('kl. 08:20 lokal tid');
  });

  it('has no button for the organiser, only where it is done', async () => {
    viewer.mockResolvedValue('Ragna');
    drawn({}, { state: 'round1_done' });
    await show();
    expect(screen.getByText('Runde 2 setter du opp i appen.')).toBeInTheDocument();
    expect(screen.queryAllByRole('button', { name: /avgjør|sett opp/i })).toEqual([]);
  });

  it('has the matches without a winner above the tree, for the organiser only', async () => {
    drawn(OPEN_BALL_A);
    const { unmount } = await show();
    expect(screen.queryByTestId('knockout-undecided')).toBeNull();
    unmount();

    viewer.mockResolvedValue('Ragna');
    await show();
    expect(screen.getByTestId('knockout-undecided')).toHaveTextContent('Anna mot Dina');
    expect(screen.getByText('Matchen avgjør du i appen.')).toBeInTheDocument();
  });

  it('does not say it to a player', async () => {
    drawn({}, { state: 'round1_done' });
    await show();
    expect(screen.queryByText('Runde 2 setter du opp i appen.')).toBeNull();
  });

  it('says it to a global admin too', async () => {
    viewer.mockResolvedValue('admin');
    isGlobalAdmin.mockResolvedValue(true);
    drawn({}, { state: 'round1_done' });
    await show();
    expect(screen.getByText('Runde 2 setter du opp i appen.')).toBeInTheDocument();
  });

  it('is a list of the rounds when it is stopped', async () => {
    drawn({}, { state: 'stopped' });
    await show();
    expect(screen.queryByTestId('knockout-tree')).toBeNull();
    expect(screen.getByRole('heading', { name: 'Runde 1' })).toBeInTheDocument();
    expect(screen.getByText('En ball er slettet. Sluttspillet kan ikke fortsette.')).toBeInTheDocument();
  });

  it('tells the organiser where a match is decided when it is stopped too', async () => {
    drawn(OPEN_BALL_A, { state: 'stopped' });
    const { unmount } = await show();
    expect(screen.queryByText('Matchen avgjør du i appen.')).toBeNull();
    unmount();

    viewer.mockResolvedValue('Ragna');
    await show();
    expect(screen.getByText('Matchen avgjør du i appen.')).toBeInTheDocument();
  });
});
