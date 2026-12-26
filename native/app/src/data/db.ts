// Native N2 (#1823): lokal-først lager på expo-sqlite.
//
// Speiler webbens Dexie-lag (`lib/sync/db.ts`) felt for felt og bruker EKSAKT
// de samme TS-typene — de type-importeres derfra, ikke kopieres. Type-import er
// runtime-fri (babel stripper `import type`), så Dexie følger aldri med inn i
// app-bundelen. Fordelen er at de delte beslutningsmodulene (`conflict.ts`,
// `classifyError.ts`, `queueScope.ts`) kan konsumeres rett fra repo-kilden uten
// noen oversettelse i mellom: en `LocalScore` her ER en `LocalScore` der.
//
// Kolonnene er snake_case (SQL-skikk), typene camelCase (delt kontrakt).
// Mappingen mellom dem bor KUN i dette laget — ingen annen fil ser en rå rad.
import * as SQLite from 'expo-sqlite';
import { clearUnsavedChoices } from '../../../../lib/choices/unsavedChoices';
import type {
  ConflictRecord,
  LocalScore,
  LocalTeeShot,
  SyncQueueItem,
  TeeShotQueueItem,
} from '../../../../lib/sync/db';
import { forgetSeenFinals } from '../lib/seenFinals';

export type { ConflictRecord, LocalScore, LocalTeeShot, SyncQueueItem, TeeShotQueueItem };

/**
 * #2751: utslagsvalget slik telefonen kjenner det. Webben har ingen slik tabell;
 * valget skrives der rett til serveren, så typen bor her.
 */
export interface LocalTeeStarter {
  gameId: string;
  teamNumber: number;
  /** Spilleren som slår ut på de odde hullene. */
  teeStarterId: string;
  /** Sann til serveren har svart med valget som gjelder. */
  pending: boolean;
  attemptCount: number;
}

/** Eksportert for migrasjonstesten — filnavnet er skjemaets identitet. */
export const DATABASE_NAME = 'torny.db';

/**
 * Nøkkelen for én score-rad. Speiler `scoreKey` i `lib/sync/db.ts` — den kan
 * ikke importeres som verdi, for den fila instansierer Dexie på modulnivå.
 * Formatet er delt kontrakt: `queueScope.belongsToGame` prefiks-tester på den.
 */
export function scoreKey(
  gameId: string,
  userId: string,
  holeNumber: number,
): string {
  return `${gameId}:${userId}:${holeNumber}`;
}

/**
 * #2580: nøkkelen for lagets utslag på ett hull. Speiler `teeShotKey` i
 * `lib/sync/db.ts` (som ikke kan importeres som verdi, se `scoreKey`). Tre deler
 * uten kolon, spillet først, så `queueScope.belongsToGame` leser den som en
 * score-nøkkel.
 */
export function teeShotKey(gameId: string, teamNumber: number, holeNumber: number): string {
  return `${gameId}:${teamNumber}:${holeNumber}`;
}

/**
 * Migrasjonene er eksportert fordi migrasjonstesten rigger en v1-formet base før
 * den lar `getDb()` løfte den til v2. Skjemaet skal ha ETT hjem — en kopi av
 * `CREATE TABLE`-ene i testen ville bare drevet fra hverandre.
 */
export const MIGRATION_V1 = `
CREATE TABLE IF NOT EXISTS scores (
  id TEXT PRIMARY KEY NOT NULL,
  game_id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  hole_number INTEGER NOT NULL,
  strokes INTEGER,
  putts INTEGER,
  entered_by TEXT NOT NULL,
  client_updated_at TEXT NOT NULL,
  server_updated_at TEXT
);
CREATE INDEX IF NOT EXISTS scores_game_idx ON scores (game_id);
CREATE INDEX IF NOT EXISTS scores_game_user_idx ON scores (game_id, user_id);

CREATE TABLE IF NOT EXISTS sync_queue (
  id TEXT PRIMARY KEY NOT NULL,
  score_id TEXT NOT NULL,
  attempt_count INTEGER NOT NULL DEFAULT 0,
  last_error TEXT,
  created_at TEXT NOT NULL,
  abandoned_at TEXT
);
CREATE INDEX IF NOT EXISTS sync_queue_created_idx ON sync_queue (created_at);

CREATE TABLE IF NOT EXISTS conflicts (
  id TEXT PRIMARY KEY NOT NULL,
  game_id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  hole_number INTEGER NOT NULL,
  local_strokes INTEGER,
  server_strokes INTEGER,
  resolved_at TEXT NOT NULL,
  for_own_score INTEGER
);
CREATE INDEX IF NOT EXISTS conflicts_game_idx ON conflicts (game_id);
`;

/**
 * N3 (#1825): JSON-cache for metadata skjermene trenger — spill-bundelen
 * (`game:<id>`) og hjem-lista. Rent additiv, så en enhet som alt har N2-data
 * beholder hver eneste score- og kø-rad gjennom løftet.
 */
