// Native N3 (#1825): skjema-migrasjonen 1 → 2.
//
// Den farligste raden i hele datalaget er den som ALT ligger på en spillers
// telefon fra N2. Migrasjonen er additiv med vilje, og denne suiten rigger en
// ekte v1-formet base (samme `MIGRATION_V1` koden selv bruker) og sjekker at
// scoren overlever løftet.
/* eslint-disable @typescript-eslint/no-require-imports -- modulene hentes per test, etter jest.resetModules() (se harness.ts) */
import { useFreshModules } from '../test/harness';

jest.mock('@react-native-async-storage/async-storage', () =>
  require('@react-native-async-storage/async-storage/jest'),
);

type Db = typeof import('./db');
type SqliteMock = typeof import('../test/sqliteMock');

const GAME = 'game-1';
const ME = 'user-me';

/** Tabell-lista slik BASEN kjenner den — ikke en kopi skrevet av her. */
async function tableNames(db: Awaited<ReturnType<Db['getDb']>>) {
  const rows = await db.getAllAsync<{ name: string }>(
    `SELECT name FROM sqlite_master
      WHERE type = 'table' AND name NOT LIKE 'sqlite_%'
      ORDER BY name;`,
  );
  return rows.map((row) => row.name);
}

async function countRows(
  db: Awaited<ReturnType<Db['getDb']>>,
  tables: string[],
) {
  const counts: Record<string, number> = {};
  for (const table of tables) {
    // Navnet kommer fra sqlite_master, aldri fra brukerdata; PRAGMA-lignende
    // identifikatorer kan uansett ikke bindes som parameter.
    const row = await db.getFirstAsync<{ n: number }>(
      `SELECT COUNT(*) AS n FROM "${table}";`,
    );
    counts[table] = row?.n ?? 0;
  }
  return counts;
}

