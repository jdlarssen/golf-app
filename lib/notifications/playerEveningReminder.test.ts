// @vitest-environment node
import { describe, it, expect, vi, beforeEach } from 'vitest';
import {
  createAdminClientMock,
  type QueryOp,
  type QueryResponse,
} from '@/lib/supabase/testing/adminClientMock';

/**
 * Type A (#2450): the players' reminder for one round. When it is due, who gets
 * it and the flight have their own suite (`lib/games/eveningBeforeRules.test.ts`);
 * the text has `cardContent.test.ts`. Here: what is read and in which order,
 * that the claim is atomic and decides (two sweeps, one reminder per player),
 * what each player's payload says (own start time, own tee, flight mates), when
 * the mail goes, and that one failed send never costs the others theirs.
 */

const GAME_ID = '11111111-1111-1111-1111-111111111111';
const ORG = 'arrangor';
const ROUND_TEE = 'tee-gul';
const OWN_TEE = 'tee-rod';
// Friday 20 November 2026, 21:00 Oslo: the evening before Saturday's round.
const NOW = Date.parse('2026-11-20T20:00:00.000Z');

type RosterRow = {
  user_id: string;
  withdrawn_at: string | null;
  accepted_at: string | null;
  flight_number: number | null;
  team_number: number | null;
  tee_box_id: string | null;
  users: { name: string | null; nickname: string | null; email: string | null; is_guest: boolean } | null;
};

let db: {
  roster: RosterRow[];
  rosterError: boolean;
  teesError: boolean;
  /** How many claims still win their row; the next ones get none. */
  claimsLeft: number;
  claimError: boolean;
};

function respond(op: QueryOp): QueryResponse {
  if (op.table === 'games' && op.kind === 'update') {
    if (op.payload?.player_evening_reminder_sent_at === null) return {};
    if (db.claimError) return { error: { message: 'boom' } };
    if (db.claimsLeft <= 0) return { data: [] };
    db.claimsLeft -= 1;
    return { data: [{ id: GAME_ID }] };
  }
  if (op.table === 'game_players') {
    return db.rosterError ? { error: { message: 'connection reset' } } : { data: db.roster };
  }
  if (op.table === 'tee_boxes') {
    return db.teesError
      ? { error: { message: 'tees down' } }
      : { data: [{ id: ROUND_TEE, name: 'Gul' }, { id: OWN_TEE, name: 'Rød' }] };
  }
  if (op.table === 'users') {
    // One read for all the mails: the ids the query asked for.
    const ids = (op.filters.find((f) => f.op === 'in' && f.column === 'id')?.value ?? []) as string[];
    return { data: ids.map((id) => ({ id, name: id === 'marte' ? 'Marte Hansen' : null, locale: 'no' })) };
  }
  throw new Error(`unexpected query: ${op.kind} ${op.table}`);
}

const fake = createAdminClientMock({ respond: (op) => respond(op) });

vi.mock('@/lib/supabase/admin', () => ({ getAdminClient: () => fake.client }));
vi.mock('./notify', () => ({ notify: vi.fn(async () => ({ shouldAlsoSendMail: false, inserted: true })) }));
vi.mock('@/lib/users/privateUserFields', () => ({
  getPrivateUserFields: vi.fn(
    async (ids: readonly string[]) =>
      new Map(ids.map((id) => [id, { email: `${id}@example.test`, friendCode: 'x' }])),
  ),
}));
vi.mock('@/lib/mail/playerEveningReminder', () => ({ sendPlayerEveningReminder: vi.fn() }));

import { notify } from './notify';
import { sendPlayerEveningReminder } from '@/lib/mail/playerEveningReminder';
import { getPrivateUserFields } from '@/lib/users/privateUserFields';
import { runPlayerReminderForGame, type PlayerReminderSweepGame } from './playerEveningReminder';

