import { Component, type ReactNode } from 'react';
import { render, screen, fireEvent, waitFor, act } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import messages from '@/messages/no.json';

// Mocks before the component import. The cleanup module is imported lazily by
// the component; vi.mock covers dynamic imports too.
const calls: string[] = [];
const deleteOwnAccount = vi.fn();
const replace = vi.fn((href: string) => {
  calls.push(`replace:${href}`);
});
const unsentAfterDrainBrowser = vi.fn(async () => {
  calls.push('drain');
  return 0;
});
const finishAccountDeletionBrowser = vi.fn(async () => {
  calls.push('cleanup');
  return 'cleared' as const;
});

vi.mock('@/app/[locale]/profile/slett-konto/actions', () => ({
  deleteOwnAccount: () => deleteOwnAccount(),
}));
vi.mock('@/i18n/navigation', () => ({
  useRouter: () => ({ replace }),
}));
vi.mock('@/lib/sync/localDataCleanup', () => ({
  unsentAfterDrainBrowser: () => unsentAfterDrainBrowser(),
  finishAccountDeletionBrowser: () => finishAccountDeletionBrowser(),
}));

import { DeleteAccountForm } from './DeleteAccountForm';
import { LeavablePage } from './leavePageHarness';

/**
 * Type C (#1987): the local base is wiped ONLY after the server confirmed the
 * delete, and never on a blocked/failed one. The cleanup rules themselves are
 * Type A in `lib/sync/localDataCleanup.test.ts`.
 */

class Boundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  render() {
    return this.state.failed ? <p>boundary</p> : this.props.children;
  }
}

function renderForm() {
  return render(
    <NextIntlClientProvider locale="no" messages={messages}>
      <Boundary>
        <LeavablePage>
          <DeleteAccountForm label="Slett kontoen min for alltid" pendingLabel="Sletter …" />
        </LeavablePage>
      </Boundary>
    </NextIntlClientProvider>,
  );
}

// Submits the form itself: once pending, the button is disabled and relabelled,
// so a click would not reach the re-entrancy guard under test.
function submit() {
  fireEvent.submit(screen.getByRole('button').closest('form')!);
}

beforeEach(() => {
  calls.length = 0;
  vi.clearAllMocks();
});

