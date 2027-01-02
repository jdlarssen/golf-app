// @vitest-environment node
import { describe, it, expect, vi, beforeEach } from 'vitest';
import {
  createAdminClientMock,
  type QueryOp,
  type QueryResponse,
} from '@/lib/supabase/testing/adminClientMock';

/**
 * Type A (#1891): purre-kjernen — hvem den treffer, hva den melder tilbake, og
 * hva den skriver.
 *
 * Fila er den FØRSTE testdekningen purringen har hatt: logikken bodde i
 * server-action-en `remindUnsubmittedPlayers`, som aldri fikk egne tester
 * (kontrakten trodde det fantes en `actions.test.ts` — den gjør ikke det).
 *
 * Det denne fila bevisst IKKE re-asserterer: selve mål-predikatet
 * (`selectDeliveryReminderTargets`) og hull-tellingen per segment
 * (`holeCountForRange`) har egne Type A-suiter. Her testes at kjernen KOBLER
 * dem riktig — riktig `expectedHoles` inn, riktig søsken-sett inn, riktig
 * utvalg ut — og alt som bare finnes her: `lastRemindedAt`, de to
 * blokkerings-grunnene, og stemplingen.
 */

type PlayerRow = {
  user_id: string;
  team_number: number | null;
  course_handicap?: number | null;
  tee_gender?: string;
  submitted_at: string | null;
  withdrawn_at: string | null;
  deliver_reminder_sent_at: string | null;
  users: {
    email: string | null;
    name: string | null;
    locale: string | null;
    is_guest: boolean;
  } | null;
};

type GameRow = {
  id: string;
  name: string;
  status: string;
  game_mode: string;
  hole_from: number;
  hole_to: number;
  tournament_id: string | null;
  scheduled_tee_off_at: string | null;
  created_at: string | null;
  source_game_id: string | null;
  is_round_card: boolean;
  course_id?: string;
  mode_config?: object;
};

const GAME_ID = 'spill-1';

/** Databasen kjernen ser. Hver test overstyrer de feltene den bryr seg om. */
let db: {
  game: GameRow | null;
  players: PlayerRow[];
  scores: { user_id: string; hole_number: number; strokes?: number }[];
  back9Hosts: {
    id: string;
    scheduled_tee_off_at: string | null;
    created_at: string | null;
  }[];
  undeliveredSiblings: { user_id: string }[];
  /** #3174: the matches that read the round's strokes, and who is in them. */
  matches: ReadingMatch[];
  /** Svaret stemplingen får. Byttes av testen som beviser 0-rader-loggingen. */
  stamp: QueryResponse;
  /** Settes for å bevise at en DB-feil bobler opp som et kast, ikke som `ok`. */
  gameLookupThrows: boolean;
  /** Audit 2026-11-20: reads that answer with `error` instead of throwing. */
  readError: 'game' | 'players' | 'scores' | 'course' | null;
};

const READ_ERROR = { data: null, error: { message: 'read failed' } };

function player(
  user_id: string,
  overrides: Partial<Omit<PlayerRow, 'user_id'>> = {},
): PlayerRow {
  return {
    user_id,
    team_number: null,
    submitted_at: null,
    withdrawn_at: null,
    deliver_reminder_sent_at: null,
    users: {
      email: `${user_id}@example.test`,
      name: user_id,
      locale: 'no',
      is_guest: false,
    },
    ...overrides,
  };
}

/** `count` registrerte hull for spilleren, fra hull 1 — én rad per hull, som i `scores`. */
function holes(user_id: string, count: number) {
  return Array.from({ length: count }, (_, i) => ({ user_id, hole_number: i + 1 }));
}

