// Native N2 (#1823): speil av webbens `lib/sync/syncWorker.ts`.
//
// Selve avgjørelsene er IKKE speilet — de importeres fra repo-kilden, samme
// filer webben kjører på: `syncRetryDecision` og `isLockedCardError` (#668,
// #2211), `interpretUpsertReply` (#2211) og `conflictRecordFor` (#1611). Det
// som er speilet her er rekkefølgen rundt dem: kø i createdAt-orden,
// karantene-hopp, RPC, ferskhets-sjekk (#1457), oppgjør av låste avslag og
// dequeue.
import {
  isFutureClockError,
  isLockedCardError,
  lastErrorAfter,
  REFUSED_TEE_SHOT_ERROR,
  REFUSED_WRITE_ERROR,
  syncRetryDecision,
} from '../../../../lib/sync/classifyError';
import { SERVER_TEE_SHOT_COLUMNS } from '../../../../lib/sync/teeShotRow';
import { lockedNotice, noticeAfterMerge, typedHereAfter } from '../../../../lib/sync/conflict';
import { interpretScoreReply, interpretUpsertReply } from '../../../../lib/sync/upsertReply';
import { isConfirmedLock, isTeamDelivery, LOCK_STATE_COLUMNS, type LockStateRow } from '../../../../lib/sync/lockedCard';
import { isOwnTeam, noticeForReplacedStroke, noticeForTeamDelivery } from '../../../../lib/sync/teamDelivered';
import { currentDeviceUserId, supabase } from '../supabase';
import {
  deleteConflict,
  deleteQueueItem,
  deleteScore,
  deleteTeeShot,
  deleteTeeShotQueueItem,
  deleteTeeStarter,
  getConflict,
  getDb,
  getQueueItem,
  getScore,
  getTeeShot,
  listPendingTeeStarters,
  listQueue,
  listTeeShotQueue,
  markQueueAbandoned,
  markQueueRetry,
  markTeeShotQueueAbandoned,
  markTeeShotQueueRetry,
  markTeeStarterAttempt,
  putConflict,
  putQueueItem,
  putScore,
  putTeeShot,
  settleTeeStarter,
  withTxn,
  type ConflictRecord,
  type LocalScore,
  type LocalTeeShot,
  type LocalTeeStarter,
  type SyncQueueItem,
  type TeeShotQueueItem,
} from './db';
import { isOwnerWipeBlocked } from './ownerWipeBlock';
import { announceStrokeReplaced } from './strokeReplaced';
import { isNetworkFailureMessage } from './timedFetch';

export interface DrainResult {
  pushed: number;
  rejected: number;
  errored: number;
  abandoned: number;
}

/** Siste faktiske drain — statuslinja i Sync-laben leser denne. */
export interface DrainLog extends DrainResult {
  at: string;
  reason: string;
  queued: number;
}

const EMPTY: DrainResult = { pushed: 0, rejected: 0, errored: 0, abandoned: 0 };
const EMPTY_TEE = { ...EMPTY, networkDown: false };

let inFlight = false;
// #2211: et kall som kom mens en drain pågikk, returnerte tomt og lot
// elementet vente på neste utløser. Husk det og kjør én gang til.
let rerunRequested = false;
let lastDrain: DrainLog | null = null;

export function getLastDrain(): DrainLog | null {
  return lastDrain;
}

/**
 * Tøm køen mot staging. `reason` er ren N2-diagnostikk (hvilken trigger fyrte)
 * og påvirker ingen beslutning — webbens `drainQueue` tar ingen argumenter.
 */
