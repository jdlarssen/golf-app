import { expect, it } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import messages from '@/messages/no.json';
import { NewClubForm, type RefusedClub } from './NewClubForm';

// #645, #3199: both fields keep what was typed, and the reason stands under its field.
it.each([
  ['owner_not_found', 'Eierens e-post', /Fant ingen Tørny-bruker med e-posten kari@example\.test/],
  ['too_long', 'Klubbnavn', /lengre enn 60 tegn/],
  ['unknown', 'Eierens e-post', /Noe gikk galt/],
] as const)('%s: the reason stands under «%s»', async (reason, label, text) => {
  const action = async (_before: RefusedClub | null, form: FormData): Promise<RefusedClub> => ({
    reason,
    name: String(form.get('name')),
    ownerEmail: String(form.get('owner_email')),
  });
  render(
    <NextIntlClientProvider locale="no" messages={messages}>
      <NewClubForm action={action} />
    </NextIntlClientProvider>,
  );
  const name = screen.getByLabelText('Klubbnavn');
  const email = screen.getByLabelText('Eierens e-post');
  fireEvent.change(name, { target: { value: 'Nordre Golfklubb' } });
  fireEvent.change(email, { target: { value: 'kari@example.test' } });
  fireEvent.click(screen.getByRole('button', { name: 'Opprett klubb' }));

  const field = screen.getByLabelText(label);
  await waitFor(() => expect(field).toHaveAccessibleDescription(text));
  await waitFor(() => expect(field).toHaveFocus());
  expect(name).toHaveValue('Nordre Golfklubb');
  expect(email).toHaveValue('kari@example.test');
  expect(screen.getAllByText(text)).toHaveLength(1);
});