function respond(op: QueryOp): QueryResponse {
  const value = (column: string) =>
    op.filters.find((f) => f.column === column)?.value;

  if (op.table === 'games' && op.single) {
    if (db.gameLookupThrows) throw new Error('connection reset');
    if (db.readError === 'game') return READ_ERROR;
    if (value('id') === MATCH.id) return { data: MATCH };
    return { data: value('id') === GAME_ID ? db.game : null };
  }
  if (op.table === 'games' && op.filters.some((f) => f.column === 'source_game_id' && f.op === 'in')) return { data: db.matches };
  // Eneste andre games-spørring er #1466-oppslaget etter back9-verter.
  if (op.table === 'games') return { data: db.back9Hosts };
  // Serves the page window like PostgREST does, capped at 1 000 rows (#1894).
  if (op.table === 'scores') {
    if (db.readError === 'scores') return READ_ERROR;
    const [from, to] = op.range ?? [0, db.scores.length];
    return { data: db.scores.slice(from, Math.min(to + 1, from + 1000)) };
  }
  if (op.table === 'course_holes') return db.readError === 'course' ? READ_ERROR : { data: COURSE };
  if (op.table === 'game_players' && op.kind === 'update') return db.stamp;
  // Søsken-oppslaget filtrerer på `in game_id`; spillerlista på `eq game_id`.
  if (op.filters.some((f) => f.column === 'game_id' && f.op === 'in')) {
    return { data: db.undeliveredSiblings };
  }
  if (op.table === 'game_players') {
    const match = db.matches.find((m) => m.id === value('game_id'));
    if (match) return { data: match.game_players };
    return db.readError === 'players' ? READ_ERROR : { data: db.players };
  }
  throw new Error(`uventet spørring: ${op.kind} ${op.table}`);
}

/** 18 holes of par 4, for the tests where the result of a match counts. */
const COURSE = Array.from({ length: 18 }, (_, i) => ({
  hole_number: i + 1,
  par_mens: 4,
  par_ladies: 4,
  par_juniors: 4,
  stroke_index: i + 1,
}));

/** #3174: a match that reads the round, delivered there. */
const MATCH = { id: 'match-1', name: 'Singel 1', status: 'active', game_mode: 'singles_matchplay', hole_from: 1, hole_to: 18, source_game_id: GAME_ID };

const fake = createAdminClientMock({ respond: (op) => respond(op) });

vi.mock('@/lib/supabase/admin', () => ({
  getAdminClient: () => fake.client,
}));
vi.mock('@/lib/notifications/deliveryReminder', () => ({
  sendDeliveryReminder: vi.fn(),
}));

import { sendDeliveryReminder } from '@/lib/notifications/deliveryReminder';
import { previewReminder, sendReminders } from './remindUnsubmitted';
import type { ReadingMatch } from './decidedMatch';

const reminderMock = vi.mocked(sendDeliveryReminder);

/** Brukerne som faktisk fikk en påminnelse, i rekkefølge. */
function remindedUserIds() {
  return reminderMock.mock.calls.map((c) => c[0].player.userId);
}

/** Update-spørringene kjernen sendte. Tom = ingenting ble skrevet. */
function writes() {
  return fake.ops.filter((op) => op.kind === 'update');
}

beforeEach(() => {
  vi.clearAllMocks();
  // clearAllMocks keeps an implementation a test set; a reminder one test made
  // fail must not fail the next test's sends.
  reminderMock.mockReset();
  fake.reset();
  db = {
    game: {
      id: GAME_ID,
      name: 'Tirsdagsrunden',
      status: 'active',
      game_mode: 'stableford',
      hole_from: 1,
      hole_to: 18,
      tournament_id: null,
      scheduled_tee_off_at: '2026-09-02T08:00:00+00:00',
      created_at: '2026-09-01T18:00:00+00:00',
      source_game_id: null,
      is_round_card: false,
    },
    players: [
      player('ferdig'),
      player('levert', { submitted_at: '2026-09-02T13:00:00+00:00' }),
      player('midt-i'),
      player('trukket', { withdrawn_at: '2026-09-02T09:00:00+00:00' }),
      player('gjest', {
        users: {
          email: 'gjest@example.test',
          name: 'Gjest',
          locale: 'no',
          is_guest: true,
        },
      }),
    ],
    scores: [
      ...holes('ferdig', 18),
      ...holes('levert', 18),
      ...holes('midt-i', 12),
      ...holes('trukket', 18),
      ...holes('gjest', 18),
    ],
    back9Hosts: [],
    undeliveredSiblings: [],
    matches: [],
    stamp: { data: [] },
    gameLookupThrows: false,
    readError: null,
  };
});