export async function drainQueue(reason = 'manuell'): Promise<DrainResult> {
  // `inFlight`-vakten: to parallelle drains ville sendt samme kø-element to
  // ganger og kjempet om de samme radene. Kallet huskes (#2211), og drainen
  // kjører én gang til når den som pågår, er ferdig.
  if (inFlight) {
    rerunRequested = true;
    return EMPTY;
  }
  // #1959: eierbytte-wipen kastet — køen tilhører forrige bruker.
  if (isOwnerWipeBlocked()) return EMPTY;
  inFlight = true;
  try {
    const db = await getDb();
    const queue = await listQueue(db);
    // #2580: utslagskøen leses samtidig og drenes etter slagene, som på webben.
    const teeShotQueue = await listTeeShotQueue(db);
    // #2751: utslagsvalgene sendes sist, og teller ikke i svaret eller i `queued`.
    const teeStarters = await listPendingTeeStarters(db);

    // #1368: hvem er innlogget på DENNE enheten. Leses én gang per drain —
    // konflikt-porten under trenger den for hvert element.
    const currentUserId = await currentDeviceUserId();

    let pushed = 0;
    let rejected = 0;
    let errored = 0;
    let abandoned = 0;
    // #1954 D2: satt ved første nettfeil. Da stopper drainen, så én drain er
    // bundet til ett tidstak (`timedFetch`), ikke til antall slag × tak. Resten
    // av køen venter på neste utløser (nett tilbake, forgrunn, neste tasting).
    let networkDown = false;

    for (const listed of queue) {
      // Leses på nytt når turen kommer, og etter slaget: en henting kan ha byttet
      // hullet siden køen ble listet, og tok elementet ut i samme steg. Tallet er da
      // en annen telefons, og skal ikke gjøres opp som tastet her.
      const score = await getScore(db, listed.scoreId);
      const item = await getQueueItem(db, listed.id);
      if (!item) continue;

      // Karantene (#668): et permanent feilende element vi allerede har gitt
      // opp. Hopp over det, så det aldri går inn i retry-løkka igjen; raden
      // blir stående som spor av feilen.
      if (item.abandonedAt) continue;

      if (!score) {
        // Hullet kan være tastet mellom de to lesingene over.
        await withTxn(async (txn) => {
          if (!(await getScore(txn, item.scoreId))) await deleteQueueItem(txn, item.id);
        });
        continue;
      }

      const { data, error } = await supabase.rpc('upsert_score_if_newer', {
        p_game_id: score.gameId,
        p_user_id: score.userId,
        p_hole_number: score.holeNumber,
        // scores.strokes er en nullbar kolonne; null er en gyldig «nullstill
        // slaget»-verdi. Den genererte RPC-arg-typen er non-null, derav castet.
        p_strokes: score.strokes as number,
        p_entered_by: score.enteredBy,
        p_client_updated_at: score.clientUpdatedAt,
        // #939: putts rir på samme LWW-rad. Send alltid gjeldende verdi, ellers
        // ville en slag-only-tasting nullet et lagret putte-tall.
        p_putts: (score.putts ?? null) as number,
      });

      if (error) {
        // K11-1 (#3042): telefonklokka går mer enn 5 minutter for fort, og 0109
        // avviste oppdateringen. Å vente på at ekte tid tar igjen klokka holdt
        // slaget (og «Lever») fast. Stemple om med serverens tid og send én
        // gang til. Ingenting å stemple om fra → nytt forsøk som før.
        if (
          isFutureClockError(error.message) &&
          (await restampFromServer(item, score, error.message))
        ) {
          rerunRequested = true;
          errored++;
          continue;
        }
        // #668: bare EKSPLISITT permanente feil (RLS / constraint / malformed)
        // teller mot taket. Nettverk, auth-utløp og rate-limit prøver videre i
        // det uendelige — et ekte slag skal aldri forsvinne fordi spilleren var
        // offline.
        const decision = syncRetryDecision({
          attemptCount: item.attemptCount,
          errorMessage: error.message,
        });
        // #2211: et låst kort (RLS-bruddet ved innsetting, eller 0148-vakta på
        // en oppdatering i en avsluttet runde) gjøres opp, ikke bare parkeres.
        if (decision === 'abandon' && isLockedCardError(error.message)) {
          const settled = await settleLockedRefusal(
            item,
            score,
            error.message,
            currentUserId,
          );
          if (settled === 'abandoned') abandoned++;
          else if (settled === 'server-wins') rejected++;
          else if (settled === 'errored') errored++;
          continue;
        }
        const marked = await markScoreItemIfUnchanged(
          item,
          score,
          decision === 'abandon'
            ? {
                attemptCount: item.attemptCount + 1,
                lastError: error.message,
                abandonedAt: new Date().toISOString(),
              }
            : { attemptCount: item.attemptCount + 1, lastError: lastErrorAfter(item.lastError, error.message) },
        );
        if (marked && decision === 'abandon') abandoned++;
        else if (marked) errored++;
        if (isNetworkFailureMessage(error.message)) {
          networkDown = true;
          break;
        }
        continue;
      }

      const row = Array.isArray(data) ? data[0] : data;
      const reply = interpretScoreReply(row, score);

      // #2211: kortet er låst (levert / trukket / runden ikke aktiv). RLS
      // filtrerte UPDATE-en til 0 rader, og RPC-en svarte med en NULL-rad uten
      // feil. Før ble den tatt ut av køen som om alt gikk bra, og telefonen
      // beholdt et tall serveren aldri tok imot.
      if (reply === 'refused') {
        const settled = await settleLockedRefusal(
          item,
          score,
          REFUSED_WRITE_ERROR,
          currentUserId,
        );
        if (settled === 'abandoned') abandoned++;
        else if (settled === 'server-wins') rejected++;
        else if (settled === 'errored') errored++;
        continue;
      }

      // Før transaksjonen: spørsmålet kan trenge nettet.
      const conflict =
        reply === 'server-wins' && row
          ? await noticeForReplacedStroke(supabase, {
              existing: score,
              incomingStrokes: row.strokes,
              serverStamp: row.client_updated_at,
              currentUserId,
            })
          : null;

      // #1457: alt etter RPC-en skjer i én transaksjon MED ferskhets-sjekk.
      // Spilleren kan ha tastet videre på samme felt mens RPC-en var i lufta —
      // da har writeScore re-putt kø-elementet (samme id) for den NYERE
      // verdien. Uten sjekken slettet dequeue-en det nye elementet ubetinget,
      // køen så tom ut, og databasen beholdt mellomverdien til neste tasting.
      // Endret rad → rør ingenting; neste drain laster opp sluttverdien.
      const outcome = await withTxn(async (txn) => {
        const current = await getScore(txn, item.scoreId);
        if (!current || current.clientUpdatedAt !== score.clientUpdatedAt) {
          return 'edited-mid-flight' as const;
        }

        // #3174: et slag ført på denne telefonen er lagret, så et eldre varsel om
        // hullet er over. Er elementet borte fra køen, la hentingen inn tallet fra en
        // annen telefon imens, og varselet om det er ikke lest.
        // Er bare puttene tastet, gjelder varselet fortsatt slagene, og står.
        if (reply !== 'server-wins' && score.typedHere !== false && (await getQueueItem(txn, item.id))) {
          await deleteConflict(txn, item.scoreId);
        }

        if (reply === 'applied' && row) {
          await putScore(txn, {
            ...current,
            serverUpdatedAt: row.updated_at,
            // K11-1 (#3042): behold stempelet serveren lagret. Det avviker fra
            // vårt når 0251 byttet et stempel langt fram med now(); vårt ville
            // gjort hver senere, ekte retting eldre enn raden.
            clientUpdatedAt: row.client_updated_at ?? current.clientUpdatedAt,
          });
          await deleteQueueItem(txn, item.id);
          return 'applied' as const;
        }

        // Serveren beholdt en nyere-eller-lik rad (`interpretUpsertReply`):
        //
        // - 'server-wins': skriv server-raden over den lokale (ekte LWW).
        // - 'kept-local': samme øyeblikk og tall — ekkoet av en skriving som alt er
        //   lagret, men der svaret gikk tapt. Behold lokal, ta den ut av køen.
        if (reply === 'server-wins' && row) {
          const typedHere = await settleNotice(txn, score, conflict, row.strokes);

          await putScore(txn, {
            ...current,
            strokes: row.strokes,
            // #939: hold putts i takt med den vinnende server-raden, ellers
            // ville en senere lokal endring merget et foreldet putte-tall.
            putts: row.putts ?? null,
            enteredBy: row.entered_by ?? current.enteredBy,
            clientUpdatedAt: row.client_updated_at,
            serverUpdatedAt: row.updated_at,
            typedHere,
          });
          await deleteQueueItem(txn, item.id);
          return 'server-wins' as const;
        }

        // 'kept-local': behold lokale data, bare ta den ut av køen.
        await deleteQueueItem(txn, item.id);
        return 'kept-local' as const;
      });

      if (outcome === 'edited-mid-flight') continue;
      if (outcome === 'applied') pushed++;
      else if (outcome === 'server-wins') rejected++;
      if (outcome === 'server-wins') announceStrokeReplaced(score.gameId);
    }

    const tee = networkDown ? EMPTY_TEE : await drainTeeShots(teeShotQueue, currentUserId);
    // Et hint skal ikke holde igjen noen flate som venter på at køen er tom, og
    // en feil her skal ikke velte drainen.
    if (!networkDown && !tee.networkDown) {
      await drainTeeStarters(teeStarters, currentUserId).catch((err: unknown) => {
        console.error('[drainTeeStarters] feilet', err);
      });
    }
    const result: DrainResult = {
      pushed: pushed + tee.pushed,
      rejected: rejected + tee.rejected,
      errored: errored + tee.errored,
      abandoned: abandoned + tee.abandoned,
    };
    lastDrain = {
      ...result,
      at: new Date().toISOString(),
      reason,
      queued: queue.length + teeShotQueue.length,
    };
    return result;
  } catch (err: unknown) {
    // Revisjonen 20.11 (p18): utløserne og skjermene kaller dette og glemmer
    // det (`void drainQueue(...)`). Et uventet unntak (SQLite, en RPC som
    // avviser) ble et ubehandlet løfte. Logg det; køen står, og neste utløser
    // prøver igjen.
    console.error('[drainQueue] feilet', err);
    return EMPTY;
  } finally {
    inFlight = false;
    if (rerunRequested) {
      rerunRequested = false;
      void drainQueue('etter pågående drain');
    }
  }
}

