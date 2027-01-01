import { redirect } from 'next/navigation';
import { UnrecognizedActionError } from 'next/dist/client/components/unrecognized-action-error';
import { Component, type ReactNode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { chooseCourse, chooseTee, setTeeOff } from '@/tests/courseAndTimeDriver';
import type { FormatForIntent } from '@/lib/formats/getFormatsForIntent';
import type { CreateGameResult } from './actions';
import { GameWizard } from './GameWizard';

/**
 * Type C: one press gives one round. The wizard makes the round's id, and every
 * try sends the same one until the round is there. What the server does with it
 * is tested in `actions.test.ts`.
 */

// The real one: whether a redirect gets past the form is part of the question.
vi.mock('next/navigation', async (importOriginal) => ({
  ...(await importOriginal<typeof import('next/navigation')>()),
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn(), prefetch: vi.fn() }),
  usePathname: () => '/opprett-spill',
  useSearchParams: () => new URLSearchParams(),
  useParams: () => ({}),
}));

const TEE_OFF = `${new Date(Date.now() + 7 * 864e5).toISOString().slice(0, 10)}T09:07`;
const STABLEFORD = {
  slug: 'stableford', name: 'Stableford', icon: null, is_solo: true, is_team: false, is_matchplay: false,
  is_active: true, sort_order: 1, requires_teams: false, intents: ['kompis'],
} as unknown as FormatForIntent;

const save = vi.fn<(formData: FormData) => Promise<CreateGameResult>>();
const ids = () => save.mock.calls.map(([formData]) => formData.get('id'));

class Boundary extends Component<{ children: ReactNode }, { digest: string }> {
  state = { digest: '' };
  static getDerivedStateFromError(error: { digest?: string }) {
    return { digest: error.digest ?? 'crash' };
  }
  render() {
    return this.state.digest ? <p>{this.state.digest}</p> : this.props.children;
  }
}

const open = () =>
  render(
    <Boundary>
      <GameWizard
        courses={[{ id: 'course-1', name: 'Stiklestad GK', tee_boxes: [{ id: 'tee-1', name: 'Gul', has_mens: true, has_ladies: true, has_juniors: false }] }]}
        players={[
          { id: 'me', name: 'Kari', nickname: null, hcp_index: 10, gender: 'F' },
          { id: 'ola', name: 'Ola', nickname: null, hcp_index: 12, gender: 'M' },
        ] as never}
        friendPlayerIds={['ola']}
        currentUserId="me"
        mode={{ kind: 'create', createDraftAction: save, createAndPublishAction: save }}
        formatsByIntent={{ kompis: [STABLEFORD], klubb: [], cup: [], solo: [] } as never}
        backHref="/"
      />
    </Boundary>,
  );

const next = () => fireEvent.click(screen.getByRole('button', { name: /^neste/i }));
const draftButton = () => screen.getByRole('button', { name: /lagre som utkast/i });
function toLastStep() {
  fireEvent.click(screen.getByRole('button', { name: /kompis-runde/i }));
  fireEvent.click(screen.getByRole('radio', { name: /stableford/i }));
  next();
  chooseCourse('course-1');
  chooseTee('tee-1');
  setTeeOff(TEE_OFF);
  next();
  next();
}
const press = async () => {
  const before = save.mock.calls.length;
  fireEvent.click(draftButton());
  await waitFor(() => expect(save).toHaveBeenCalledTimes(before + 1));
  await act(async () => {});
};

beforeEach(() => {
  window.localStorage.clear();
  save.mockReset();
  vi.spyOn(console, 'error').mockImplementation(() => {});
});

