import { Component, type ReactNode } from 'react';
import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';

// The real one: the setup file makes `unstable_rethrow` do nothing.
vi.mock('next/navigation', async (importOriginal) => ({
  ...(await importOriginal<typeof import('next/navigation')>()),
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn(), prefetch: vi.fn() }),
}));

vi.mock('./actions', () => ({ publishProductUpdateAction: vi.fn() }));

import { redirect } from 'next/navigation';
import { publishProductUpdateAction } from './actions';
import { PublishForm } from './PublishForm';

describe('PublishForm', () => {
  it('a lost answer keeps the id and the text, so the next press is the same one', async () => {
    vi.mocked(publishProductUpdateAction).mockRejectedValue(new TypeError('Failed to fetch'));
    render(<PublishForm formId="first" />);
    const field = (name: string) => document.querySelector<HTMLInputElement>(`[name="${name}"]`)!;
    fireEvent.change(field('title'), { target: { value: 'Cupen er her' } });
    fireEvent.change(field('body'), { target: { value: 'Les mer.' } });
    for (const tries of [1, 2]) {
      fireEvent.submit(document.querySelector('form')!);
      await waitFor(() => expect(publishProductUpdateAction).toHaveBeenCalledTimes(tries));
      expect(await screen.findByText('Vi fikk ikke svar, så vi vet ikke om lanseringen kom ut. Trykk igjen, så blir det uansett bare én.')).toBeInTheDocument();
    }
    expect(vi.mocked(publishProductUpdateAction).mock.calls.map(([form]) => Object.fromEntries(form))).toEqual(
      Array(2).fill({ id: 'first', title: 'Cupen er her', body: 'Les mer.', link: '', cta_label: '' }),
    );
  });
});

it('PublishForm shows one message: the one from the page, until the form has a newer one', async () => {
  vi.mocked(publishProductUpdateAction).mockRejectedValue(new TypeError('Failed to fetch'));
  render(<PublishForm formId="first" pageError="Du må fylle inn en tittel." />);
  expect(screen.getByText('Du må fylle inn en tittel.')).toBeInTheDocument();
  fireEvent.submit(document.querySelector('form')!);
  expect(await screen.findByText('Vi fikk ikke svar, så vi vet ikke om lanseringen kom ut. Trykk igjen, så blir det uansett bare én.')).toBeInTheDocument();
  expect(screen.queryByText('Du må fylle inn en tittel.')).not.toBeInTheDocument();
});

/** Stands where Next's own boundary stands, and shows that the redirect got there. */
class Redirected extends Component<{ children: ReactNode }, { digest?: string }> {
  state: { digest?: string } = {};
  static getDerivedStateFromError = (error: { digest?: string }) => ({ digest: error.digest });
  render() {
    return this.state.digest ? <p>{this.state.digest}</p> : this.props.children;
  }
}

describe('PublishForm — a redirect from the action', () => {
  it('goes through, it is not a lost answer', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.mocked(publishProductUpdateAction).mockImplementation(async () => redirect('/et-annet-sted'));
    render(<Redirected><PublishForm formId="first" /></Redirected>);
    fireEvent.submit(document.querySelector('form')!);
    expect(await screen.findByText(/NEXT_REDIRECT.*et-annet-sted/)).toBeInTheDocument();
  });
});