type FailedAttempt =
  | { attemptCount: number; lastError: string | null }
  | { attemptCount: number; lastError: string | null; abandonedAt: string };

/**
 * Revisjonen 20.11 (p18): skriv et mislykket forsøk på kø-elementet bare når
 * raden fortsatt er den som ble sendt. Spilleren kan ha tastet på nytt mens
 * RPC-en var i lufta; da har writeScore lagt elementet i køen på nytt (samme
 * id, forsøk 0) for den nyere verdien. Å stemple den foreldede feilen på det —
 * verst karantenen — holdt den nye verdien igjen for godt. Samme ferskhets-
 * sjekk som suksessgrenen (#1457). Usann når raden har gått videre.
 */
async function markScoreItemIfUnchanged(
  item: SyncQueueItem,
  sent: LocalScore,
  attempt: FailedAttempt,
): Promise<boolean> {
  return withTxn(async (txn) => {
    const current = await getScore(txn, item.scoreId);
    if (!current || current.clientUpdatedAt !== sent.clientUpdatedAt) return false;
    if ('abandonedAt' in attempt) await markQueueAbandoned(txn, item.id, attempt);
    else await markQueueRetry(txn, item.id, attempt);
    return true;
  });
}

type ServerScoreRow = {
  strokes: number | null;
  putts: number | null;
  entered_by: string;
  client_updated_at: string;
  updated_at: string;
};