export const MIGRATION_V2 = `
CREATE TABLE IF NOT EXISTS cache_entries (
  key TEXT PRIMARY KEY NOT NULL,
  payload TEXT NOT NULL,
  fetched_at TEXT NOT NULL
);
`;

/**
 * #2256 PR 1: en tabell for telefonens egne innstillinger (temaet). Står her
 * fordi en telefon kan ha fått den; {@link MIGRATION_V4} fjerner den igjen.
 */
export const MIGRATION_V3 = `
CREATE TABLE IF NOT EXISTS device_settings (
  key TEXT PRIMARY KEY NOT NULL,
  value TEXT NOT NULL
);
`;

/**
 * #2256 PR 2: telefonens innstillinger har ett hjem, AsyncStorage, der
 * sollys, putter, eierstempelet og innloggingen alt bor. Temaet flyttes dit
 * (`lib/themePreference.ts`), og tabellen fra v3 fjernes. Verdiene i den leses
 * rett før, så ingen mister valget sitt ({@link takeLegacyDeviceSetting}).
 */
export const MIGRATION_V4 = `
DROP TABLE IF EXISTS device_settings;
`;

/**
 * #2580: «Hvem sitt utslag». Lagets valg per hull og køen som sender dem med
 * `set_team_tee_shot_if_newer`, felt for felt som webbens Dexie-tabeller
 * (`teeShots`, `teeShotQueue`). Rent additiv: en telefon på v4 beholder hver
 * rad.
 */
export const MIGRATION_V5 = `
CREATE TABLE IF NOT EXISTS tee_shots (
  id TEXT PRIMARY KEY NOT NULL,
  game_id TEXT NOT NULL,
  team_number INTEGER NOT NULL,
  hole_number INTEGER NOT NULL,
  tee_shot_by TEXT,
  entered_by TEXT NOT NULL,
  client_updated_at TEXT NOT NULL,
  server_updated_at TEXT
);
CREATE INDEX IF NOT EXISTS tee_shots_game_idx ON tee_shots (game_id);

CREATE TABLE IF NOT EXISTS tee_shot_queue (
  id TEXT PRIMARY KEY NOT NULL,
  tee_shot_id TEXT NOT NULL,
  attempt_count INTEGER NOT NULL DEFAULT 0,
  last_error TEXT,
  created_at TEXT NOT NULL,
  abandoned_at TEXT
);
CREATE INDEX IF NOT EXISTS tee_shot_queue_created_idx ON tee_shot_queue (created_at);
`;

/**
 * #2751: utslagsvalget i Patsome og foursomes, ett per spill og lag. Trykket
 * lagres her og sendes senere med `set_tee_starter_if_unset`. Rent additiv: en
 * telefon på v5 beholder hver rad.
 */
export const MIGRATION_V6 = `
CREATE TABLE IF NOT EXISTS tee_starters (
  game_id TEXT NOT NULL,
  team_number INTEGER NOT NULL,
  tee_starter_id TEXT NOT NULL,
  pending INTEGER NOT NULL DEFAULT 1,
  attempt_count INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (game_id, team_number)
);
`;

/**
 * Revisjonen 20.11 (p18): «Fjern varselet» merker et usendt slag eller utslag i
 * stedet for å slette det, så hullet fortsatt sier «ikke lagret». Rent
 * additivt: en nullbar kolonne i hver kø, hver rad står.
 */
export const MIGRATION_V7 = `
ALTER TABLE sync_queue ADD COLUMN dismissed_at TEXT;
ALTER TABLE tee_shot_queue ADD COLUMN dismissed_at TEXT;
`;

/**
 * #3174: konfliktvarselet vet om slaget tapte fordi en makker har levert. Rent
 * additivt: en nullbar kolonne, hver rad står.
 */
export const MIGRATION_V8 = `
ALTER TABLE conflicts ADD COLUMN team_delivered INTEGER;
`;

/**
 * Konfliktvarselet vet om kortet var låst, og hvorfor (`closed` eller `withdrawn`),
 * og raden om slagene er tastet på denne telefonen. Varsler fra før v9 kan ha feil tall
 * for kortet: venter ikke hullet i køen, får de tallet som står der, eller er over.
 */
export const MIGRATION_V9 = `
ALTER TABLE conflicts ADD COLUMN locked TEXT;
ALTER TABLE scores ADD COLUMN typed_here INTEGER;
UPDATE conflicts SET server_strokes = (SELECT strokes FROM scores WHERE scores.id = conflicts.id) WHERE id NOT IN (SELECT id FROM sync_queue);
DELETE FROM conflicts WHERE local_strokes IS server_strokes AND id NOT IN (SELECT id FROM sync_queue);
`;

/** Steg n løfter skjemaet til versjon n (`PRAGMA user_version`). Et nytt steg legges sist. */
const MIGRATIONS = [
  MIGRATION_V1,
  MIGRATION_V2,
  MIGRATION_V3,
  MIGRATION_V4,
  MIGRATION_V5,
  MIGRATION_V6,
  MIGRATION_V7,
  MIGRATION_V8,
  MIGRATION_V9,
];

