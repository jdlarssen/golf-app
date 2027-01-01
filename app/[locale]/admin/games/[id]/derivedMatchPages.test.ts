import type { ReactElement, ReactNode } from 'react';
import { isValidElement } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createAdminClientMock } from '@/lib/supabase/testing/adminClientMock';
import { buildSupabaseMock, makeRedirectMock, RedirectError } from '@/tests/serverActionMocks';

const redirectMock = makeRedirectMock();
vi.mock('@/i18n/navigation', () => ({ Link: 'a', redirect: (arg: { href: string }) => redirectMock(arg.href) }));
vi.mock('next/server', async (original) => ({ ...(await original<typeof import('next/server')>()), after: vi.fn() }));
const { client, startBlock } = vi.hoisted(() => ({ client: { current: null as unknown }, startBlock: { current: null as unknown } }));
vi.mock('@/lib/supabase/server', () => ({ getServerClient: async () => client.current }));
vi.mock('@/lib/supabase/admin', () => ({ getAdminClient: () => client.current }));
// Its own reads would take the answers meant for the page.
vi.mock('@/lib/games/startScheduledGameCore', async (original) => ({
  ...(await original<typeof import('@/lib/games/startScheduledGameCore')>()),
  readStartBlock: async () => startBlock.current,
}));
const { matchesFinishNoteMock } = vi.hoisted(() => ({ matchesFinishNoteMock: vi.fn(async (_id: string): Promise<string | null> => null) }));
vi.mock('@/lib/games/matchesFinishNote', () => ({ matchesFinishNote: matchesFinishNoteMock }));
vi.mock('@/lib/admin/auth', () => ({
  requireAdmin: async () => ({ userId: 'admin' }),
  requireAdminOrCreator: async () => ({ userId: 'org', isAdmin: false }),
}));

import DeskPage from './page';
import { EmailInviteScope, UntilRefused } from '@/components/ui/EmailInviteForm';
import { InviteToGameSection } from './InviteToGameSection';
import { FlighterSeksjon } from './FlighterSeksjon';
import { LagSeksjon } from './LagSeksjon';
import { ScheduledEditActions } from './ScheduledEditActions';
import { EndGameBar } from './_pult/EndGameBar';
import { PultHeader } from './_pult/PultHeader';
import { MissingPlayersWithdrawList } from '@/components/games/MissingPlayersWithdrawList';
import { RemindMissing } from '@/components/games/RemindMissing';
import { NeedsYouList } from './_pult/NeedsYouList';
import { ReopenDoor } from './ReopenDoor';
import { ReopenGameButton } from './ReopenGameButton';
import { StartScheduledGameButton } from './StartScheduledGameButton';
import FinishPage from './avslutt/page';
import FinishAnywayPage from './avslutt-likevel/page';
import DeletePage from './slett/page';
import StartlistaPage from './startlista/page';
import OrganiserFinishPage from '@/app/[locale]/games/[id]/avslutt/page';
import OrganiserDeletePage from '@/app/[locale]/games/[id]/slett/page';

type Page = (props: { params: Promise<{ id: string }>; searchParams: Promise<object> }) => Promise<unknown>;

// #3174: a match that reads another round is played, finished and deleted with
// it. Under the match's own id nobody has delivered, and nothing can be done.
/** The delete pages take a real id only (#3192). */
const MATCH = '6f1c2a3b-4d5e-4f60-8a71-92b3c4d5e6f7';
const ROUND = '7a1c2a3b-4d5e-4f60-8a71-92b3c4d5e6f8';

