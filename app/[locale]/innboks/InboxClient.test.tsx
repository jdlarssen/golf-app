import { Activity } from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, act } from '@testing-library/react';
import { InboxClient } from './InboxClient';
import type { InboxRow } from '@/lib/notifications/inboxSections';

const markOneAsReadMock = vi.fn();
const markGroupAsReadMock = vi.fn();
const markAllAsReadMock = vi.fn();
const clearReadMock = vi.fn();
const decideMock = vi.fn();
const decideProposalMock = vi.fn();
const routerPushMock = vi.fn();

vi.mock('./actions', () => ({
  markOneAsRead: (id: string) => markOneAsReadMock(id),
  markGroupAsRead: (ids: string[]) => markGroupAsReadMock(ids),
  markAllAsRead: () => markAllAsReadMock(),
  clearRead: () => clearReadMock(),
  decideRegistration: (...args: unknown[]) => decideMock(...args),
  decideCourseProposalFromInbox: (...args: unknown[]) => decideProposalMock(...args),
}));

vi.mock('next/navigation', async () => {
  const actual = await vi.importActual<typeof import('next/navigation')>('next/navigation');
  return {
    ...actual,
    useRouter: () => ({
      push: routerPushMock,
      replace: vi.fn(),
      prefetch: vi.fn(),
      back: vi.fn(),
      forward: vi.fn(),
      refresh: vi.fn(),
      pathname: '/innboks',
    }),
  };
});

// InboxClient uses @/i18n/navigation (locale-aware wrapper); wire the same
// routerPushMock so navigation assertions work after the i18n migration.
vi.mock('@/i18n/navigation', async () => {
  // importActual instead of require(): vi.mock factories are hoisted above
  // imports, so the top-level React binding can't be referenced here. Mirrors
  // the next/navigation mock above.
  const { createElement } = await vi.importActual<typeof import('react')>('react');
  return {
    useRouter: () => ({
      push: routerPushMock,
      replace: vi.fn(),
      prefetch: vi.fn(),
      back: vi.fn(),
      forward: vi.fn(),
      refresh: vi.fn(),
      pathname: '/innboks',
    }),
    usePathname: () => '/innboks',
    Link: ({
      children,
      href,
      onClick,
      className,
      ...rest
    }: {
      children: React.ReactNode;
      href: string;
      onClick?: () => void;
      className?: string;
    }) => createElement('a', { href, onClick, className, ...rest }, children),
    redirect: vi.fn(),
  };
});

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date(NOW));
  for (const m of [markOneAsReadMock, markGroupAsReadMock, markAllAsReadMock, clearReadMock, decideMock, decideProposalMock, routerPushMock]) {
    m.mockReset();
  }
  // The server actions answer `{ ok }` since #1394 — default «saved»; single
  // tests override with ok:false for the rollback.
  markOneAsReadMock.mockResolvedValue({ ok: true });
  markGroupAsReadMock.mockResolvedValue({ ok: true });
  markAllAsReadMock.mockResolvedValue({ ok: true });
  clearReadMock.mockResolvedValue({ ok: true });
});

afterEach(() => {
  vi.useRealTimers();
});

// 16:30 Oslo on 24 May 2026.
const NOW = Date.parse('2026-05-24T14:30:00Z');
const GAME = '11111111-1111-1111-1111-111111111111';
const GAME_2 = '22222222-2222-2222-2222-222222222222';
const ID = (n: number) => `00000000-0000-0000-0000-${String(n).padStart(12, '0')}`;

function makeInvite(id: string, read = false): InboxRow {
  return {
    id,
    kind: 'invite',
    payload: { game_id: GAME, game_name: 'Hauger Open', invited_by_name: 'Per' },
    read_at: read ? '2026-05-24T13:00:00Z' : null,
    created_at: '2026-05-24T13:30:00Z',
  };
}

