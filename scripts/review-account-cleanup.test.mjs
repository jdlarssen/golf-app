// @vitest-environment node
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

import { cleanupLines, deleteOwned, isUnclaimedGuest, loadCleanup, NO_ACCOUNT, ok, planCleanup, turnOffRareShots } from './review-account-cleanup.mjs';

/**
 * Type A (#3041): which rows the reset of a review account may delete, when it
 * stops, and that «share rare shots» is off afterwards. The stand-in below keeps
 * rows in memory and applies the filters, so a lost filter turns a test red. The
 * queries themselves are tried against staging with `--vis`.
 */

const REVIEW = 'review';
const SAM = 'sam';
const WITH_OTHERS = 'andre enn kontrolløren, demo-spilleren og gjester er med eller invitert';

const game = (id, over = {}) => ({
  id,
  name: `Runde ${id}`,
  status: 'active',
  created_by: REVIEW,
  tournament_id: null,
  league_round_id: null,
  source_game_id: null,
  ...over,
});
const row = (id, over = {}) => ({ id, name: id, status: 'active', created_by: REVIEW, ...over });
const ids = (rows) => rows.map((r) => r.id);

const TABLES = [
  'games',
  'tournaments',
  'leagues',
  'league_rounds',
  'game_players',
  'game_registration_requests',
  'tournament_participants',
  'league_players',
  'invitations',
  'users',
  'course_position_reports',
  'notification_preferences',
  'notifications',
];
const USERS = [
  { id: REVIEW, name: 'Alex Reviewer', is_admin: false, is_guest: false, email: 'review@example.test' },
  { id: SAM, is_guest: false, email: 'sam@example.test' },
  { id: 'kari', is_guest: false, email: 'kari@example.test' },
  { id: 'guest', is_guest: true, email: 'gjest+1@Guest.tornygolf.no' },
  { id: 'nina', is_guest: true, email: 'nina@example.test' },
  { id: 'old-review', is_guest: false, email: 'slettet@example.test', deleted_at: '2026-12-01T10:00:00Z' },
];

/** Real rows in memory. `eq`, `in` and `is` filter reads, updates and deletes. */
function memoryDb(seed = {}, { failOn, soleClubOwner = false } = {}) {
  const tables = { ...Object.fromEntries(TABLES.map((t) => [t, []])), users: [...USERS], ...seed };
  const value = (r, column) => (column === 'payload->>game_id' ? r.payload?.game_id : r[column]);
  const from = (table) => {
    if (!tables[table]) throw new Error(`ukjent tabell ${table}`);
    const filters = [];
    let columns = null;
    let run = (hit) => hit;
    // Only the columns asked for come back, so a lost column turns a test red.
    const pick = (r) => (columns ? Object.fromEntries(columns.map((c) => [c, r[c]])) : r);
    const add = (filter) => {
      filters.push(filter);
      return query;
    };
    const query = {
      select: (list) => {
        columns = list.replace(/\([^)]*\)/g, '').split(',').map((c) => c.trim());
        return query;
      },
      eq: (column, wanted) => add((r) => value(r, column) === wanted),
      in: (column, wanted) => add((r) => wanted.includes(value(r, column))),
      is: (column, wanted) => add((r) => (value(r, column) ?? null) === wanted),
      update: (patch) => {
        run = (hit) => hit.map((r) => Object.assign(r, patch));
        return query;
      },
      delete: () => {
        run = (hit) => {
          if (failOn === table) return null;
          tables[table] = tables[table].filter((r) => !hit.includes(r));
          // FK cascade (0151): matches made from a round follow it.
          if (table === 'games') tables.games = tables.games.filter((g) => !ids(hit).includes(g.source_game_id));
          return hit;
        };
        return query;
      },
      upsert: (rows) => {
        run = () => {
          const kept = tables[table].filter((r) => !rows.some((n) => n.user_id === r.user_id));
          tables[table] = [...kept, ...rows];
          return rows;
        };
        return query;
      },
      then: (done) => {
        const data = run(tables[table].filter((r) => filters.every((f) => f(r))));
        done(data ? { data: data.map(pick), error: null } : { data: null, error: { message: 'nettet falt ut' } });
      },
    };
    return query;
  };
  // `get`: the database runs it read-only, so `--vis` cannot write.
  const rpc = async (name, args, options) => {
    if (name !== 'is_sole_club_owner' || !args.p_user_id || !options?.get) throw new Error(`ukjent kall ${name}`);
    return { data: soleClubOwner, error: null };
  };
  return { db: { from, rpc }, tables };
}

