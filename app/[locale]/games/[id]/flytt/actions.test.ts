import { describe, it, expect, vi, beforeEach } from 'vitest';
import {
  buildSupabaseMock,
  makeRedirectMock,
  RedirectError,
  type QueryResult,
} from '@/tests/serverActionMocks';
import { moveGameChoices } from '@/lib/games/moveGameChoices';

/**
 * #2480: «Flytt og si fra». The gate is `requireAdminOrCreator` (mocked; its
 * own suite covers it). Query order: games.select(status, tee-off) →
 * games.update(scheduled_tee_off_at).eq(status, scheduled).select(id). Who is
 * told lives in `notifyGameMoved` (mocked); here only whether it is called.
 */

const redirectMock = makeRedirectMock();
vi.mock('@/i18n/navigation', () => ({
  redirect: (arg: { href: string; locale?: string }) => redirectMock(arg.href),
}));
vi.mock('next-intl/server', () => ({ getLocale: async () => 'no' }));
const revalidateTagMock = vi.fn();
vi.mock('next/cache', () => ({ revalidateTag: (...args: unknown[]) => revalidateTagMock(...args) }));

let supabaseMock: ReturnType<typeof buildSupabaseMock>;
vi.mock('@/lib/supabase/server', () => ({ getServerClient: async () => supabaseMock }));

let isAdmin = false;
vi.mock('@/lib/admin/auth', () => ({
  requireAdminOrCreator: vi.fn(async () => ({ userId: 'org', isAdmin, name: 'Jørgen' })),
}));

const notifyGameMovedMock = vi.fn<(...args: unknown[]) => Promise<{ notified: unknown[] }>>(
  async () => ({ notified: [{ userId: 'marte', shortName: 'Marte' }] }),
);
vi.mock('@/lib/notifications/notifyGameMoved', () => ({
  notifyGameMoved: (...args: unknown[]) => notifyGameMovedMock(...args),
}));

const GAME = 'g1';
// Three days from now, at the round's own time: always in the future.
const soon = moveGameChoices(new Date(Date.now() + 3 * 86_400_000).toISOString(), 'Europe/Oslo').currentDay;
const later = moveGameChoices(new Date(Date.now() + 4 * 86_400_000).toISOString(), 'Europe/Oslo').currentDay;

function fd(entries: Record<string, string>): FormData {
  const data = new FormData();
  for (const [k, v] of Object.entries(entries)) data.set(k, v);
  return data;
}

async function move(entries: Record<string, string>, queue: QueryResult[]): Promise<string> {
  supabaseMock = buildSupabaseMock(queue);
  const { moveGameAction } = await import('./actions');
  try {
    await moveGameAction(GAME, fd(entries));
  } catch (err) {
    if (err instanceof RedirectError) return err.url;
    throw err;
  }
  throw new Error('expected a redirect');
}

const scheduledAt = (day: string) => ({
  data: { status: 'scheduled', scheduled_tee_off_at: `${day}T07:00:00.000Z` },
  error: null,
});
const updates = () => supabaseMock.__fromCalls.filter((c) => c.method === 'update');

beforeEach(() => {
  vi.clearAllMocks();
  isAdmin = false;
});