const notifyMock = vi.mocked(notify);
const mailMock = vi.mocked(sendPlayerEveningReminder);
const updates = () => fake.ops.filter((op) => op.kind === 'update');
type Notified = { userId: string; payload: Record<string, unknown> };
const sent = () => notifyMock.mock.calls.map((c) => c[0] as unknown as Notified);
const payloadFor = (userId: string) => sent().find((c) => c.userId === userId)?.payload;

function member(
  user_id: string,
  name: string | null,
  flight: number,
  overrides: Partial<Omit<RosterRow, 'user_id' | 'users'>> & { is_guest?: boolean } = {},
): RosterRow {
  const { is_guest = false, ...rest } = overrides;
  return {
    user_id,
    withdrawn_at: null,
    accepted_at: '2026-11-11T10:00:00.000Z',
    flight_number: flight,
    team_number: null,
    tee_box_id: null,
    users: { name, nickname: null, email: `${user_id}@example.test`, is_guest },
    ...rest,
  };
}

const GAME: PlayerReminderSweepGame = {
  id: GAME_ID,
  name: 'Lørdagsrunden',
  status: 'scheduled',
  // Saturday 21 November 2026, 09:00 Oslo.
  scheduled_tee_off_at: '2026-11-21T08:00:00.000Z',
  created_at: '2026-11-10T12:00:00.000Z',
  created_by: ORG,
  evening_reminder: true,
  tournament_id: null,
  source_game_id: null,
  league_round_id: null,
  player_evening_reminder_sent_at: null,
  tee_box_id: ROUND_TEE,
  game_mode: 'stableford',
  mode_config: null,
  tee_interval_minutes: 10,
  timezone: 'Europe/Oslo',
  courses: { name: 'Byneset North' },
};

const run = (game: PlayerReminderSweepGame = GAME, now = NOW) =>
  runPlayerReminderForGame(
    fake.client as unknown as Parameters<typeof runPlayerReminderForGame>[0],
    game,
    now,
  );

beforeEach(() => {
  vi.clearAllMocks();
  fake.reset();
  notifyMock.mockResolvedValue({ shouldAlsoSendMail: false, inserted: true });
  // Two flights. The organiser plays in flight 1; a guest in flight 2; Per withdrew.
  db = {
    roster: [
      member(ORG, 'Jørgen Larssen', 1),
      member('marte', 'Marte Hansen', 1),
      member('jonas', 'Jonas Berg', 1),
      member('anders', 'Anders Lie', 1),
      member('kari', 'Kari Lund', 2, { accepted_at: null, tee_box_id: OWN_TEE }),
      member('ola', 'Ola Nordmann', 2),
      member('gjest', 'Gjest Gjestesen', 2, { is_guest: true }),
      member('per', 'Per Sand', 2, { withdrawn_at: '2026-11-15T10:00:00.000Z' }),
    ],
    rosterError: false,
    teesError: false,
    claimsLeft: 1,
    claimError: false,
  };
});