describe('GameWizard: one press gives one round', () => {
  it('the answer is lost: the wizard stays, says so, and the next try sends the same id', async () => {
    save.mockRejectedValueOnce(new TypeError('Failed to fetch')).mockResolvedValue({ error: 'db_players' });
    open();
    toLastStep();
    await press();
    expect(screen.getByRole('alert')).toHaveTextContent(
      'Vi fikk ikke svar, så vi vet ikke om runden ble lagret. Trykk igjen, så blir det uansett bare én runde.',
    );
    await press();
    await press();
    expect(ids()[0]).toMatch(/^[0-9a-f-]{36}$/);
    expect(new Set(ids()).size).toBe(1);
  });

  it('the answer is lost and the page is closed: «Fortsett» sends the same id', async () => {
    save.mockRejectedValue(new TypeError('Failed to fetch'));
    const first = open();
    toLastStep();
    await press();
    first.unmount();
    open();
    for (let step = 1; step < 5; step++) next();
    await press();
    expect(ids()[1]).toBe(ids()[0]);
  });

  it('the server says no: that is said, and not that the answer was lost', async () => {
    save.mockResolvedValue({ error: 'db_game' });
    open();
    toLastStep();
    await press();
    expect(screen.getByRole('alert')).toHaveTextContent('Klarte ikke å lagre spillet. Prøv igjen om litt.');
  });

  it.each<[string, CreateGameResult['error'], RegExp]>([
    ['with something else', 'already_created', /^Runden er alt opprettet, med det du fylte inn første gang\. .*Trykk igjen bare hvis du vil ha en runde til\.$/],
    ['as a draft', 'saved_as_draft', /^Runden ligger som utkast i Klubbhuset, og ingen er invitert ennå\. .*Trykk igjen bare hvis du vil ha en runde til\.$/],
  ])('the round is there %s: the form says so, and the next press is another round', async (_label, error, text) => {
    save.mockResolvedValue({ error });
    open();
    toLastStep();
    await press();
    expect(screen.getByRole('alert')).toHaveTextContent(text);
    await press();
    expect(ids()[1]).not.toBe(ids()[0]);
  });

  it.each(['already_created', 'saved_as_draft'] as const)('%s, and the page is closed: «Fortsett» is another round, with all that was filled in', async (error) => {
    save.mockResolvedValue({ error });
    const first = open();
    toLastStep();
    await press();
    first.unmount();
    open();
    for (let step = 1; step < 5; step++) next();
    await press();
    expect(ids()[1]).toMatch(/^[0-9a-f-]{36}$/);
    expect(ids()[1]).not.toBe(ids()[0]);
    const [before, after] = save.mock.calls.map(([formData]) => [...formData].filter(([name]) => name !== 'id'));
    expect(after).toEqual(before);
  });

  it('the page is older than the server: it goes to the error page, as before', async () => {
    save.mockRejectedValue(new UnrecognizedActionError('gone'));
    open();
    toLastStep();
    await press();
    expect(await screen.findByText('crash')).toBeInTheDocument();
  });

  it('a guest who is typed and not added stops «Neste», and no round has an id yet', () => {
    open();
    fireEvent.click(screen.getByRole('button', { name: /kompis-runde/i }));
    fireEvent.click(screen.getByRole('radio', { name: /stableford/i }));
    next();
    chooseCourse('course-1');
    chooseTee('tee-1');
    setTeeOff(TEE_OFF);
    next();
    fireEvent.click(screen.getByRole('button', { name: 'Gjest' }));
    fireEvent.change(screen.getByLabelText('Navn'), { target: { value: 'Gjest Hansen' } });
    next();
    expect(screen.queryByRole('button', { name: /lagre som utkast/i })).not.toBeInTheDocument();
    fireEvent(window, new Event('pagehide'));
    const stored = Object.values({ ...window.localStorage }).join();
    expect(stored).toContain('course-1');
    expect(stored).not.toContain('roundId');
  });

  it('a redirect to the round goes through, and the next round gets an id of its own', async () => {
    save.mockResolvedValueOnce({ error: 'db_players' }).mockImplementation(async () => redirect('/games/g1/klar'));
    const first = open();
    toLastStep();
    await press();
    await press();
    await screen.findByText(/^NEXT_REDIRECT;.*\/games\/g1\/klar/);
    first.unmount();
    open();
    toLastStep();
    await press();
    expect(ids()[1]).toBe(ids()[0]);
    expect(ids()[2]).not.toBe(ids()[0]);
  });
});