function makeDelivered(id: string, name: string, read = false, at = '2026-05-24T14:00:00Z'): InboxRow {
  return {
    id,
    kind: 'scorecard_submitted',
    payload: { game_id: GAME, game_name: 'Lørdagsrunden', player_name: name },
    read_at: read ? '2026-05-24T14:10:00Z' : null,
    created_at: at,
  };
}

function makeRequest(id: string): InboxRow {
  return {
    id,
    kind: 'registration_request',
    payload: {
      game_id: GAME_2,
      game_name: 'Onsdagsgolfen',
      requester_name: 'Kristian Holm',
      request_id: ID(900),
    },
    read_at: null,
    created_at: '2026-05-24T14:20:00Z',
  };
}

// #3104: a player's proposal for a course, to the admin.
function makeProposal(id: string): InboxRow {
  return {
    id,
    kind: 'course_change_proposed',
    payload: {
      proposal_id: ID(901),
      course_id: ID(902),
      course_name: 'Losby',
      requester_id: ID(903),
      requester_name: 'Kari Lie',
      changes: [{ kind: 'index', hole: 3, from: 7, to: 11 }],
      more_changes: 0,
      finished_rounds: 0,
    },
    read_at: null,
    created_at: '2026-05-24T14:20:00Z',
  };
}

// A row under «Krever handling» that has no data to say it is done: a tap takes it out.
function makeWithdrew(id: string): InboxRow {
  return {
    id,
    kind: 'team_member_withdrew',
    payload: {
      game_id: GAME,
      game_short_id: 'abcd1234',
      game_name: 'Hauger Open',
      withdrawn_player_name: 'Per',
      team_name: 'Bogeybros',
    },
    read_at: null,
    created_at: '2026-05-24T13:40:00Z',
  };
}

function inbox(rows: InboxRow[]) {
  return (
    <InboxClient
      initialNotifications={rows}
      teeOffByGame={{}}
      resultByGame={{}}
      finishedGameIds={[]}
      leagueFlightGameIds={[]}
      now={NOW}
      signupErrorText={{
        game_locked: 'Spillet er startet eller avsluttet. Påmeldinger kan ikke endres lenger.',
        no_team_slot: 'Spillet har ingen ledige lag igjen.',
        cup_roster_locked: 'Runden hører til en cup.',
        knockout_player_twice: 'Spilleren står alt i en annen ball i denne runden.',
      }}
    />
  );
}

const renderInbox = (rows: InboxRow[]) => render(inbox(rows));

