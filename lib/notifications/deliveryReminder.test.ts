// @vitest-environment node
import { describe, it, expect, vi, beforeEach } from 'vitest';
import {
  createAdminClientMock,
  type QueryOp,
  type QueryResponse,
} from '@/lib/supabase/testing/adminClientMock';
import type { GameMode, GameModeConfig } from '@/lib/scoring/modes/types';

/**
 * Type A (#2200 del 2): sveipen for ett spill. Den leser rosteret og slagene,
 * spør mottakerregelen (`lib/games/deliveryReminderSweep.ts`, egen suite),
 * stempler kortene med vinn-raden-kravet og sender én påminnelse per mottaker.
 *
 * Det fila bevisst IKKE re-asserterer: hvem som er mottaker og når et kort er
 * ferdig. Her bevises koblingen: hva som leses, at kravet er atomisk, at bare
 * vunne kort teller, og hva varselet og mailen får med seg.
 */

const GAME = {
  id: 'spill-1',
  name: 'Tirsdagsrunden',
  game_mode: 'stableford' as GameMode,
  mode_config: { kind: 'stableford', team_size: 1 } as GameModeConfig,
  course_id: 'bane-1',
  hole_from: 1,
  hole_to: 18,
  source_game_id: null, is_round_card: false,
  tournament_id: null,
  scheduled_tee_off_at: null,
  created_at: null,
};
const NOW = Date.parse('2026-09-29T12:00:00.000Z');
const OLD = '2026-09-29T11:00:00.000Z';

let db: {
  roster: Record<string, unknown>[];
  rosterError: boolean;
  scores: Record<string, unknown>[];
  /** The ids the claim wins. `null` = every id it asks for. */
  claimable: string[] | null;
};

function member(user_id: string, overrides: Record<string, unknown> = {}) {
  return {
    user_id,
    team_number: null,
    flight_number: 1,
    submitted_at: null,
    withdrawn_at: null,
    deliver_reminder_sent_at: null,
    users: { email: `${user_id}@example.test`, name: user_id, locale: 'no', is_guest: false },
    ...overrides,
  };
}

function card(user_id: string, by: string) {
  return Array.from({ length: 18 }, (_, i) => ({
    user_id,
    hole_number: i + 1,
    strokes: 4,
    entered_by: by,
    updated_at: OLD,
    client_updated_at: OLD,
  }));
}

function respond(op: QueryOp): QueryResponse {
  if (op.table === 'game_players' && op.kind === 'update') {
    const asked = (op.filters.find((f) => f.op === 'in' && f.column === 'user_id')?.value ??
      []) as string[];
    const won = db.claimable == null ? asked : asked.filter((id) => db.claimable!.includes(id));
    return { data: won.map((user_id) => ({ user_id })) };
  }
  if (op.table === 'game_players') {
    return db.rosterError ? { error: { message: 'connection reset' } } : { data: db.roster };
  }
  if (op.table === 'scores') {
    return { data: op.range?.[0] === 0 ? db.scores : [] };
  }
  throw new Error(`uventet spørring: ${op.kind} ${op.table}`);
}

const fake = createAdminClientMock({ respond: (op) => respond(op) });

vi.mock('@/lib/supabase/admin', () => ({
  getAdminClient: () => fake.client,
}));
vi.mock('./notify', () => ({
  notify: vi.fn(async () => ({ shouldAlsoSendMail: true })),
}));
vi.mock('@/lib/mail/deliverReminderNotification', () => ({
  sendDeliverReminderNotification: vi.fn(),
}));

const decidedMock = vi.hoisted(() => vi.fn());
vi.mock('@/lib/games/decidedMatch', () => ({ isDecidedGame: decidedMock }));

const frontMock = vi.hoisted(() => vi.fn());
vi.mock('@/lib/games/segmentCards', () => ({ undeliveredFrontNineCards: frontMock }));

import { notify } from './notify';
import { sendDeliverReminderNotification } from '@/lib/mail/deliverReminderNotification';
import { runDeliveryReminderSweepForGame, sendDeliveryReminder } from './deliveryReminder';

const notifyMock = vi.mocked(notify);
const mailMock = vi.mocked(sendDeliverReminderNotification);

type Matches = Parameters<typeof runDeliveryReminderSweepForGame>[3];
const run = (game = GAME, matches: Matches = []) =>
  runDeliveryReminderSweepForGame(
    fake.client as unknown as Parameters<typeof runDeliveryReminderSweepForGame>[0],
    game,
    NOW,
    matches,
  );
const claims = () => fake.ops.filter((op) => op.kind === 'update');

beforeEach(() => {
  vi.clearAllMocks();
  fake.reset();
  db = {
    roster: [
      member('kari'),
      member('ola'),
      member('gjest', { users: { email: null, name: 'Gjest', locale: 'no', is_guest: true } }),
    ],
    rosterError: false,
    scores: [...card('kari', 'kari'), ...card('ola', 'kari'), ...card('gjest', 'kari')],
    claimable: null,
  };
});