/**
 * Serverens rad for hullet et kø-element bærer: én rad, etter spill, spiller og
 * hull. `row: null` = serveren har ingen; `ok: false` = lesingen feilet. Begge
 * avslagsveiene leser den — oppgjøret av et låst kort (#2211) og omstemplingen
 * for en klokke som går for fort (K11-1) — så det er ett lesested.
 */
async function readServerScore(
  score: LocalScore,
): Promise<{ ok: true; row: ServerScoreRow | null } | { ok: false }> {
  try {
    const { data, error } = await supabase
      .from('scores')
      .select('strokes, putts, entered_by, client_updated_at, updated_at')
      .eq('game_id', score.gameId)
      .eq('user_id', score.userId)
      .eq('hole_number', score.holeNumber)
      .maybeSingle();
    if (error) return { ok: false };
    return { ok: true, row: data };
  } catch {
    return { ok: false };
  }
}

/**
 * K11-1 (#3042): etter 0109-avslaget for en klokke som går for fort får raden
 * serverens stempel + 1 ms — strengt nyere enn serverraden, så RPC-en tar den,
 * og ikke lenger foran serverens klokke. Verdien er den samme; bare
 * rekkefølgen mot en retting fra en annen telefon i samme millisekund flytter
 * seg. Skrives i én transaksjon med ferskhets-sjekken (#1457), på raden og på
 * kø-elementets `createdAt`. Speiler webbens `restampFromServer`. Usann når
 * ingenting ble stemplet om: serverraden kunne ikke leses, har intet brukbart
 * stempel, ville ikke flyttet stempelet bakover, eller raden ble endret mens
 * RPC-en var i lufta.
 */