/** Verdiene `device_settings` hadde da v4 fjernet den, til noen tar dem. */
const legacyDeviceSettings = new Map<string, string>();

/**
 * En verdi fra den fjernede `device_settings`-tabellen, én gang. Kalleren
 * flytter den til sitt eget hjem; neste kall gir `undefined`. Bare en telefon
 * som faktisk sto på v3, har noe her.
 */
export function takeLegacyDeviceSetting(key: string): string | undefined {
  const value = legacyDeviceSettings.get(key);
  legacyDeviceSettings.delete(key);
  return value;
}

let dbPromise: Promise<SQLite.SQLiteDatabase> | null = null;

async function openAndMigrate(): Promise<SQLite.SQLiteDatabase> {
  const db = await SQLite.openDatabaseAsync(DATABASE_NAME);
  // WAL er nødvendig, ikke pynt: `withExclusiveTransactionAsync` skriver på en
  // EGEN forbindelse, og bare i WAL kan en lesing på denne forbindelsen
  // fortsette mens den skrivelåsen står. Uten WAL svarer lesinger SQLITE_BUSY
  // midt i en skriving. Journal-modus er en varig egenskap ved fila.
  await db.execAsync('PRAGMA journal_mode = WAL;');

  const versionRow = await db.getFirstAsync<{ user_version: number }>(
    'PRAGMA user_version;',
  );
  const current = versionRow?.user_version ?? 0;
  // Sekvensielt, ett steg om gangen: en fersk installasjon går 0 → 1 → … → 9,
  // en enhet som alt kjørte N2 går 1 → 2 → … → 9 og beholder radene sine.
  // Skrittene rører aldri spillernes data: 1–3, 5 og 6 legger til tabeller, 7
  // og 8 legger til en kolonne, 9 legger til to og retter tallene i gamle varsler,
  // og 4 fjerner bare `device_settings`, etter at verdiene i den er lest.
  for (const [index, step] of MIGRATIONS.entries()) {
    const version = index + 1;
    if (current >= version) continue;
    if (version === 4) await readLegacyDeviceSettings(db);
    await migrateTo(db, version, step);
  }
  return db;
}

/**
 * Ett steg og versjonstallet i samme transaksjon (#3174). Appen kan bli stoppet
 * når som helst. Sto kolonnen fra steg 7 eller 8 mens tallet var det gamle, ville
 * `ADD COLUMN` feilet ved hver senere start, og de usendte slagene blitt liggende.
 */
async function migrateTo(db: SQLite.SQLiteDatabase, version: number, step: string): Promise<void> {
  try {
    // PRAGMA tar ikke bind-parametre; tallet er plassen i lista over, aldri brukerdata.
    await db.execAsync(`BEGIN IMMEDIATE;${step}PRAGMA user_version = ${version};COMMIT;`);
  } catch (err: unknown) {
    // Feilet alt BEGIN, finnes det ingenting å rulle tilbake, og den første feilen gjelder.
    await db.execAsync('ROLLBACK;').catch(() => undefined);
    throw err;
  }
}

/**
 * Leser `device_settings` inn i minnet før v4 fjerner den. En feil her skal
 * aldri stoppe migrasjonen: da er valget tapt, og appen følger telefonen.
 */
async function readLegacyDeviceSettings(db: SQLite.SQLiteDatabase): Promise<void> {
  try {
    const rows = await db.getAllAsync<{ key: string; value: string }>(
      'SELECT key, value FROM device_settings;',
    );
    for (const row of rows) legacyDeviceSettings.set(row.key, row.value);
  } catch (err: unknown) {
    console.error('[db] fikk ikke lest device_settings før v4', err);
  }
}

/** Én delt forbindelse for hele appen; åpnes og migreres ved første kall. */
export function getDb(): Promise<SQLite.SQLiteDatabase> {
  if (!dbPromise) {
    dbPromise = openAndMigrate().catch((err: unknown) => {
      // Ikke la en feilet åpning bli permanent — neste kall skal få prøve igjen.
      dbPromise = null;
      throw err;
    });
  }
  return dbPromise;
}

/**
 * Serialiserende kø for transaksjoner.
 *
 * `withExclusiveTransactionAsync` åpner en ny forbindelse og kjører `BEGIN` —
 * to overlappende kall ville kollidert med «database is locked». expo-sqlite
 * serialiserer dem ikke selv, så vi gjør det her: alt som skriver går gjennom
 * `withTxn`, og køen garanterer at bare én transaksjon er åpen om gangen.
 * Kjeden holdes i live også når en oppgave kaster.
 */
let txnChain: Promise<unknown> = Promise.resolve();

