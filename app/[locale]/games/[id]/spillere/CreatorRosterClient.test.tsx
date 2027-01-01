import { expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import no from '@/messages/no.json';
import { EmailInviteScope } from '@/components/ui/EmailInviteForm';
import { inviteRefusalTexts } from '@/lib/games/rosterErrorCodes';

vi.mock('@/app/[locale]/admin/games/[id]/inviteToGameActions', () => ({ addExistingPlayerToGame: vi.fn() }));
vi.mock('@/app/[locale]/games/guestPlayerActions', () => ({ addGuestToGame: vi.fn() }));

import { CreatorRosterClient } from './CreatorRosterClient';

// The organiser's «Spillere»: the address stays, and the reason stands under it.
it('a refused invitation keeps the address, with the reason under it', async () => {
  render(
    <EmailInviteScope action={async (_before, form) => ({ reason: 'disposable_email', email: String(form.get('email')) })}>
      <CreatorRosterClient
        gameId="g1"
        candidates={[]}
        disabled={false}
        earlierGuests={[]}
        inRound={[]}
        inviteReasons={inviteRefusalTexts((code) => no.game.players.errorMessages[code], null)}
      />
    </EmailInviteScope>,
  );
  const field = screen.getByLabelText('E-post');
  fireEvent.change(field, { target: { value: 'kari@example.test' } });
  fireEvent.click(screen.getByRole('button', { name: 'Send invitasjon' }));
  expect(await screen.findByText(no.game.players.errorMessages.disposable_email)).toBeInTheDocument();
  expect(field).toHaveValue('kari@example.test');
});
