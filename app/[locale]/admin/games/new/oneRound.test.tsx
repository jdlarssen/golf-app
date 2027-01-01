import { redirect } from 'next/navigation';
import { UnrecognizedActionError } from 'next/dist/client/components/unrecognized-action-error';
import { Activity, Component, type ReactNode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { chooseCourse, chooseTee, setTeeOff } from '@/tests/courseAndTimeDriver';
import type { FormatForIntent } from '@/lib/formats/getFormatsForIntent';
import { createTournamentDraft } from '@/lib/cup/actions';
import type { CreateGameResult } from './actions';
import { GameWizard } from './GameWizard';

/**
 * Type C: one press gives one round. The wizard makes the round's id, and every
 * try sends the same one until the round is there. What the server does with it
 * is tested in `actions.test.ts`.
 */

vi.mock('@/lib/cup/actions', () => ({ createTournamentDraft: vi.fn() }));
let search = '';
// The real one: whether a redirect gets past the form is part of the question.
vi.mock('next/navigation', async (importOriginal) => ({
  ...(await importOriginal<typeof import('next/navigation')>()),
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn(), prefetch: vi.fn() }),
  usePathname: () => '/opprett-spill',
  useSearchParams: () => new URLSearchParams(search),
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

const page = (mode: 'visible' | 'hidden' = 'visible') => (
  <Activity mode={mode}>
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
    </Boundary>
  </Activity>
);
const open = () => render(page());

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
  // The button says something else while the last try is on its way; a busy machine is still there.
  const button = await screen.findByRole('button', { name: /lagre som utkast/i });
  await waitFor(() => expect(button).toBeEnabled());
  fireEvent.click(button);
  await waitFor(() => expect(save).toHaveBeenCalledTimes(before + 1));
  await act(async () => {});
};

const stored = () => Object.values({ ...window.localStorage }).join();

beforeEach(() => {
  window.localStorage.clear();
  window.history.replaceState(null, '', '/opprett-spill');
  search = '';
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

  it.each<[string, CreateGameResult['error'], string]>([
    ['with something else', 'already_created', 'Runden er alt opprettet. Åpne den i Klubbhuset og sjekk at alt stemmer. Trykk igjen bare hvis du vil ha en runde til.'],
    ['as a draft', 'saved_as_draft', 'Runden ligger som utkast i Klubbhuset, med det du fylte inn første gang, og ingen er invitert ennå. Åpne den der, sjekk den og publiser. Trykk igjen bare hvis du vil ha en runde til.'],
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
    expect(stored()).toContain('course-1');
    expect(stored()).not.toContain('roundId');
  });

  it('a redirect to the round goes through, and the next round gets an id of its own', async () => {
    save.mockResolvedValueOnce({ error: 'db_players' }).mockImplementation(async (formData) => {
      const receipt = `/games/${formData.get('id')}/klar`;
      window.history.replaceState(null, '', receipt);
      redirect(receipt);
    });
    const first = open();
    toLastStep();
    await press();
    await press();
    await screen.findByText(/^NEXT_REDIRECT;.*\/klar/);
    first.unmount();
    expect(stored()).toBe('');
    open();
    toLastStep();
    await press();
    expect(ids()[1]).toBe(ids()[0]);
    expect(ids()[2]).not.toBe(ids()[0]);
  });

  describe('another navigation overtakes the one to the round', () => {
    /** A try that is on its way, and its answer: the redirect to the round. */
    async function pressAndWait() {
      let answer: () => void = () => {};
      save.mockImplementationOnce(
        (formData) => new Promise((_, reject) => {
          answer = () => {
            try { redirect(`/games/${formData.get('id')}/klar`); } catch (err) { reject(err); }
          };
        }),
      );
      const shown = open();
      toLastStep();
      await press();
      return { ...shown, answer: () => act(async () => answer()) };
    }

    it('the back arrow and «Endre» wait while a try is on its way', async () => {
      const { answer } = await pressAndWait();
      const waiting = () => [screen.getByRole('button', { name: /^tilbake$/i }), ...document.querySelectorAll('[data-testid^=ready-row-] button')];
      expect(waiting().length).toBeGreaterThan(1);
      for (const button of waiting()) expect(button).toBeDisabled();
      await answer();
    });

    it('they are free again when the server said no', async () => {
      save.mockResolvedValue({ error: 'db_game' });
      open();
      toLastStep();
      await press();
      expect(screen.getByRole('button', { name: /^tilbake$/i })).toBeEnabled();
    });

    it('the wizard went to another step: what was filled in stands, and the next press is the same round', async () => {
      const { answer, rerender } = await pressAndWait();
      search = 'step=4';
      rerender(page());
      await answer();
      expect(stored()).toContain(String(ids()[0]));
      save.mockResolvedValue({ error: 'db_players' });
      next();
      await press();
      expect(ids()[1]).toBe(ids()[0]);
    });

    it('the back button of the browser left the page: «Fortsett» is the same round', async () => {
      const { answer, rerender } = await pressAndWait();
      window.history.replaceState(null, '', '/');
      rerender(page('hidden'));
      await answer();
      expect(stored()).toContain(String(ids()[0]));
    });
  });
});

describe('GameWizard: one press gives one cup', () => {
  const create = vi.mocked(createTournamentDraft);
  const cupIds = () => create.mock.calls.map(([formData]) => formData.get('id'));
  const toCup = () => fireEvent.click(screen.getByRole('button', { name: /^cup/i }));
  const back = () => screen.getByRole('button', { name: /^tilbake$/i });
  const submit = async () => {
    fireEvent.change(screen.getByLabelText(/cupnavn/i), { target: { value: 'Høstcupen' } });
    await act(async () => void fireEvent.submit(document.querySelector('form')!));
  };
  beforeEach(() => void create.mockReset());

  it('a lost answer, and back to the first step: the next press is the same cup', async () => {
    create.mockRejectedValue(new TypeError('Failed to fetch'));
    open();
    toCup();
    await submit();
    fireEvent.click(back());
    toCup();
    await submit();
    expect(cupIds()[0]).toMatch(/^[0-9a-f-]{36}$/);
    expect(cupIds()[1]).toBe(cupIds()[0]);
  });

  it('the back arrow waits while the cup is being created', async () => {
    let answer: (v: { error: '' | 'cup_team_dup' }) => void = () => {};
    create.mockImplementationOnce(() => new Promise((resolve) => { answer = resolve as typeof answer; }));
    open();
    toCup();
    await submit();
    expect(back()).toBeDisabled();
    await act(async () => answer({ error: 'cup_team_dup' }));
    expect(back()).toBeEnabled();
  });
});