export function withTxn<T>(
  task: (txn: SQLite.SQLiteDatabase) => Promise<T>,
): Promise<T> {
  const run = txnChain.then(async () => {
    const db = await getDb();
    let result!: T;
    await db.withExclusiveTransactionAsync(async (txn) => {
      result = await task(txn);
    });
    return result;
  });
  txnChain = run.then(
    () => undefined,
    () => undefined,
  );
  return run;
}

/**
 * Tømmer alt lokalt lager: hver rad i hver tabell, skjemaet står igjen.
 *
 * Primitiven bor her, ikke i flyten som kaller den, fordi «glem denne enheten»
 * trengs to steder: konto-sletting (#1876) og utlogging (#1877). Regelen skal
 * ha ETT hjem, ikke to som kan drive fra hverandre.
 *
 * `DELETE FROM`, ikke `SQLite.deleteDatabaseAsync`: fila skal ikke rives bort
 * under den delte forbindelsen (`dbPromise` peker videre på den), og skjemaet
 * står klart til neste innlogging uten en ny migrasjonsrunde.
 *
 * Tabellene listes eksplisitt i stedet for å leses ut av `sqlite_master` —
 * en framtidig tabell skal være et bevisst valg om den ryker eller overlever.
 * `db.test.ts` leser tabell-lista fra basen og krever at hver eneste tabell er
 * tom etterpå, så en femte tabell som glemmes her blir rød.
 *
 * Trygt å kalle mens en sync-drain pågår: kallet står i `withTxn`-køen, så det
 * kolliderer aldri med en åpen skriving — drainens transaksjon fullføres først,
 * og radene den rakk å legge igjen ryker med i denne.
 */
export async function wipeLocalData(): Promise<void> {
  await withTxn(async (txn) => {
    await txn.runAsync('DELETE FROM scores;');
    await txn.runAsync('DELETE FROM sync_queue;');
    await txn.runAsync('DELETE FROM conflicts;');
    await txn.runAsync('DELETE FROM cache_entries;');
    await txn.runAsync('DELETE FROM tee_shots;');
    await txn.runAsync('DELETE FROM tee_shot_queue;');
    await txn.runAsync('DELETE FROM tee_starters;');
  });
  // Valg som ikke ble lagret, står bare i minnet. De skal heller ikke møte neste bruker.
  clearUnsavedChoices();
  // Finalistene i en minicup (#3199) står i AsyncStorage, og er spillernes id-er.
  await forgetSeenFinals();
}

// ---------------------------------------------------------------------------
// Rå rad-fasonger + mapping. Ingen annen fil rører snake_case.
// ---------------------------------------------------------------------------

interface ScoreRow {
  id: string;
  game_id: string;
  user_id: string;
  hole_number: number;
  strokes: number | null;
  putts: number | null;
  entered_by: string;
  client_updated_at: string;
  server_updated_at: string | null;
  typed_here: number | null;
}

interface TeeShotRow {
  id: string;
  game_id: string;
  team_number: number;
  hole_number: number;
  tee_shot_by: string | null;
  entered_by: string;
  client_updated_at: string;
  server_updated_at: string | null;
}

interface TeeStarterRow {
  game_id: string;
  team_number: number;
  tee_starter_id: string;
  pending: number;
  attempt_count: number;
}

interface TeeShotQueueRow {
  id: string;
  tee_shot_id: string;
  attempt_count: number;
  last_error: string | null;
  created_at: string;
  abandoned_at: string | null;
  dismissed_at: string | null;
}

interface QueueRow {
  id: string;
  score_id: string;
  attempt_count: number;
  last_error: string | null;
  created_at: string;
  abandoned_at: string | null;
  dismissed_at: string | null;
}

/**
 * Én cachet JSON-nyttelast. `key` er kallerens navnerom (`game:<id>`), `payload`
 * er ren JSON-tekst — dette laget tolker den aldri.
 */
export interface CacheEntry {
  key: string;
  payload: string;
  fetchedAt: string;
}

interface CacheRow {
  key: string;
  payload: string;
  fetched_at: string;
}

interface ConflictRow {
  id: string;
  game_id: string;
  user_id: string;
  hole_number: number;
  local_strokes: number | null;
  server_strokes: number | null;
  resolved_at: string;
  for_own_score: number | null;
  team_delivered: number | null;
  locked: ConflictRecord['locked'] | null;
}

function toLocalScore(row: ScoreRow): LocalScore {
  return {
    id: row.id,
    gameId: row.game_id,
    userId: row.user_id,
    holeNumber: row.hole_number,
    strokes: row.strokes,
    putts: row.putts,
    enteredBy: row.entered_by,
    clientUpdatedAt: row.client_updated_at,
    serverUpdatedAt: row.server_updated_at,
    typedHere: row.typed_here == null ? undefined : row.typed_here === 1,
  };
}

function toQueueItem(row: QueueRow): SyncQueueItem {
  return {
    id: row.id,
    scoreId: row.score_id,
    attemptCount: row.attempt_count,
    lastError: row.last_error,
    createdAt: row.created_at,
    abandonedAt: row.abandoned_at,
    dismissedAt: row.dismissed_at,
  };
}