describe('moveGameAction', () => {
  it('writes only the new tee-off while scheduled, tells the group and lands on the game', async () => {
    const url = await move({ day: later, time: '10:00', notify: '1' }, [
      scheduledAt(soon),
      { data: [{ id: GAME }], error: null },
    ]);

    expect(url).toBe(`/games/${GAME}?status=moved_told`);
    const iso = updates()[0].args[0] as { scheduled_tee_off_at: string };
    // #2483: the evening varsel's stamp is cleared in the same write, so the
    // organiser hears the status again the evening before the new day. #2450:
    // so is the players' reminder stamp.
    expect(iso).toEqual({
      scheduled_tee_off_at: iso.scheduled_tee_off_at,
      organizer_evening_notice_sent_at: null,
      player_evening_reminder_sent_at: null,
    });
    expect(supabaseMock.__fromCalls.filter((c) => c.method === 'eq').map((c) => c.args)).toContainEqual([
      'status',
      'scheduled',
    ]);
    expect(notifyGameMovedMock).toHaveBeenCalledWith({
      gameId: GAME,
      actorUserId: 'org',
      teeOffAt: iso.scheduled_tee_off_at,
      courseChanged: false,
    });
    expect(revalidateTagMock).toHaveBeenCalledWith(`game-${GAME}`, { expire: 0 });
  });

  // #3174: the matches on a cup card keep a start time of their own, and the
  // cron starts what is due. Left behind, they would start before the card.
  it('moves the matches that read the card with it, in the same write', async () => {
    await move({ day: later, time: '10:00' }, [
      scheduledAt(soon),
      { data: [{ id: 'match-1' }, { id: GAME }, { id: 'match-2' }], error: null },
    ]);

    expect(updates()).toHaveLength(1);
    expect(supabaseMock.__fromCalls.filter((c) => c.method === 'or').map((c) => c.args)).toEqual([
      [`id.eq.${GAME},source_game_id.eq.${GAME}`],
    ]);
    expect(revalidateTagMock.mock.calls.map(([tag]) => tag).sort()).toEqual(['game-g1', 'game-match-1', 'game-match-2']);
  });

  it('with the switch off it moves the round and tells nobody; an admin lands on the desk', async () => {
    isAdmin = true;
    const url = await move({ day: later, time: '10:00' }, [
      scheduledAt(soon),
      { data: [{ id: GAME }], error: null },
    ]);

    expect(url).toBe(`/admin/games/${GAME}?status=moved`);
    expect(updates()).toHaveLength(1);
    expect(notifyGameMovedMock).not.toHaveBeenCalled();
  });

  it('the same time writes nothing and tells nobody', async () => {
    const day = soon;
    const current = scheduledAt(day);
    const time = new Intl.DateTimeFormat('en-GB', {
      timeZone: 'Europe/Oslo',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    }).format(new Date(current.data.scheduled_tee_off_at));

    const url = await move({ day, time, notify: '1' }, [current]);

    expect(url).toBe(`/games/${GAME}`);
    expect(updates()).toHaveLength(0);
    expect(notifyGameMovedMock).not.toHaveBeenCalled();
  });

  // #3174: a round with matches on it gets its first time here too. It is no
  // move (`isTeeOffMove`): nobody had an old time, so nobody is told.
  it('a round without a time gets its first one, with the matches on it; nobody is told', async () => {
    const url = await move({ day: later, time: '10:00', notify: '1' }, [
      { data: { status: 'scheduled', scheduled_tee_off_at: null, tournaments: { status: 'active' } }, error: null },
      { data: [{ id: GAME }, { id: 'single-1' }, { id: 'single-2' }], error: null },
    ]);
    expect(url).toBe(`/games/${GAME}?status=tee_off_set`);
    expect(updates()).toHaveLength(1);
    expect(supabaseMock.__fromCalls.filter((c) => c.method === 'or').map((c) => c.args)).toEqual([
      [`id.eq.${GAME},source_game_id.eq.${GAME}`],
    ]);
    expect(notifyGameMovedMock).not.toHaveBeenCalled();
  });

  it('a first time refused because the round has started is taken off its matches again', async () => {
    const url = await move({ day: later, time: '10:00' }, [
      { data: { status: 'scheduled', scheduled_tee_off_at: null }, error: null },
      { data: [{ id: 'single-1' }], error: null },
      { data: [{ id: 'single-1' }], error: null },
    ]);
    expect(url).toBe(`/games/${GAME}?error=not_editable`);
    expect(updates()[1].args[0]).toEqual({ scheduled_tee_off_at: null });
  });

  it('refuses a time in the past and a day that is not one, writing nothing', async () => {
    // #3099: the round is read first, for the zone its clock is in.
    const yesterday = moveGameChoices(new Date(Date.now() - 86_400_000).toISOString(), 'Europe/Oslo').currentDay;
    expect(await move({ day: yesterday, time: '10:00', notify: '1' }, [scheduledAt(soon)])).toBe(
      `/games/${GAME}/flytt?error=in_past`,
    );
    expect(updates()).toHaveLength(0);
    expect(await move({ day: '2026-02-30', time: '10:00' }, [scheduledAt(soon)])).toBe(
      `/games/${GAME}/flytt?error=invalid`,
    );
    expect(updates()).toHaveLength(0);
    expect(notifyGameMovedMock).not.toHaveBeenCalled();
  });

  it('reads the chosen time on the round\'s clock, not Oslo\'s (#3099)', async () => {
    const url = await move({ day: later, time: '11:00' }, [
      { data: { status: 'scheduled', scheduled_tee_off_at: `${soon}T06:00:00.000Z`, timezone: 'Asia/Dubai' }, error: null },
      { data: [{ id: GAME }], error: null },
    ]);
    expect(url).toBe(`/games/${GAME}?status=moved`);
    // 11:00 in Dubai (UTC+4) is 07:00 UTC. The zone itself is never written.
    expect(updates()[0].args[0]).toEqual({
      scheduled_tee_off_at: `${later}T07:00:00.000Z`,
      organizer_evening_notice_sent_at: null,
      player_evening_reminder_sent_at: null,
    });
  });

  it('a round that started while the page was open is not moved and nobody is told', async () => {
    // Started before the read …
    expect(
      await move({ day: later, time: '10:00', notify: '1' }, [
        { data: { status: 'active', scheduled_tee_off_at: null }, error: null },
      ]),
    ).toBe(`/games/${GAME}?error=not_editable`);
    expect(updates()).toHaveLength(0);

    // … or between the read and the write: the lock matches no row.
    expect(
      await move({ day: later, time: '10:00', notify: '1' }, [scheduledAt(soon), { data: [], error: null }]),
    ).toBe(`/games/${GAME}?error=not_editable`);
    expect(notifyGameMovedMock).not.toHaveBeenCalled();
    expect(revalidateTagMock).not.toHaveBeenCalled();
  });

  // #3174: the write hits the matches of the card that have not started yet.
  // A refusal means nothing changed, so they get their time back.
  it('a card that started meanwhile: its matches are put back, and the pages see it', async () => {
    const url = await move({ day: later, time: '10:00', notify: '1' }, [
      scheduledAt(soon),
      { data: [{ id: 'match-1' }, { id: 'match-2' }], error: null },
      { data: [{ id: 'match-1' }, { id: 'match-2' }], error: null },
    ]);

    expect(url).toBe(`/games/${GAME}?error=not_editable`);
    expect(updates()).toHaveLength(2);
    expect(updates()[1].args[0]).toEqual({ scheduled_tee_off_at: `${soon}T07:00:00.000Z` });
    expect(supabaseMock.__fromCalls.filter((c) => c.method === 'in').map((c) => c.args)).toEqual([['id', ['match-1', 'match-2']]]);
    expect(revalidateTagMock.mock.calls.map(([tag]) => tag)).toEqual(expect.arrayContaining(['game-match-1', 'game-match-2']));
    expect(notifyGameMovedMock).not.toHaveBeenCalled();
  });

  it('a match that reads a card is never moved alone: on to the card\'s page, nothing written (#3174)', async () => {
    const read = scheduledAt(soon);
    const url = await move({ day: later, time: '10:00', notify: '1' }, [
      { ...read, data: { ...read.data, source_game_id: 'card-1' } },
    ]);
    expect(url).toBe('/games/card-1/flytt');
    expect(supabaseMock.__fromCalls.find((c) => c.method === 'select')?.args[0]).toContain('source_game_id');
    expect(updates()).toHaveLength(0);
  });

  // The setup of a draft cup writes its own start time on every card, so a
  // move made here would be undone by the next save there.
  it.each([
    ['draft', `/games/${GAME}?error=card_time_in_setup`, 0],
    ['active', `/games/${GAME}?status=moved`, 1],
    ['finished', `/games/${GAME}?error=finished_cup_time`, 0],
  ])('a card in a cup that is %s lands on %s (#3174)', async (cupStatus, landing, written) => {
    const read = scheduledAt(soon);
    const url = await move({ day: later, time: '10:00' }, [
      { ...read, data: { ...read.data, is_round_card: true, tournaments: { status: cupStatus } } },
      { data: [{ id: GAME }], error: null },
    ]);
    expect(url).toBe(landing);
    expect(supabaseMock.__fromCalls.find((c) => c.method === 'select')?.args[0]).toContain('tournaments(status)');
    expect(updates()).toHaveLength(written);
  });

  // The setup writes every scheduled match of a draft cup, and a finished cup
  // has its result: a new time would judge a withdrawal over again.
  it.each([
    ['draft', 'card_time_in_setup'],
    ['finished', 'finished_cup_time'],
  ])('an ordinary match in a cup that is %s stays where it is: %s (#3174)', async (cupStatus, code) => {
    const read = scheduledAt(soon);
    const url = await move({ day: later, time: '10:00' }, [
      { ...read, data: { ...read.data, is_round_card: false, tournaments: { status: cupStatus } } },
    ]);
    expect(url).toBe(`/games/${GAME}?error=${code}`);
    expect(updates()).toHaveLength(0);
  });
});