describe('previewReminder — blokkeringer', () => {
  it('ukjent spill svarer not_found, og leser ingenting mer', async () => {
    db.game = null;

    await expect(previewReminder('finnes-ikke')).resolves.toEqual({
      ok: false,
      reason: 'not_found',
    });
    // Negativt bevis: spillere og scores hentes aldri for et spill som ikke finnes.
    expect(fake.ops.map((op) => op.table)).toEqual(['games']);
  });

  it.each(['finished', 'setup', 'cancelled'])(
    'status %s svarer not_active, og leser ingenting mer',
    async (status) => {
      db.game = { ...db.game!, status };

      await expect(previewReminder(GAME_ID)).resolves.toEqual({
        ok: false,
        reason: 'not_active',
      });
      expect(fake.ops.map((op) => op.table)).toEqual(['games']);
    },
  );
});

describe('previewReminder — antall', () => {
  it('teller kun de som er ferdige uten å ha levert', async () => {
    // levert / midt-i / trukket / gjest faller alle bort — én igjen.
    await expect(previewReminder(GAME_ID)).resolves.toEqual({
      ok: true,
      targets: 1,
      // #2041: statussidens ⚠️ leser nøyaktig disse id-ene.
      targetUserIds: ['ferdig'],
      // #1933: the finished guest is counted as a guest, not as unfinished.
      unremindable: { unfinished: 1, guests: 1, guestsAlone: 0, splitDay: 0 },
      lastRemindedAt: null,
      holes: { total: 18, byUser: { ferdig: 18, 'midt-i': 12, gjest: 18 }, shortCards: [] },
    });
  });

  it('#3174: en gjest på et lag med bare gjester telles for seg', async () => {
    db.game = { ...db.game!, game_mode: 'texas_scramble' };
    db.players = db.players.map((p) => ({ ...p, team_number: p.user_id === 'gjest' ? 2 : 1 }));
    await expect(previewReminder(GAME_ID)).resolves.toMatchObject({ unremindable: { guests: 0, guestsAlone: 1 } });
  });

  it('et front9-spill er «ferdig» ved 9 hull, ikke 18 (#1441)', async () => {
    db.game = { ...db.game!, hole_from: 1, hole_to: 9 };
    db.scores = [...holes('ferdig', 9), ...holes('midt-i', 4)];

    const result = await previewReminder(GAME_ID);

    expect(result).toMatchObject({ ok: true, targets: 1 });
  });

  it('teller en ferdig spiller hvis hull ligger forbi rad-taket (#2050)', async () => {
    // 59 × 17 = 1 003 rader først, så «ferdig» sine 18 hull på side 2.
    const field = Array.from({ length: 59 }, (_, i) => `midt-i-${i}`);
    db.players = [...field.map((id) => player(id)), player('ferdig')];
    db.scores = [...field.flatMap((id) => holes(id, 17)), ...holes('ferdig', 18)];

    await expect(previewReminder(GAME_ID)).resolves.toMatchObject({
      ok: true,
      targets: 1,
      targetUserIds: ['ferdig'],
    });
  });

  it('svarer 0 uten å feile når ingen er ferdige', async () => {
    db.scores = holes('ferdig', 3);

    await expect(previewReminder(GAME_ID)).resolves.toMatchObject({
      ok: true,
      targets: 0,
    });
  });
});