function toLocalTeeShot(row: TeeShotRow): LocalTeeShot {
  return {
    id: row.id,
    gameId: row.game_id,
    teamNumber: row.team_number,
    holeNumber: row.hole_number,
    teeShotBy: row.tee_shot_by,
    enteredBy: row.entered_by,
    clientUpdatedAt: row.client_updated_at,
    serverUpdatedAt: row.server_updated_at,
  };
}

function toLocalTeeStarter(row: TeeStarterRow): LocalTeeStarter {
  return {
    gameId: row.game_id,
    teamNumber: row.team_number,
    teeStarterId: row.tee_starter_id,
    pending: row.pending === 1,
    attemptCount: row.attempt_count,
  };
}

function toTeeShotQueueItem(row: TeeShotQueueRow): TeeShotQueueItem {
  return {
    id: row.id,
    teeShotId: row.tee_shot_id,
    attemptCount: row.attempt_count,
    lastError: row.last_error,
    createdAt: row.created_at,
    abandonedAt: row.abandoned_at,
    dismissedAt: row.dismissed_at,
  };
}

function toCacheEntry(row: CacheRow): CacheEntry {
  return {
    key: row.key,
    payload: row.payload,
    fetchedAt: row.fetched_at,
  };
}

function toConflictRecord(row: ConflictRow): ConflictRecord {
  return {
    id: row.id,
    gameId: row.game_id,
    userId: row.user_id,
    holeNumber: row.hole_number,
    localStrokes: row.local_strokes,
    serverStrokes: row.server_strokes,
    resolvedAt: row.resolved_at,
    // SQLite har ingen boolean-type: 0/1, og NULL for rader skrevet før feltet
    // fantes (samme «undefined»-semantikk som webbens Dexie-rader).
    forOwnScore: row.for_own_score == null ? undefined : row.for_own_score === 1,
    teamDelivered: row.team_delivered == null ? undefined : row.team_delivered === 1,
    locked: row.locked ?? undefined,
  };
}

// ---------------------------------------------------------------------------
// Aksessorer. Alle tar en `SQLiteDatabase` slik at de virker både på den delte
// forbindelsen og på et `withTxn`-transaksjonsobjekt (som arver den).
// ---------------------------------------------------------------------------

export async function getScore(
  db: SQLite.SQLiteDatabase,
  id: string,
): Promise<LocalScore | undefined> {
  const row = await db.getFirstAsync<ScoreRow>(
    'SELECT * FROM scores WHERE id = $id;',
    { $id: id },
  );
  return row ? toLocalScore(row) : undefined;
}

export async function putScore(
  db: SQLite.SQLiteDatabase,
  score: LocalScore,
): Promise<void> {
  await db.runAsync(
    `INSERT OR REPLACE INTO scores
       (id, game_id, user_id, hole_number, strokes, putts, entered_by, client_updated_at, server_updated_at, typed_here)
     VALUES
       ($id, $game_id, $user_id, $hole_number, $strokes, $putts, $entered_by, $client_updated_at, $server_updated_at, $typed_here);`,
    {
      $id: score.id,
      $game_id: score.gameId,
      $user_id: score.userId,
      $hole_number: score.holeNumber,
      $strokes: score.strokes,
      $putts: score.putts,
      $entered_by: score.enteredBy,
      $client_updated_at: score.clientUpdatedAt,
      $server_updated_at: score.serverUpdatedAt,
      $typed_here: score.typedHere == null ? null : Number(score.typedHere),
    },
  );
}

/**
 * #2211: et avslått førstegangsslag. Serveren har ingen rad, så den lokale
 * slettes når drainen gjør opp et låst avslag (webbens `scores.delete`).
 */
export async function deleteScore(
  db: SQLite.SQLiteDatabase,
  id: string,
): Promise<void> {
  await db.runAsync('DELETE FROM scores WHERE id = $id;', { $id: id });
}

export async function listScoresForGame(
  db: SQLite.SQLiteDatabase,
  gameId: string,
): Promise<LocalScore[]> {
  const rows = await db.getAllAsync<ScoreRow>(
    'SELECT * FROM scores WHERE game_id = $game_id ORDER BY hole_number;',
    { $game_id: gameId },
  );
  return rows.map(toLocalScore);
}

export async function getQueueItem(db: SQLite.SQLiteDatabase, id: string): Promise<SyncQueueItem | undefined> {
  const row = await db.getFirstAsync<QueueRow>('SELECT * FROM sync_queue WHERE id = $id;', { $id: id });
  return row ? toQueueItem(row) : undefined;
}

/**
 * Hele køen i `createdAt`-rekkefølge — samme rekkefølge som webbens
 * `syncQueue.orderBy('createdAt')`. Køen er global (ett kø-rom for alle spill),
 * akkurat som på web; `queueScope.isActiveForGame` er filteret når en flate
 * bare skal rapportere for ett spill (#1370).
 */
