import { Component, type ReactNode } from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';

// The real one: the setup file makes `unstable_rethrow` do nothing.
vi.mock('next/navigation', async (importOriginal) => ({
  ...(await importOriginal<typeof import('next/navigation')>()),
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn(), prefetch: vi.fn() }),
}));
vi.mock('./actions', () => ({ submitIdea: vi.fn() }));

import { redirect } from 'next/navigation';
import { submitIdea } from './actions';
import { IdeaForm } from './IdeaForm';

const field = (name: string) => document.querySelector<HTMLInputElement>(`[name="${name}"]`)!;
const submit = () => fireEvent.submit(document.querySelector('form')!);
const sent = () => vi.mocked(submitIdea).mock.calls.map(([form]) => [form.get('id'), form.get('text')]);

beforeEach(() => {
  vi.mocked(submitIdea).mockReset();
  vi.spyOn(console, 'error').mockImplementation(() => {});
});

describe('IdeaForm — one press, one idea', () => {
  it('a lost answer keeps the id and the text; an idea that is sent gives a new id', async () => {
    vi.mocked(submitIdea).mockRejectedValueOnce(new TypeError('Failed to fetch')).mockResolvedValueOnce('already_sent');
    render(<IdeaForm formId="first" />);
    fireEvent.change(field('text'), { target: { value: 'Mørk modus' } });
    submit();
    expect(await screen.findByText('Vi fikk ikke svar, så vi vet ikke om det du skrev, kom fram. Trykk igjen, så blir det uansett bare sendt én gang.')).toBeInTheDocument();
    expect(field('text').value).toBe('Mørk modus');

    fireEvent.change(field('text'), { target: { value: 'Mørk modus om kvelden' } });
    submit();
    expect(await screen.findByText(/^Det du sendte først, er kommet fram/)).toBeInTheDocument();
    expect(field('text').value).toBe('Mørk modus om kvelden');
    expect(sent()).toEqual([['first', 'Mørk modus'], ['first', 'Mørk modus om kvelden']]);
    await waitFor(() => expect(field('id').value).not.toBe('first'));
  });

  it('a message about a course keeps the course and the text it began with', () => {
    render(<IdeaForm formId="first" courseSlug="bogstad" prefill="Om banen Bogstad: " />);
    expect(field('bane').value).toBe('bogstad');
    expect(field('prefill').value).toBe('Om banen Bogstad: ');
    expect(field('text').value).toBe('Om banen Bogstad: ');
    expect(document.querySelector('#idea-public')).toBeNull();
  });
});

describe('IdeaForm — the form belongs to the course', () => {
  const A = { courseSlug: 'bogstad', prefill: 'Om banen Bogstad: ' };
  async function afterALostAnswer() {
    vi.mocked(submitIdea).mockRejectedValueOnce(new TypeError('Failed to fetch'));
    const view = render(<IdeaForm formId="first" {...A} />);
    fireEvent.change(field('text'), { target: { value: 'Om banen Bogstad: hull 7 er par 4' } });
    submit();
    await screen.findByText('Vi fikk ikke svar, så vi vet ikke om det du skrev, kom fram. Trykk igjen, så blir det uansett bare sendt én gang.');
    return view;
  }

  it.each([
    ['another course', { courseSlug: 'losby', prefill: 'Om banen Losby: ' }, 'Om banen Losby: '],
    ['no course', {}, ''],
  ])('%s gets a new form with its own id and text', async (_what, props, text) => {
    const { rerender } = await afterALostAnswer();
    rerender(<IdeaForm formId="second" {...props} />);
    expect(field('id').value).toBe('second');
    expect(field('text').value).toBe(text);
    expect(screen.queryByText('Vi fikk ikke svar, så vi vet ikke om det du skrev, kom fram. Trykk igjen, så blir det uansett bare sendt én gang.')).not.toBeInTheDocument();
  });

  it('the same course keeps the id, the text and the message', async () => {
    const { rerender } = await afterALostAnswer();
    rerender(<IdeaForm formId="second" {...A} />);
    expect(field('id').value).toBe('first');
    expect(field('text').value).toBe('Om banen Bogstad: hull 7 er par 4');
    expect(screen.getByText('Vi fikk ikke svar, så vi vet ikke om det du skrev, kom fram. Trykk igjen, så blir det uansett bare sendt én gang.')).toBeInTheDocument();
  });
});

it('IdeaForm shows one message: the one from the page, until the form has a newer one', async () => {
  vi.mocked(submitIdea).mockRejectedValueOnce(new TypeError('Failed to fetch'));
  render(<IdeaForm formId="first" pageError="errorEmpty" />);
  expect(screen.getByText('Du må skrive noe før du sender inn.')).toBeInTheDocument();
  submit();
  expect(await screen.findByText('Vi fikk ikke svar, så vi vet ikke om det du skrev, kom fram. Trykk igjen, så blir det uansett bare sendt én gang.')).toBeInTheDocument();
  expect(screen.queryByText('Du må skrive noe før du sender inn.')).not.toBeInTheDocument();
});

/** Stands where Next's own boundary stands, and shows that the redirect got there. */
class Redirected extends Component<{ children: ReactNode }, { digest?: string }> {
  state: { digest?: string } = {};
  static getDerivedStateFromError = (error: { digest?: string }) => ({ digest: error.digest });
  render() {
    return this.state.digest ? <p>{this.state.digest}</p> : this.props.children;
  }
}

describe('IdeaForm — a redirect from the action', () => {
  it('goes through, it is not a lost answer', async () => {
    vi.mocked(submitIdea).mockImplementation(async () => redirect('/foreslaa-ide?sent=1'));
    render(<Redirected><IdeaForm formId="first" /></Redirected>);
    submit();
    expect(await screen.findByText(/NEXT_REDIRECT.*sent=1/)).toBeInTheDocument();
  });
});
