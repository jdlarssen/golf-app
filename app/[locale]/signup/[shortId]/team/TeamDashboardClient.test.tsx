import { describe, it, expect, vi, beforeEach } from 'vitest';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { TeamDashboardClient } from './TeamDashboardClient';
import type { TeamPickerFriend } from '@/lib/games/teamFriendPicker';

// Server actions are stubbed so the import never pulls 'use server' modules
// into jsdom.
const ok = async () => ({ ok: true as const });
const transferCaptaincyMock = vi.fn(ok);
const removeTeamMemberMock = vi.fn<() => Promise<{ ok: boolean; error?: string }>>(ok);
const resendTeamInviteMock = vi.fn<() => Promise<{ ok: boolean; error?: string }>>(ok);
const addTeamMemberMock = vi.fn(ok);
const attachToCaptainTeamMock = vi.fn<() => Promise<{ ok: boolean; error?: string }>>(ok);
const acceptTeamInviteMock = vi.fn();
const declineTeamInviteMock = vi.fn();
const refreshMock = vi.fn();
vi.mock('../teamActions', () => ({
  acceptTeamInvite: (...args: unknown[]) => acceptTeamInviteMock(...args),
  declineTeamInvite: (...args: unknown[]) => declineTeamInviteMock(...args),
  removeTeamMember: (...args: unknown[]) => removeTeamMemberMock(...(args as [])),
  resendTeamInvite: (...args: unknown[]) => resendTeamInviteMock(...(args as [])),
  attachToCaptainTeam: (...args: unknown[]) => attachToCaptainTeamMock(...(args as [])),
  transferCaptaincy: (...args: unknown[]) => transferCaptaincyMock(...(args as [])),
  addTeamMember: (...args: unknown[]) => addTeamMemberMock(...(args as [])),
}));
vi.mock('@/i18n/navigation', () => ({ useRouter: () => ({ refresh: refreshMock }) }));
vi.mock('next/navigation', () => ({ useRouter: () => ({ prefetch: vi.fn() }) }));

const SHORT_ID = 'abc12345';

const INGRID: TeamPickerFriend = {
  id: 'u-ingrid',
  label: 'Ingrid Næss',
  shortName: 'Ingrid',
  initials: 'IN',
  isGuest: false,
  hcp: null,
  stats: null,
  unavailable: false,
  inRound: false,
};

function renderTeam(
  mode: 'captain' | 'member',
  myRowId = 'cap-1',
  signupsClosed = false,
  started = false,
  inCup = false,
  over: {
    per?: { status?: 'approved'; turnedDown?: true; seatOnly?: true; hasSeat?: true; closedBy?: 'self' | 'organiser' };
    kari?: { onOtherTeam?: true };
    ola?: { notInRound: true; hasSeat: undefined };
    captainStatus?: 'rejected' | 'withdrawn';
    teamSize?: number;
    members?: [];
    captainOut?: true;
    captainSeated?: true;
    friends?: TeamPickerFriend[];
    canSignUpOwnTeam?: true;
  } = {},
) {
  return render(
    <TeamDashboardClient
      mode={mode}
      shortId={SHORT_ID}
      myRowId={myRowId}
      myStatus={mode === 'captain' ? (over.captainStatus ?? 'approved') : myRowId === 'req-per' ? 'rejected' : myRowId === 'req-ola' ? 'approved' : 'pending'}
      joinEffect="approval"
      teamName="Birdie-jegerne"
      gameName="Onsdagsgolfen"
      teamSize={over.teamSize ?? 5}
      signupsClosed={signupsClosed}
      started={started}
      inCup={inCup}
      canSignUpOwnTeam={over.canSignUpOwnTeam}
      picker={mode === 'captain' ? { friends: over.friends ?? [INGRID], friendLinkPath: null } : null}
      captain={{ requestId: 'cap-1', userId: 'u-cap', displayName: 'Martin Berg', status: over.captainStatus ?? 'approved', ...(over.captainStatus ? { closedBy: over.captainStatus === 'withdrawn' ? ('self' as const) : ('organiser' as const) } : {}), ...(over.captainOut ? { notInRound: true as const } : {}), ...(over.captainSeated ? { hasSeat: true as const } : {}) }}
      members={over.members ?? [
        { requestId: 'req-ola', userId: 'u-ola', displayName: 'Ola Kompis', status: 'approved', isGuest: false, hasSeat: true, ...over.ola },
        { requestId: 'req-kari', userId: 'u-kari', displayName: 'Kari Nord', status: 'pending', isGuest: false, ...over.kari },
        { requestId: 'req-per', userId: 'u-per', displayName: 'Per Hansen', status: 'rejected', isGuest: false, closedBy: 'self', ...over.per },
        // #2607: a guest can never be captain.
        { requestId: 'req-gjest', userId: 'u-gjest', displayName: 'Gunn Gjest', status: 'approved', isGuest: true, hasSeat: true },
      ]}
    />,
  );
}