async function restampFromServer(
  item: SyncQueueItem,
  sent: LocalScore,
  lastError: string,
): Promise<boolean> {
  const read = await readServerScore(sent);
  if (!read.ok || !read.row) return false;
  const next = Date.parse(read.row.client_updated_at) + 1;
  // Sammenlign øyeblikk (#2211). Et uleselig stempel er NaN og stopper her òg.
  if (!(next < Date.parse(sent.clientUpdatedAt))) return false;
  const restamp = new Date(next).toISOString();

  return withTxn(async (txn) => {
    const current = await getScore(txn, item.scoreId);
    if (!current || current.clientUpdatedAt !== sent.clientUpdatedAt) return false;
    await putScore(txn, { ...current, clientUpdatedAt: restamp });
    await putQueueItem(txn, {
      ...item,
      createdAt: restamp,
      attemptCount: item.attemptCount + 1,
      lastError,
    });
    return true;
  });
}

/** `markScoreItemIfUnchanged` for utslagskøen (#2580). */
async function markTeeShotItemIfUnchanged(
  item: TeeShotQueueItem,
  sent: LocalTeeShot,
  attempt: FailedAttempt,
): Promise<boolean> {
  return withTxn(async (txn) => {
    const current = await getTeeShot(txn, item.teeShotId);
    if (!current || current.clientUpdatedAt !== sent.clientUpdatedAt) return false;
    if ('abandonedAt' in attempt) await markTeeShotQueueAbandoned(txn, item.id, attempt);
    else await markTeeShotQueueRetry(txn, item.id, attempt);
    return true;
  });
}

/**
 * #2211: gjør opp en skriving serveren avviste fordi kortet er låst. Et låst
 * kort viser det kortet faktisk har, og varselet forklarer hvorfor endringen
 * ikke kom med. Speiler webbens `settleLockedRefusal` i `lib/sync/syncWorker.ts`.
 *
 * - Uten sesjon: en tapt sesjon gir nøyaktig samme RLS-feil som et låst kort.
 *   Å slette på det ville brutt kjerne-invarianten i `classifyError.ts` (en
 *   utløpt sesjon sletter aldri slag), så bare tell opp forsøket.
 * - Feiler serverlesingen: tell opp, la elementet stå. Et avslag går aldri i
 *   karantene før telefonen har rettet seg etter serveren.
 * - Raden er redigert mens RPC-en var i lufta (#1457): rør ingenting.
 * - Ellers: lokal rad ← serverens rad (eller slettet når serveren ikke har
 *   noen). Elementet går ut av køen, og varselet er en konfliktpost med tallet
 *   som ble tastet, og kortets (`lockedNotice`).
 * - Er bare puttene ulike: ingen konfliktpost, for den gjelder slag. Elementet
 *   settes i karantene, og karantenebanneret er varselet.
 * - #3174: låst fordi leserens eget lag har levert (`isTeamDelivery`, `isOwnTeam`):
 *   konfliktposten sier det.
 */
async function settleLockedRefusal(
  item: SyncQueueItem,
  score: LocalScore,
  lastError: string,
  currentUserId: string | null,
): Promise<'abandoned' | 'server-wins' | 'errored' | 'edited-mid-flight'> {
  const keepForRetry = async () => {
    const marked = await markScoreItemIfUnchanged(item, score, {
      attemptCount: item.attemptCount + 1,
      lastError,
    });
    return marked ? ('errored' as const) : ('edited-mid-flight' as const);
  };

  if (currentUserId == null) return keepForRetry();

  const read = await readServerScore(score);
  if (!read.ok) return keepForRetry();
  const serverRow = read.row;

  // p18: oppgjøret erstatter det lokale slaget — med serverens rad, eller ved
  // å slette det når serveren ikke har noen. Gjør begge deler bare når låsen er
  // bekreftet (`isConfirmedLock`); et avslag som ikke er en lås (enheten fører
  // kanskje ikke lenger for en makker), lar det usendte slaget stå, «ikke
  // sendt», og prøver igjen.
  let teamDelivered: boolean;
  let withdrawn: boolean;
  try {
    const { data, error } = await supabase
      .from('game_players')
      .select(LOCK_STATE_COLUMNS)
      .eq('game_id', score.gameId)
      .eq('user_id', score.userId)
      .maybeSingle();
    const lock = data as LockStateRow | null;
    if (error || !isConfirmedLock(lock)) return keepForRetry();
    withdrawn = lock.withdrawn_at != null;
    teamDelivered = isTeamDelivery(lock, score.holeNumber) && (await isOwnTeam(supabase, score, currentUserId));
  } catch {
    return keepForRetry();
  }
  const replaced = { existing: score, incomingStrokes: serverRow?.strokes ?? null, currentUserId };
  // #3174: gjøres opp som et slag laglåsen avviste (0279).
  const notice = teamDelivered
    ? noticeForTeamDelivery(replaced)
    : lockedNotice(replaced, withdrawn ? 'withdrawn' : 'closed');
  const onlyPuttsLost =
    !teamDelivered && notice == null && (score.putts ?? null) !== (serverRow?.putts ?? null);

  const settled = await withTxn(async (txn) => {
    const current = await getScore(txn, item.scoreId);
    if (!current || current.clientUpdatedAt !== score.clientUpdatedAt) {
      return 'edited-mid-flight' as const;
    }
    const typedHere = await settleNotice(txn, score, notice, replaced.incomingStrokes);
    await takeServerScore(txn, current, serverRow, typedHere);
    if (onlyPuttsLost) {
      await markQueueAbandoned(txn, item.id, {
        attemptCount: item.attemptCount + 1,
        lastError,
        abandonedAt: new Date().toISOString(),
      });
      return 'abandoned' as const;
    }
    await deleteQueueItem(txn, item.id);
    return 'server-wins' as const;
  });
  if (settled !== 'edited-mid-flight') announceStrokeReplaced(score.gameId);
  return settled;
}