const load = (db, reviewUserId = REVIEW, over = {}) =>
  loadCleanup(db, {
    reviewUserId,
    demoPlayerId: SAM,
    organizerId: 'admin',
    demoNames: ['Demo Round', 'Demo League'],
    reviewName: 'Alex Reviewer',
    ...over,
  });

describe('ok', () => {
  it('throws on a page that may be cut', () => {
    expect(() => ok('les games', { data: Array(1000).fill({}), error: null })).toThrow('1000 rader');
    expect(ok('les games', { data: Array(999).fill({}), error: null })).toHaveLength(999);
  });
});

describe('planCleanup', () => {
  const base = {
    reviewUserId: REVIEW,
    allowedIds: new Set([REVIEW, SAM, 'guest']),
    knownRoundIds: new Set(['demo-league-round']),
    games: [],
    cups: [],
    leagues: [],
    flights: [],
    deletedIds: new Set(),
    members: [],
    // The rule must not look at the names, whoever passes them.
    demoNames: ['Demo Round', 'Demo League'],
  };

  it.each([
    ['round', 'games', game('d', { name: 'Demo Round' })],
    ['league', 'leagues', row('d', { name: 'Demo League' })],
  ])('treats a %s the account gave a demo name as any other', (_kind, key, demo) => {
    const alone = planCleanup({ ...base, [key]: [demo] });
    expect(ids(alone[key])).toEqual(['d']);
    expect(alone.stops).toEqual([]);
    const withOther = planCleanup({ ...base, [key]: [demo], members: [{ of: 'd', user_id: 'stranger' }] });
    expect(withOther.stops).toEqual([{ id: 'd', reason: WITH_OTHERS }]);
  });

  it('stops on a round in a cup or a league the account does not own', () => {
    const plan = planCleanup({
      ...base,
      games: [game('g1', { tournament_id: 'theirs' }), game('g2', { league_round_id: 'theirs' })],
    });
    expect(plan.stops).toEqual([
      { id: 'g1', reason: 'hører til en cup kontrolløren ikke eier' },
      { id: 'g2', reason: 'hører til en liga kontrolløren ikke eier' },
    ]);
  });
});