describe('runDeliveryReminderSweepForGame', () => {
  it('føreren av tre kort får én påminnelse, og alle tre kortene stemples i ett krav', async () => {
    await expect(run()).resolves.toEqual({ reminded: 1 });

    expect(notifyMock.mock.calls.map((c) => c[0])).toEqual([
      {
        userId: 'kari',
        kind: 'deliver_reminder',
        payload: {
          game_id: GAME.id,
          game_name: GAME.name,
          others_count: 2,
          // #2759: the inbox row stands until exactly these cards are delivered.
          card_user_ids: ['kari', 'ola', 'gjest'],
        },
      },
    ]);
    const [claim, ...extra] = claims();
    expect(extra).toEqual([]);
    expect(Object.keys(claim.payload ?? {})).toEqual(['deliver_reminder_sent_at']);
    expect(claim.filters).toEqual([
      { op: 'eq', column: 'game_id', value: GAME.id },
      { op: 'in', column: 'user_id', value: ['kari', 'ola', 'gjest'] },
      { op: 'is', column: 'deliver_reminder_sent_at', value: null },
      { op: 'is', column: 'submitted_at', value: null },
      { op: 'is', column: 'withdrawn_at', value: null },
    ]);
    // Off-app: the mail goes too, with the kept-cards wording.
    expect(mailMock).toHaveBeenCalledWith(
      expect.objectContaining({ to: 'kari@example.test', gameId: GAME.id, forKeptCards: true }),
    );
  });

  it('leser bare slag som er ført, med serverens skrivetid', async () => {
    await run();

    const read = fake.ops.find((op) => op.table === 'scores');
    expect(read?.columns).toBe('user_id, hole_number, strokes, entered_by, updated_at, client_updated_at');
    expect(read?.filters).toEqual(
      expect.arrayContaining([
        { op: 'eq', column: 'game_id', value: GAME.id },
        { op: 'not', column: 'strokes', value: null },
      ]),
    );
  });

  it('kjøring nr. 2: en annen kjøring vant kravet, så ingenting sendes', async () => {
    db.claimable = [];

    await expect(run()).resolves.toEqual({ reminded: 0 });
    expect(notifyMock).not.toHaveBeenCalled();
    expect(mailMock).not.toHaveBeenCalled();
  });

  it('kravet vinner bare noen av kortene: others_count teller bare de vunne', async () => {
    db.claimable = ['kari', 'ola'];

    await run();

    expect(notifyMock.mock.calls[0][0]).toMatchObject({
      payload: { others_count: 1, card_user_ids: ['kari', 'ola'] },
    });
  });

  it('en påminnelse om bare eget kort har ingen others_count, og vanlig mail', async () => {
    db.roster = [member('kari')];
    db.scores = card('kari', 'kari');

    await run();

    expect(notifyMock.mock.calls[0][0]).toEqual({
      userId: 'kari',
      kind: 'deliver_reminder',
      payload: { game_id: GAME.id, game_name: GAME.name },
    });
    expect(mailMock).toHaveBeenCalledWith(expect.objectContaining({ forKeptCards: false }));
  });

  it('#3174: kortet for hull 1–9 er ikke fullt: ingen krav og ingen påminnelse for det kortet', async () => {
    frontMock.mockResolvedValueOnce(new Map([['ola', { filled: new Map(), newestAt: 0 }]]));
    const back9 = { ...GAME, hole_from: 10 };
    db.scores = db.scores.filter((row) => (row.hole_number as number) >= 10);
    await expect(run(back9)).resolves.toEqual({ reminded: 1 });
    expect(frontMock).toHaveBeenCalledWith(fake.client, back9);
    expect(claims()[0]!.filters.find((f) => f.op === 'in')?.value).toEqual(['kari', 'gjest']);
  });

  it('ingen kort er ferdige: ingen krav og ingen påminnelse', async () => {
    db.scores = [];

    await expect(run()).resolves.toEqual({ reminded: 0 });
    expect(claims()).toEqual([]);
    expect(notifyMock).not.toHaveBeenCalled();
  });

  // #3174: samme regel som «Avslutt»: en vunnet match er ferdig spilt.
  describe('en match med hull igjen', () => {
    const match = { ...GAME, game_mode: 'singles_matchplay' as const };
    beforeEach(() => {
      db.roster = [member('kari', { team_number: 1 }), member('ola', { team_number: 2 })];
      db.scores = db.scores.filter((row) => row.user_id !== 'gjest' && (row.hole_number as number) <= 14);
    });

    it.each([
      ['avgjort: begge får påminnelsen', true, [['kari'], ['ola']]],
      ['ikke avgjort: ingen', false, []],
    ])('%s', async (_what, decided, cards) => {
      decidedMock.mockResolvedValueOnce(decided);
      await expect(run(match)).resolves.toEqual({ reminded: cards.length });
      expect(decidedMock).toHaveBeenCalledWith(fake.client, match, ['kari', 'ola'], []);
      expect(claims().map((op) => op.filters.find((f) => f.op === 'in')?.value)).toEqual(cards);
    });
  });

  it('#3174: et rundekort spør med dem som fortsatt er på kortet, og med matchene som leser det', async () => {
    const roundCard = { ...GAME, game_mode: 'solo_strokeplay' as const, is_round_card: true };
    const matches = [{ id: 'match-1' }] as unknown as Matches;
    db.roster = [member('kari'), member('ola'), member('per', { withdrawn_at: OLD })];
    db.scores = db.scores.filter((row) => row.user_id !== 'gjest' && (row.hole_number as number) <= 14);
    decidedMock.mockResolvedValueOnce(true);

    // Kari kept both cards, but only the owner can deliver one with empty holes.
    await expect(run(roundCard, matches)).resolves.toEqual({ reminded: 2 });

    expect(decidedMock).toHaveBeenCalledWith(fake.client, roundCard, ['kari', 'ola'], matches);
    expect(claims().map((op) => op.filters.find((f) => f.op === 'in')?.value)).toEqual([['kari'], ['ola']]);
  });

  it('et fullt kort i en avgjort match venter ikke på et kort med hull igjen', async () => {
    const match = { ...GAME, game_mode: 'singles_matchplay' as const };
    const at = (minutes: number) => new Date(NOW - minutes * 60_000).toISOString();
    db.roster = [member('kari', { team_number: 1 }), member('ola', { team_number: 2 })];
    db.scores = [
      ...card('kari', 'kari').map((row) => ({ ...row, updated_at: at(20) })),
      ...card('ola', 'ola').slice(0, 14).map((row) => ({ ...row, updated_at: at(20) })),
    ];
    decidedMock.mockResolvedValue(true);
    await expect(run(match)).resolves.toEqual({ reminded: 1 });
    expect(claims()[0]!.filters.find((f) => f.op === 'in')?.value).toEqual(['kari']);
    decidedMock.mockReset();
  });

  it('regner ikke ut resultatet når svaret ikke endrer noe: alle kort er fulle', async () => {
    await run();
    expect(decidedMock).not.toHaveBeenCalled();
  });

  it('varselet kom ikke inn: stempelet ryddes, så neste sveip prøver igjen', async () => {
    notifyMock.mockResolvedValueOnce({ shouldAlsoSendMail: true, inserted: false });

    await expect(run()).resolves.toEqual({ reminded: 0 });

    const [, release, ...extra] = claims();
    expect(extra).toEqual([]);
    expect(release.payload).toEqual({ deliver_reminder_sent_at: null });
    // Only this run's own stamp, on the cards it won.
    expect(release.filters).toEqual([
      { op: 'eq', column: 'game_id', value: GAME.id },
      { op: 'in', column: 'user_id', value: ['kari', 'ola', 'gjest'] },
      { op: 'eq', column: 'deliver_reminder_sent_at', value: new Date(NOW).toISOString() },
    ]);
    expect(mailMock).not.toHaveBeenCalled();
  });

  it('en feilet lesing av rosteret kaster, så ruta logger spillet', async () => {
    db.rosterError = true;

    await expect(run()).rejects.toThrow();
    expect(claims()).toEqual([]);
  });
});