type Txn = Parameters<Parameters<typeof withTxn>[0]>[0];

/** Hullets varsel etter at serverens tall tok over for `sent`, og radens nye merke. */
async function settleNotice(txn: Txn, sent: LocalScore, fresh: ConflictRecord | null, strokes: number | null): Promise<boolean | undefined> {
  const notice = noticeAfterMerge(await getConflict(txn, sent.id), fresh, sent, strokes, true);
  if (notice === 'over') await deleteConflict(txn, sent.id);
  else if (notice) await putConflict(txn, notice);
  return typedHereAfter(sent, strokes, notice);
}

/** Lokal rad ← serverens rad, eller borte når serveren ikke har noen. */
async function takeServerScore(txn: Txn, current: LocalScore, row: ServerScoreRow | null, typedHere?: boolean): Promise<void> {
  if (!row) return deleteScore(txn, current.id);
  await putScore(txn, {
    ...current,
    strokes: row.strokes,
    putts: row.putts ?? null,
    enteredBy: row.entered_by,
    clientUpdatedAt: row.client_updated_at,
    serverUpdatedAt: row.updated_at,
    typedHere,
  });
}

/** `takeServerScore` for et utslag (#2580). */
async function takeServerTeeShot(txn: Txn, current: LocalTeeShot, row: ServerTeeShot | null): Promise<void> {
  if (!row) return deleteTeeShot(txn, current.id);
  await putTeeShot(txn, {
    ...current,
    teeShotBy: row.tee_shot_by,
    enteredBy: row.entered_by,
    clientUpdatedAt: row.client_updated_at,
    serverUpdatedAt: row.updated_at,
  });
}

/**
 * Spilleren fjerner varselet om elementer i karantene. Hvert element går ut av
 * køen, så «Logg ut» ikke teller det, og hullet får serverens verdi i samme steg:
 * et hull ser aldri sendt ut med et tall serveren ikke har. Et avslag på et låst
 * kort har alt gjort det. Usann når serveren ikke kunne spørres om ett eller flere:
 * de står, med varselet. Et element som er tastet på nytt siden, er ikke i
 * karantene lenger og står også. Speiler webbens `discardUnsent`.
 */
export async function discardUnsent(items: readonly (SyncQueueItem | TeeShotQueueItem)[]): Promise<boolean> {
  const db = await getDb();
  const signedIn = (await currentDeviceUserId()) != null;
  let all = true;
  for (const item of items) {
    const settled = isLockedCardError(item.lastError);
    if ('teeShotId' in item) {
      const shot = settled ? undefined : await getTeeShot(db, item.teeShotId);
      const read = !shot ? null : signedIn ? await readServerTeeShot(shot) : { ok: false as const };
      if (read && !read.ok) {
        all = false;
        continue;
      }
      await withTxn(async (txn) => {
        const queued = (await listTeeShotQueue(txn)).find((q) => q.id === item.id);
        if (queued?.abandonedAt == null) return;
        if (shot && read) await takeServerTeeShot(txn, shot, read.row);
        await deleteTeeShotQueueItem(txn, item.id);
      });
      continue;
    }
    const score = settled ? undefined : await getScore(db, item.scoreId);
    const read = !score ? null : signedIn ? await readServerScore(score) : { ok: false as const };
    if (read && !read.ok) {
      all = false;
      continue;
    }
    await withTxn(async (txn) => {
      const queued = (await listQueue(txn)).find((q) => q.id === item.id);
      if (queued?.abandonedAt == null) return;
      if (score && read) await takeServerScore(txn, score, read.row);
      await deleteQueueItem(txn, item.id);
    });
    if (score) announceStrokeReplaced(score.gameId);
  }
  return all;
}

