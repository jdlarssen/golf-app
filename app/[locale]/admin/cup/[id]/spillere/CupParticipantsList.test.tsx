import { fireEvent, render, screen } from '@testing-library/react';
import { expect, it, vi } from 'vitest';

vi.mock('@/lib/cup/planActions', () => ({ addCupParticipant: vi.fn() }));
vi.mock('@/lib/cup/lineupActions', () => ({ setCupParticipantRole: vi.fn() }));

import { CupParticipantsList, type ParticipantRow } from './CupParticipantsList';

// Next keeps the page alive, hidden. A row whose team was changed elsewhere shows the
// new one, or «Lagre» writes the old one back; a choice in another row stands.
const row = (userId: string, teamNumber: 1 | 2, isCaptain = false): ParticipantRow => ({
  userId,
  displayName: userId,
  hcpIndex: 12,
  teamNumber,
  isCaptain,
});
const list = (participants: ParticipantRow[]) => (
  <CupParticipantsList
    tournamentId="cup"
    participants={participants}
    addable={[]}
    candidateCount={2}
    teamNames={{ 1: 'Blå', 2: 'Rød' }}
    emptyCandidatesHref="/venner"
    emptyCandidatesLinkKey="emptyCandidatesLink"
    removeHrefBase="/fjern"
  />
);
const team = (id: string) => screen.getByTestId<HTMLSelectElement>(`cup-participants-team-${id}`);
const captain = (id: string) => screen.getByTestId<HTMLInputElement>(`cup-participants-captain-${id}`);

it('a team and a captain changed elsewhere are shown, and an unsaved choice in another row stands', () => {
  const { rerender } = render(list([row('nina', 1, true), row('ola', 1)]));
  fireEvent.change(team('ola'), { target: { value: '2' } });
  rerender(list([row('nina', 2), row('ola', 1)]));
  expect(team('nina').value).toBe('2');
  expect(captain('nina').checked).toBe(false);
  expect(screen.getByTestId('cup-participants-save-role-nina')).toBeDisabled();
  expect(team('ola').value).toBe('2');
});