export async function listQueue(
  db: SQLite.SQLiteDatabase,
): Promise<SyncQueueItem[]> {
  const rows = await db.getAllAsync<QueueRow>(
    'SELECT * FROM sync_queue ORDER BY created_at;',
  );
  return rows.map(toQueueItem);
}

export async function putQueueItem(
  db: SQLite.SQLiteDatabase,
  item: SyncQueueItem,
): Promise<void> {
  await db.runAsync(
    `INSERT OR REPLACE INTO sync_queue
       (id, score_id, attempt_count, last_error, created_at, abandoned_at, dismissed_at)
     VALUES
       ($id, $score_id, $attempt_count, $last_error, $created_at, $abandoned_at, $dismissed_at);`,
    {
      $id: item.id,
      $score_id: item.scoreId,
      $attempt_count: item.attemptCount,
      $last_error: item.lastError,
      $created_at: item.createdAt,
      $abandoned_at: item.abandonedAt ?? null,
      $dismissed_at: item.dismissedAt ?? null,
    },
  );
}

export async function deleteQueueItem(
  db: SQLite.SQLiteDatabase,
  id: string,
): Promise<void> {
  await db.runAsync('DELETE FROM sync_queue WHERE id = $id;', { $id: id });
}

/** Et forsøk til på et element som fortsatt skal prøves på nytt. */
export async function markQueueRetry(
  db: SQLite.SQLiteDatabase,
  id: string,
  patch: { attemptCount: number; lastError: string | null },
): Promise<void> {
  await db.runAsync(
    'UPDATE sync_queue SET attempt_count = $attempt_count, last_error = $last_error WHERE id = $id;',
    {
      $id: id,
      $attempt_count: patch.attemptCount,
      $last_error: patch.lastError,
    },
  );
}

/**
 * Karantene (#668): elementet gis opp og hoppes over av hver senere drain.
 * Raden blir stående som spor av feilen — den slettes aldri stille.
 */
export async function markQueueAbandoned(
  db: SQLite.SQLiteDatabase,
  id: string,
  patch: { attemptCount: number; lastError: string | null; abandonedAt: string },
): Promise<void> {
  await db.runAsync(
    // p18: en ny karantene skjules aldri av et gammelt «Fjern varselet».
    `UPDATE sync_queue
        SET attempt_count = $attempt_count, last_error = $last_error, abandoned_at = $abandoned_at,
            dismissed_at = NULL
      WHERE id = $id;`,
    {
      $id: id,
      $attempt_count: patch.attemptCount,
      $last_error: patch.lastError,
      $abandoned_at: patch.abandonedAt,
    },
  );
}

export async function putConflict(
  db: SQLite.SQLiteDatabase,
  record: ConflictRecord,
): Promise<void> {
  await db.runAsync(
    `INSERT OR REPLACE INTO conflicts
       (id, game_id, user_id, hole_number, local_strokes, server_strokes, resolved_at, for_own_score, team_delivered, locked)
     VALUES
       ($id, $game_id, $user_id, $hole_number, $local_strokes, $server_strokes, $resolved_at, $for_own_score, $team_delivered, $locked);`,
    {
      $id: record.id,
      $game_id: record.gameId,
      $user_id: record.userId,
      $hole_number: record.holeNumber,
      $local_strokes: record.localStrokes,
      $server_strokes: record.serverStrokes,
      $resolved_at: record.resolvedAt,
      $for_own_score:
        record.forOwnScore == null ? null : record.forOwnScore ? 1 : 0,
      $team_delivered: record.teamDelivered ? 1 : null,
      $locked: record.locked ?? null,
    },
  );
}

export async function getCacheEntry(
  db: SQLite.SQLiteDatabase,
  key: string,
): Promise<CacheEntry | undefined> {
  const row = await db.getFirstAsync<CacheRow>(
    'SELECT * FROM cache_entries WHERE key = $key;',
    { $key: key },
  );
  return row ? toCacheEntry(row) : undefined;
}

/**
 * Skriv (eller overskriv) en cachet nyttelast. `INSERT OR REPLACE` gjør en
 * refetch til en ren erstatning — det finnes aldri to versjoner av samme nøkkel.
 */
export async function putCacheEntry(
  db: SQLite.SQLiteDatabase,
  entry: CacheEntry,
): Promise<void> {
  await db.runAsync(
    `INSERT OR REPLACE INTO cache_entries (key, payload, fetched_at)
     VALUES ($key, $payload, $fetched_at);`,
    {
      $key: entry.key,
      $payload: entry.payload,
      $fetched_at: entry.fetchedAt,
    },
  );
}

/** Glem én cachet nyttelast (et spill som er borte, #1954 Del B). */
export async function deleteCacheEntry(
  db: SQLite.SQLiteDatabase,
  key: string,
): Promise<void> {
  await db.runAsync('DELETE FROM cache_entries WHERE key = $key;', { $key: key });
}

