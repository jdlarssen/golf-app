import { fireEvent, render, screen } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { describe, expect, it, vi } from 'vitest';
import messages from '@/messages/no.json';
import { ReviewActions } from './ReviewActions';

const openReject = (props: { teamCard: boolean; guest: boolean }) => {
  render(
    <NextIntlClientProvider locale="no" messages={messages}>
      <ReviewActions
        playerUserId="u1"
        playerName="Selma"
        approveAction={vi.fn()}
        rejectAction={vi.fn()}
        {...props}
      />
    </NextIntlClientProvider>,
  );
  fireEvent.click(screen.getByRole('button', { name: 'Avvis' }));
  return screen.getByTestId('reject-consequence').textContent;
};

// #3174: the server reopens the whole team's cards, so the page says it before
// the reject, in the same words as the app (`rejectSheetText`).
describe('ReviewActions — what a reject does', () => {
  it('says that a team card reopens for the whole team', () => {
    expect(openReject({ teamCard: true, guest: false })).toBe(
      'Lagkortet blir ulevert igjen for hele laget. Selma får beskjed og kan rette hullene og levere på nytt.',
    );
  });

  it('says one card for everyone else, and promises a guest no message', () => {
    expect(openReject({ teamCard: false, guest: true })).toBe(
      'Kortet blir ulevert igjen. Hullene kan rettes og kortet leveres på nytt.',
    );
  });
});
