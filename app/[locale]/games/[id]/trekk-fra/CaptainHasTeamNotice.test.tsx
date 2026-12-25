import { describe, it, expect } from 'vitest';
import { render, screen } from '@testing-library/react';
import { CaptainHasTeamNotice } from './CaptainHasTeamNotice';

// Type C render-test (#2358): a captain whose teammates have said yes is told
// what to do first, not offered a withdraw button the server refuses. #3192:
// the team page is the way only when the captain can change the team there.

describe('CaptainHasTeamNotice', () => {
  it('links to the team page of this game, and names both ways out there', async () => {
    render(await CaptainHasTeamNotice({ shortId: 'abc12345', canEditTeam: true }));

    expect(screen.getByTestId('captain-has-team-link')).toHaveAttribute(
      'href',
      '/signup/abc12345/team',
    );
    expect(screen.getByText(/en av dem som har plass i runden, eller fjerne dem fra laget/)).toBeInTheDocument();
  });

  it('#3192: the team can no longer be changed: the organiser, and no link', async () => {
    render(await CaptainHasTeamNotice({ shortId: 'abc12345', canEditTeam: false }));

    expect(screen.queryByTestId('captain-has-team-link')).toBeNull();
    expect(screen.getByText(/arrangøren må ta deg ut av runden/)).toBeInTheDocument();
  });
});