describe('loadCleanup', () => {
  it('takes what the account made, with the demo player and a guest in it', async () => {
    const { db } = memoryDb({
      games: [game('g1'), game('g2', { tournament_id: 'c1' }), game('theirs', { created_by: 'kari' })],
      tournaments: [row('c1')],
      leagues: [row('l1')],
      game_players: [
        { game_id: 'g1', user_id: REVIEW },
        { game_id: 'g1', user_id: 'guest' },
        { game_id: 'theirs', user_id: 'kari' },
      ],
      tournament_participants: [{ tournament_id: 'c1', user_id: SAM }],
    });
    const { plan } = await load(db);
    expect([ids(plan.games), ids(plan.cups), ids(plan.leagues), plan.stops]).toEqual([['g1', 'g2'], ['c1'], ['l1'], []]);
  });

  it.each([
    ['game_players', { game_id: 'g1' }, 'g1'],
    ['game_registration_requests', { game_id: 'g1' }, 'g1'],
    ['tournament_participants', { tournament_id: 'c1' }, 'c1'],
    ['league_players', { league_id: 'l1' }, 'l1'],
  ])('stops on a real player in %s', async (table, parent, id) => {
    const { db } = memoryDb({
      games: [game('g1')],
      tournaments: [row('c1')],
      leagues: [row('l1')],
      [table]: [{ ...parent, user_id: 'kari' }],
    });
    expect((await load(db)).plan.stops).toEqual([{ id, reason: WITH_OTHERS }]);
  });

  it('stops on a guest whose result went to a real address, and never prints it', async () => {
    const { db } = memoryDb({
      games: [game('g1'), game('g2')],
      game_players: [
        { game_id: 'g1', user_id: 'nina' },
        { game_id: 'g2', user_id: 'guest' },
      ],
    });
    const result = await load(db);
    expect(result.plan.stops).toEqual([{ id: 'g1', reason: WITH_OTHERS }]);
    expect(cleanupLines(result).join('\n')).not.toContain('@');
  });

  it('stops on a round somebody is invited to', async () => {
    const { db } = memoryDb({ games: [game('g1'), game('g2')], invitations: [{ game_id: 'g1' }, { game_id: 'theirs' }] });
    expect((await load(db)).plan.stops).toEqual([{ id: 'g1', reason: WITH_OTHERS }]);
  });

  it('stops on a match somebody else made in the cup of the account', async () => {
    const { db } = memoryDb({ tournaments: [row('c1')], games: [game('g1', { created_by: 'kari', tournament_id: 'c1' })] });
    expect((await load(db)).plan.stops).toEqual([{ id: 'g1', reason: 'laget av en annen enn kontrolløren' }]);
  });

  it('stops on a round the account made in the cup of somebody else', async () => {
    const { db } = memoryDb({ tournaments: [row('theirs', { created_by: 'kari' })], games: [game('g1', { tournament_id: 'theirs' })] });
    expect((await load(db)).plan.stops).toEqual([{ id: 'g1', reason: 'hører til en cup kontrolløren ikke eier' }]);
  });

  it('takes a flight the account started in the demo league', async () => {
    const { db } = memoryDb({
      leagues: [row('demo', { name: 'Demo League', created_by: 'admin' })],
      league_rounds: [{ id: 'r1', league_id: 'demo' }],
      games: [game('g1', { league_round_id: 'r1' })],
    });
    const { plan } = await load(db);
    expect([ids(plan.games), plan.leagues, plan.stops]).toEqual([['g1'], [], []]);
  });

  it.each([
    ['a real league of the organiser', { name: 'Vinterliga', created_by: 'admin' }],
    ['a league somebody else gave the demo name', { name: 'Demo League', created_by: 'kari' }],
  ])('stops on a flight the account started in %s', async (_what, league) => {
    const { db } = memoryDb({
      leagues: [row('other', league)],
      league_rounds: [{ id: 'r1', league_id: 'other' }],
      games: [game('g1', { league_round_id: 'r1' })],
    });
    expect((await load(db)).plan.stops).toEqual([{ id: 'g1', reason: 'hører til en liga kontrolløren ikke eier' }]);
  });

  describe('a flight in the demo league from a reviewer who deleted the account', () => {
    const seed = (...players) => ({
      leagues: [row('demo', { name: 'Demo League', created_by: 'admin' })],
      league_rounds: [{ id: 'r1', league_id: 'demo' }],
      games: [game('old', { created_by: 'old-review', league_round_id: 'r1', status: 'finished' })],
      game_players: players.map((user_id) => ({ game_id: 'old', user_id })),
    });

    it.each(['the account is new', 'there is no account'])('stops when a real person is in it, also when %s', async (when) => {
      const { db } = memoryDb(seed('old-review', 'nina'));
      const result = await load(db, when === 'there is no account' ? NO_ACCOUNT : REVIEW);
      expect(result.plan.stops).toEqual([{ id: 'old', reason: WITH_OTHERS }]);
      expect(cleanupLines(result)).toContain('Flight i demo-ligaen: «Runde old» (old), finished');
    });

    it('does not stop for the deleted reviewer and a guest', async () => {
      const { db } = memoryDb(seed('old-review', 'guest'));
      expect((await load(db)).plan.stops).toEqual([]);
    });
  });

  it('a deleted account in a round of the reviewer is still somebody', async () => {
    const { db } = memoryDb({ games: [game('g1')], game_players: [{ game_id: 'g1', user_id: 'old-review' }] });
    expect((await load(db)).plan.stops).toEqual([{ id: 'g1', reason: WITH_OTHERS }]);
  });

  it('reads the rare shot choice of the account and the demo player', async () => {
    const { db } = memoryDb({
      notification_preferences: [
        { user_id: REVIEW, share_rare_shots: true },
        { user_id: SAM, share_rare_shots: false },
      ],
    });
    expect((await load(db)).rareShots).toEqual({ reviewer: true, demoPlayer: false });
  });

  it.each([true, false])('says whether a club blocks «Slett konto» (%s)', async (soleClubOwner) => {
    const { db } = memoryDb({}, { soleClubOwner });
    const lines = cleanupLines(await load(db));
    expect(lines).toContain('Fant ikke noe kontrolløren har laget. Ingenting å slette.');
    expect(lines.filter((line) => line.startsWith('Klubb:'))).toEqual(
      soleClubOwner
        ? ['Klubb: kontrolløren er eneste eier av en klubb med andre medlemmer. «Slett konto» er sperret til det er ryddet.']
        : [],
    );
  });
});