// How many holes the players without a card have entered, for the finish pages.
describe('previewReminder: holes', () => {
  const holesOf = async () => {
    const preview = await previewReminder(GAME_ID);
    if (!preview.ok) throw new Error(preview.reason);
    return preview.holes;
  };

  it('counts them for the players without a card, and only for them', async () => {
    const at = '2026-12-26T12:00:00Z';
    db.players = [
      player('even'),
      player('tuva'),
      player('jon', { submitted_at: at }),
      player('per', { withdrawn_at: at }),
    ];
    db.scores = [...holes('even', 13), ...holes('jon', 18), ...holes('per', 4)];
    expect(await holesOf()).toEqual({ total: 18, byUser: { even: 13, tuva: 0 }, shortCards: [] });
  });

  it('names a delivered card that lacks holes, not a full one or a withdrawn player', async () => {
    const submitted_at = '2026-12-26T12:00:00Z';
    db.players = [
      player('kari', { submitted_at }),
      player('ola', { submitted_at }),
      player('per', { submitted_at, withdrawn_at: submitted_at }),
    ];
    db.scores = [...holes('kari', 17), ...holes('ola', 18), ...holes('per', 4)];
    expect(await holesOf()).toEqual({ total: 18, byUser: {}, shortCards: ['kari'] });
  });

  it('counts the round\'s own holes in a nine-hole round', async () => {
    db.game = { ...db.game!, hole_from: 10, hole_to: 18 };
    db.players = [player('even')];
    // Rows 1-13: only 10-13 are in this round.
    db.scores = holes('even', 13);
    expect(await holesOf()).toEqual({ total: 9, byUser: { even: 4 }, shortCards: [] });
  });

  it('counts the team\'s holes for a teammate where the team shares the ball', async () => {
    db.game = { ...db.game!, game_mode: 'texas_scramble' };
    db.players = [player('aksel', { team_number: 1 }), player('even', { team_number: 1 })];
    db.scores = holes('aksel', 13);
    expect(await holesOf()).toEqual({ total: 18, byUser: { aksel: 13, even: 13 }, shortCards: [] });
  });

  it('finds the holes past the first 1 000 rows', async () => {
    const others = Array.from({ length: 60 }, (_, i) => `p${i}`);
    db.players = [...others.map((id) => player(id)), player('even')];
    db.scores = [...others.flatMap((id) => holes(id, 18)), ...holes('even', 13)];
    expect((await holesOf())?.byUser.even).toBe(13);
  });

  it('gives a cup match the numbers of the round it reads, and none when that is finished', async () => {
    db.players = [player('even')];
    db.scores = holes('even', 13);
    expect(await previewReminder(MATCH.id)).toMatchObject({ ok: true, holes: { total: 18, byUser: { even: 13 } } });
    db.game = { ...db.game!, status: 'finished' };
    expect(await previewReminder(MATCH.id)).toEqual({ ok: false, reason: 'not_active' });
  });
});

/**
 * A match is over when one side leads by more holes than are left. The players
 * go in then, so the holes after that are not missing.
 */