type ServerTeeShot = {
  tee_shot_by: string | null;
  entered_by: string;
  client_updated_at: string;
  updated_at: string;
};

/** `readServerScore` for et utslag (#2580). */
async function readServerTeeShot(
  shot: LocalTeeShot,
): Promise<{ ok: true; row: ServerTeeShot | null } | { ok: false }> {
  try {
    const { data, error } = await supabase
      .from('team_tee_shots')
      .select(SERVER_TEE_SHOT_COLUMNS)
      .eq('game_id', shot.gameId)
      .eq('team_number', shot.teamNumber)
      .eq('hole_number', shot.holeNumber)
      .maybeSingle();
    if (error) return { ok: false };
    return { ok: true, row: data };
  } catch {
    return { ok: false };
  }
}

/**
 * #2580: utslagsgrenen av drainen, speil av webbens `drainTeeShots`. Samme
 * regler som slagene: en permanent feil går i karantene etter taket, en
 * forbigående prøves igjen, og et avslag (RPC-ens rad med bare NULL) setter den
 * lokale raden tilbake til serverens og karantenerer elementet, så banneret kan
 * forklare det. Ingenting forsvinner i stillhet.
 */
async function drainTeeShots(
  queue: readonly TeeShotQueueItem[],
  currentUserId: string | null,
): Promise<DrainResult & { networkDown: boolean }> {
  const counts = { ...EMPTY_TEE };
  if (queue.length === 0) return counts;
  const db = await getDb();

  for (const item of queue) {
    if (item.abandonedAt) continue;

    const shot = await getTeeShot(db, item.teeShotId);
    if (!shot) {
      await withTxn((txn) => deleteTeeShotQueueItem(txn, item.id));
      continue;
    }

    const { data, error } = await supabase.rpc('set_team_tee_shot_if_newer', {
      p_game_id: shot.gameId,
      p_team_number: shot.teamNumber,
      p_hole_number: shot.holeNumber,
      // null tømmer valget; den genererte arg-typen er non-null, derav castet.
      p_tee_shot_by: shot.teeShotBy as string,
      p_client_updated_at: shot.clientUpdatedAt,
    });

    if (error) {
      const decision = syncRetryDecision({ attemptCount: item.attemptCount, errorMessage: error.message });
      const marked = await markTeeShotItemIfUnchanged(
        item,
        shot,
        decision === 'abandon'
          ? {
              attemptCount: item.attemptCount + 1,
              lastError: error.message,
              abandonedAt: new Date().toISOString(),
            }
          : { attemptCount: item.attemptCount + 1, lastError: error.message },
      );
      if (marked && decision === 'abandon') counts.abandoned++;
      else if (marked) counts.errored++;
      // #1954 D2: samme stopp som slagene, ved første nettfeil.
      if (isNetworkFailureMessage(error.message)) {
        counts.networkDown = true;
        break;
      }
      continue;
    }

    const row = Array.isArray(data) ? data[0] : data;
    const reply = interpretUpsertReply(row, shot.clientUpdatedAt);

    if (reply === 'refused') {
      const settled = await settleRefusedTeeShot(item, shot, currentUserId);
      if (settled === 'abandoned') counts.abandoned++;
      else if (settled === 'errored') counts.errored++;
      continue;
    }

    // #1457: laget kan ha trykket igjen mens RPC-en var i lufta; da har
    // writeTeeShot lagt den nyere verdien i køen under samme id.
    const outcome = await withTxn(async (txn) => {
      const current = await getTeeShot(txn, item.teeShotId);
      if (!current || current.clientUpdatedAt !== shot.clientUpdatedAt) return 'edited-mid-flight' as const;
      if (reply === 'applied' && row) {
        await putTeeShot(txn, { ...current, serverUpdatedAt: row.updated_at });
        await deleteTeeShotQueueItem(txn, item.id);
        return 'applied' as const;
      }
      if (reply === 'server-wins' && row) {
        await putTeeShot(txn, {
          ...current,
          teeShotBy: row.tee_shot_by,
          enteredBy: row.entered_by,
          clientUpdatedAt: row.client_updated_at,
          serverUpdatedAt: row.updated_at,
        });
        await deleteTeeShotQueueItem(txn, item.id);
        return 'server-wins' as const;
      }
      await deleteTeeShotQueueItem(txn, item.id);
      return 'kept-local' as const;
    });

    if (outcome === 'applied') counts.pushed++;
    else if (outcome === 'server-wins') counts.rejected++;
  }

  return counts;
}

