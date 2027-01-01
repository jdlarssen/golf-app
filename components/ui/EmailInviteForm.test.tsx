import { expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { EmailInviteForm, EmailInviteScope, UntilRefused, type RefusedEmail } from './EmailInviteForm';

// #3199: a refused address stays in the field with the reason under it, and the
// receipt for the one before it goes.
it('a refusal keeps the address, says why, and takes the last receipt away', async () => {
  const action = vi.fn(async (_before: RefusedEmail | null, form: FormData) => ({
    reason: 'full',
    email: String(form.get('email')),
  }));
  render(
    <EmailInviteScope action={action}>
      <UntilRefused>
        <p>sent</p>
      </UntilRefused>
      <EmailInviteForm
        id="member-email"
        label="E-post"
        placeholder=""
        hint="hint"
        reasons={{ full: 'Klubben er full.' }}
        submitLabel="Legg til"
        pendingLabel="Legger til …"
      >
        <input type="hidden" name="groupId" value="club-1" />
      </EmailInviteForm>
    </EmailInviteScope>,
  );
  expect(screen.getByText('sent')).toBeInTheDocument();

  const field = screen.getByLabelText('E-post');
  fireEvent.change(field, { target: { value: 'Kari@example.test' } });
  fireEvent.click(screen.getByRole('button', { name: 'Legg til' }));

  expect(await screen.findByText('Klubben er full.')).toBeInTheDocument();
  expect(field).toHaveValue('Kari@example.test');
  // The focus moves in an effect, after the reason is on the page.
  await waitFor(() => expect(field).toHaveFocus());
  expect(field).toHaveAccessibleDescription('Klubben er full.');
  expect(screen.queryByText('sent')).toBeNull();
  expect(action.mock.calls[0][1].get('groupId')).toBe('club-1');
});

// «Avslå» and «Send på nytt» stand on the same page and answer with a receipt of
// their own. The page is drawn again, the refusal stays, and the receipt must show.
it('a receipt that comes after the refusal is shown', async () => {
  const action = async () => ({ reason: 'full', email: 'kari@example.test' });
  const page = (receipt: string | null) => (
    <EmailInviteScope action={action}>
      {receipt && (
        <UntilRefused>
          <p>{receipt}</p>
        </UntilRefused>
      )}
      <EmailInviteForm
        id="member-email"
        label="E-post"
        placeholder=""
        reasons={{ full: 'Klubben er full.' }}
        submitLabel="Legg til"
        pendingLabel="Legger til …"
      />
    </EmailInviteScope>
  );
  const view = render(page('first'));
  const refuse = () => fireEvent.click(screen.getByRole('button', { name: 'Legg til' }));
  refuse();
  await screen.findByText('Klubben er full.');
  expect(screen.queryByText('first')).toBeNull();

  view.rerender(page('declined'));
  expect(screen.getByText('declined')).toBeInTheDocument();
  refuse();
  await waitFor(() => expect(screen.queryByText('declined')).toBeNull());

  // The same words again are a new receipt, also where none stood when it was refused.
  view.rerender(page('declined'));
  expect(screen.getByText('declined')).toBeInTheDocument();
  view.rerender(page(null));
  refuse();
  await screen.findByText('Klubben er full.');
  view.rerender(page('resent'));
  expect(screen.getByText('resent')).toBeInTheDocument();
});