describe('lokalt skjema', () => {
  useFreshModules();

  it('åpner en fersk base rett på v7, uten device_settings og med utslagstabellene', async () => {
    const { getCacheEntry, getDb, putCacheEntry } = require('./db') as Db;
    const db = await getDb();

    expect(
      await db.getFirstAsync<{ user_version: number }>('PRAGMA user_version;'),
    ).toEqual({ user_version: 9 });
    expect(await tableNames(db)).not.toContain('device_settings');
    expect(await tableNames(db)).toEqual(expect.arrayContaining(['tee_shots', 'tee_shot_queue', 'tee_starters']));

    await putCacheEntry(db, {
      key: 'game:1',
      payload: '{"hei":true}',
      fetchedAt: '2026-08-30T10:00:00.000Z',
    });
    expect(await getCacheEntry(db, 'game:1')).toEqual({
      key: 'game:1',
      payload: '{"hei":true}',
      fetchedAt: '2026-08-30T10:00:00.000Z',
    });
  });

  it('løfter en v1-base til v5 med N2-dataene i behold', async () => {
    const { DATABASE_NAME, MIGRATION_V1 } = require('./db') as Db;
    const { openDatabaseAsync } = require('../test/sqliteMock') as SqliteMock;

    // En telefon som alt kjørte N2: v1-skjema, user_version = 1, ett tastet slag.
    const existing = await openDatabaseAsync(DATABASE_NAME);
    await existing.execAsync(MIGRATION_V1);
    await existing.execAsync('PRAGMA user_version = 1;');
    await existing.runAsync(
      `INSERT INTO scores
         (id, game_id, user_id, hole_number, strokes, putts, entered_by, client_updated_at, server_updated_at)
       VALUES ($id, $game_id, $user_id, 7, 5, 2, $entered_by, $client_updated_at, NULL);`,
      {
        $id: `${GAME}:${ME}:7`,
        $game_id: GAME,
        $user_id: ME,
        $entered_by: ME,
        $client_updated_at: '2026-08-30T09:00:00.000Z',
      },
    );

    const { getCacheEntry, getDb, listScoresForGame, putCacheEntry } =
      require('./db') as Db;
    const db = await getDb();

    expect(
      await db.getFirstAsync<{ user_version: number }>('PRAGMA user_version;'),
    ).toEqual({ user_version: 9 });

    // Slaget står, uendret.
    expect(await listScoresForGame(db, GAME)).toEqual([
      {
        id: `${GAME}:${ME}:7`,
        gameId: GAME,
        userId: ME,
        holeNumber: 7,
        strokes: 5,
        putts: 2,
        enteredBy: ME,
        clientUpdatedAt: '2026-08-30T09:00:00.000Z',
        serverUpdatedAt: null,
      },
    ]);

    // …og den nye tabellen er på plass.
    await putCacheEntry(db, {
      key: `game:${GAME}`,
      payload: '{"game":{}}',
      fetchedAt: '2026-08-30T10:00:00.000Z',
    });
    expect(await getCacheEntry(db, `game:${GAME}`)).toMatchObject({
      payload: '{"game":{}}',
    });
  });

  // #2256: en telefon som alt har appen, står på v2 med hjem-lista og spill i
  // cachen. Løftet til v4 går gjennom v3 (lager `device_settings`) og v4
  // (fjerner den igjen), og cachen står.
  it('løfter en v2-base til v5 med cachen i behold', async () => {
    const { DATABASE_NAME, MIGRATION_V1, MIGRATION_V2 } = require('./db') as Db;
    const { openDatabaseAsync } = require('../test/sqliteMock') as SqliteMock;

    const existing = await openDatabaseAsync(DATABASE_NAME);
    await existing.execAsync(MIGRATION_V1);
    await existing.execAsync(MIGRATION_V2);
    await existing.execAsync('PRAGMA user_version = 2;');
    await existing.runAsync(
      `INSERT INTO cache_entries (key, payload, fetched_at)
       VALUES ('home', '{"cards":[]}', '2026-09-29T10:00:00.000Z');`,
    );

    const { getCacheEntry, getDb, takeLegacyDeviceSetting } = require('./db') as Db;
    const db = await getDb();

    expect(
      await db.getFirstAsync<{ user_version: number }>('PRAGMA user_version;'),
    ).toEqual({ user_version: 9 });
    expect(await getCacheEntry(db, 'home')).toMatchObject({ payload: '{"cards":[]}' });
    expect(await tableNames(db)).not.toContain('device_settings');
    expect(takeLegacyDeviceSetting('theme')).toBeUndefined();
  });

  // #2256: telefonens innstillinger har ett hjem, AsyncStorage. En telefon som
  // fikk v3 fra #2256 PR 1 kan ha temaet i `device_settings`: v4 leser verdiene
  // før tabellen fjernes, og alt annet i basen står.
  it('løfter en v3-base til v5, tar vare på temaet og lar resten av basen stå', async () => {
    const { DATABASE_NAME, MIGRATION_V1, MIGRATION_V2, MIGRATION_V3 } = require('./db') as Db;
    const { openDatabaseAsync } = require('../test/sqliteMock') as SqliteMock;

    const existing = await openDatabaseAsync(DATABASE_NAME);
    await existing.execAsync(MIGRATION_V1);
    await existing.execAsync(MIGRATION_V2);
    await existing.execAsync(MIGRATION_V3);
    await existing.execAsync('PRAGMA user_version = 3;');
    await existing.runAsync(`INSERT INTO device_settings (key, value) VALUES ('theme', 'dark');`);
    await existing.runAsync(
      `INSERT INTO scores
         (id, game_id, user_id, hole_number, strokes, putts, entered_by, client_updated_at, server_updated_at)
       VALUES ('${GAME}:${ME}:3', '${GAME}', '${ME}', 3, 4, 2, '${ME}', '2026-09-29T09:00:00.000Z', NULL);`,
    );
    await existing.runAsync(
      `INSERT INTO sync_queue (id, score_id, attempt_count, last_error, created_at, abandoned_at)
       VALUES ('kø-1', '${GAME}:${ME}:3', 0, NULL, '2026-09-29T09:00:01.000Z', NULL);`,
    );
    await existing.runAsync(
      `INSERT INTO cache_entries (key, payload, fetched_at)
       VALUES ('home', '{"cards":[]}', '2026-09-29T10:00:00.000Z');`,
    );

    const { getDb, takeLegacyDeviceSetting } = require('./db') as Db;
    const db = await getDb();

    expect(
      await db.getFirstAsync<{ user_version: number }>('PRAGMA user_version;'),
    ).toEqual({ user_version: 9 });
    expect(await tableNames(db)).not.toContain('device_settings');
    expect(await countRows(db, ['scores', 'sync_queue', 'cache_entries'])).toEqual({
      scores: 1,
      sync_queue: 1,
      cache_entries: 1,
    });
    // Verdien leveres én gang; den som tar den, eier den.
    expect(takeLegacyDeviceSetting('theme')).toBe('dark');
    expect(takeLegacyDeviceSetting('theme')).toBeUndefined();
  });

  // #2580 (kriterium 13): en telefon på v4 med slag, kø og cache går til v5 og
  // beholder hver rad; v5 legger bare til utslagstabellene.
  it('løfter en v4-base til v5 og beholder hver rad', async () => {
    const { DATABASE_NAME, MIGRATION_V1, MIGRATION_V2, MIGRATION_V3, MIGRATION_V4 } = require('./db') as Db;
    const { openDatabaseAsync } = require('../test/sqliteMock') as SqliteMock;

    const existing = await openDatabaseAsync(DATABASE_NAME);
    await existing.execAsync(MIGRATION_V1);
    await existing.execAsync(MIGRATION_V2);
    await existing.execAsync(MIGRATION_V3);
    await existing.execAsync(MIGRATION_V4);
    await existing.execAsync('PRAGMA user_version = 4;');
    await existing.runAsync(
      `INSERT INTO scores
         (id, game_id, user_id, hole_number, strokes, putts, entered_by, client_updated_at, server_updated_at)
       VALUES ('${GAME}:${ME}:5', '${GAME}', '${ME}', 5, 3, 1, '${ME}', '2026-10-15T09:00:00.000Z', NULL);`,
    );
    await existing.runAsync(
      `INSERT INTO sync_queue (id, score_id, attempt_count, last_error, created_at, abandoned_at)
       VALUES ('${GAME}:${ME}:5', '${GAME}:${ME}:5', 2, 'nett', '2026-10-15T09:00:01.000Z', NULL);`,
    );
    await existing.runAsync(
      `INSERT INTO conflicts
         (id, game_id, user_id, hole_number, local_strokes, server_strokes, resolved_at, for_own_score)
       VALUES ('konflikt-1', '${GAME}', '${ME}', 4, 4, 5, '2026-10-15T09:00:02.000Z', 1);`,
    );
    await existing.runAsync(
      `INSERT INTO cache_entries (key, payload, fetched_at)
       VALUES ('game:${GAME}', '{"game":{}}', '2026-10-15T09:00:03.000Z');`,
    );

    const { getDb, getScore, listQueue } = require('./db') as Db;
    const db = await getDb();

    expect(
      await db.getFirstAsync<{ user_version: number }>('PRAGMA user_version;'),
    ).toEqual({ user_version: 9 });
    expect(await countRows(db, ['scores', 'sync_queue', 'conflicts', 'cache_entries', 'tee_shots', 'tee_shot_queue'])).toEqual({
      scores: 1,
      sync_queue: 1,
      conflicts: 1,
      cache_entries: 1,
      tee_shots: 0,
      tee_shot_queue: 0,
    });
    expect(await getScore(db, `${GAME}:${ME}:5`)).toMatchObject({ strokes: 3, putts: 1 });
    expect(await listQueue(db)).toEqual([
      expect.objectContaining({ scoreId: `${GAME}:${ME}:5`, attemptCount: 2, lastError: 'nett' }),
    ]);
  });

  // #2751: en telefon på v5 får valg-tabellen og beholder hver rad, også utslagene.
  it('løfter en v5-base til v6 uten å miste en eneste rad', async () => {
    const { DATABASE_NAME, MIGRATION_V1, MIGRATION_V2, MIGRATION_V3, MIGRATION_V4, MIGRATION_V5 } =
      require('./db') as Db;
    const { openDatabaseAsync } = require('../test/sqliteMock') as SqliteMock;

    const existing = await openDatabaseAsync(DATABASE_NAME);
    await existing.execAsync(MIGRATION_V1);
    await existing.execAsync(MIGRATION_V2);
    await existing.execAsync(MIGRATION_V3);
    await existing.execAsync(MIGRATION_V4);
    await existing.execAsync(MIGRATION_V5);
    await existing.execAsync('PRAGMA user_version = 5;');
    await existing.runAsync(
      `INSERT INTO scores
         (id, game_id, user_id, hole_number, strokes, putts, entered_by, client_updated_at, server_updated_at)
       VALUES ('${GAME}:${ME}:5', '${GAME}', '${ME}', 5, 3, 1, '${ME}', '2026-10-15T09:00:00.000Z', NULL);`,
    );
    await existing.runAsync(
      `INSERT INTO sync_queue (id, score_id, attempt_count, last_error, created_at, abandoned_at)
       VALUES ('${GAME}:${ME}:5', '${GAME}:${ME}:5', 2, 'nett', '2026-10-15T09:00:01.000Z', NULL);`,
    );
    await existing.runAsync(
      `INSERT INTO conflicts
         (id, game_id, user_id, hole_number, local_strokes, server_strokes, resolved_at, for_own_score)
       VALUES ('konflikt-1', '${GAME}', '${ME}', 4, 4, 5, '2026-10-15T09:00:02.000Z', 1);`,
    );
    await existing.runAsync(
      `INSERT INTO cache_entries (key, payload, fetched_at)
       VALUES ('game:${GAME}', '{"game":{}}', '2026-10-15T09:00:03.000Z');`,
    );
    await existing.runAsync(
      `INSERT INTO tee_shots
         (id, game_id, team_number, hole_number, tee_shot_by, entered_by, client_updated_at, server_updated_at)
       VALUES ('${GAME}:1:7', '${GAME}', 1, 7, '${ME}', '${ME}', '2026-10-15T09:00:04.000Z', NULL);`,
    );
    await existing.runAsync(
      `INSERT INTO tee_shot_queue (id, tee_shot_id, attempt_count, last_error, created_at, abandoned_at)
       VALUES ('${GAME}:1:7', '${GAME}:1:7', 0, NULL, '2026-10-15T09:00:04.000Z', NULL);`,
    );

    const { getDb, getScore, getTeeShot } = require('./db') as Db;
    const db = await getDb();

    expect(
      await db.getFirstAsync<{ user_version: number }>('PRAGMA user_version;'),
    ).toEqual({ user_version: 9 });
    expect(
      await countRows(db, ['scores', 'sync_queue', 'conflicts', 'cache_entries', 'tee_shots', 'tee_shot_queue', 'tee_starters']),
    ).toEqual({
      scores: 1,
      sync_queue: 1,
      conflicts: 1,
      cache_entries: 1,
      tee_shots: 1,
      tee_shot_queue: 1,
      tee_starters: 0,
    });
    expect(await getScore(db, `${GAME}:${ME}:5`)).toMatchObject({ strokes: 3, putts: 1 });
    expect(await getTeeShot(db, `${GAME}:1:7`)).toMatchObject({ teeShotBy: ME });
  });

  // #3174: konfliktvarselet får en kolonne. v8 beholder varselet som alt ligger der.
  it('løfter en v7-base til v8 og beholder konfliktene', async () => {
    const { DATABASE_NAME, MIGRATION_V1, MIGRATION_V2, MIGRATION_V5, MIGRATION_V6, MIGRATION_V7 } = require('./db') as Db;
    const { openDatabaseAsync } = require('../test/sqliteMock') as SqliteMock;
    const existing = await openDatabaseAsync(DATABASE_NAME);
    for (const step of [MIGRATION_V1, MIGRATION_V2, MIGRATION_V5, MIGRATION_V6, MIGRATION_V7]) await existing.execAsync(step);
    await existing.execAsync('PRAGMA user_version = 7;');
    await existing.runAsync(
      `INSERT INTO conflicts (id, game_id, user_id, hole_number, local_strokes, server_strokes, resolved_at, for_own_score)
       VALUES ('${GAME}:${ME}:5', '${GAME}', '${ME}', 5, 4, 5, '2026-12-25T09:00:00.000Z', 1);`,
    );

    const { getDb, listConflictsForGame, putConflict } = require('./db') as Db;
    const db = await getDb();
    const [old] = await listConflictsForGame(db, GAME);
    expect(old).toMatchObject({ holeNumber: 5, forOwnScore: true, teamDelivered: undefined });
    await putConflict(db, { ...old!, teamDelivered: true });
    expect(await listConflictsForGame(db, GAME)).toMatchObject([{ teamDelivered: true }]);
    // En annen runde: bare slaget som kom etter at laget leverte.
    await putConflict(db, { ...old!, id: 'vanlig', holeNumber: 6 });
    expect(await listConflictsForGame(db, 'en-annen-runde')).toMatchObject([{ holeNumber: 5 }]);
  });

  // #3174: appen kan stoppe midt i et løft. Et steg og versjonstallet står eller
  // faller sammen, ellers feiler `ADD COLUMN` ved hver senere start og slagene i
  // køen kommer aldri ut.
  const STEPS = (db: Db) => [
    db.MIGRATION_V1, db.MIGRATION_V2, db.MIGRATION_V3, db.MIGRATION_V4, db.MIGRATION_V5, db.MIGRATION_V6, db.MIGRATION_V7,
    db.MIGRATION_V8,
  ];
  const hasColumn = async (db: Awaited<ReturnType<Db['getDb']>>, table: string, column: string) =>
    (await db.getAllAsync<{ name: string }>(`SELECT name FROM pragma_table_info('${table}');`)).some(({ name }) => name === column);

  it.each<[string, number, string, number, string, string]>([
    ['steg 9, etter at varslene er rettet', 8, 'PRAGMA user_version = 9;', 8, 'scores', 'typed_here'],
    ['steg 8, etter kolonnen', 7, 'PRAGMA user_version = 8;', 7, 'conflicts', 'team_delivered'],
    ['steg 7 på en ny installasjon, mellom de to kolonnene', 0, 'ALTER TABLE tee_shot_queue', 6, 'sync_queue', 'dismissed_at'],
  ])('et løft som stopper i %s: ingenting av steget står, og neste åpning går bra', async (_hvor, from, before, stands, table, column) => {
    const db = require('./db') as Db;
    const { openDatabaseAsync } = require('../test/sqliteMock') as SqliteMock;
    const existing = await openDatabaseAsync(db.DATABASE_NAME);
    for (const step of STEPS(db).slice(0, from)) await existing.execAsync(step);
    await existing.execAsync(`PRAGMA user_version = ${from};`);

    // Motoren er ekte: en setning som feiler, stopper kjøringen akkurat der.
    const execAsync = existing.execAsync.bind(existing);
    const stop = jest.spyOn(existing, 'execAsync').mockImplementation((source) => execAsync(source.replace(before, `SELECT * FROM stoppet; ${before}`)));
    await expect(db.getDb()).rejects.toThrow('no such table: stoppet');
    stop.mockRestore();
    expect(await existing.getFirstAsync('PRAGMA user_version;')).toEqual({ user_version: stands });
    expect(await hasColumn(existing as never, table, column)).toBe(false);

    const opened = await db.getDb();
    expect(await opened.getFirstAsync('PRAGMA user_version;')).toEqual({ user_version: 9 });
    expect(await hasColumn(opened, table, column)).toBe(true);
  });

  it('en v7-telefon med usendte slag beholder hver rad', async () => {
    const db = require('./db') as Db;
    const { openDatabaseAsync } = require('../test/sqliteMock') as SqliteMock;
    const existing = await openDatabaseAsync(db.DATABASE_NAME);
    for (const step of STEPS(db).slice(0, 7)) await existing.execAsync(step);
    await existing.execAsync(`PRAGMA user_version = 7;
      INSERT INTO scores (id, game_id, user_id, hole_number, strokes, putts, entered_by, client_updated_at, server_updated_at)
        VALUES ('${GAME}:${ME}:5', '${GAME}', '${ME}', 5, 3, 1, '${ME}', '2026-12-25T09:00:00.000Z', NULL),
               ('${GAME}:${ME}:6', '${GAME}', '${ME}', 6, 4, NULL, '${ME}', '2026-12-25T09:10:00.000Z', NULL);
      INSERT INTO sync_queue (id, score_id, attempt_count, last_error, created_at, abandoned_at, dismissed_at)
        VALUES ('${GAME}:${ME}:5', '${GAME}:${ME}:5', 2, 'nett', '2026-12-25T09:00:01.000Z', NULL, NULL),
               ('${GAME}:${ME}:6', '${GAME}:${ME}:6', 0, NULL, '2026-12-25T09:10:01.000Z', NULL, '2026-12-25T09:11:00.000Z');
      INSERT INTO tee_shots (id, game_id, team_number, hole_number, tee_shot_by, entered_by, client_updated_at, server_updated_at)
        VALUES ('${GAME}:1:5', '${GAME}', 1, 5, '${ME}', '${ME}', '2026-12-25T09:00:02.000Z', NULL);
      INSERT INTO tee_shot_queue (id, tee_shot_id, attempt_count, last_error, created_at, abandoned_at, dismissed_at)
        VALUES ('${GAME}:1:5', '${GAME}:1:5', 1, NULL, '2026-12-25T09:00:02.000Z', NULL, NULL);
      INSERT INTO tee_starters (game_id, team_number, tee_starter_id) VALUES ('${GAME}', 1, '${ME}');`);
    const tables = ['scores', 'sync_queue', 'tee_shots', 'tee_shot_queue', 'tee_starters'];
    const rows = () => Promise.all(tables.map((table) => existing.getAllAsync(`SELECT * FROM "${table}" ORDER BY 1;`)));
    const before = await rows();
    expect(before.map(({ length }) => length)).toEqual([2, 2, 1, 1, 1]);

    const opened = await db.getDb();
    expect(await opened.getFirstAsync('PRAGMA user_version;')).toEqual({ user_version: 9 });
    // Steg 9 gir slagene en ny kolonne. Ellers er hver rad som før.
    before[0] = before[0]!.map((row) => ({ ...(row as object), typed_here: null }));
    expect(await rows()).toEqual(before);
  });

  // Bygg 18 lot varselet stå når tallet på hullet endret seg. v9 retter det én gang.
  it('løfter en v7-base til v9: et ulest varsel har tallet som står på hullet nå', async () => {
    const { DATABASE_NAME, MIGRATION_V1, MIGRATION_V2, MIGRATION_V5, MIGRATION_V6, MIGRATION_V7 } = require('./db') as Db;
    const { openDatabaseAsync } = require('../test/sqliteMock') as SqliteMock;
    const existing = await openDatabaseAsync(DATABASE_NAME);
    for (const step of [MIGRATION_V1, MIGRATION_V2, MIGRATION_V5, MIGRATION_V6, MIGRATION_V7]) await existing.execAsync(step);
    await existing.execAsync('PRAGMA user_version = 7;');
    const at = '2026-12-25T09:00:00.000Z';
    // Alle varslene sier «du førte 6. Nå står det 4.» Hull 5 har 6 nå, hull 6 har 5, og hull 7 og 8 venter i køen.
    for (const [hole, strokes] of [[5, 6], [6, 5], [7, 6], [8, 5]]) {
      const id = `${GAME}:${ME}:${hole}`;
      await existing.runAsync(
        `INSERT INTO conflicts (id, game_id, user_id, hole_number, local_strokes, server_strokes, resolved_at, for_own_score)
         VALUES ('${id}', '${GAME}', '${ME}', ${hole}, 6, 4, '${at}', 1);`);
      await existing.runAsync(
        `INSERT INTO scores (id, game_id, user_id, hole_number, strokes, entered_by, client_updated_at)
         VALUES ('${id}', '${GAME}', '${ME}', ${hole}, ${strokes}, '${ME}', '${at}');`);
      if (hole! > 6) await existing.runAsync(`INSERT INTO sync_queue (id, score_id, created_at) VALUES ('${id}', '${id}', '${at}');`);
    }

    const { getDb, getScore, listConflicts, listQueue } = require('./db') as Db;
    const db = await getDb();
    const notices = (await listConflicts(db)).map((c) => [c.holeNumber, c.localStrokes, c.serverStrokes]);
    expect(notices.sort()).toEqual([[6, 6, 5], [7, 6, 4], [8, 6, 4]]);
    expect((await getScore(db, `${GAME}:${ME}:5`))!.typedHere).toBeUndefined();
    expect(await listQueue(db)).toHaveLength(2);
  });

  // Revisjonen 20.11 (p18): «Fjern varselet» merker et usendt slag i stedet for
  // å slette det. v7 legger til kolonnen og beholder hver rad i begge køene.
  it('løfter en v6-base til v7 og kan merke et avvist varsel i begge køene', async () => {
    const { DATABASE_NAME, MIGRATION_V1, MIGRATION_V2, MIGRATION_V3, MIGRATION_V4, MIGRATION_V5, MIGRATION_V6 } =
      require('./db') as Db;
    const { openDatabaseAsync } = require('../test/sqliteMock') as SqliteMock;

    const existing = await openDatabaseAsync(DATABASE_NAME);
    for (const step of [MIGRATION_V1, MIGRATION_V2, MIGRATION_V3, MIGRATION_V4, MIGRATION_V5, MIGRATION_V6]) {
      await existing.execAsync(step);
    }
    await existing.execAsync('PRAGMA user_version = 6;');
    await existing.runAsync(
      `INSERT INTO sync_queue (id, score_id, attempt_count, last_error, created_at, abandoned_at)
       VALUES ('${GAME}:${ME}:5', '${GAME}:${ME}:5', 5, 'violates', '2026-11-20T09:00:01.000Z', '2026-11-20T09:01:00.000Z');`,
    );
    await existing.runAsync(
      `INSERT INTO tee_shot_queue (id, tee_shot_id, attempt_count, last_error, created_at, abandoned_at)
       VALUES ('${GAME}:1:7', '${GAME}:1:7', 5, 'violates', '2026-11-20T09:00:04.000Z', '2026-11-20T09:01:00.000Z');`,
    );

    const {
      getDb,
      listQueue,
      listTeeShotQueue,
      markQueueAbandoned,
      markTeeShotQueueAbandoned,
      putQueueItem,
    } = require('./db') as Db;
    const db = await getDb();

    expect(await db.getFirstAsync<{ user_version: number }>('PRAGMA user_version;')).toEqual({ user_version: 9 });
    expect(await listQueue(db)).toEqual([expect.objectContaining({ id: `${GAME}:${ME}:5`, dismissedAt: null })]);

    // Merket en eldre versjon av appen satte da spilleren fjernet varselet.
    await db.execAsync("UPDATE sync_queue SET dismissed_at = '2026-11-20T10:00:00.000Z'; UPDATE tee_shot_queue SET dismissed_at = '2026-11-20T10:00:00.000Z';");
    expect((await listQueue(db))[0]).toMatchObject({
      abandonedAt: '2026-11-20T09:01:00.000Z',
      dismissedAt: '2026-11-20T10:00:00.000Z',
    });
    expect((await listTeeShotQueue(db))[0]).toMatchObject({ dismissedAt: '2026-11-20T10:00:00.000Z' });

    // Opus-gjennomgangen av p18: en ny karantene skjules aldri av et gammelt merke.
    await markQueueAbandoned(db, `${GAME}:${ME}:5`, {
      attemptCount: 6,
      lastError: 'violates',
      abandonedAt: '2026-11-20T10:00:30.000Z',
    });
    expect((await listQueue(db))[0]).toMatchObject({ dismissedAt: null });
    await markTeeShotQueueAbandoned(db, `${GAME}:1:7`, {
      attemptCount: 6,
      lastError: 'violates',
      abandonedAt: '2026-11-20T10:00:30.000Z',
    });
    expect((await listTeeShotQueue(db))[0]).toMatchObject({ dismissedAt: null });

    // Et nytt trykk legger elementet i køen på nytt: uten merke, klart til å sendes.
    await putQueueItem(db, {
      id: `${GAME}:${ME}:5`,
      scoreId: `${GAME}:${ME}:5`,
      attemptCount: 0,
      lastError: null,
      createdAt: '2026-11-20T10:01:00.000Z',
    });
    expect((await listQueue(db))[0]).toMatchObject({ abandonedAt: null, dismissedAt: null });
  });

  // #2751: første valg står også på telefonen, og raden gir ikke etter for et nytt trykk.
  it('lagrer utslagsvalget per spill og lag, og et nytt trykk overskriver det ikke', async () => {
    const { getDb, listPendingTeeStarters, listTeeStartersForGame } = require('./db') as Db;
    const { writeTeeStarter } = require('./writeTeeStarter') as typeof import('./writeTeeStarter');
    const db = await getDb();

    expect(await writeTeeStarter({ gameId: GAME, teamNumber: 1, teeStarterId: ME })).toEqual({
      gameId: GAME,
      teamNumber: 1,
      teeStarterId: ME,
      pending: true,
      attemptCount: 0,
    });
    expect(await writeTeeStarter({ gameId: GAME, teamNumber: 1, teeStarterId: 'makker' })).toMatchObject({
      teeStarterId: ME,
    });
    await writeTeeStarter({ gameId: GAME, teamNumber: 2, teeStarterId: 'en-annen' });
    await writeTeeStarter({ gameId: 'annet-spill', teamNumber: 1, teeStarterId: 'en-tredje' });

    expect((await listTeeStartersForGame(db, GAME)).map((row) => row.teeStarterId)).toEqual([ME, 'en-annen']);
    expect(await listPendingTeeStarters(db)).toHaveLength(3);
  });

  // #2580: utslagene og køen deres, felt for felt som webbens Dexie-typer.
  it('lagrer, leser og køer utslag per spill', async () => {
    const {
      deleteTeeShotQueueItem,
      getDb,
      getTeeShot,
      listTeeShotQueue,
      listTeeShotsForGame,
      markTeeShotQueueAbandoned,
      markTeeShotQueueRetry,
      putTeeShot,
      putTeeShotQueueItem,
      teeShotKey,
    } = require('./db') as Db;
    const db = await getDb();
    const id = teeShotKey(GAME, 1, 7);
    expect(id).toBe(`${GAME}:1:7`);

    const row = {
      id,
      gameId: GAME,
      teamNumber: 1,
      holeNumber: 7,
      teeShotBy: ME,
      enteredBy: ME,
      clientUpdatedAt: '2026-10-15T10:00:00.000Z',
      serverUpdatedAt: null,
    };
    await putTeeShot(db, row);
    await putTeeShot(db, { ...row, id: teeShotKey('annet-spill', 1, 7), gameId: 'annet-spill' });
    await putTeeShot(db, { ...row, id: teeShotKey(GAME, 1, 3), holeNumber: 3, teeShotBy: null });
    expect(await getTeeShot(db, id)).toEqual(row);
    expect((await listTeeShotsForGame(db, GAME)).map((r) => [r.holeNumber, r.teeShotBy])).toEqual([
      [3, null],
      [7, ME],
    ]);

    await putTeeShotQueueItem(db, { id, teeShotId: id, attemptCount: 0, lastError: null, createdAt: '2026-10-15T10:00:00.000Z' });
    await markTeeShotQueueRetry(db, id, { attemptCount: 1, lastError: 'nett' });
    expect(await listTeeShotQueue(db)).toEqual([
      { id, teeShotId: id, attemptCount: 1, lastError: 'nett', createdAt: '2026-10-15T10:00:00.000Z', abandonedAt: null, dismissedAt: null },
    ]);
    await markTeeShotQueueAbandoned(db, id, { attemptCount: 2, lastError: 'tee shot refused', abandonedAt: '2026-10-15T10:01:00.000Z' });
    expect((await listTeeShotQueue(db))[0]).toMatchObject({ attemptCount: 2, abandonedAt: '2026-10-15T10:01:00.000Z' });
    await deleteTeeShotQueueItem(db, id);
    expect(await listTeeShotQueue(db)).toEqual([]);
  });

  it('erstatter en cache-nøkkel i stedet for å legge på en ny rad', async () => {
    const { getCacheEntry, getDb, putCacheEntry } = require('./db') as Db;
    const db = await getDb();

    await putCacheEntry(db, {
      key: 'home',
      payload: 'først',
      fetchedAt: '2026-08-30T10:00:00.000Z',
    });
    await putCacheEntry(db, {
      key: 'home',
      payload: 'sist',
      fetchedAt: '2026-08-30T10:05:00.000Z',
    });

    expect(await getCacheEntry(db, 'home')).toEqual({
      key: 'home',
      payload: 'sist',
      fetchedAt: '2026-08-30T10:05:00.000Z',
    });
    expect(
      await db.getFirstAsync<{ n: number }>(
        'SELECT COUNT(*) AS n FROM cache_entries;',
      ),
    ).toEqual({ n: 1 });
  });

  it('gir undefined for en nøkkel som aldri er skrevet', async () => {
    const { getCacheEntry, getDb } = require('./db') as Db;
    expect(await getCacheEntry(await getDb(), 'finnes-ikke')).toBeUndefined();
  });
});