/**
 * #2580: gjør opp et utslag RPC-en avviste, som `settleLockedRefusal`: uten
 * sesjon, eller når serverlesingen feiler, telles forsøket og elementet står;
 * ellers settes den lokale raden tilbake til serverens (eller slettes når
 * serveren ikke har noen), og elementet karantenereres med
 * REFUSED_TEE_SHOT_ERROR, som banneret leser som låst.
 */
async function settleRefusedTeeShot(
  item: TeeShotQueueItem,
  shot: LocalTeeShot,
  currentUserId: string | null,
): Promise<'abandoned' | 'errored' | 'edited-mid-flight'> {
  const keepForRetry = async () => {
    const marked = await markTeeShotItemIfUnchanged(item, shot, {
      attemptCount: item.attemptCount + 1,
      lastError: REFUSED_TEE_SHOT_ERROR,
    });
    return marked ? ('errored' as const) : ('edited-mid-flight' as const);
  };

  if (currentUserId == null) return keepForRetry();

  const read = await readServerTeeShot(shot);
  if (!read.ok) return keepForRetry();

  return withTxn(async (txn) => {
    const current = await getTeeShot(txn, item.teeShotId);
    if (!current || current.clientUpdatedAt !== shot.clientUpdatedAt) return 'edited-mid-flight' as const;
    await takeServerTeeShot(txn, current, read.row);
    await markTeeShotQueueAbandoned(txn, item.id, {
      attemptCount: item.attemptCount + 1,
      lastError: REFUSED_TEE_SHOT_ERROR,
      abandonedAt: new Date().toISOString(),
    });
    return 'abandoned' as const;
  });
}

/**
 * #2751: utslagsvalgene som venter. Regelen er serverens: første valg som når
 * den, gjelder, og svaret er valget som står. Et svar som går tapt, er ufarlig,
 * for neste forsøk får samme verdi tilbake.
 *
 * - Serveren svarer med et valg: raden tar det og er ferdig sendt. Kom makkeren
 *   først, bytter hintet navn uten melding.
 * - Avslag (rad med bare NULL: spillet er avsluttet, eller den valgte er ikke
 *   lenger på laget): raden slettes stille og hendelsen logges.
 * - Feil: nettstopp og tak som `drainTeeShots`. Etter taket slutter telefonen å
 *   sende, og raden står som hint her.
 *
 * Uten sesjon sendes ingenting, og raden venter. Kallet ville gått som anon, som
 * ikke har tilgang til funksjonen, og den feilen teller som permanent: en
 * utlogget telefon ville brukt opp forsøkene på et valg serveren aldri har sett.
 */
async function drainTeeStarters(
  pending: readonly LocalTeeStarter[],
  currentUserId: string | null,
): Promise<void> {
  if (currentUserId == null) return;
  for (const row of pending) {
    const { gameId, teamNumber, teeStarterId, attemptCount } = row;
    const { data, error } = await supabase.rpc('set_tee_starter_if_unset', {
      p_game_id: gameId,
      p_team_number: teamNumber,
      p_tee_starter: teeStarterId,
    });

    if (error) {
      const decision = syncRetryDecision({ attemptCount, errorMessage: error.message });
      await withTxn((txn) =>
        markTeeStarterAttempt(txn, gameId, teamNumber, {
          attemptCount: attemptCount + 1,
          pending: decision !== 'abandon',
        }),
      );
      if (isNetworkFailureMessage(error.message)) break;
      continue;
    }

    const reply = Array.isArray(data) ? data[0] : data;
    const standing = reply?.tee_starter ?? null;
    if (standing != null) {
      await withTxn((txn) => settleTeeStarter(txn, gameId, teamNumber, standing));
      continue;
    }
    console.warn('[drainTeeStarters] serveren avviste valget', { gameId, teamNumber });
    await withTxn((txn) => deleteTeeStarter(txn, gameId, teamNumber));
  }
}