describe('InboxClient', () => {
  // #2480: a row of a kind this code does not know yet (a newer kind written by
  // a newer build, or a sister branch on staging) is skipped. Before, its
  // missing text threw and the whole inbox fell to the error screen.
  it('#2480: a row of an unknown kind is skipped, and the rest of the inbox renders', () => {
    const unknown = {
      id: 'x',
      kind: 'game_from_a_newer_build',
      payload: { game_id: GAME, game_name: 'Avlyst runde' },
      read_at: null,
      created_at: '2026-05-24T14:25:00Z',
    } as unknown as InboxRow;
    renderInbox([unknown, makeInvite('a')]);

    expect(screen.getByRole('heading', { level: 1, name: 'Innboks' })).toBeInTheDocument();
    expect(screen.getByText('Per inviterte deg')).toBeInTheDocument();
    expect(screen.queryByText(/Avlyst runde/)).not.toBeInTheDocument();
  });

  it('#2480: with only an unknown row the inbox is empty, with no «Marker alt lest»', () => {
    const unknown = {
      id: 'x',
      kind: 'game_from_a_newer_build',
      payload: { game_id: GAME, game_name: 'Avlyst runde' },
      read_at: null,
      created_at: '2026-05-24T14:25:00Z',
    } as unknown as InboxRow;
    renderInbox([unknown]);

    expect(screen.getByText(/Ingen.*varsler/i)).toBeInTheDocument();
    expect(screen.queryByTestId('inbox-mark-all')).not.toBeInTheDocument();
  });

  it('tom innboks: tittelen står, uten pille og brikker', () => {
    renderInbox([]);
    expect(screen.getByRole('heading', { level: 1, name: 'Innboks' })).toBeInTheDocument();
    expect(screen.getByText(/Ingen.*varsler/i)).toBeInTheDocument();
    expect(screen.queryByRole('group')).not.toBeInTheDocument();
    expect(screen.queryByTestId('inbox-mark-all')).not.toBeInTheDocument();
  });

  it('seksjoner og filter: KREVER HANDLING, I DAG, TIDLIGERE; brikkene filtrerer', () => {
    renderInbox([
      makeInvite('a'),
      makeDelivered('b', 'Marte', true),
      makeDelivered('c', 'Jonas', true, '2026-05-22T10:00:00Z'),
    ]);
    expect(screen.getByTestId('inbox-section-action')).toBeInTheDocument();
    expect(screen.getByTestId('inbox-section-today')).toBeInTheDocument();
    expect(screen.getByTestId('inbox-section-earlier')).toBeInTheDocument();
    expect(screen.getByTestId('inbox-filter-action')).toHaveTextContent('Krever handling · 1');

    fireEvent.click(screen.getByTestId('inbox-filter-action'));
    expect(screen.getByTestId('inbox-filter-action')).toHaveAttribute('aria-pressed', 'true');
    expect(screen.queryByTestId('inbox-section-today')).not.toBeInTheDocument();

    fireEvent.click(screen.getByTestId('inbox-filter-friends'));
    expect(screen.getByText('Ingenting her nå.')).toBeInTheDocument();
  });

  it('brikken står uten tall når ingenting krever handling', () => {
    renderInbox([makeDelivered('b', 'Marte')]);
    expect(screen.getByTestId('inbox-filter-action')).toHaveTextContent(/^Krever handling$/);
  });

  it('«Marker alt lest» med uleste, «Tøm leste» når alt er lest', () => {
    const { unmount } = renderInbox([makeDelivered('a', 'Marte')]);
    expect(screen.getByRole('button', { name: 'Marker alt lest' })).toBeInTheDocument();
    unmount();
    renderInbox([makeInvite('a', true)]);
    expect(screen.queryByRole('button', { name: 'Marker alt lest' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Tøm leste' })).toBeInTheDocument();
  });

  it('#2759: bare saker som venter er ulest: knappen er «Tøm leste», og de står', () => {
    renderInbox([makeInvite('a')]);
    expect(screen.queryByRole('button', { name: 'Marker alt lest' })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Tøm leste' }));
    expect(screen.getByTestId('inbox-section-action')).toHaveTextContent('Per inviterte deg');
  });

  it('#2759: «Bekreft» lenker til spillet, og saken står til den er gjort', () => {
    renderInbox([makeInvite('a')]);
    const button = screen.getByRole('link', { name: 'Bekreft' });
    expect(button).toHaveAttribute('href', `/games/${GAME}`);
    fireEvent.click(button);
    expect(markOneAsReadMock).not.toHaveBeenCalled();
    expect(markGroupAsReadMock).not.toHaveBeenCalled();
    expect(screen.getByTestId('inbox-section-action')).toHaveTextContent('Per inviterte deg');
  });

  it('#2759: en sak uten data som kan si at den er gjort, tas ut av et trykk', () => {
    renderInbox([makeWithdrew('w')]);
    fireEvent.click(screen.getByRole('link', { name: 'Inviter ny' }));
    expect(markOneAsReadMock).toHaveBeenCalledWith('w');
    expect(screen.queryByTestId('inbox-section-action')).not.toBeInTheDocument();
  });

  it('en lest rad skrives ikke på nytt, men lenker fortsatt', () => {
    renderInbox([makeDelivered('b', 'Marte', true)]);
    const row = screen.getByTestId('inbox-row');
    expect(row).toHaveAttribute('href', `/games/${GAME}`);
    fireEvent.click(row);
    expect(markOneAsReadMock).not.toHaveBeenCalled();
  });

  it('prikk på uleste rader, ingen på leste; ingen ✕ i lista', () => {
    renderInbox([makeDelivered('b', 'Marte'), makeDelivered('c', 'Jonas', true, '2026-05-22T10:00:00Z')]);
    const [unreadRow, readRow] = screen.getAllByTestId('inbox-row');
    expect(unreadRow!.querySelector('[data-testid="unread-dot"]')).not.toBeNull();
    expect(unreadRow).toHaveTextContent('Ulest');
    expect(readRow!.querySelector('[data-testid="unread-dot"]')).toBeNull();
    expect(screen.queryByRole('button', { name: /Arkiver/i })).not.toBeInTheDocument();
  });

  it('en gruppe markerer alle radene lest med ett kall', () => {
    renderInbox([
      makeDelivered(ID(1), 'Marte'),
      makeDelivered(ID(2), 'Jonas', false, '2026-05-24T13:59:00Z'),
    ]);
    const row = screen.getByTestId('inbox-row');
    expect(row).toHaveTextContent('2 scorekort levert');
    fireEvent.click(row);
    expect(markGroupAsReadMock).toHaveBeenCalledWith([ID(1), ID(2)]);
  });

  it('#2759: «Marker alt lest» flytter ned det som ikke venter, og lar sakene stå', async () => {
    renderInbox([makeInvite('a'), makeWithdrew('w'), makeDelivered('b', 'Marte')]);
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Marker alt lest' }));
    });
    expect(markAllAsReadMock).toHaveBeenCalledTimes(1);
    const action = screen.getByTestId('inbox-section-action');
    expect(action).toHaveTextContent('Per inviterte deg');
    expect(action).not.toHaveTextContent('Bogeybros');
    expect(screen.getByTestId('inbox-filter-action')).toHaveTextContent('Krever handling · 1');
    expect(screen.getByTestId('inbox-clear-read')).toBeInTheDocument();
  });

  it('pillen beholder teksten og venter mens «Marker alt lest» pågår', async () => {
    let finish: (v: { ok: boolean }) => void = () => {};
    markAllAsReadMock.mockReturnValue(new Promise((r) => (finish = r)));
    renderInbox([makeDelivered('a', 'Marte')]);
    await act(async () => {
      fireEvent.click(screen.getByTestId('inbox-mark-all'));
    });
    const pill = screen.getByTestId('inbox-mark-all');
    expect(pill).toBeDisabled();
    expect(pill).toHaveAttribute('aria-busy', 'true');
    await act(async () => {
      finish({ ok: true });
    });
    expect(screen.getByTestId('inbox-clear-read')).toBeEnabled();
  });

  it('pillen venter også mens «Godta» pågår, så tilbakerullingene ikke krysser', async () => {
    let finish: (v: unknown) => void = () => {};
    decideMock.mockReturnValue(new Promise((r) => (finish = r)));
    renderInbox([makeRequest('r'), makeDelivered('a', 'Marte')]);
    await act(async () => {
      fireEvent.click(screen.getByTestId('inbox-approve'));
    });
    expect(screen.getByTestId('inbox-mark-all')).toBeDisabled();
    await act(async () => {
      finish({ ok: false, reason: 'db_update' });
    });
    expect(screen.getByTestId('inbox-mark-all')).toBeEnabled();
    expect(screen.getByTestId('inbox-approve')).toBeInTheDocument();
  });

  it('statuslinja er samme node når lista tømmes og kommer tilbake', async () => {
    clearReadMock.mockResolvedValue({ ok: false });
    renderInbox([makeInvite('a', true)]);
    const before = screen.getByRole('status');
    await act(async () => {
      fireEvent.click(screen.getByTestId('inbox-clear-read'));
    });
    expect(screen.getByTestId('inbox-action-error')).toBe(before);
  });

  it('statuslinja står montert som live-region også når den er tom', () => {
    renderInbox([makeInvite('a')]);
    expect(screen.getByRole('status')).toHaveTextContent('');
  });

  it('«Tøm leste» arkiverer de leste', () => {
    renderInbox([makeInvite('a', true), makeInvite('b', true)]);
    fireEvent.click(screen.getByRole('button', { name: 'Tøm leste' }));
    expect(clearReadMock).toHaveBeenCalledTimes(1);
    expect(screen.queryByText(/Per inviterte deg/)).not.toBeInTheDocument();
  });

  it('#1394: en lagring som feiler, ruller tilbake og viser feillinja', async () => {
    markOneAsReadMock.mockResolvedValue({ ok: false });
    renderInbox([makeDelivered('b', 'Marte')]);
    await act(async () => {
      fireEvent.click(screen.getByTestId('inbox-row'));
    });
    expect(screen.getByTestId('inbox-row').querySelector('[data-testid="unread-dot"]')).not.toBeNull();
    expect(screen.getByTestId('inbox-action-error')).toBeInTheDocument();
  });

  describe('a new list from the server', () => {
    it('back to an inbox Next kept hidden: the request that came meanwhile is there', () => {
      const page = (mode: 'visible' | 'hidden', rows: InboxRow[]) => <Activity mode={mode}>{inbox(rows)}</Activity>;
      const none: InboxRow[] = [];
      const one = [makeRequest('r')];
      const { rerender } = render(page('visible', none));
      rerender(page('hidden', none));
      rerender(page('hidden', one));
      rerender(page('visible', one));
      expect(screen.getByRole('button', { name: 'Godta' })).toBeInTheDocument();
    });

    it('the status line after «Godta» stands when the new list lands', async () => {
      decideMock.mockResolvedValue({ ok: true, outcome: 'approved', gameName: 'Onsdagsgolfen', teamName: null });
      const { rerender } = renderInbox([makeRequest('r')]);
      await act(async () => {
        fireEvent.click(screen.getByRole('button', { name: 'Godta' }));
      });
      rerender(inbox([makeInvite('i')]));
      expect(screen.getByTestId('inbox-status')).toHaveTextContent('Kristian er med i Onsdagsgolfen');
      expect(screen.getByText(/Hauger Open/)).toBeInTheDocument();
    });
  });

  describe('Godta / Avslå', () => {
    it('«Godta» svarer på forespørselen og sier hvem som er med', async () => {
      decideMock.mockResolvedValue({ ok: true, outcome: 'approved', gameName: 'Onsdagsgolfen', teamName: null });
      renderInbox([makeRequest('r')]);
      await act(async () => {
        fireEvent.click(screen.getByRole('button', { name: 'Godta' }));
      });
      expect(decideMock).toHaveBeenCalledWith('r', ID(900), 'approve');
      expect(screen.getByTestId('inbox-status')).toHaveTextContent('Kristian er med i Onsdagsgolfen');
      expect(screen.queryByRole('button', { name: 'Godta' })).not.toBeInTheDocument();
    });

    it('allerede avgjort → raden blir stående som lest, med beskjed', async () => {
      decideMock.mockResolvedValue({ ok: false, reason: 'not_pending' });
      renderInbox([makeRequest('r')]);
      await act(async () => {
        fireEvent.click(screen.getByRole('button', { name: 'Avslå' }));
      });
      expect(screen.getByTestId('inbox-status')).toHaveTextContent('Den er allerede avgjort');
      expect(screen.getByTestId('inbox-section-today')).toHaveTextContent('Kristian meldte seg på');
    });

    it('spillet har startet → raden blir stående som lest, med påmeldingssidens tekst', async () => {
      decideMock.mockResolvedValue({ ok: false, reason: 'game_locked' });
      renderInbox([makeRequest('r')]);
      await act(async () => {
        fireEvent.click(screen.getByRole('button', { name: 'Godta' }));
      });
      expect(screen.getByTestId('inbox-status')).toHaveTextContent(
        'Spillet er startet eller avsluttet. Påmeldinger kan ikke endres lenger.',
      );
      expect(screen.queryByTestId('inbox-section-action')).not.toBeInTheDocument();
      expect(screen.getByTestId('inbox-section-today')).toHaveTextContent('Kristian meldte seg på');
    });

    // The cup round's request can still be declined (#3174), so it waits too.
    it.each([
      ['no_team_slot', 'Spillet har ingen ledige lag igjen.'],
      ['cup_roster_locked', 'Runden hører til en cup.'],
      ['knockout_player_twice', 'Spilleren står alt i en annen ball i denne runden.'],
    ])('%s → tilbake, med påmeldingssidens tekst', async (reason, text) => {
      decideMock.mockResolvedValue({ ok: false, reason });
      renderInbox([makeRequest('r')]);
      await act(async () => {
        fireEvent.click(screen.getByRole('button', { name: 'Godta' }));
      });
      expect(screen.getByTestId('inbox-action-error')).toHaveTextContent(text);
      expect(screen.getByRole('button', { name: 'Godta' })).toBeInTheDocument();
    });
  });

  // #3104 B6: the same mechanics as a signup, with «Godkjenn» / «Avvis».
  describe('Godkjenn / Avvis on a course proposal', () => {
    it('«Godkjenn» decides the proposal and says the change is in', async () => {
      decideProposalMock.mockResolvedValue({ ok: true, outcome: 'approved', courseName: 'Losby', courseSlug: 'losby' });
      renderInbox([makeProposal('p')]);
      expect(screen.getByTestId('inbox-section-action')).toHaveTextContent('Kari foreslår en endring på Losby');
      expect(screen.getByTestId('inbox-section-action')).toHaveTextContent('Hull 3: indeks 7 → 11');
      expect(screen.queryByRole('button', { name: 'Godta' })).not.toBeInTheDocument();
      await act(async () => {
        fireEvent.click(screen.getByRole('button', { name: 'Godkjenn' }));
      });
      expect(decideProposalMock).toHaveBeenCalledWith('p', ID(901), 'approve');
      expect(decideMock).not.toHaveBeenCalled();
      expect(screen.getByTestId('inbox-status')).toHaveTextContent('Endringen på Losby er godkjent.');
      expect(screen.queryByRole('button', { name: 'Godkjenn' })).not.toBeInTheDocument();
    });

    it('«Avvis» says the change is rejected', async () => {
      decideProposalMock.mockResolvedValue({ ok: true, outcome: 'rejected', courseName: 'Losby', courseSlug: 'losby' });
      renderInbox([makeProposal('p')]);
      await act(async () => {
        fireEvent.click(screen.getByRole('button', { name: 'Avvis' }));
      });
      expect(decideProposalMock).toHaveBeenCalledWith('p', ID(901), 'reject');
      expect(screen.getByTestId('inbox-status')).toHaveTextContent('Endringen på Losby er avvist.');
    });

    it('decided elsewhere → the row stays, read, with a note', async () => {
      decideProposalMock.mockResolvedValue({ ok: false, reason: 'not_pending' });
      renderInbox([makeProposal('p')]);
      await act(async () => {
        fireEvent.click(screen.getByRole('button', { name: 'Godkjenn' }));
      });
      expect(screen.getByTestId('inbox-status')).toHaveTextContent('Den er allerede avgjort');
      expect(screen.queryByTestId('inbox-section-action')).not.toBeInTheDocument();
    });

    it('the course has changed since → back, with what to do', async () => {
      decideProposalMock.mockResolvedValue({ ok: false, reason: 'course_changed' });
      renderInbox([makeProposal('p')]);
      await act(async () => {
        fireEvent.click(screen.getByRole('button', { name: 'Godkjenn' }));
      });
      expect(screen.getByTestId('inbox-action-error')).toHaveTextContent(
        'Banen er endret etter at forslaget kom. Avvis det, så kan spilleren sende et nytt.',
      );
      expect(screen.getByRole('button', { name: 'Avvis' })).toBeInTheDocument();
    });
  });
});