describe('a match won before the last hole', () => {
  const submitted_at = '2026-09-02T13:00:00+00:00';
  const rows = (user_id: string, count: number, strokes: number) =>
    holes(user_id, count).map((row) => ({ ...row, strokes }));
  /** Holes 1 to `count`; Ola wins the first `won`, and the rest are halved. */
  const played = (count: number, won: number) => [
    ...rows('ola', count, 4),
    ...rows('kari', count, 4).map((row) => ({ ...row, strokes: row.hole_number <= won ? 5 : 4 })),
  ];

  beforeEach(() => {
    db.game = { ...db.game!, game_mode: 'singles_matchplay', course_id: 'bane-1', mode_config: { kind: 'singles_matchplay', team_size: 1, teams_count: 2, allowance_pct: 100 } };
    db.players = [
      player('ola', { team_number: 1, course_handicap: 0, tee_gender: 'mens' }),
      player('kari', { team_number: 2, course_handicap: 0, tee_gender: 'mens' }),
    ];
    db.scores = played(14, 5);
  });

  it('has both as finished: they can be reminded, and nothing is said about holes', async () => {
    await expect(previewReminder(GAME_ID)).resolves.toMatchObject({
      targetUserIds: ['ola', 'kari'],
      unremindable: { unfinished: 0, guests: 0, splitDay: 0 },
      holes: { total: 18, byUser: {}, shortCards: [] },
    });
    await expect(sendReminders(GAME_ID)).resolves.toEqual({ ok: true, reminded: 2 });
    expect(remindedUserIds()).toEqual(['ola', 'kari']);
  });

  it('still leaves out the one who has delivered, and does not call that card short', async () => {
    db.players[0] = { ...db.players[0]!, submitted_at };
    await expect(previewReminder(GAME_ID)).resolves.toMatchObject({
      targetUserIds: ['kari'],
      holes: { byUser: {}, shortCards: [] },
    });
  });

  it('is still being played when the lead is not bigger than the holes left', async () => {
    db.scores = played(14, 4);
    await expect(previewReminder(GAME_ID)).resolves.toMatchObject({
      targetUserIds: [],
      unremindable: { unfinished: 2 },
      holes: { byUser: { ola: 14, kari: 14 } },
    });
  });

  it('does not read the result when every card is full', async () => {
    db.scores = played(18, 5);
    await expect(previewReminder(GAME_ID)).resolves.toMatchObject({ targetUserIds: ['ola', 'kari'] });
    expect(fake.ops.map((op) => op.table)).not.toContain('course_holes');
  });

  // The holes are only an extra here: without the result the reminder still goes out.
  it('counts as not decided when the result cannot be read, and the reminder still works', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    db.readError = 'course';
    db.scores = [...rows('ola', 18, 4), ...rows('kari', 14, 4)];
    await expect(previewReminder(GAME_ID)).resolves.toMatchObject({
      targetUserIds: ['ola'],
      unremindable: { unfinished: 1 },
      holes: { byUser: { ola: 18, kari: 14 } },
    });
    await expect(sendReminders(GAME_ID)).resolves.toEqual({ ok: true, reminded: 1 });
    expect(log).toHaveBeenCalledWith(expect.stringContaining('result of the match'), expect.anything());
    log.mockRestore();
  });

  it('asks only about a match: a stableford round with 14 holes is not finished', async () => {
    db.game = { ...db.game!, game_mode: 'stableford' };
    await expect(previewReminder(GAME_ID)).resolves.toMatchObject({ targetUserIds: [] });
    expect(fake.ops.map((op) => op.table)).not.toContain('course_holes');
  });
});

/** #3174: the round card of a cup counts strokes, and the matches read it. */
describe('a round card where the matches are won before the last hole', () => {
  const singles = (one: string, two: string) =>
    ({
      id: `${one}-${two}`,
      game_mode: 'singles_matchplay',
      mode_config: { kind: 'singles_matchplay', team_size: 1, teams_count: 2, allowance_pct: 100 },
      course_id: 'bane-1',
      hole_from: 1,
      hole_to: 18,
      source_game_id: GAME_ID,
      game_players: [one, two].map((id, i) => player(id, { team_number: i + 1, course_handicap: 0, tee_gender: 'mens' })),
    }) as unknown as ReadingMatch;

  beforeEach(() => {
    db.game = { ...db.game!, game_mode: 'solo_strokeplay', tournament_id: 'cup-1', is_round_card: true, course_id: 'bane-1' };
    db.players = [player('ola'), player('kari'), player('trukket', { withdrawn_at: '2026-09-02T09:00:00+00:00' })];
    db.scores = ['ola', 'kari'].flatMap((id) =>
      holes(id, 14).map((row) => ({ ...row, strokes: id === 'kari' && row.hole_number <= 5 ? 5 : 4 })),
    );
    db.matches = [singles('ola', 'kari')];
  });

  it('can be reminded about, and nothing is said about holes', async () => {
    await expect(previewReminder(GAME_ID)).resolves.toMatchObject({
      targetUserIds: ['ola', 'kari'],
      unremindable: { unfinished: 0 },
      holes: { byUser: {}, shortCards: [] },
    });
  });

  it('needs the full cards when someone on it is in no match', async () => {
    db.players.push(player('per'));
    await expect(previewReminder(GAME_ID)).resolves.toMatchObject({
      targetUserIds: [],
      holes: { byUser: { ola: 14, kari: 14, per: 0 } },
    });
  });
});