// Native N6d (#1876): wipe-primitiven bak konto-sletting (og #1877s utlogging).
describe('wipeLocalData', () => {
  useFreshModules();

  it('etterlater ingen rad i noen tabell', async () => {
    const {
      getDb,
      putCacheEntry,
      putConflict,
      putQueueItem,
      putScore,
      putTeeShot,
      insertTeeStarterIfAbsent,
      putTeeShotQueueItem,
      wipeLocalData,
    } = require('./db') as Db;
    const db = await getDb();

    await putScore(db, {
      id: `${GAME}:${ME}:1`,
      gameId: GAME,
      userId: ME,
      holeNumber: 1,
      strokes: 4,
      putts: 2,
      enteredBy: ME,
      clientUpdatedAt: '2026-09-01T09:00:00.000Z',
      serverUpdatedAt: null,
    });
    await putQueueItem(db, {
      id: 'kø-1',
      scoreId: `${GAME}:${ME}:1`,
      attemptCount: 0,
      lastError: null,
      createdAt: '2026-09-01T09:00:01.000Z',
      abandonedAt: null,
    });
    await putConflict(db, {
      id: 'konflikt-1',
      gameId: GAME,
      userId: ME,
      holeNumber: 1,
      localStrokes: 4,
      serverStrokes: 5,
      resolvedAt: '2026-09-01T09:00:02.000Z',
      forOwnScore: true,
    });
    await putCacheEntry(db, {
      key: `game:${GAME}`,
      payload: '{"game":{}}',
      fetchedAt: '2026-09-01T09:00:03.000Z',
    });
    await putTeeShot(db, {
      id: `${GAME}:1:1`,
      gameId: GAME,
      teamNumber: 1,
      holeNumber: 1,
      teeShotBy: ME,
      enteredBy: ME,
      clientUpdatedAt: '2026-09-01T09:00:04.000Z',
      serverUpdatedAt: null,
    });
    await putTeeShotQueueItem(db, {
      id: `${GAME}:1:1`,
      teeShotId: `${GAME}:1:1`,
      attemptCount: 0,
      lastError: null,
      createdAt: '2026-09-01T09:00:04.000Z',
    });
    await insertTeeStarterIfAbsent(db, GAME, 1, ME);

    const tables = await tableNames(db);

    // Forhåndsbetingelsen ER halve testen: er en tabell tom alt før wipe-en,
    // beviser «tom etterpå» ingenting om den. Den eksplisitte fasiten her er
    // med vilje — legges det til en femte tabell, feiler denne linja først, og
    // neste forfatter må både seede den OG ta stilling til om `wipeLocalData`
    // skal tømme den.
    expect(await countRows(db, tables)).toEqual({
      cache_entries: 1,
      conflicts: 1,
      scores: 1,
      sync_queue: 1,
      tee_shot_queue: 1,
      tee_shots: 1,
      tee_starters: 1,
    });

    await wipeLocalData();

    // Fasiten leses ut av basen: en tabell wipe-en ikke rører blir rød her,
    // uten at noen må huske å utvide en liste i testen. Telefonens egne
    // innstillinger (temaet, #2256) bor ikke i basen, men i AsyncStorage.
    expect(await countRows(db, tables)).toEqual(
      Object.fromEntries(tables.map((table) => [table, 0])),
    );
  });

  // #3199: finalistene er spillernes id-er, og neste bruker skal få varselet selv.
  it('glemmer finalistene, og lar telefonens innstillinger stå', async () => {
    const storage = require('@react-native-async-storage/async-storage').default;
    const { rememberFinals } = require('../lib/seenFinals') as typeof import('../lib/seenFinals');
    const { getDb, wipeLocalData } = require('./db') as Db;
    await getDb();
    rememberFinals(GAME, 'a,b,c,d');
    await storage.setItem('torny-sunlight', '1');

    await wipeLocalData();
    expect(await storage.getAllKeys()).toEqual(['torny-sunlight']);

    jest.spyOn(storage, 'getAllKeys').mockRejectedValueOnce(new Error('full disk'));
    await expect(wipeLocalData()).resolves.toBeUndefined();
  });

  it('lar skjemaet stå, så neste innlogging skriver rett videre', async () => {
    const { getCacheEntry, getDb, putCacheEntry, wipeLocalData } =
      require('./db') as Db;
    const db = await getDb();

    await putCacheEntry(db, {
      key: 'home',
      payload: 'før',
      fetchedAt: '2026-09-01T09:00:00.000Z',
    });
    await wipeLocalData();

    // Ingen ny migrasjonsrunde, ingen død forbindelse: samme `getDb()` svarer.
    expect(
      await db.getFirstAsync<{ user_version: number }>('PRAGMA user_version;'),
    ).toEqual({ user_version: 9 });
    expect(await getCacheEntry(db, 'home')).toBeUndefined();

    await putCacheEntry(db, {
      key: 'home',
      payload: 'etter',
      fetchedAt: '2026-09-01T09:05:00.000Z',
    });
    expect(await getCacheEntry(db, 'home')).toMatchObject({
      payload: 'etter',
    });
  });
});

describe('deleteConflict', () => {
  useFreshModules();

  it('fjerner bare det avviste varselet', async () => {
    const { getDb, putConflict, deleteConflict, listConflictsForGame } = require('./db') as Db;
    const db = await getDb();
    const base = {
      gameId: GAME,
      userId: ME,
      localStrokes: 4,
      serverStrokes: 5,
      resolvedAt: '2026-09-01T09:00:02.000Z',
      forOwnScore: true,
    };
    await putConflict(db, { ...base, id: 'konflikt-1', holeNumber: 1 });
    await putConflict(db, { ...base, id: 'konflikt-2', holeNumber: 2 });

    await deleteConflict(db, 'konflikt-1');

    expect((await listConflictsForGame(db, GAME)).map((c) => c.id)).toEqual(['konflikt-2']);
  });
});