describe('the pages of a match that reads another round', () => {
  beforeEach(() => vi.clearAllMocks());

  async function landing(page: unknown, status: string) {
    const mock = buildSupabaseMock([
      { data: { id: MATCH, name: 'Singel 1', status, created_at: '2026-12-25T10:00:00Z', source_game_id: 'card-1', courses: null }, error: null },
      { data: { status: 'active' }, error: null },
    ]);
    client.current = mock;
    const run = (page as Page)({ params: Promise.resolve({ id: MATCH }), searchParams: Promise.resolve({}) });
    await expect(run).rejects.toBeInstanceOf(RedirectError);
    expect(mock.__fromCalls.find((c) => c.method === 'select')?.args[0]).toContain('source_game_id');
    return redirectMock.mock.calls.at(-1)?.[0];
  }

  it.each([
    ['the desk', DeskPage, '/admin/games/card-1'],
    ['«Avslutt» with side winners', FinishPage, '/admin/games/card-1/avslutt'],
    ['«Avslutt likevel»', FinishAnywayPage, '/admin/games/card-1/avslutt-likevel'],
    ["the organiser's «Avslutt»", OrganiserFinishPage, '/games/card-1/avslutt'],
  ])('%s, while the round is being played → %s', async (_what, page, href) => {
    expect(await landing(page, 'active')).toBe(href);
  });

  // The round is finished and the match was left behind: the desk opens, reads
  // the strokes of the round, and does not call them missing on the match.
  it.each([
    ['a match left behind', 'card-1', 'card-1', 0],
    ['an ordinary game', null, 'match-1', 1],
  ])('the desk of %s', async (_what, source, scoresFrom, gaps) => {
    const player = {
      user_id: 'u1', team_number: 1, flight_number: 1, submitted_at: null, approved_at: null, withdrawn_at: null,
      users: { name: 'Kari Prøve', is_guest: false },
    };
    const game = {
      id: 'match-1', name: 'Singel 1', status: 'active', created_at: '2026-12-25T10:00:00Z', source_game_id: source,
      game_mode: 'singles_matchplay', mode_config: { kind: 'singles_matchplay', team_size: 1, teams_count: 2 },
      hole_from: 1, hole_to: 18, course_id: 'c1', courses: null, tee_boxes: null, prizes: [],
    };
    const mock = buildSupabaseMock([], {}, {
      byTable: {
        games: [{ data: game, error: null }, ...(source ? [{ data: { status: 'finished' }, error: null }] : [])],
        game_players: [{ data: [player], error: null }],
        // Hole 2 is skipped, which on an ordinary game is a gap to chase.
        scores: [{ data: [1, 3, 4, 5].map((hole_number) => ({ user_id: 'u1', hole_number, strokes: 4 })), error: null }],
      },
    });
    client.current = mock;
    const page = await DeskPage({ params: Promise.resolve({ id: 'match-1' }), searchParams: Promise.resolve({}) } as never);
    const body = elements(page).find((el) => typeof el.type === 'function' && el.type.name === 'PultBody');
    const desk = await (body?.type as (props: unknown) => Promise<ReactNode>)(body?.props);

    const list = elements(desk).find((el) => el.type === NeedsYouList);
    expect((list?.props as { gaps: unknown[] }).gaps).toHaveLength(gaps);
    expect(mock.__fromCalls.filter((c) => c.table === 'scores' && c.method === 'eq')[0].args).toEqual(['game_id', scoresFrom]);
  });

  // Kari and Ola delivered on the round, Nina did not. Left open when the round
  // was finished, the match has rows of its own without a single delivery.
  it.each([
    ['the desk', DeskPage, []],
    ['«Avslutt» with side winners', FinishPage, ['Nina Mangler']],
    ['«Avslutt likevel»', FinishAnywayPage, ['Nina Mangler']],
    ["the organiser's «Avslutt»", OrganiserFinishPage, ['Nina Mangler']],
  ])('%s of a match reads the deliveries of the round', async (what, page, names) => {
    const game = {
      id: 'match-1', name: 'Singel 1', status: 'active', created_at: '2026-12-25T10:00:00Z', source_game_id: 'round-1', require_peer_approval: false,
      game_mode: 'singles_matchplay', mode_config: { kind: 'singles_matchplay', team_size: 1 }, prizes: [], hole_from: 1, hole_to: 18, course_id: 'c1',
      side_tournament_enabled: page === FinishPage, side_ld_count: page === FinishPage ? 1 : 0, side_ctp_count: 0, courses: null, tee_boxes: null,
    };
    const people = [['kari', 'Kari Levert'], ['ola', 'Ola Levert'], ['nina', 'Nina Mangler']];
    const rows = people.map(([user_id, name], i) => ({
      user_id, team_number: i + 1, flight_number: 1, submitted_at: null, approved_at: null, withdrawn_at: null, users: { name, nickname: null, email: null, is_guest: false },
    }));
    const onRound = people.map(([user_id]) => ({ user_id, submitted_at: user_id === 'nina' ? null : '2026-12-25T14:00:00Z', approved_at: null }));
    const mock = buildSupabaseMock([], {}, {
      byTable: {
        games: [{ data: game, error: null }, { data: { status: 'finished' }, error: null }],
        game_players: [{ data: rows, error: null }, { data: onRound, error: null }],
      },
    });
    client.current = mock;
    const tree = await (page as Page)({ params: Promise.resolve({ id: 'match-1' }), searchParams: Promise.resolve({}) });
    if (what === 'the desk') {
      const body = elements(tree).find((el) => typeof el.type === 'function' && el.type.name === 'PultBody');
      const desk = await (body?.type as (props: unknown) => Promise<ReactNode>)(body?.props);
      expect(elements(desk).find((el) => el.type === PultHeader)?.props).toMatchObject({ counts: { notSubmitted: 1 } });
      // The cards are approved and opened on the round, not here.
      expect(elements(desk).some((el) => (el.props as { id?: string }).id === 'leverte-scorekort')).toBe(false);
      return;
    }
    const list = elements(tree).find((el) => el.type === MissingPlayersWithdrawList)?.props as { players: { displayName: string }[] } | undefined;
    const lines = elements(tree).filter((el) => String((el.props as Record<string, unknown>)['data-testid']).startsWith('finish-missing-'));
    expect(list?.players.map((p) => p.displayName) ?? lines.map((el) => [(el.props as { children: unknown }).children].flat()[0])).toEqual(names);
    // Nobody can deliver on a finished round, so nobody is reminded.
    if (page !== FinishPage) expect(elements(tree).some((el) => el.type === RemindMissing)).toBe(false);
  });

  // Three matches end with the round, on every page that finishes it.
  it.each([
    ['the desk', DeskPage],
    ['«Avslutt» with side winners', FinishPage],
    ['«Avslutt likevel»', FinishAnywayPage],
    ["the organiser's «Avslutt»", OrganiserFinishPage],
  ])('%s of a round says that its matches end with it', async (_what, page) => {
    const game = {
      id: 'round-1', name: 'Gruppe 1', status: 'active', created_at: '2026-12-25T10:00:00Z', source_game_id: null, require_peer_approval: false,
      game_mode: 'solo_strokeplay', mode_config: { kind: 'solo_strokeplay', team_size: 1 }, prizes: [], hole_from: 1, hole_to: 18, course_id: 'c1',
      side_tournament_enabled: page === FinishPage, side_ld_count: page === FinishPage ? 1 : 0, side_ctp_count: 0, courses: null, tee_boxes: null,
    };
    // The desk reads the note only when the bar shows it: all have delivered.
    const submitted_at = page === DeskPage ? '2026-12-25T14:00:00Z' : null;
    const player = { user_id: 'nina', team_number: 1, flight_number: 1, submitted_at, approved_at: null, withdrawn_at: null, users: { name: 'Nina', nickname: null, email: null } };
    matchesFinishNoteMock.mockResolvedValue('De 3 matchene');
    client.current = buildSupabaseMock([], {}, { byTable: { games: [{ data: game, error: null }], game_players: [{ data: [player], error: null }] } });
    let tree = await (page as Page)({ params: Promise.resolve({ id: 'round-1' }), searchParams: Promise.resolve({}) });
    if (page === DeskPage) {
      const body = elements(tree).find((el) => typeof el.type === 'function' && el.type.name === 'PultBody');
      tree = await (body?.type as (props: unknown) => Promise<ReactNode>)(body?.props);
      expect(elements(tree).find((el) => el.type === EndGameBar)?.props).toMatchObject({ matchesNote: 'De 3 matchene' });
    } else {
      const note = elements(tree).find((el) => (el.props as Record<string, unknown>)['data-testid'] === 'matches-finish-note');
      // The note has a line for each match without a result.
      expect(note?.props).toMatchObject({ children: 'De 3 matchene', className: expect.stringContaining('whitespace-pre-line') });
    }
    expect(matchesFinishNoteMock).toHaveBeenCalledWith('round-1');
  });

  // The group has no leaderboard of its own: the result is the cup's.
  const CUP_TEXT = 'Resultatet kommer når cupen avsluttes.';
  it.each([
    ['all delivered, in a cup', OrganiserFinishPage, true, 'cup-1', true],
    ['one missing, in a cup', OrganiserFinishPage, false, 'cup-1', true],
    ['one missing, in a cup, from the Sekretariat', FinishAnywayPage, false, 'cup-1', true],
    ['all delivered, the cup is deleted', OrganiserFinishPage, true, null, true],
    ['all delivered, an ordinary round', OrganiserFinishPage, true, null, false],
    ['one missing, an ordinary round from the Sekretariat', FinishAnywayPage, false, null, false],
  ])('finishing a scorecard or a round, %s: what is said about the result', async (_what, page, delivered, cup, card) => {
    const game = {
      id: 'round-1', name: 'Gruppe 1', status: 'active', source_game_id: null, require_peer_approval: false, is_round_card: card && cup != null, tournament_id: cup,
      game_mode: 'solo_strokeplay', mode_config: { kind: 'solo_strokeplay', team_size: 1, ...(card && { team_ball: [{ from: 1, to: 9, format: 'greensome_matchplay' }] }) },
      side_tournament_enabled: false, side_ld_count: 0, side_ctp_count: 0, courses: null,
    };
    const player = { user_id: 'nina', team_number: 1, flight_number: 1, submitted_at: delivered ? '2026-12-25T14:00:00Z' : null, approved_at: null, withdrawn_at: null, users: { name: 'Nina', nickname: null, email: null } };
    const mock = buildSupabaseMock([], {}, { byTable: { games: [{ data: game, error: null }], game_players: [{ data: [player], error: null }] } });
    client.current = mock;
    const tree = await (page as Page)({ params: Promise.resolve({ id: 'round-1' }), searchParams: Promise.resolve({}) });
    const said = JSON.stringify(tree, (key, value) => (key === '_owner' ? undefined : value));
    expect(/se resultatene/.test(said)).toBe(!card);
    expect(said.includes(CUP_TEXT)).toBe(card && cup != null);
    expect(mock.__fromCalls.find((c) => c.method === 'select')?.args[0]).toContain('is_round_card, tournament_id');
  });

  // #3174: a cup counts the strokes of a withdrawn player, the game's own result does not.
  it.each([
    ['in a cup, from the Sekretariat', FinishAnywayPage, 'cup-1', false],
    ['in a cup', OrganiserFinishPage, 'cup-1', false],
    ['outside a cup, from the Sekretariat', FinishAnywayPage, null, true],
    ['outside a cup', OrganiserFinishPage, null, true],
  ])('finishing a best ball with a card missing, %s: «Marker som trukket»', async (_what, page, cup, offered) => {
    const game = {
      id: 'g1', name: 'Best ball 1', status: 'active', source_game_id: null, require_peer_approval: false, is_round_card: false, tournament_id: cup,
      game_mode: 'best_ball', mode_config: { kind: 'best_ball', team_size: 2, teams_count: 2 },
      side_tournament_enabled: false, side_ld_count: 0, side_ctp_count: 0, courses: null,
    };
    const player = { user_id: 'nina', team_number: 1, flight_number: 1, submitted_at: null, approved_at: null, withdrawn_at: null, users: { name: 'Nina', nickname: null, email: null } };
    client.current = buildSupabaseMock([], {}, { byTable: { games: [{ data: game, error: null }], game_players: [{ data: [player], error: null }] } });
    const tree = await (page as Page)({ params: Promise.resolve({ id: 'g1' }), searchParams: Promise.resolve({ error: 'withdraw_in_cup' }) });
    expect(elements(tree).find((el) => el.type === MissingPlayersWithdrawList)?.props).toMatchObject({ allowWd: offered, players: [{ userId: 'nina' }] });
    const said = JSON.stringify(tree, (key, value) => (key === '_owner' ? undefined : value));
    expect(/Spillere med hake|hver for seg/.test(said)).toBe(offered);
    if (cup) expect(said).toContain('Du kan ikke trekke spillere her når spillet hører til en cup');
    expect(elements(tree).some((el) => el.type === 'form')).toBe(true);
  });

  // A split cup day's host is an ordinary cup game, so only the matches that
  // read it say that nobody is added to it alone.
  it.each([
    ['the host two matches read', false, [{ id: 'm1' }, { id: 'm2' }]],
    ['a cup match nobody reads', true, []],
  ])('the desk of %s, before the start: «Inviter spillere» and the teams %s', async (_what, invites, matches) => {
    const game = {
      id: 'host-1', name: 'Best ball', status: 'scheduled', created_at: '2026-12-25T10:00:00Z', source_game_id: null, is_round_card: false,
      tournament_id: 'cup-1', game_mode: 'best_ball', mode_config: { kind: 'best_ball', team_size: 2, teams_count: 2 },
      registration_mode: 'invite_only', hole_from: 10, hole_to: 18, course_id: 'c1', courses: null, tee_boxes: null, prizes: [],
    };
    const mock = buildSupabaseMock([], {}, {
      byTable: { games: [{ data: game, error: null }, { data: matches, error: null }], game_players: [{ data: [], error: null }] },
    });
    client.current = mock;
    const page = await DeskPage({ params: Promise.resolve({ id: 'host-1' }), searchParams: Promise.resolve({}) } as never);
    // The mock answers whatever the select asks for, so the column is pinned here.
    expect(mock.__fromCalls.find((c) => c.method === 'select')?.args[0]).toContain('tournament_id');
    // The receipt and the e-mail form share a scope, so a refused invitation takes the receipt away.
    const scope = elements(elements(page).find((el) => el.type === EmailInviteScope));
    expect(scope.some((el) => el.type === UntilRefused)).toBe(true);
    const sections = scope.find((el) => typeof el.type === 'function' && el.type.name === 'PlayersSections');
    const body = await (sections?.type as (props: unknown) => Promise<ReactNode>)(sections?.props);
    expect(elements(body).some((el) => el.type === InviteToGameSection)).toBe(invites);
    expect(elements(body).some((el) => el.type === LagSeksjon)).toBe(invites);
  });

  // As the server (`waitsForItsRound`): a match the start of the round did not
  // reach can still be started by hand.
  it.each([
    ['waits with its round', false, 'scheduled', 'active', null],
    ['was left behind when the round started', true, 'active', 'active', null],
    ['was left behind, in a finished cup', false, 'active', 'finished', null],
    ['was left behind, and a withdrawal decided', false, 'active', 'active', '2026-12-20T10:00:00Z'],
  ])('a match that %s: «Start runden nå» %s', async (_what, starts, round, cup, withdrawn_at) => {
    const game = {
      id: 'match-1', name: 'Singel 1', status: 'scheduled', created_at: '2026-12-25T10:00:00Z', source_game_id: 'host-1', is_round_card: false,
      tournament_id: 'cup-1', game_mode: 'singles_matchplay', mode_config: { kind: 'singles_matchplay', team_size: 1 },
      registration_mode: 'invite_only', hole_from: 10, hole_to: 18, course_id: 'c1', courses: null, tee_boxes: null, prizes: [],
    };
    client.current = buildSupabaseMock([], {}, {
      byTable: {
        games: [{ data: game, error: null }, { data: { ...game, tournaments: { status: cup }, game_players: [{ user_id: 'ola', team_number: 1, withdrawn_at }, { user_id: 'per', team_number: 2, withdrawn_at: null }] }, error: null }, { data: { status: round, game_players: [] }, error: null }],
        game_players: [{ data: [], error: null }],
      },
    });
    const page = await DeskPage({ params: Promise.resolve({ id: 'match-1' }), searchParams: Promise.resolve({}) } as never);
    const sections = elements(page).find((el) => typeof el.type === 'function' && el.type.name === 'PlayersSections');
    const body = await (sections?.type as (props: unknown) => Promise<ReactNode>)(sections?.props);
    expect(elements(body).some((el) => el.type === StartScheduledGameButton)).toBe(starts);
  });

  // The sweep starts a due match too, so it is promised for a time to come only.
  it.each([
    ['is still to come', 60 * 60_000, true],
    ['has passed', -60 * 60_000, false],
  ])('a match left behind whose tee-off %s: the start card', async (_what, fromNow, promised) => {
    const game = {
      id: 'match-1', name: 'Singel 1', status: 'scheduled', created_at: '2026-12-25T10:00:00Z', source_game_id: 'host-1', is_round_card: false,
      tournament_id: 'cup-1', game_mode: 'singles_matchplay', mode_config: { kind: 'singles_matchplay', team_size: 1 }, scheduled_tee_off_at: new Date(Date.now() + fromNow).toISOString(),
      registration_mode: 'invite_only', hole_from: 10, hole_to: 18, course_id: 'c1', courses: null, tee_boxes: null, prizes: [],
    };
    client.current = createAdminClientMock({
      tokens: {},
      respond: (op) => ({ data: op.table !== 'games' ? (op.single ? null : []) : op.filters.some((f) => f.value === 'host-1') ? { ...HOST, game_players: [], status: 'active' } : op.single ? { ...game, tournaments: { status: 'active' }, game_players: [] } : [] }),
    }).client;
    const page = await DeskPage({ params: Promise.resolve({ id: 'match-1' }), searchParams: Promise.resolve({}) } as never);
    const sections = elements(page).find((el) => typeof el.type === 'function' && el.type.name === 'PlayersSections');
    const body = elements(await (sections?.type as (props: unknown) => Promise<ReactNode>)(sections?.props));
    const said = wordsOf(body.find((el) => (el.props as { ribbon?: string }).ribbon === 'Start matchen'));
    expect(said).toContain('Runden startet uten denne matchen. Du kan starte den her.');
    expect(said).not.toContain('Runden starter automatisk');
    expect(said.includes('Matchen starter automatisk ved tee-off')).toBe(promised);
  });

  it.each([
    ['whose round is finished', 'host-1', 'active', 'Runden matchen hører til, er ferdig. Gjenåpne runden, så åpnes matchen også.'],
    // The action refuses with the cup first, and the round is not opened in it either.
    ['in a finished cup', 'host-1', 'finished', 'Cupen er avsluttet. Spillet kan ikke startes eller gjenåpnes.'],
    ['nobody else is on', null, 'active', null],
  ])('a finished match %s: the button, or the reason of the action', async (_what, source, cup, reason) => {
    const game = {
      id: 'match-1', name: 'Singel 1', status: 'finished', created_at: '2026-12-25T10:00:00Z', source_game_id: source, is_round_card: false,
      tournament_id: 'cup-1', tournament: { status: cup }, game_mode: 'singles_matchplay', mode_config: { kind: 'singles_matchplay', team_size: 1 },
      registration_mode: 'invite_only', hole_from: 10, hole_to: 18, course_id: 'c1', courses: null, tee_boxes: null, prizes: [],
    };
    const mock = buildSupabaseMock([], {}, {
      byTable: { games: [{ data: game, error: null }, { data: { status: 'finished' }, error: null }], game_players: [{ data: [], error: null }] },
    });
    client.current = mock;
    const page = await DeskPage({ params: Promise.resolve({ id: 'match-1' }), searchParams: Promise.resolve({}) } as never);
    const sections = elements(page).find((el) => typeof el.type === 'function' && el.type.name === 'PlayersSections');
    const body = await (sections?.type as (props: unknown) => Promise<ReactNode>)(sections?.props);
    const door = await ReopenDoor(elements(body).find((el) => el.type === ReopenDoor)!.props as Parameters<typeof ReopenDoor>[0]);
    expect(door.type === ReopenGameButton).toBe(reason === null);
    if (reason) expect(wordsOf(door)).toContain(reason);
    expect(mock.__fromCalls.find((c) => c.method === 'select')!.args[0]).toContain('tournament:tournaments(status)');
  });

  /** Nina withdrew before the start, so the best ball is decided. */
  const HOST = {
    game_mode: 'best_ball', mode_config: { team_size: 2 }, is_round_card: false, tournament_id: 'cup-1', scheduled_tee_off_at: null,
    game_players: [{ user_id: 'kari', team_number: 1, withdrawn_at: null }, { user_id: 'nina', team_number: 2, withdrawn_at: '2026-12-20T10:00:00Z' }],
  };

  // Nina withdrew from the four-ball, and Per has not chosen whether Jon plays alone.
  it('a match that waits for a choice about the partner is not called decided', async () => {
    startBlock.current = { reason: 'decided_by_withdrawal' };
    const row = (user_id: string, team_number: number, withdrawn_at: string | null = null) => ({ user_id, team_number, withdrawn_at });
    const game = {
      id: 'g1', name: 'Fourball', status: 'scheduled', created_at: '2026-12-25T10:00:00Z', source_game_id: null, is_round_card: false, tournament_id: 'cup-1',
      game_mode: 'fourball_matchplay', mode_config: { kind: 'fourball_matchplay', team_size: 2 }, registration_mode: 'invite_only',
      hole_from: 1, hole_to: 18, course_id: 'c1', courses: null, tee_boxes: null, prizes: [], tournaments: { status: 'active' },
      game_players: [row('per', 1), row('ola', 1), row('nina', 2, '2026-12-20T10:00:00Z'), row('jon', 2)],
    };
    client.current = createAdminClientMock({ tokens: {}, respond: (op) => ({ data: op.table === 'games' && op.single ? game : op.single ? null : [] }) }).client;
    const page = await DeskPage({ params: Promise.resolve({ id: 'g1' }), searchParams: Promise.resolve({}) } as never);
    const sections = elements(page).find((el) => typeof el.type === 'function' && el.type.name === 'PlayersSections');
    const body = elements(await (sections?.type as (props: unknown) => Promise<ReactNode>)(sections?.props));
    startBlock.current = null;
    expect(body.find((el) => el.type === ScheduledEditActions)?.props).toMatchObject({ blockReason: 'play_on_pending' });
    expect(body.some((el) => el.type === StartScheduledGameButton)).toBe(false);
  });

  // Five players in a stroke-play game are split into flights here. On a cup
  // round the cup does that, and every move on this page would be refused.
  it.each([
    ['a scorecard', { is_round_card: true, tournament_id: 'cup-1' }, '/games/g1/spillere'],
    ['an ordinary round', {}, null],
  ])('the start list of %s with five players', async (_what, links, landsOn) => {
    const game = {
      id: 'g1', name: 'Dag 1', status: 'scheduled', game_mode: 'solo_strokeplay', mode_config: { team_size: 1 }, scheduled_tee_off_at: null, timezone: 'Europe/Oslo',
      tee_interval_minutes: null, tournament_id: null, league_round_id: null, source_game_id: null, is_round_card: false, courses: null, ...links,
    };
    const roster = ['a', 'b', 'c', 'd', 'e'].map((user_id) => ({ user_id, flight_number: null, withdrawn_at: null, accepted_at: null, users: { name: user_id, nickname: null, hcp_index: 10 } }));
    const mock = buildSupabaseMock([], {}, { byTable: { games: [{ data: game, error: null }], game_players: [{ data: roster, error: null }] } });
    client.current = mock;
    const run = StartlistaPage({ params: Promise.resolve({ id: 'g1' }), searchParams: Promise.resolve({}) });
    if (landsOn) {
      await expect(run).rejects.toBeInstanceOf(RedirectError);
      expect(redirectMock).toHaveBeenLastCalledWith(landsOn);
    } else {
      expect(await run).toBeTruthy();
    }
    expect(mock.__fromCalls.find((c) => c.method === 'select')?.args[0]).toContain('is_round_card');
  });

  // What the page hands on: the start card with its link, the edit card, and no
  // flights of its own on a round that matches read.
  it.each([
    ['a round that matches read', { source_game_id: null }, [{ id: 'm1' }], 'active', { hasMatches: true, startsAlone: false }, null],
    // Nothing is left to change on these two, so the edit card is gone.
    ['a match its round started without', { source_game_id: 'host-1' }, [], 'active', null, 'Runden startet uten denne matchen. Den kan ikke startes før det som står over, er ordnet.'],
    ['a match its finished round was played without', { source_game_id: 'host-1' }, [], 'finished', null, 'Runden startet uten denne matchen. Den kan ikke startes før det som står over, er ordnet.'],
    ['a match whose round a withdrawal decided', { source_game_id: 'host-1' }, [], 'scheduled', { startsAlone: true }, 'Runden denne matchen hører til, ble avgjort da noen trakk seg. Matchen kan ikke startes før det som står over, er ordnet.'],
    ['an ordinary game', { source_game_id: null, tournament_id: null }, [], 'active', { hasMatches: false, startsAlone: false }, null],
    ['a ball in a knockout', { source_game_id: null, tournament_id: null, game_mode: 'mini_cup' }, [], 'active', { hasMatches: false, startsAlone: false }, null],
  ])('%s, with a player outside the matches', async (_what, links, matches, round, handed, why) => {
    startBlock.current = { reason: 'player_outside_matches' };
    const game = {
      id: 'g1', name: 'Dag 1', status: 'scheduled', created_at: '2026-12-25T10:00:00Z', is_round_card: false, tournament_id: 'cup-1',
      game_mode: 'solo_strokeplay', mode_config: { kind: 'solo_strokeplay', team_size: 1 }, registration_mode: 'invite_only',
      hole_from: 1, hole_to: 18, course_id: 'c1', courses: null, tee_boxes: null, prizes: [], ...links,
    };
    const players = ['a', 'b', 'c', 'd', 'e'].map((user_id) => ({
      user_id, team_number: null, flight_number: 1, submitted_at: null, approved_at: null, withdrawn_at: null, accepted_at: null,
      users: { name: user_id, nickname: null, is_guest: false },
    }));
    // Told apart by what they ask for: the page reads some of these in parallel.
    client.current = createAdminClientMock({
      tokens: {},
      respond: (op) => {
        if (op.table === 'game_players') return { data: players };
        if (op.table !== 'games') return { data: op.single ? null : [] };
        if (op.filters.some((f) => f.column === 'source_game_id')) return { data: matches };
        return { data: op.filters.some((f) => f.value === 'host-1') ? { ...HOST, status: round } : { ...game, game_players: players } };
      },
    }).client;
    const page = await DeskPage({ params: Promise.resolve({ id: 'g1' }), searchParams: Promise.resolve({}) } as never);
    const sections = elements(page).find((el) => typeof el.type === 'function' && el.type.name === 'PlayersSections');
    const body = elements(await (sections?.type as (props: unknown) => Promise<ReactNode>)(sections?.props));
    startBlock.current = null;

    expect(body.find((el) => (el.props as Record<string, unknown>)['data-testid'] === 'start-blocked-players-link')?.props).toMatchObject({ href: '/games/g1/spillere' });
    const edit = body.find((el) => el.type === ScheduledEditActions)?.props;
    if (handed) expect(edit).toMatchObject({ blockReason: 'player_outside_matches', ...handed });
    else expect(edit).toBeUndefined();
    // Text, heading and button name what is started, and the reason stands above the button.
    const card = body.find((el) => (el.props as { ribbon?: string }).ribbon === (why ? 'Start matchen' : 'Start runden'));
    const said = wordsOf(card);
    expect(said).toContain(why ? 'Matchen starter ikke før dette er ordnet:' : 'Runden starter ikke før dette er ordnet:');
    if (why) expect(said).toContain(why);
    const start = body.find((el) => el.type === StartScheduledGameButton)!.props as { label: string; confirmText: string };
    expect(start.label).toBe(why ? 'Start matchen nå' : 'Start runden nå');
    expect(start.confirmText).toContain(why ? 'Starter du matchen nå?' : 'Starter du runden nå?');
    expect(body.some((el) => el.type === FlighterSeksjon)).toBe(['an ordinary game', 'a ball in a knockout'].includes(_what));
  });

  // The row of every match goes with the round, so the page says how many.
  it.each([
    ['the Sekretariat', DeletePage],
    ['the organiser', OrganiserDeletePage],
  ])('the delete page of %s counts the matches on a round, and says that the link goes', async (_who, page) => {
    client.current = buildSupabaseMock([], {}, {
      byTable: {
        scoring_links: [{ data: { id: 'link-1' }, error: null }],
        games: [
          { data: { id: ROUND, name: 'Gruppe 1', status: 'draft', created_at: '2026-12-25T10:00:00Z', source_game_id: null, tournament_id: 'cup-1', courses: null }, error: null },
          { data: [{ id: 'm1' }, { id: 'm2' }], error: null },
        ],
      },
    });
    const tree = await (page as Page)({ params: Promise.resolve({ id: ROUND }), searchParams: Promise.resolve({}) });
    const lines = elements(tree).filter((el) => el.type === 'li').map((el) => String((el.props as { children: unknown }).children));
    expect(lines).toContain('2 matcher som bruker slagene fra runden');
    expect(lines).toContain('Føringslenken til gruppa');
  });

  it.each([
    ['a receipt, with its numbers,', { status: 'player_removed_team_uneven', team: '2', count: '1', missing: '1' }, '?status=player_removed_team_uneven&team=2&count=1&missing=1'],
    ['a refusal', { error: 'rotation_player_count', mode: 'wolf', count: '2' }, '?count=2&error=rotation_player_count&mode=wolf'],
    // The round itself can be changed.
    ['that the match is locked, not said on the round,', { error: 'derived_match_locked' }, ''],
  ])('%s follows from the desk of a match to the desk of the round', async (_what, query, search) => {
    client.current = buildSupabaseMock([
      { data: { id: 'match-1', name: 'Singel 1', status: 'active', created_at: '2026-12-25T10:00:00Z', source_game_id: 'card-1', courses: null }, error: null },
      { data: { status: 'active' }, error: null },
    ]);
    const run = DeskPage({ params: Promise.resolve({ id: 'match-1' }), searchParams: Promise.resolve(query) } as never);
    await expect(run).rejects.toBeInstanceOf(RedirectError);
    expect(redirectMock).toHaveBeenLastCalledWith(`/admin/games/card-1${search}`);
  });

  it.each([
    ['the Sekretariat', DeletePage, `/admin/games/${MATCH}`],
    ['the organiser', OrganiserDeletePage, `/games/${MATCH}`],
  ])('the delete page of %s never asks about a match that can not be deleted', async (_who, page, detail) => {
    expect(await landing(page, 'scheduled')).toBe(`${detail}?error=derived_match_locked`);
  });
});

/** Every element in a tree of server output, also those handed over as props. */
function elements(node: unknown): ReactElement[] {
  if (Array.isArray(node)) return node.flatMap(elements);
  if (!isValidElement(node)) return [];
  return [node, ...Object.values(node.props as object).flatMap(elements)];
}

/** The words in a tree of server output. */
function wordsOf(node: unknown): string {
  if (typeof node === 'string') return node;
  if (Array.isArray(node)) return node.map(wordsOf).join('');
  return isValidElement(node) ? wordsOf((node.props as { children?: unknown }).children) : '';
}
