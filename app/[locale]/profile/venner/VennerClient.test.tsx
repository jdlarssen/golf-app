import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import { GetTheGangCard, ShareLinkButton } from './VennerClient';

/**
 * Type C (#2267): the green «Få med gjengen» card and its share button. One
 * test per component; structure and roles only, no Norwegian copy.
 */

const TEXT = {
  title: 'title',
  shareLine: 'share-line',
  emailLine: 'email-line',
  shareButton: 'share',
  emailButton: 'email',
  copied: 'copied',
  promptFallback: 'prompt',
  emailLabel: 'email-label',
  emailPlaceholder: 'placeholder',
  emailPending: 'pending',
  emailAdd: 'add',
  emailErrors: {
    self: 'self',
    email_required: 'email-required',
    invalid_email: 'invalid-email',
    disposable_email: 'disposable',
    quota: 'quota',
    error: 'error',
  },
};

// jsdom's own clipboard (if any), put back after each test.
const realClipboard = Object.getOwnPropertyDescriptor(navigator, 'clipboard');

afterEach(() => {
  Reflect.deleteProperty(navigator, 'share');
  if (realClipboard) Object.defineProperty(navigator, 'clipboard', realClipboard);
  else Reflect.deleteProperty(navigator, 'clipboard');
});

describe('GetTheGangCard', () => {
  it.each([
    { label: 'with a friend code', sharePath: '/venner/legg-til/KODE', shareButtons: 1 },
    { label: 'without a friend code', sharePath: null, shareButtons: 0 },
  ])('$label: «På e-post» folds the field out inside the card and focuses it', async ({ sharePath, shareButtons }) => {
    render(
      <GetTheGangCard
        ownInitials="SA"
        sharePath={sharePath}
        addByEmailAction={vi.fn()}
        text={TEXT}
      />,
    );
    const card = screen.getByTestId('friends-hero');
    expect(within(card).queryAllByTestId('friends-share-link')).toHaveLength(shareButtons);
    expect(within(card).getByRole('heading', { level: 2 })).toBeTruthy();

    const toggle = within(card).getByTestId('friends-email-toggle');
    expect(toggle.getAttribute('aria-expanded')).toBe('false');
    expect(within(card).queryByRole('textbox')).toBeNull();

    fireEvent.click(toggle);
    expect(toggle.getAttribute('aria-expanded')).toBe('true');
    const region = document.getElementById(toggle.getAttribute('aria-controls')!)!;
    expect(card.contains(region)).toBe(true);
    const field = within(region).getByRole('textbox');
    await waitFor(() => expect(document.activeElement).toBe(field));

    fireEvent.click(toggle);
    expect(toggle.getAttribute('aria-expanded')).toBe('false');
    expect(within(card).queryByRole('textbox')).toBeNull();
  });
});

// #3199: a refused address left the field folded away and empty.
describe('GetTheGangCard: an address that is refused', () => {
  it('stays in the open field, with the reason, and can be corrected', async () => {
    const action = vi
      .fn()
      .mockResolvedValueOnce({ status: 'invalid_email', email: 'kari' })
      .mockResolvedValueOnce({ status: 'quota', email: 'kari@example.test' });
    render(
      <GetTheGangCard
        ownInitials="SA"
        sharePath={null}
        receipt={<p>sent</p>}
        addByEmailAction={action}
        text={TEXT}
      />,
    );
    expect(screen.getByText('sent')).toBeInTheDocument();
    fireEvent.click(screen.getByTestId('friends-email-toggle'));
    const field = () => screen.getByRole<HTMLInputElement>('textbox');
    const send = async (email: string) => {
      fireEvent.change(field(), { target: { value: email } });
      fireEvent.submit(field().form!);
    };

    await send('kari');
    const reason = await screen.findByRole('alert');
    expect(reason).toHaveTextContent('invalid-email');
    // The receipt is for the friend before this one.
    expect(screen.queryByText('sent')).toBeNull();
    expect(field()).toHaveValue('kari');
    expect(field()).toHaveAccessibleDescription('invalid-email');
    expect(field()).toBeInvalid();
    // The focus moves in an effect, after the reason is on the page.
    await waitFor(() => expect(document.activeElement).toBe(field()));
    expect(screen.getByRole('button', { name: 'add' })).not.toBeDisabled();

    await send('kari@example.test');
    await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent('quota'));
    expect(field()).toHaveValue('kari@example.test');
  });

  // Two requests answered alike give the same receipt, so the card stays as it is.
  it('the next receipt shows, also when it says the same as the last one', async () => {
    const card = () => (
      <GetTheGangCard
        ownInitials="SA"
        sharePath={null}
        receipt={<p>accepted</p>}
        addByEmailAction={async () => ({ status: 'invalid_email', email: 'kari' })}
        text={TEXT}
      />
    );
    const view = render(card());
    fireEvent.click(screen.getByTestId('friends-email-toggle'));
    fireEvent.submit(screen.getByRole<HTMLInputElement>('textbox').form!);
    await screen.findByRole('alert');
    expect(screen.queryByText('accepted')).toBeNull();

    view.rerender(card());
    expect(screen.getByText('accepted')).toBeInTheDocument();
    expect(screen.getByRole('alert')).toHaveTextContent('invalid-email');
  });
});

describe('ShareLinkButton', () => {
  it.each([
    { label: 'opens the share sheet with only the link', hasShare: true },
    { label: 'copies the link without a share sheet', hasShare: false },
  ])('$label', async ({ hasShare }) => {
    const share = vi.fn(async (_data: ShareData) => undefined);
    const writeText = vi.fn(async (_text: string) => undefined);
    if (hasShare) Object.defineProperty(navigator, 'share', { value: share, configurable: true });
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });

    render(<ShareLinkButton path="/venner/legg-til/KODE" label="share" copiedLabel="copied" promptFallback="prompt" />);
    fireEvent.click(screen.getByTestId('friends-share-link'));

    const url = `${window.location.origin}/venner/legg-til/KODE`;
    if (hasShare) {
      await waitFor(() => expect(share).toHaveBeenCalledWith({ url }));
      expect(writeText).not.toHaveBeenCalled();
    } else {
      await waitFor(() => expect(writeText).toHaveBeenCalledWith(url));
      expect(screen.getByRole('status').textContent).toBe('copied');
    }
  });
});