describe('previewReminder — lastRemindedAt', () => {
  it('er null når ingen har fått purring', async () => {
    await expect(previewReminder(GAME_ID)).resolves.toMatchObject({
      lastRemindedAt: null,
    });
  });

  it('er det seneste stemplet — også fra en som siden leverte', async () => {
    // Den som leverte ble purret SIST. «Sist purret» handler om purringen, ikke
    // om hvem som fortsatt mangler, så det stemplet er fasiten.
    db.players = [
      player('ferdig', { deliver_reminder_sent_at: '2026-09-02T10:00:00+00:00' }),
      player('levert', {
        submitted_at: '2026-09-02T13:00:00+00:00',
        deliver_reminder_sent_at: '2026-09-02T12:30:00+00:00',
      }),
      player('midt-i'),
    ];

    await expect(previewReminder(GAME_ID)).resolves.toMatchObject({
      lastRemindedAt: '2026-09-02T12:30:00+00:00',
    });
  });

  it('sammenligner som tidspunkt, ikke som streng', async () => {
    // Postgres klipper etterfølgende nuller i sekundbrøken, så to stempler kan
    // ha ulik lengde. Her er det KORTESTE det seneste.
    db.players = [
      player('a', { deliver_reminder_sent_at: '2026-09-02T09:59:59.987654+00:00' }),
      player('b', { deliver_reminder_sent_at: '2026-09-02T10:00:00.5+00:00' }),
    ];

    await expect(previewReminder(GAME_ID)).resolves.toMatchObject({
      lastRemindedAt: '2026-09-02T10:00:00.5+00:00',
    });
  });
});

describe('sendReminders — blokkeringer', () => {
  it.each([
    ['ukjent spill', null, 'not_found'],
    ['ferdigspilt runde', 'finished', 'not_active'],
  ] as const)('%s: svarer %s uten å sende eller skrive', async (_label, status, reason) => {
    db.game = status === null ? null : { ...db.game!, status };

    await expect(sendReminders(GAME_ID)).resolves.toEqual({ ok: false, reason });
    // Negativt bevis: ingen mail, ingen stempling.
    expect(reminderMock).not.toHaveBeenCalled();
    expect(writes()).toEqual([]);
  });
});

describe('sendReminders — sending', () => {
  it('sender kun til målene, med spillets identitet', async () => {
    const result = await sendReminders(GAME_ID);

    expect(result).toEqual({ ok: true, reminded: 1 });
    expect(remindedUserIds()).toEqual(['ferdig']);
    expect(reminderMock.mock.calls[0][0]).toMatchObject({
      player: { userId: 'ferdig', email: 'ferdig@example.test', locale: 'no' },
      game: { id: GAME_ID, name: 'Tirsdagsrunden' },
    });
  });

  it('teller bare dem som fikk varselet når én påminnelse feiler', async () => {
    db.players = [player('a'), player('b'), player('c')];
    db.scores = [...holes('a', 18), ...holes('b', 18), ...holes('c', 18)];
    reminderMock.mockImplementation(async (opts) => {
      if (opts.player.userId === 'b') throw new Error('SMTP nede');
      return true;
    });

    // Best-effort: én død adresse skal hverken stoppe de andre eller gjøre
    // hele purringen til en feil.
    await expect(sendReminders(GAME_ID)).resolves.toEqual({
      ok: true,
      reminded: 2,
    });
    expect(remindedUserIds()).toEqual(['a', 'b', 'c']);
  });

  it('kaster når ingen av varslene kom inn, så svaret ikke er «purret»', async () => {
    reminderMock.mockResolvedValue(false);

    await expect(sendReminders(GAME_ID)).rejects.toThrow('no reminder landed');
    expect(writes()).toEqual([]);
  });
});