// #2814: et kort føreren har overlevert i en simulatorliga, har føreren som
// markør. Det er eierens kort å levere, så påminnelsen går til eieren.
describe('runDeliveryReminderSweepForGame: overlevert kort (#2814)', () => {
  it('leser markøren og purrer eieren, ikke den som førte kortet', async () => {
    db.roster = [
      member('kari', { submitted_at: OLD, marker_user_id: 'ola' }),
      member('ola', { marker_user_id: 'kari' }),
    ];
    db.scores = [...card('kari', 'kari'), ...card('ola', 'kari')];

    await run();

    const rosterRead = fake.ops.find((op) => op.table === 'game_players' && op.kind === 'select');
    expect({
      readsMarker: String(rosterRead?.columns ?? '').includes('marker_user_id'),
      reminded: notifyMock.mock.calls.map((c) => (c[0] as { userId: string }).userId),
    }).toEqual({ readsMarker: true, reminded: ['ola'] });
  });
});

// #2814: overleveringen stempler bare kortene der varselet kom inn.
describe('sendDeliveryReminder: svaret', () => {
  const send = () =>
    sendDeliveryReminder({
      player: { userId: 'ola', email: null, name: 'Ola', locale: 'no' },
      game: { id: GAME.id, name: GAME.name },
      logPrefix: 'test',
      markerName: 'Kari',
    });

  it('er true når varselet kom inn', async () => {
    notifyMock.mockResolvedValueOnce({ shouldAlsoSendMail: false, inserted: true });
    await expect(send()).resolves.toBe(true);
  });

  it('er false når raden ikke kom inn', async () => {
    notifyMock.mockResolvedValueOnce({ shouldAlsoSendMail: false, inserted: false });
    await expect(send()).resolves.toBe(false);
  });

  it('er false når varslingen kaster', async () => {
    notifyMock.mockRejectedValueOnce(new Error('connection reset'));
    await expect(send()).resolves.toBe(false);
  });
});
