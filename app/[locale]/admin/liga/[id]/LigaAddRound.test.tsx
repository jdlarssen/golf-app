import { Component, type ReactNode } from 'react';
import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';

// The real one: the setup file makes `unstable_rethrow` do nothing.
vi.mock('next/navigation', async (importOriginal) => ({
  ...(await importOriginal<typeof import('next/navigation')>()),
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn(), prefetch: vi.fn() }),
}));

// #924: the server guard's no-insert + error-code behavior is unit-tested in
// lib/league/actions.test.ts. This closes the other end of the chain — that the
// `round_in_past` code is RECOGNIZED by the form and renders the real Norwegian
// message (not the generic `errors.fallback`). The action is mocked to return
// the code; vitest.setup resolves t() against the real messages/no.json, so a
// fallback would surface a different string and fail this assertion.
vi.mock('@/lib/league/actions', () => ({
  addLeagueRound: vi.fn(async () => ({ error: 'round_in_past' })),
}));

import { redirect } from 'next/navigation';
import { addLeagueRound } from '@/lib/league/actions';
import { LigaAddRound } from './LigaAddRound';

describe('LigaAddRound — #924 round_in_past message', () => {
  it('renders the past-window message when the action returns round_in_past', async () => {
    render(<LigaAddRound leagueId="l1" formId="first" />);
    fireEvent.submit(document.querySelector('form')!);
    expect(
      await screen.findByText(
        'Fristen har allerede gått ut. Velg en som ligger fram i tid.',
      ),
    ).toBeInTheDocument();
    // Not the generic fallback (proves the code is recognized, not unmatched).
    expect(screen.queryByText('Noe gikk galt.')).not.toBeInTheDocument();
  });
});

describe('LigaAddRound — one press, one round', () => {
  const field = (name: string) => document.querySelector<HTMLInputElement>(`[name="${name}"]`)!;
  const sent = () => vi.mocked(addLeagueRound).mock.calls.map(([form]) => [form.get('id'), form.get('label')]);

  it('a lost answer keeps the id and the fields; a round that is added gives a new id', async () => {
    vi.mocked(addLeagueRound).mockClear();
    vi.mocked(addLeagueRound).mockRejectedValueOnce(new TypeError('Failed to fetch')).mockResolvedValueOnce({ error: '' });
    render(<LigaAddRound leagueId="l1" formId="first" />);
    fireEvent.change(field('label'), { target: { value: 'Mai' } });
    fireEvent.submit(document.querySelector('form')!);
    expect(await screen.findByText('Vi fikk ikke svar, så vi vet ikke om runden ble lagt til. Trykk igjen, så blir det uansett bare én runde.')).toBeInTheDocument();
    expect(field('label').value).toBe('Mai');
    fireEvent.submit(document.querySelector('form')!);
    await waitFor(() => expect(screen.queryByRole('alert')).not.toBeInTheDocument());
    expect(sent()).toEqual([['first', 'Mai'], ['first', 'Mai']]);
    expect(field('id').value).not.toBe('first');
    expect(field('label').value).toBe('');
  });
});

/** Stands where Next's own boundary stands, and shows that the redirect got there. */
class Redirected extends Component<{ children: ReactNode }, { digest?: string }> {
  state: { digest?: string } = {};
  static getDerivedStateFromError = (error: { digest?: string }) => ({ digest: error.digest });
  render() {
    return this.state.digest ? <p>{this.state.digest}</p> : this.props.children;
  }
}

describe('LigaAddRound — a redirect from the action', () => {
  it('goes through, it is not a lost answer', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.mocked(addLeagueRound).mockImplementation(async () => redirect('/et-annet-sted'));
    render(<Redirected><LigaAddRound leagueId="l1" formId="first" /></Redirected>);
    fireEvent.submit(document.querySelector('form')!);
    expect(await screen.findByText(/NEXT_REDIRECT.*et-annet-sted/)).toBeInTheDocument();
  });
});