function openMenu(requestId: string) {
  fireEvent.click(within(screen.getByTestId(`team-row-${requestId}`)).getByTestId('team-row-menu'));
  return within(screen.getByRole('menu'));
}

beforeEach(() => {
  vi.clearAllMocks();
});

describe('TeamDashboardClient — the captain (#2840 del 5)', () => {
  it.each([
    ['req-kari', ['Send på nytt', 'Fjern fra laget']],
    ['req-ola', ['Gi kapteinsrollen', 'Fjern fra laget']],
    ['req-gjest', ['Fjern fra laget']],
  ])('«•••» on %s holds %j', (requestId, items) => {
    renderTeam('captain');
    const menu = openMenu(requestId);
    expect(menu.getAllByRole('menuitem').map((b) => b.textContent)).toEqual(items);
  });

  it('a teammate who said no has «Bytt med en venn» and no «•••»', () => {
    renderTeam('captain');
    const per = within(screen.getByTestId('team-row-req-per'));
    expect(per.getByText('Takket nei')).toBeInTheDocument();
    expect(per.queryByTestId('team-row-menu')).toBeNull();
    expect(per.getByTestId('team-swap')).toHaveTextContent('Bytt med en venn');
  });

  it('#3192: a teammate the organiser turned down has no swap, and holds no seat', () => {
    renderTeam('captain', 'cap-1', false, false, false, { per: { turnedDown: true, closedBy: 'organiser' } });
    const row = within(screen.getByTestId('team-row-req-per'));
    expect(row.getByText('Ikke påmeldt')).toBeInTheDocument();
    expect(row.queryByTestId('team-swap')).toBeNull();
    // Team of 5: the captain, Ola, Kari and Gunn. One seat is free, as on the server.
    expect(screen.getAllByTestId('team-pick-friend')).toHaveLength(1);
    const lineup = screen.getByRole('list', { name: 'Laget' });
    expect(within(lineup).getAllByRole('listitem')).toHaveLength(5);
    expect(within(lineup).queryByText('Per')).toBeNull();
  });

  const TAKEN_OFF = { ola: { notInRound: true, hasSeat: undefined } } as const;

  it('#3192: a teammate the organiser took off the round reads «Ikke påmeldt», is no yes, and can be removed', () => {
    renderTeam('captain', 'cap-1', false, false, false, TAKEN_OFF);
    expect(within(screen.getByTestId('team-row-req-ola')).getByText('Ikke påmeldt')).toBeInTheDocument();
    // The captain and the guest; the row still holds its seat.
    expect(screen.getByText('Påmeldt · 2 av 4 har svart ja')).toBeInTheDocument();
    expect(screen.queryByTestId('team-pick-friend')).toBeNull();
    expect(openMenu('req-ola').getAllByRole('menuitem').map((b) => b.textContent)).toEqual(['Fjern fra laget']);
  });

  it.each(['team_changed', 'not_found'])('#3192: remove answers %s → the team has changed, back to the fresh team', async (error) => {
    removeTeamMemberMock.mockResolvedValueOnce({ ok: false, error });
    renderTeam('captain');
    fireEvent.click(openMenu('req-kari').getByText('Fjern fra laget'));
    fireEvent.click(screen.getByTestId('team-confirm-button'));
    expect(await screen.findByText('Laget har endret seg. Siden viser hvordan det står nå.')).toBeInTheDocument();
    expect(screen.getByTestId('team-rows')).toBeInTheDocument();
    expect(refreshMock).toHaveBeenCalledTimes(1);
  });

  it.each(['team_changed', 'not_found'])('#3192: resend answers %s → the team has changed, and is fetched again', async (error) => {
    resendTeamInviteMock.mockResolvedValueOnce({ ok: false, error });
    renderTeam('captain');
    fireEvent.click(openMenu('req-kari').getByText('Send på nytt'));
    expect(await screen.findByText('Laget har endret seg. Siden viser hvordan det står nå.')).toBeInTheDocument();
    expect(refreshMock).toHaveBeenCalledTimes(1);
  });

  it('#3192: a teammate with only a seat is on the team, without «•••» and without a swap', () => {
    renderTeam('captain', 'cap-1', false, false, false, { per: { status: 'approved', seatOnly: true } });
    const per = within(screen.getByTestId('team-row-req-per'));
    expect(per.getByText('Med på laget')).toBeInTheDocument();
    expect(per.queryByTestId('team-row-menu')).toBeNull();
    expect(per.queryByTestId('team-swap')).toBeNull();
    expect(screen.queryByTestId('team-pick-friend')).toBeNull();
  });

  it('#3192: no swap when the others fill the team, as on the server', () => {
    // Team of 4: the captain, Ola, Kari and Gunn. Per said no.
    renderTeam('captain', 'cap-1', false, false, false, { teamSize: 4 });
    expect(screen.queryByTestId('team-swap')).toBeNull();
    expect(screen.queryByTestId('team-pick-friend')).toBeNull();
  });

  it('#3192: a captain who was turned down has no seats to fill and changes nothing', () => {
    renderTeam('captain', 'cap-1', false, false, false, { captainStatus: 'rejected', per: { turnedDown: true } });
    expect(screen.getByText('Laget er ikke påmeldt')).toBeInTheDocument();
    expect(screen.queryByText(/plass(er)? ledig/)).toBeNull();
    for (const id of ['team-pick-friend', 'team-swap', 'team-row-menu']) expect(screen.queryByTestId(id)).toBeNull();
    expect(screen.queryByText('Du kan endre laget til arrangøren stenger påmeldingen.')).toBeNull();
  });

  it('«Fjern fra laget» asks first, then removes that teammate', async () => {
    renderTeam('captain');
    fireEvent.click(openMenu('req-kari').getByText('Fjern fra laget'));
    expect(screen.getByRole('heading', { name: 'Fjerne Kari Nord fra laget?' })).toBeInTheDocument();
    expect(removeTeamMemberMock).not.toHaveBeenCalled();

    fireEvent.click(screen.getByTestId('team-confirm-button'));
    await vi.waitFor(() => expect(removeTeamMemberMock).toHaveBeenCalledWith('req-kari', SHORT_ID));
  });

  it('#2840: «Send på nytt» resends at once, without a confirmation', async () => {
    renderTeam('captain');
    fireEvent.click(openMenu('req-kari').getByText('Send på nytt'));
    await vi.waitFor(() => expect(resendTeamInviteMock).toHaveBeenCalledWith('req-kari', SHORT_ID));
    expect(screen.queryByTestId('team-confirm-button')).toBeNull();
    // Focus goes back to Kari's «•••», not to the page body.
    await vi.waitFor(() =>
      expect(document.activeElement).toBe(within(screen.getByTestId('team-row-req-kari')).getByTestId('team-row-menu')),
    );
  });

  it('#2840: with signups closed the captain sees the team but cannot change it', () => {
    renderTeam('captain', 'cap-1', true);
    expect(screen.getByTestId('team-rows')).toBeInTheDocument();
    expect(screen.queryByTestId('team-row-menu')).toBeNull();
    expect(screen.queryByTestId('team-swap')).toBeNull();
    expect(screen.queryByTestId('team-pick-friend')).toBeNull();
  });

  it('#3174: on a round in a cup the banner says that the players are set in the cup', () => {
    renderTeam('captain', 'cap-1', true, false, true);
    expect(screen.getByText('Påmeldingen er stengt. Runden hører til en cup, og arrangøren velger spillerne der.')).toBeInTheDocument();
    // One banner: not the ordinary one too.
    expect(screen.getAllByText(/Påmeldingen er stengt/)).toHaveLength(1);
  });

  it('p17: on a started round the captain sees the team, a started banner, and no team buttons', () => {
    // The server sends signupsClosed with started (the team can no longer change).
    renderTeam('captain', 'cap-1', true, true);
    expect(screen.getByTestId('team-rows')).toBeInTheDocument();
    expect(screen.getByText('Runden har startet. Laget kan ikke endres lenger.')).toBeInTheDocument();
    expect(screen.queryByText(/Påmeldingen er stengt/)).toBeNull();
    expect(screen.queryByTestId('team-row-menu')).toBeNull();
    expect(screen.queryByTestId('team-swap')).toBeNull();
    expect(screen.queryByTestId('team-pick-friend')).toBeNull();
    expect(screen.queryByText('Du kan endre laget til arrangøren stenger påmeldingen.')).toBeNull();
  });

  it('#3192: on a started round no seat is free, also with a teammate taken off the round', () => {
    renderTeam('captain', 'cap-1', true, true, false, { ...TAKEN_OFF, teamSize: 6 });
    // The captain and the guest, of them and Kari: Ola is off the team.
    expect(screen.getByText('Påmeldt · 2 av 3 har svart ja')).toBeInTheDocument();
    expect(screen.queryByText('Ledig plass')).toBeNull();
    expect(within(screen.getByTestId('team-row-req-ola')).getByText('Ikke påmeldt')).toBeInTheDocument();
  });

  it('#3192: a captain taken off the round is told so, and has no seat to fill', () => {
    renderTeam('captain', 'cap-1', false, false, false, { captainOut: true, teamSize: 6 });
    expect(screen.getByText('Du er ikke påmeldt')).toBeInTheDocument();
    expect(screen.queryByText('Ledig plass')).toBeNull();
    expect(screen.queryByTestId('team-pick-friend')).toBeNull();
    expect(screen.queryByTestId('team-swap')).toBeNull();
    expect(screen.queryByText('Du kan endre laget til arrangøren stenger påmeldingen.')).toBeNull();
    // The captaincy can still be handed over.
    const ola = openMenu('req-ola');
    expect(ola.getByText('Gi kapteinsrollen')).toBeInTheDocument();
    expect(ola.queryByText('Fjern fra laget')).toBeNull();
    expect(openMenu('req-kari').queryByText('Fjern fra laget')).toBeNull();
  });

  it.each(['captain', 'member'] as const)('#3192: a captain who withdrew and is added again stands as captain, seen by the %s', (mode) => {
    renderTeam(mode, mode === 'captain' ? 'cap-1' : 'req-ola', false, false, false, { captainStatus: 'withdrawn', captainSeated: true });
    expect(screen.queryByText('Laget er ikke påmeldt')).toBeNull();
    expect(screen.queryByText('Har trukket laget')).toBeNull();
    if (mode === 'captain') expect(screen.getByText(/^Påmeldt · /)).toBeInTheDocument();
    else expect(within(screen.getByTestId('team-row-captain')).getByText('Martin Berg')).toHaveClass('text-text');
    // The request is still closed: nothing here can be changed.
    for (const id of ['team-pick-friend', 'team-swap', 'team-row-menu']) expect(screen.queryByTestId(id)).toBeNull();
  });

  it('#3192: with nobody to list, the empty list is not drawn', () => {
    renderTeam('captain', 'cap-1', false, false, false, { captainStatus: 'rejected', members: [] });
    expect(screen.queryByTestId('team-rows')).toBeNull();
    expect(screen.getByText('Laget er ikke påmeldt')).toBeInTheDocument();
  });

  it('#2840: a new screen moves focus to its heading, and back again on «Avbryt»', async () => {
    renderTeam('captain');
    fireEvent.click(openMenu('req-kari').getByText('Fjern fra laget'));
    await vi.waitFor(() =>
      expect(document.activeElement).toBe(screen.getByRole('heading', { name: 'Fjerne Kari Nord fra laget?' })),
    );
    fireEvent.click(screen.getByRole('button', { name: 'Avbryt' }));
    await vi.waitFor(() => expect(document.activeElement).toBe(screen.getByRole('heading', { name: 'Birdie-jegerne' })));
  });

  it('«Avbryt» on the confirmation changes nothing', () => {
    renderTeam('captain');
    fireEvent.click(openMenu('req-ola').getByText('Gi kapteinsrollen'));
    expect(screen.getByRole('heading', { name: 'Gi kapteinsrollen til Ola Kompis?' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Avbryt' }));
    expect(transferCaptaincyMock).not.toHaveBeenCalled();
    expect(screen.getByTestId('team-rows')).toBeInTheDocument();
  });

  it('«Gi kapteinsrollen» hands it over after the confirmation (#2358)', async () => {
    renderTeam('captain');
    fireEvent.click(openMenu('req-ola').getByText('Gi kapteinsrollen'));
    fireEvent.click(screen.getByTestId('team-confirm-button'));
    await vi.waitFor(() => expect(transferCaptaincyMock).toHaveBeenCalledWith('req-ola', SHORT_ID));
  });

  it('«Bytt med en venn» sends the friend with replaceRequestId', async () => {
    renderTeam('captain');
    fireEvent.click(screen.getByTestId('team-swap'));
    expect(screen.getByTestId('team-picker')).toBeInTheDocument();
    expect(screen.getByTestId('add-friend')).toBeInTheDocument();
    expect(screen.getByTestId('team-add-friend')).toBeDisabled();
    expect(screen.getByTestId('team-add-friend').closest('.docked-bar')).not.toBeNull();

    fireEvent.click(screen.getByTestId('friend-row-u-ingrid'));
    expect(screen.getByTestId('team-add-friend')).toHaveTextContent('Legg Ingrid til på laget');
    fireEvent.click(screen.getByTestId('team-add-friend'));
    await vi.waitFor(() =>
      expect(addTeamMemberMock).toHaveBeenCalledWith(SHORT_ID, 'u-ingrid', 'req-per'),
    );
  });

  it('#3192: the teammate who said no cannot be added, and is not «På laget»', () => {
    const taken = (id: string, label: string) => ({ ...INGRID, id, label, unavailable: true });
    renderTeam('captain', 'cap-1', false, false, false, { friends: [taken('u-kari', 'Kari Nord'), taken('u-per', 'Per Hansen')] });
    fireEvent.click(screen.getByTestId('team-swap'));
    expect(screen.getByTestId('friend-row-u-kari')).toHaveTextContent('På laget');
    expect(screen.getByTestId('friend-row-u-per')).toHaveTextContent('Kan ikke legges til');
    expect(screen.getByTestId('friend-row-u-per')).toBeDisabled();
  });
});

describe('TeamDashboardClient — the teammate', () => {
  it('sees the team without «•••» and can answer', () => {
    renderTeam('member', 'req-kari');
    expect(screen.queryByTestId('team-row-menu')).toBeNull();
    expect(screen.queryByTestId('team-swap')).toBeNull();
    expect(screen.getByText('Bare kapteinen kan endre laget.')).toBeInTheDocument();
    expect(screen.getByText('Martin vil ha deg med på laget')).toBeInTheDocument();
    expect(screen.getByText(/Sier du ja.*godkjenne laget/i)).toBeInTheDocument();
    expect(screen.getByTestId('team-accept')).toHaveTextContent('Bli med på laget');
  });

  it.each([
    ['their own no', { closedBy: 'self' }, 'approved', 'Du takket nei'],
    ['the organiser turned down the team', { closedBy: 'organiser' }, 'rejected', 'Arrangøren sa nei til laget'],
    ['the organiser turned down only them', { closedBy: 'organiser' }, 'approved', 'Arrangøren sa nei til at du ble med'],
    ['nobody answered', { closedBy: undefined }, 'approved', 'Du er ikke påmeldt'],
    ['a seat on another team', { hasSeat: true }, 'approved', 'Du er med i runden, men ikke på dette laget'],
  ] as const)('#3192: the line under the team name says who answered: %s', (_label, per, captain, line) => {
    renderTeam('member', 'req-per', false, false, false, { per, ...(captain === 'rejected' ? { captainStatus: captain } : {}) });
    expect(screen.getByText(line)).toBeInTheDocument();
    // Not on the team, so nothing about who may change it.
    expect(screen.queryByText('Bare kapteinen kan endre laget.')).toBeNull();
  });

  it('#3192: a player taken off the round is told so on their own page', () => {
    renderTeam('member', 'req-ola', false, false, false, { ola: { notInRound: true, hasSeat: undefined } });
    expect(screen.getByText('Du er ikke påmeldt')).toBeInTheDocument();
    expect(screen.getByText('Arrangøren må legge deg til i runden igjen.')).toBeInTheDocument();
    expect(screen.queryByText('Bare kapteinen kan endre laget.')).toBeNull();
  });

  it('#3192: with the captain taken off the round, nothing says that the captain can change the team', () => {
    renderTeam('member', 'req-ola', false, false, false, { captainOut: true });
    expect(screen.queryByText('Bare kapteinen kan endre laget.')).toBeNull();
    expect(screen.queryByText('Arrangøren må legge deg til i runden igjen.')).toBeNull();
  });

  it('#3192: a player seated on another team is told so, and is not asked to answer', () => {
    renderTeam('member', 'req-kari', false, false, false, { kari: { onOtherTeam: true } });
    expect(screen.getByText('Du er med i runden, men ikke på dette laget')).toBeInTheDocument();
    expect(screen.queryByTestId('team-accept')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Nei takk' })).toBeNull();
    expect(screen.queryByText('Bare kapteinen kan endre laget.')).toBeNull();
  });

  it('#3192: a captain who withdrew the team is not its captain any more', () => {
    renderTeam('member', 'req-per', false, false, false, { captainStatus: 'withdrawn' });
    const row = within(screen.getByTestId('team-row-captain'));
    expect(row.getByText('Har trukket laget')).toBeInTheDocument();
    expect(row.getByText('Martin Berg')).toHaveClass('text-muted');
    expect(screen.queryByText('Kaptein')).toBeNull();
    const lineup = within(screen.getByRole('list', { name: 'Laget' }));
    expect(lineup.queryByText('K')).toBeNull();
    expect(lineup.getByText('Martin')).toHaveClass('text-muted');
  });

  it('#3192: a teammate reads «Ikke påmeldt» by a captain who is not in the round', () => {
    renderTeam('member', 'req-ola', false, false, false, { captainOut: true });
    const row = within(screen.getByTestId('team-row-captain'));
    expect(row.getByText('Ikke påmeldt')).toBeInTheDocument();
    expect(row.getByText('Martin Berg')).toHaveClass('text-muted');
  });

  it("#3192: a captain the organiser turned down is still the team's captain", () => {
    renderTeam('member', 'req-per', false, false, false, { captainStatus: 'rejected' });
    const row = within(screen.getByTestId('team-row-captain'));
    expect(row.getByText('Kaptein')).toBeInTheDocument();
    expect(within(screen.getByRole('list', { name: 'Laget' })).getByText('K')).toBeInTheDocument();
  });

  it('#3192: a player who can sign up a team of their own has the way there', () => {
    renderTeam('member', 'req-per', false, false, false, { canSignUpOwnTeam: true });
    expect(screen.getByRole('link', { name: 'Til påmeldingen' })).toHaveAttribute('href', `/signup/${SHORT_ID}`);
  });

  it('#3192: and nobody else has it', () => {
    renderTeam('member', 'req-per');
    expect(screen.queryByRole('link', { name: 'Til påmeldingen' })).toBeNull();
  });

  it('#3192: a teammate who was turned down still stands on the page they open', () => {
    renderTeam('member', 'req-per', false, false, false, { per: { turnedDown: true } });
    expect(within(screen.getByRole('list', { name: 'Laget' })).getByText('Deg')).toBeInTheDocument();
  });

  it.each([
    ['yes', 'Bli med på laget', acceptTeamInviteMock],
    ['no', 'Nei takk', declineTeamInviteMock],
  ])('#3192: %s to a request that is decided already says so, and fetches the team again', async (_label, button, action) => {
    action.mockResolvedValue({ ok: false, error: 'not_pending' });
    renderTeam('member', 'req-kari');
    fireEvent.click(screen.getByRole('button', { name: button }));
    expect(await screen.findByText('Invitasjonen er alt avgjort. Siden viser hvordan det står nå.')).toBeInTheDocument();
    expect(action).toHaveBeenCalledWith('req-kari', SHORT_ID);
    expect(refreshMock).toHaveBeenCalledTimes(1);
  });

  it('#3192: a yes the organiser must give says so, and fetches the team again', async () => {
    acceptTeamInviteMock.mockResolvedValue({ ok: false, error: 'organiser_must_add' });
    renderTeam('member', 'req-kari');
    fireEvent.click(screen.getByRole('button', { name: 'Bli med på laget' }));
    expect(await screen.findByText('Arrangøren må legge deg til i runden igjen.')).toBeInTheDocument();
    expect(refreshMock).toHaveBeenCalledTimes(1);
  });

  it.each([
    ['past the deadline', false],
    ['on a started round', true],
  ])('p17: %s the yes/no is gone', (_label, started) => {
    renderTeam('member', 'req-kari', true, started);
    expect(screen.queryByTestId('team-accept')).toBeNull();
    expect(screen.queryByText('Martin vil ha deg med på laget')).toBeNull();
  });
});

describe('TeamDashboardClient — an e-mail invitation from before #2840', () => {
  it('names the team and the captain when the server knows who invited', () => {
    render(
      <TeamDashboardClient
        mode="invited_unknown"
        shortId={SHORT_ID}
        invitationId="inv-1"
        joinEffect="instant"
        teamName="Birdie-jegerne"
        captainName="Kaptein Sabeltann"
      />,
    );
    // #1343: a certain match on invited_by names the team and the captain.
    expect(
      screen.getByText(/Kaptein Sabeltann vil ha deg med på laget Birdie-jegerne/i),
    ).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Bli med på lag/i })).toBeInTheDocument();
  });

  it('#3192: with a request that is already closed, the page says so and loads again', async () => {
    attachToCaptainTeamMock.mockResolvedValue({ ok: false, error: 'team_changed' });
    render(
      <TeamDashboardClient mode="invited_unknown" shortId={SHORT_ID} invitationId="inv-1" joinEffect="instant" />,
    );
    fireEvent.click(screen.getByRole('button', { name: /Bli med på lag/i }));
    expect(await screen.findByText('Invitasjonen er alt avgjort. Siden viser hvordan det står nå.')).toBeInTheDocument();
    expect(refreshMock).toHaveBeenCalled();
  });

  it('keeps the text generic without a team name', () => {
    render(
      <TeamDashboardClient mode="invited_unknown" shortId={SHORT_ID} invitationId="inv-1" joinEffect="approval" />,
    );
    expect(screen.getByText(/Arrangøren må godkjenne laget/i)).toBeInTheDocument();
    expect(screen.queryByText(/vil ha deg med på laget/i)).toBeNull();
  });
});