describe('the address must belong to the review account', () => {
  const withAccount = (over) => ({ users: [...USERS.filter((u) => u.id !== REVIEW), { ...USERS[0], ...over }], games: [game('g1')] });
  const stop = (reason) => [{ id: 'kontoen', reason }];

  it.each([
    ['another name', { name: 'Kari Nordmann' }],
    ['no name', { name: null }],
  ])('stops on %s, and goes on with --bekreft-konto', async (_what, over) => {
    const { db, tables } = memoryDb(withAccount(over));
    const { plan } = await load(db);
    expect(plan.stops).toEqual(stop('heter ikke «Alex Reviewer»'));
    await expect(deleteOwned(db, plan, REVIEW)).rejects.toThrow('Sletter ingenting');
    expect(ids(tables.games)).toEqual(['g1']);
    expect((await load(db, REVIEW, { accountConfirmed: true })).plan.stops).toEqual([]);
  });

  it('stops on an administrator, also with --bekreft-konto', async () => {
    const { db } = memoryDb(withAccount({ is_admin: true }));
    expect((await load(db, REVIEW, { accountConfirmed: true })).plan.stops).toEqual(stop('er administrator'));
  });

  it('stops on the organiser of the demo rounds, also with --bekreft-konto', async () => {
    const { db } = memoryDb(withAccount({}));
    expect((await load(db, REVIEW, { organizerId: REVIEW, accountConfirmed: true })).plan.stops).toEqual(stop('er arrangøren av demo-rundene'));
  });

  it('stops when the profile is missing', async () => {
    const { db } = memoryDb({ users: USERS.filter((u) => u.id !== REVIEW) });
    expect((await load(db)).plan.stops).toEqual(stop('heter ikke «Alex Reviewer»'));
  });

  it('names the account in the list, and says nothing when there is none', async () => {
    const { db } = memoryDb(withAccount({ name: 'Kari Nordmann' }));
    expect(cleanupLines(await load(db))[0]).toBe('Kontoens navn: «Kari Nordmann»');
    const gone = await load(db, NO_ACCOUNT);
    expect([gone.plan.stops, cleanupLines(gone).filter((line) => line.startsWith('Kontoens navn'))]).toEqual([[], []]);
  });
});

describe('cleanupLines', () => {
  const empty = { games: [], flights: [], cups: [], leagues: [], stops: [] };
  const rareShots = { reviewer: true, demoPlayer: false };
  const lines = (course) =>
    cleanupLines({
      plan: empty,
      rareShots,
      positions: [
        {
          course_id: 'b1',
          created_at: '2026-12-26T10:00:00Z',
          courses: { name: 'Banen', position_source: 'players', position_checked_at: '2026-12-26T10:00:01Z', ...course },
        },
      ],
    });

  it('names the course the answer may have moved', () => {
    expect(lines({})[0]).toBe('Posisjonssvar: Banen (b1) — svaret kan ha flyttet banen, sjekk stedet for hånd');
  });

  it('says nothing about a move when the place was settled before the answer, or by the map', () => {
    expect(lines({ position_checked_at: '2026-12-26T09:00:00Z' })[0]).toBe('Posisjonssvar: Banen (b1)');
    expect(lines({ position_source: 'osm' })[0]).toBe('Posisjonssvar: Banen (b1)');
  });

  it('lists the rows, the rare shot choice and why it stops', () => {
    const plan = { ...empty, games: [game('g1')], stops: [{ id: 'g1', reason: 'grunn' }] };
    expect(cleanupLines({ plan, positions: [], rareShots })).toEqual([
      'Runde: «Runde g1» (g1), active',
      'Del sjeldne slag: kontrolløren på, demo-spilleren av',
      'STOPP: g1, grunn',
    ]);
  });
});