describe('DeleteAccountForm', () => {
  it('success → drain, delete, THEN wipe, THEN navigate to login', async () => {
    deleteOwnAccount.mockImplementation(async () => {
      calls.push('delete');
      return { ok: true };
    });
    renderForm();
    expect(screen.getByRole('button', { name: 'Slett kontoen min for alltid' })).toBeTruthy();
    submit();
    await waitFor(() => expect(replace).toHaveBeenCalled());
    expect(calls).toEqual([
      'drain',
      'delete',
      'cleanup',
      'replace:/login?melding=konto_slettet',
    ]);
    expect(finishAccountDeletionBrowser).toHaveBeenCalledTimes(1);
  });

  it('strokes that could not be sent: says how many, and deletes only on the next tap', async () => {
    unsentAfterDrainBrowser.mockResolvedValueOnce(6);
    deleteOwnAccount.mockResolvedValue({ ok: true });
    renderForm();
    submit();
    expect(await screen.findByRole('status')).toHaveTextContent(
      '6 slag er ikke lagret i Tørny og blir borte hvis du sletter nå.',
    );
    expect(deleteOwnAccount).not.toHaveBeenCalled();

    fireEvent.click(await screen.findByRole('button', { name: 'Slett likevel' }));
    await waitFor(() => expect(replace).toHaveBeenCalled());
    // The question was answered: it is not asked again.
    expect(unsentAfterDrainBrowser).toHaveBeenCalledTimes(1);
  });

  it('the player leaves the page while the strokes are sent: nothing is deleted, and the button works on return', async () => {
    let answer: (left: number) => void = () => {};
    unsentAfterDrainBrowser.mockReturnValueOnce(new Promise((resolve) => (answer = resolve)));
    deleteOwnAccount.mockResolvedValue({ ok: true });
    renderForm();
    submit();
    await waitFor(() => expect(unsentAfterDrainBrowser).toHaveBeenCalled());
    expect(screen.getByRole('button')).toBeDisabled();
    await act(async () => void fireEvent.click(screen.getByText('Hjem')));
    await act(async () => answer(0));
    expect(deleteOwnAccount).not.toHaveBeenCalled();

    await act(async () => void fireEvent.click(screen.getByText('Tilbake')));
    submit();
    await waitFor(() => expect(deleteOwnAccount).toHaveBeenCalledTimes(1));
  });

  // Next keeps this page on the screen until the next one is fetched.
  it.each([
    ['a link', () => fireEvent.click(screen.getByText('Avbryt'))],
    ['the browser’s back', () => fireEvent.popState(window)],
    ['the browser freezes the page', () => fireEvent(window, new Event('pagehide'))],
  ])('%s while the strokes are sent, and the page still stands: nothing is deleted', async (_name, leave) => {
    let answer: (left: number) => void = () => {};
    unsentAfterDrainBrowser.mockReturnValueOnce(new Promise((resolve) => (answer = resolve)));
    deleteOwnAccount.mockResolvedValue({ ok: true });
    renderForm();
    render(
      <a href="#neste" onClick={(event) => event.preventDefault()}>
        <span>Avbryt</span>
      </a>,
    );
    submit();
    await waitFor(() => expect(unsentAfterDrainBrowser).toHaveBeenCalled());
    leave();
    await act(async () => answer(0));
    expect(deleteOwnAccount).not.toHaveBeenCalled();
    expect(screen.getByRole('button')).toBeEnabled();

    submit();
    await waitFor(() => expect(deleteOwnAccount).toHaveBeenCalledTimes(1));
  });

  it('without network: says so, and nothing is started', async () => {
    const online = vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
    renderForm();
    submit();
    expect(await screen.findByRole('status')).toHaveTextContent(
      'Du er uten nett, og kontoen er ikke slettet. Koble til og prøv igjen.',
    );
    online.mockRestore();
    expect(unsentAfterDrainBrowser).not.toHaveBeenCalled();
    expect(deleteOwnAccount).not.toHaveBeenCalled();
  });

  // Defensive: Next rejects the action promise on a server redirect (covered by
  // the throw case below), but a resolve without `ok` must not wipe either.
  it('action resolves without ok → never wipes, never navigates', async () => {
    deleteOwnAccount.mockImplementation(async () => {
      calls.push('delete');
      return undefined;
    });
    renderForm();
    submit();
    await waitFor(() => expect(calls).toContain('delete'));
    // Let the transition settle before asserting absence.
    await act(async () => {});
    expect(finishAccountDeletionBrowser).not.toHaveBeenCalled();
    expect(replace).not.toHaveBeenCalled();
  });

  it('action rejects (server redirect with ?error= or network) → never wipes', async () => {
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    deleteOwnAccount.mockImplementation(async () => {
      calls.push('delete');
      throw new Error('network down');
    });
    renderForm();
    submit();
    await waitFor(() => expect(calls).toContain('delete'));
    await act(async () => {});
    expect(finishAccountDeletionBrowser).not.toHaveBeenCalled();
    expect(replace).not.toHaveBeenCalled();
    errorSpy.mockRestore();
  });

  // Audit 20.11: the local steps never decide the outcome.
  it('drain throws → the delete still runs, then wipe, then login', async () => {
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    unsentAfterDrainBrowser.mockImplementationOnce(async () => {
      calls.push('drain');
      throw new Error('local store unavailable');
    });
    deleteOwnAccount.mockImplementation(async () => {
      calls.push('delete');
      return { ok: true };
    });
    renderForm();
    submit();
    await waitFor(() => expect(replace).toHaveBeenCalled());
    expect(calls).toEqual(['drain', 'delete', 'cleanup', 'replace:/login?melding=konto_slettet']);
    expect(screen.queryByText('boundary')).toBeNull();
    errorSpy.mockRestore();
  });

  it('wipe throws after the delete → the user still leaves for login', async () => {
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    deleteOwnAccount.mockImplementation(async () => {
      calls.push('delete');
      return { ok: true };
    });
    finishAccountDeletionBrowser.mockImplementationOnce(async () => {
      calls.push('cleanup');
      throw new Error('IndexedDB is gone');
    });
    renderForm();
    submit();
    await waitFor(() => expect(replace).toHaveBeenCalled());
    expect(calls).toEqual(['drain', 'delete', 'cleanup', 'replace:/login?melding=konto_slettet']);
    expect(screen.queryByText('boundary')).toBeNull();
    errorSpy.mockRestore();
  });

  it('drain throws and the delete is refused → a second tap runs the action again', async () => {
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    unsentAfterDrainBrowser.mockImplementation(async () => {
      throw new Error('local store unavailable');
    });
    deleteOwnAccount.mockImplementation(async () => {
      calls.push('delete');
      return undefined;
    });
    renderForm();
    submit();
    await waitFor(() => expect(calls).toEqual(['delete']));
    await act(async () => {});
    submit();
    await waitFor(() => expect(calls).toEqual(['delete', 'delete']));
    await act(async () => {});
    expect(replace).not.toHaveBeenCalled();
    unsentAfterDrainBrowser.mockImplementation(async () => {
      calls.push('drain');
      return 0;
    });
    errorSpy.mockRestore();
  });

  it('double tap while pending → the action runs once', async () => {
    let release: (v: { ok: true }) => void = () => {};
    deleteOwnAccount.mockImplementation(
      () =>
        new Promise((resolve) => {
          calls.push('delete');
          release = resolve;
        }),
    );
    renderForm();
    submit();
    submit();
    await waitFor(() => expect(calls).toContain('delete'));
    submit();
    await act(async () => release({ ok: true }));
    await waitFor(() => expect(replace).toHaveBeenCalled());
    expect(deleteOwnAccount).toHaveBeenCalledTimes(1);
    expect(finishAccountDeletionBrowser).toHaveBeenCalledTimes(1);
  });
});