describe('sendReminders — lagkort i én-ball-format (#2017)', () => {
  it('lagkameraten i et scramble blir purre-mål når lagkortet er ført', async () => {
    // Kapteinen (lex-min) eier alle lagets rader; lagkameraten har null egne.
    // Lag 2 er ikke ferdig og skal ikke med.
    db.game = { ...db.game!, game_mode: 'texas_scramble' };
    db.players = [
      player('kaptein', { team_number: 1 }),
      player('makker', { team_number: 1 }),
      player('lag2-a', { team_number: 2 }),
      player('lag2-b', { team_number: 2 }),
    ];
    db.scores = [...holes('kaptein', 18), ...holes('lag2-a', 11)];

    await expect(sendReminders(GAME_ID)).resolves.toEqual({
      ok: true,
      reminded: 2,
    });
    expect(remindedUserIds()).toEqual(['kaptein', 'makker']);
  });
});

describe('sendReminders — stempling', () => {
  it('stempler deliver_reminder_sent_at på nøyaktig målene', async () => {
    db.players = [player('a'), player('b'), player('midt-i')];
    db.scores = [...holes('a', 18), ...holes('b', 18), ...holes('midt-i', 9)];
    db.stamp = { data: [{ user_id: 'a' }, { user_id: 'b' }] };

    await sendReminders(GAME_ID);

    const [stamp, ...extra] = writes();
    expect(extra).toEqual([]);
    expect(stamp.table).toBe('game_players');
    expect(Object.keys(stamp.payload ?? {})).toEqual(['deliver_reminder_sent_at']);
    expect(stamp.filters).toEqual([
      { op: 'eq', column: 'game_id', value: GAME_ID },
      { op: 'in', column: 'user_id', value: ['a', 'b'] },
    ]);
  });

  it('stempler ikke et kort der påminnelsen ikke kom inn, så sveipen kan prøve igjen', async () => {
    db.players = [player('a'), player('b')];
    db.scores = [...holes('a', 18), ...holes('b', 18)];
    db.stamp = { data: [{ user_id: 'a' }] };
    reminderMock.mockImplementation(async (opts) => opts.player.userId !== 'b');

    await sendReminders(GAME_ID);

    const [stamp, ...extra] = writes();
    expect(extra).toEqual([]);
    expect(stamp.filters).toEqual([
      { op: 'eq', column: 'game_id', value: GAME_ID },
      { op: 'in', column: 'user_id', value: ['a'] },
    ]);
  });

  it('skriver ingenting når ingen skal purres', async () => {
    db.scores = holes('midt-i', 9);

    await expect(sendReminders(GAME_ID)).resolves.toEqual({
      ok: true,
      reminded: 0,
    });
    expect(reminderMock).not.toHaveBeenCalled();
    expect(writes()).toEqual([]);
  });

  it('logger en stempling som traff færre rader enn mål — men lyver ikke', async () => {
    // AGENTS trap 2: PostgREST svarer error == null på en update som traff 0
    // rader. Vi kaster ikke: mailene er allerede ute, og en feil her ville
    // fått arrangøren til å purre en gang til.
    db.stamp = { data: [] };
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});

    await expect(sendReminders(GAME_ID)).resolves.toEqual({
      ok: true,
      reminded: 1,
    });
    expect(errorSpy).toHaveBeenCalledWith(
      '[remindUnsubmittedPlayers] stamped 0/1 deliver_reminder_sent_at rows',
      null,
    );
  });
});

describe('a match that reads a round (#3174)', () => {
  it('reminds on the round, and only who has not delivered there', async () => {
    db.stamp = { data: [{ user_id: 'ferdig' }] };
    await expect(sendReminders(MATCH.id)).resolves.toEqual({ ok: true, reminded: 1 });
    expect(remindedUserIds()).toEqual(['ferdig']);
    expect(reminderMock.mock.calls[0][0].game.id).toBe(GAME_ID);
    expect(writes()[0].filters).toContainEqual(expect.objectContaining({ column: 'game_id', value: GAME_ID }));
  });

  it('reminds nobody when the round is finished: no card can be delivered', async () => {
    db.game = { ...db.game!, status: 'finished' };
    await expect(sendReminders(MATCH.id)).resolves.toEqual({ ok: false, reason: 'not_active' });
    expect(remindedUserIds()).toEqual([]);
  });
});