describe('deleteOwned', () => {
  const notice = (user_id, game_id) => ({ user_id, payload: { game_id }, archived_at: null, read_at: null });
  const seed = () => ({
    games: [game('g1'), game('half', { source_game_id: 'g1' }), game('theirs', { created_by: 'kari' })],
    tournaments: [row('c1'), row('theirs', { created_by: 'kari' })],
    leagues: [row('l1'), row('theirs', { created_by: 'kari' })],
    course_position_reports: [
      { course_id: 'b1', user_id: REVIEW, created_at: '2026-12-26T10:00:00Z', courses: { name: 'Banen' } },
      { course_id: 'b1', user_id: 'kari', created_at: '2026-12-26T10:00:00Z', courses: { name: 'Banen' } },
    ],
    notifications: [notice(SAM, 'g1'), notice('kari', 'theirs')],
  });

  it('leaves the rows of others, and finds nothing the second time', async () => {
    const { db, tables } = memoryDb(seed());
    await deleteOwned(db, (await load(db)).plan, REVIEW);
    for (const table of ['games', 'tournaments', 'leagues']) expect(ids(tables[table])).toEqual(['theirs']);
    expect(tables.course_position_reports.map((r) => r.user_id)).toEqual(['kari']);
    expect(tables.notifications.map((n) => n.archived_at !== null)).toEqual([true, false]);
    const again = await load(db);
    expect(again.plan).toEqual({ games: [], flights: [], cups: [], leagues: [], stops: [] });
    expect(again.positions).toEqual([]);
  });

  it('never deletes a row the account does not own, also when the plan names it', async () => {
    const { db, tables } = memoryDb(seed());
    const plan = { games: [game('theirs')], cups: [], leagues: [], stops: [] };
    await expect(deleteOwned(db, plan, REVIEW)).rejects.toThrow('slett games: traff 0 rader, forventet 1');
    expect(ids(tables.games)).toContain('theirs');
  });

  it('leaves a round the account made after the list was read', async () => {
    const { db, tables } = memoryDb(seed());
    const { plan } = await load(db);
    tables.games.push(game('new'));
    await deleteOwned(db, plan, REVIEW);
    expect(ids(tables.games)).toEqual(['theirs', 'new']);
  });

  it('writes nothing when the plan has a stop', async () => {
    const { db, tables } = memoryDb({ ...seed(), game_players: [{ game_id: 'g1', user_id: 'kari' }] });
    await expect(deleteOwned(db, (await load(db)).plan, REVIEW)).rejects.toThrow('g1');
    expect(tables.games).toHaveLength(3);
    expect(tables.notifications.every((n) => n.archived_at === null)).toBe(true);
  });

  it('archives the notices first, so a delete that fails later does not leave them', async () => {
    const { db, tables } = memoryDb(seed(), { failOn: 'tournaments' });
    await expect(deleteOwned(db, (await load(db)).plan, REVIEW)).rejects.toThrow('slett tournaments');
    expect(ids(tables.games)).toEqual(['theirs']);
    expect(tables.notifications[0].archived_at).not.toBeNull();
  });
});

describe('isUnclaimedGuest', () => {
  it('is a guest on the placeholder address, and nobody else', () => {
    expect(USERS.filter(isUnclaimedGuest).map((u) => u.id)).toEqual(['guest']);
  });
});

describe('turnOffRareShots', () => {
  it('turns it off for the account and the demo player, and skips a guest', async () => {
    const { db, tables } = memoryDb({ notification_preferences: [{ user_id: REVIEW, share_rare_shots: true }] });
    await turnOffRareShots(db, [REVIEW, SAM, 'guest']);
    expect(tables.notification_preferences).toEqual([
      { user_id: REVIEW, share_rare_shots: false },
      { user_id: SAM, share_rare_shots: false },
    ]);
  });

  it('stops when the write did not reach a row', async () => {
    const { db } = memoryDb();
    const from = (table) => {
      const query = db.from(table);
      return { ...query, upsert: () => query };
    };
    await expect(turnOffRareShots({ from }, [REVIEW, SAM])).rejects.toThrow('står fortsatt på for review, sam');
  });
});

describe('provision-review-account.mjs', () => {
  const source = readFileSync(resolve(process.cwd(), 'scripts/provision-review-account.mjs'), 'utf8');
  const main = source.slice(source.indexOf('async function main()'));

  it('returns for --vis, then stops, then deletes, all before the first other write', () => {
    const order = ['if (showOnly) return', 'plan.stops.length', 'await deleteOwned(', 'updateUserById('].map((s) => main.indexOf(s));
    expect(order).not.toContain(-1);
    expect(order).toEqual([...order].sort((a, b) => a - b));
  });

  it('takes only a demo round and a demo league the organiser owns', () => {
    expect(main).toContain('if (game.created_by !== organizer.id) {');
    expect(main).toContain('if (league.created_by !== organizer.id) {');
    expect(main).not.toContain('created_by !== reviewUserId');
  });

  it('checks the demo league also when the account is gone', () => {
    expect(main).toContain('reviewUserId: reviewUserId ?? NO_ACCOUNT');
    expect(main).toContain('0. Kontoen finnes ikke. Den er ny, eller den er slettet.');
  });

  it('passes the name, the organiser and the flag on to the check', () => {
    expect(main).toContain("args[i] === '--bekreft-konto'");
    expect(main).toContain('organizerId: organizer.id');
    expect(main).toContain('reviewName: REVIEW_USER_NAME');
    expect(main).toContain('accountConfirmed');
  });

  it('uses a guest again only while nobody has taken the result', () => {
    expect(main).toContain("select('id, name, is_guest, email')");
    expect(main).toContain('users.filter(isUnclaimedGuest)');
  });
});