export async function getConflict(db: SQLite.SQLiteDatabase, id: string): Promise<ConflictRecord | undefined> {
  const row = await db.getFirstAsync<ConflictRow>('SELECT * FROM conflicts WHERE id = $id;', { $id: id });
  return row ? toConflictRecord(row) : undefined;
}

/** Alle konfliktpostene på telefonen, fra alle runder. */
export async function listConflicts(db: SQLite.SQLiteDatabase): Promise<ConflictRecord[]> {
  return (await db.getAllAsync<ConflictRow>('SELECT * FROM conflicts ORDER BY resolved_at DESC;')).map(toConflictRecord);
}

/** Konfliktene i runden, og slag fra andre runder som ikke kom med på kortet. */
export async function listConflictsForGame(
  db: SQLite.SQLiteDatabase,
  gameId: string,
): Promise<ConflictRecord[]> {
  const rows = await db.getAllAsync<ConflictRow>(
    'SELECT * FROM conflicts WHERE game_id = $game_id OR team_delivered = 1 OR locked IS NOT NULL ORDER BY resolved_at DESC;',
    { $game_id: gameId },
  );
  return rows.map(toConflictRecord);
}

/** Konfliktvarselet er lest og avvist (#1980, webbens `conflicts.delete`). */
export async function deleteConflict(
  db: SQLite.SQLiteDatabase,
  id: string,
): Promise<void> {
  await db.runAsync('DELETE FROM conflicts WHERE id = $id;', { $id: id });
}

// ---------------------------------------------------------------------------
// #2580: utslagene og køen deres. Samme mønster som slagene over.
// ---------------------------------------------------------------------------

export async function getTeeShot(
  db: SQLite.SQLiteDatabase,
  id: string,
): Promise<LocalTeeShot | undefined> {
  const row = await db.getFirstAsync<TeeShotRow>('SELECT * FROM tee_shots WHERE id = $id;', { $id: id });
  return row ? toLocalTeeShot(row) : undefined;
}

export async function putTeeShot(db: SQLite.SQLiteDatabase, shot: LocalTeeShot): Promise<void> {
  await db.runAsync(
    `INSERT OR REPLACE INTO tee_shots
       (id, game_id, team_number, hole_number, tee_shot_by, entered_by, client_updated_at, server_updated_at)
     VALUES
       ($id, $game_id, $team_number, $hole_number, $tee_shot_by, $entered_by, $client_updated_at, $server_updated_at);`,
    {
      $id: shot.id,
      $game_id: shot.gameId,
      $team_number: shot.teamNumber,
      $hole_number: shot.holeNumber,
      $tee_shot_by: shot.teeShotBy,
      $entered_by: shot.enteredBy,
      $client_updated_at: shot.clientUpdatedAt,
      $server_updated_at: shot.serverUpdatedAt,
    },
  );
}

/** Et avslått førstegangsvalg: serveren har ingen rad, så den lokale slettes. */
export async function deleteTeeShot(db: SQLite.SQLiteDatabase, id: string): Promise<void> {
  await db.runAsync('DELETE FROM tee_shots WHERE id = $id;', { $id: id });
}

export async function listTeeShotsForGame(
  db: SQLite.SQLiteDatabase,
  gameId: string,
): Promise<LocalTeeShot[]> {
  const rows = await db.getAllAsync<TeeShotRow>(
    'SELECT * FROM tee_shots WHERE game_id = $game_id ORDER BY team_number, hole_number;',
    { $game_id: gameId },
  );
  return rows.map(toLocalTeeShot);
}

/** Hele utslagskøen i `createdAt`-rekkefølge, global som slagkøen. */
export async function listTeeShotQueue(db: SQLite.SQLiteDatabase): Promise<TeeShotQueueItem[]> {
  const rows = await db.getAllAsync<TeeShotQueueRow>('SELECT * FROM tee_shot_queue ORDER BY created_at;');
  return rows.map(toTeeShotQueueItem);
}

export async function getTeeShotQueueItem(
  db: SQLite.SQLiteDatabase,
  id: string,
): Promise<TeeShotQueueItem | undefined> {
  const row = await db.getFirstAsync<TeeShotQueueRow>('SELECT * FROM tee_shot_queue WHERE id = $id;', { $id: id });
  return row ? toTeeShotQueueItem(row) : undefined;
}

export async function putTeeShotQueueItem(db: SQLite.SQLiteDatabase, item: TeeShotQueueItem): Promise<void> {
  await db.runAsync(
    `INSERT OR REPLACE INTO tee_shot_queue
       (id, tee_shot_id, attempt_count, last_error, created_at, abandoned_at, dismissed_at)
     VALUES
       ($id, $tee_shot_id, $attempt_count, $last_error, $created_at, $abandoned_at, $dismissed_at);`,
    {
      $id: item.id,
      $tee_shot_id: item.teeShotId,
      $attempt_count: item.attemptCount,
      $last_error: item.lastError,
      $created_at: item.createdAt,
      $abandoned_at: item.abandonedAt ?? null,
      $dismissed_at: item.dismissedAt ?? null,
    },
  );
}