describe('sendReminders — split-dag (#1466)', () => {
  beforeEach(() => {
    db.game = { ...db.game!, hole_from: 1, hole_to: 9, tournament_id: 'cup-1' };
    db.players = [player('begge-halvdeler'), player('kun-front9')];
    db.scores = [...holes('begge-halvdeler', 9), ...holes('kun-front9', 9)];
  });

  it('purrer ikke en spiller med ulevert back9-søsken samme dag', async () => {
    db.back9Hosts = [
      // Samme Oslo-dag som front9-verten (08:00Z → 10:00 lokal 2. september).
      { id: 'back9-samme-dag', scheduled_tee_off_at: '2026-09-02T12:00:00+00:00', created_at: null },
      // Dag 2 av samme cup — skal ikke konsulteres (#1449).
      { id: 'back9-dagen-etter', scheduled_tee_off_at: '2026-09-03T12:00:00+00:00', created_at: null },
    ];
    db.undeliveredSiblings = [{ user_id: 'begge-halvdeler' }];

    await expect(sendReminders(GAME_ID)).resolves.toEqual({
      ok: true,
      reminded: 1,
    });
    expect(remindedUserIds()).toEqual(['kun-front9']);

    // Søsken-oppslaget så KUN på dagens back9-vert.
    const siblingLookup = fake.ops.find((op) =>
      op.filters.some((f) => f.column === 'game_id' && f.op === 'in'),
    );
    expect(siblingLookup?.filters[0].value).toEqual(['back9-samme-dag']);
  });

  it('#1933: forhåndsvisningen teller søsken-spilleren som delt dag', async () => {
    db.back9Hosts = [
      { id: 'back9-samme-dag', scheduled_tee_off_at: '2026-09-02T12:00:00+00:00', created_at: null },
    ];
    db.undeliveredSiblings = [{ user_id: 'begge-halvdeler' }];

    await expect(previewReminder(GAME_ID)).resolves.toMatchObject({
      targets: 1,
      unremindable: { unfinished: 0, guests: 0, guestsAlone: 0, splitDay: 1 },
    });
  });

  it('spør ikke etter søsken i det hele tatt for et vanlig 18-hulls spill', async () => {
    db.game = { ...db.game!, hole_from: 1, hole_to: 18, tournament_id: 'cup-1' };
    db.scores = [...holes('begge-halvdeler', 18), ...holes('kun-front9', 18)];

    await sendReminders(GAME_ID);

    // Negativt bevis: kun spill-oppslaget, spillere, scores og stemplingen.
    // Spillere og scores hentes samtidig; den sidevise scores-lesingen (#1894)
    // venter først.
    expect(fake.ops.map((op) => `${op.kind} ${op.table}`)).toEqual([
      'select games',
      'select scores',
      'select game_players',
      'update game_players',
    ]);
  });
});

describe('feil fra databasen', () => {
  it('bobler opp som et kast — kalleren avgjør hva brukeren ser', async () => {
    db.gameLookupThrows = true;

    await expect(previewReminder(GAME_ID)).rejects.toThrow('connection reset');
    await expect(sendReminders(GAME_ID)).rejects.toThrow('connection reset');
  });
});

describe('a read that answers with an error (audit 2026-11-20)', () => {
  // A failed read is not «nobody to remind» or «game not found»: the page and
  // the route send it to their error handling instead of a false 0.
  it.each(['game', 'players', 'scores'] as const)(
    'the %s read throws instead of counting 0 targets',
    async (which) => {
      db.readError = which;

      await expect(previewReminder(GAME_ID)).rejects.toThrow();
      await expect(sendReminders(GAME_ID)).rejects.toThrow();
      expect(reminderMock).not.toHaveBeenCalled();
      expect(writes()).toHaveLength(0);
    },
  );
});