describe('runPlayerReminderForGame', () => {
  it('due: reads the list and the tees, then claims the stamp while scheduled and on', async () => {
    await expect(run()).resolves.toEqual({ notified: 5 });

    expect(fake.ops.map((op) => `${op.kind} ${op.table}`)).toEqual([
      'select game_players',
      'select tee_boxes',
      'update games',
    ]);
    const claim = updates()[0]!;
    expect(claim.payload).toEqual({ player_evening_reminder_sent_at: new Date(NOW).toISOString() });
    expect(claim.filters).toEqual([
      { op: 'eq', column: 'id', value: GAME_ID },
      { op: 'is', column: 'player_evening_reminder_sent_at', value: null },
      { op: 'eq', column: 'status', value: 'scheduled' },
      { op: 'eq', column: 'evening_reminder', value: true },
    ]);
  });

  it('every player but the organiser, the guest and the one who withdrew; unanswered Kari too', async () => {
    await run();
    expect(sent().map((c) => c.userId)).toEqual(['marte', 'jonas', 'anders', 'kari', 'ola']);
    expect(new Set(notifyMock.mock.calls.map((c) => c[0].kind))).toEqual(new Set(['player_evening_reminder']));
  });

  it('flight 1: the round\'s time and tee, and the others in the flight with the organiser', async () => {
    await run();
    expect(payloadFor('marte')).toEqual({
      game_id: GAME_ID,
      game_name: 'Lørdagsrunden',
      tee_off_at: '2026-11-21T08:00:00.000Z',
      timezone: 'Europe/Oslo',
      course_name: 'Byneset North',
      tee_name: 'Gul',
      flight_number: 1,
      flight_mates: ['Jørgen', 'Jonas', 'Anders'],
      flight_mates_more: 0,
    });
  });

  it('flight 2: its own start time ten minutes later, her own tee, the guest as a mate, not the one who withdrew', async () => {
    await run();
    expect(payloadFor('kari')).toMatchObject({
      tee_off_at: '2026-11-21T08:10:00.000Z',
      tee_name: 'Rød',
      flight_number: 2,
      flight_mates: ['Ola', 'Gjest'],
      flight_mates_more: 0,
    });
  });

  it('a round that goes out as one group: no flight, no mates', async () => {
    db.roster = [member(ORG, 'Jørgen', 1), member('marte', 'Marte', 1), member('jonas', 'Jonas', 1)];
    await run();
    expect(payloadFor('marte')).toMatchObject({
      tee_off_at: '2026-11-21T08:00:00.000Z',
      flight_number: null,
      flight_mates: [],
      flight_mates_more: 0,
    });
  });

  it('a nameless mate shows by the masked address, never the whole of it', async () => {
    db.roster = [
      ...db.roster.slice(0, 3),
      { ...member('ny', null, 1), users: { name: null, nickname: null, email: 'nyspiller@example.test', is_guest: false } },
      ...db.roster.slice(4),
    ];
    await run();
    const mates = payloadFor('marte')!.flight_mates as string[];
    expect(mates).toHaveLength(3);
    expect(mates.some((m) => m.includes('nyspiller@'))).toBe(false);
    expect(mates.some((m) => m.includes('@example.test'))).toBe(true);
  });

  it('two sweeps meet: the second claim wins no row, so each player hears it once', async () => {
    await run();
    await run();
    expect(updates()).toHaveLength(2);
    expect(notifyMock).toHaveBeenCalledTimes(5);
  });

  it.each([
    ['not due yet (19:59 Oslo)', GAME, Date.parse('2026-11-20T18:59:00.000Z')],
    ['the switch off', { ...GAME, evening_reminder: false }, NOW],
    ['a round set up less than a day before', { ...GAME, created_at: '2026-11-20T09:00:00.000Z' }, NOW],
  ])('%s: nothing is read, claimed or sent', async (_label, game, now) => {
    await expect(run(game, now)).resolves.toEqual({ notified: 0 });
    expect(fake.ops).toEqual([]);
    expect(notifyMock).not.toHaveBeenCalled();
  });

  it('nobody to remind: the stamp is set and kept, so the round leaves the candidates', async () => {
    db.roster = [member(ORG, 'Jørgen', 1), member('gjest', 'Gjest', 1, { is_guest: true })];
    await expect(run()).resolves.toEqual({ notified: 0 });
    expect(updates()).toHaveLength(1);
    expect(notifyMock).not.toHaveBeenCalled();
  });

  it('off-app: the mail goes too, with the same reminder', async () => {
    notifyMock.mockResolvedValue({ shouldAlsoSendMail: true, inserted: true });
    db.roster = [member(ORG, 'Jørgen', 1), member('marte', 'Marte Hansen', 1)];
    await run();
    expect(mailMock).toHaveBeenCalledWith({
      to: 'marte@example.test',
      recipientFirstName: 'Marte',
      reminder: payloadFor('marte'),
      locale: 'no',
    });
  });

  it('a club round of 150: every varsel at once, and one read of names and addresses for the mails', async () => {
    notifyMock.mockResolvedValue({ shouldAlsoSendMail: true, inserted: true });
    db.roster = [
      member(ORG, 'Jørgen', 1),
      ...Array.from({ length: 150 }, (_, i) => member(`p${i}`, `Spiller ${i}`, Math.floor(i / 4) + 1)),
    ];
    await expect(run()).resolves.toEqual({ notified: 150 });
    expect(notifyMock).toHaveBeenCalledTimes(150);
    expect(mailMock).toHaveBeenCalledTimes(150);
    expect(fake.ops.filter((op) => op.table === 'users')).toHaveLength(1);
    expect(vi.mocked(getPrivateUserFields)).toHaveBeenCalledTimes(1);
  });

  it('a failed mail read or a rejected mail is logged; the varsler stand and the stamp stays', async () => {
    const err = vi.spyOn(console, 'error').mockImplementation(() => {});
    notifyMock.mockResolvedValue({ shouldAlsoSendMail: true, inserted: true });
    db.roster = [member(ORG, 'Jørgen', 1), member('marte', 'Marte Hansen', 1), member('jonas', 'Jonas Berg', 1)];

    vi.mocked(getPrivateUserFields).mockRejectedValueOnce(new Error('addresses down'));
    await expect(run()).resolves.toEqual({ notified: 2 });
    expect(mailMock).not.toHaveBeenCalled();
    expect(updates()).toHaveLength(1);
    expect(err).toHaveBeenCalledWith('[eveningBefore] player reminder mail read failed', expect.anything());

    fake.reset();
    db.claimsLeft = 1;
    mailMock.mockRejectedValueOnce(new Error('resend down'));
    await expect(run()).resolves.toEqual({ notified: 2 });
    expect(mailMock).toHaveBeenCalledTimes(2);
    expect(updates()).toHaveLength(1);
    expect(err).toHaveBeenCalledWith('[eveningBefore] player reminder mail failed', expect.anything());
    err.mockRestore();
  });

  it('one player\'s failed send is logged and the others still get theirs; the stamp stays', async () => {
    const err = vi.spyOn(console, 'error').mockImplementation(() => {});
    notifyMock.mockRejectedValueOnce(new Error('push down'));
    await expect(run()).resolves.toEqual({ notified: 4 });
    expect(notifyMock).toHaveBeenCalledTimes(5);
    expect(updates()).toHaveLength(1);
    err.mockRestore();
  });

  it.each([
    ['notify threw', () => notifyMock.mockRejectedValue(new Error('push down'))],
    ['no row landed', () => notifyMock.mockResolvedValue({ shouldAlsoSendMail: true, inserted: false })],
  ])('no reminder landed (%s): the stamp is released for the next sweep, no mail', async (_label, arrange) => {
    const err = vi.spyOn(console, 'error').mockImplementation(() => {});
    arrange();
    await expect(run()).resolves.toEqual({ notified: 0 });
    const [, release, ...extra] = updates();
    expect(extra).toEqual([]);
    expect(release!.payload).toEqual({ player_evening_reminder_sent_at: null });
    expect(release!.filters).toEqual([
      { op: 'eq', column: 'id', value: GAME_ID },
      { op: 'eq', column: 'player_evening_reminder_sent_at', value: new Date(NOW).toISOString() },
    ]);
    expect(mailMock).not.toHaveBeenCalled();
    err.mockRestore();
  });

  it.each([
    ['the list', () => (db.rosterError = true), 'connection reset'],
    ['the tees', () => (db.teesError = true), 'tees down'],
  ])('a failed read of %s throws, so the sweep counts it, and nothing is claimed', async (_label, arrange, message) => {
    arrange();
    await expect(run()).rejects.toThrow(message);
    expect(updates()).toEqual([]);
  });

  it('a failed claim throws and sends nothing', async () => {
    db.claimError = true;
    await expect(run()).rejects.toThrow('boom');
    expect(notifyMock).not.toHaveBeenCalled();
  });
});