export async function deleteTeeShotQueueItem(db: SQLite.SQLiteDatabase, id: string): Promise<void> {
  await db.runAsync('DELETE FROM tee_shot_queue WHERE id = $id;', { $id: id });
}

export async function markTeeShotQueueRetry(
  db: SQLite.SQLiteDatabase,
  id: string,
  patch: { attemptCount: number; lastError: string | null },
): Promise<void> {
  await db.runAsync(
    'UPDATE tee_shot_queue SET attempt_count = $attempt_count, last_error = $last_error WHERE id = $id;',
    { $id: id, $attempt_count: patch.attemptCount, $last_error: patch.lastError },
  );
}

/** Karantene (#668), som for slag: raden står igjen som spor av feilen. */
export async function markTeeShotQueueAbandoned(
  db: SQLite.SQLiteDatabase,
  id: string,
  patch: { attemptCount: number; lastError: string | null; abandonedAt: string },
): Promise<void> {
  await db.runAsync(
    `UPDATE tee_shot_queue
        SET attempt_count = $attempt_count, last_error = $last_error, abandoned_at = $abandoned_at,
            dismissed_at = NULL
      WHERE id = $id;`,
    { $id: id, $attempt_count: patch.attemptCount, $last_error: patch.lastError, $abandoned_at: patch.abandonedAt },
  );
}

// ---------------------------------------------------------------------------
// #2751: utslagsvalget. Ingen stempler: første valg som når serveren, gjelder.
// ---------------------------------------------------------------------------

export async function getTeeStarter(
  db: SQLite.SQLiteDatabase,
  gameId: string,
  teamNumber: number,
): Promise<LocalTeeStarter | undefined> {
  const row = await db.getFirstAsync<TeeStarterRow>(
    'SELECT * FROM tee_starters WHERE game_id = $game_id AND team_number = $team_number;',
    { $game_id: gameId, $team_number: teamNumber },
  );
  return row ? toLocalTeeStarter(row) : undefined;
}

/** Skriver valget bare når laget ikke har en rad: heller ikke telefonen overskriver et valg. */
export async function insertTeeStarterIfAbsent(
  db: SQLite.SQLiteDatabase,
  gameId: string,
  teamNumber: number,
  teeStarterId: string,
): Promise<void> {
  await db.runAsync(
    `INSERT OR IGNORE INTO tee_starters (game_id, team_number, tee_starter_id, pending, attempt_count)
     VALUES ($game_id, $team_number, $tee_starter_id, 1, 0);`,
    { $game_id: gameId, $team_number: teamNumber, $tee_starter_id: teeStarterId },
  );
}

export async function listTeeStartersForGame(
  db: SQLite.SQLiteDatabase,
  gameId: string,
): Promise<LocalTeeStarter[]> {
  const rows = await db.getAllAsync<TeeStarterRow>(
    'SELECT * FROM tee_starters WHERE game_id = $game_id ORDER BY team_number;',
    { $game_id: gameId },
  );
  return rows.map(toLocalTeeStarter);
}

export async function listPendingTeeStarters(db: SQLite.SQLiteDatabase): Promise<LocalTeeStarter[]> {
  const rows = await db.getAllAsync<TeeStarterRow>(
    'SELECT * FROM tee_starters WHERE pending = 1 ORDER BY game_id, team_number;',
  );
  return rows.map(toLocalTeeStarter);
}

/** Serveren svarte: raden tar valget som gjelder, og er ferdig sendt. */
export async function settleTeeStarter(
  db: SQLite.SQLiteDatabase,
  gameId: string,
  teamNumber: number,
  teeStarterId: string,
): Promise<void> {
  await db.runAsync(
    `UPDATE tee_starters SET tee_starter_id = $tee_starter_id, pending = 0
      WHERE game_id = $game_id AND team_number = $team_number;`,
    { $game_id: gameId, $team_number: teamNumber, $tee_starter_id: teeStarterId },
  );
}

/** Et mislykket forsøk. `pending: false` gir opp: raden står som hint på denne telefonen. */
export async function markTeeStarterAttempt(
  db: SQLite.SQLiteDatabase,
  gameId: string,
  teamNumber: number,
  { attemptCount, pending }: { attemptCount: number; pending: boolean },
): Promise<void> {
  await db.runAsync(
    `UPDATE tee_starters SET attempt_count = $attempt_count, pending = $pending
      WHERE game_id = $game_id AND team_number = $team_number;`,
    { $game_id: gameId, $team_number: teamNumber, $attempt_count: attemptCount, $pending: pending ? 1 : 0 },
  );
}

export async function deleteTeeStarter(
  db: SQLite.SQLiteDatabase,
  gameId: string,
  teamNumber: number,
): Promise<void> {
  await db.runAsync('DELETE FROM tee_starters WHERE game_id = $game_id AND team_number = $team_number;', {
    $game_id: gameId,
    $team_number: teamNumber,
  });
}
