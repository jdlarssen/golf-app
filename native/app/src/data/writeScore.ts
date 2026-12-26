// Native N2 (#1823): speil av webbens `lib/sync/writeScore.ts`.
//
// Samme tre regler, ord for ord:
//  1. Merge — et UTELATT felt (`undefined`) beholder verdien som ligger der,
//     en eksplisitt `null` nuller den. Slag-tasting og putt-tasting kan dermed
//     skrive hvert sitt felt uten å vaske ut det andre, og RPC-en får alltid
//     hele det gjeldende paret (LWW gjelder hele raden).
//  2. Strengt økende `clientUpdatedAt` per (spill, spiller, hull).
//  3. Score + kø-rad i ÉN transaksjon — aldri en rad uten kø-element.
import {
  getScore,
  putQueueItem,
  putScore,
  scoreKey,
  withTxn,
  type LocalScore,
} from './db';

interface WriteScoreArgs {
  gameId: string;
  userId: string;
  holeNumber: number;
  strokes?: number | null;
  /**
   * Revisjonen 20.11 (p18): slagene regnet ut fra det som ER lagret, inne i
   * transaksjonen. «−»/«+» i kortveien leste tallet fra skjermens tilstand, som
   * henger etter til neste lesing: to raske trykk så begge samme tall. Brukes
   * bare når `strokes` er utelatt.
   */
  strokesFrom?: (current: number | null) => number | null;
  putts?: number | null;
  enteredBy: string;
}

/**
 * Strengt økende `clientUpdatedAt` for denne (gameId, userId, holeNumber).
 *
 * Serveren applyer bare på strict `>`. To tastinger på samme millisekund ville
 * derfor fått den andre RPC-en avvist, og drainen ville skrevet den ELDRE
 * server-raden over den lokale — spillerens siste trykk forsvant stille.
 *
 * Tar raden som allerede er lest (writeScore leser den én gang for mergen), så
 * dette er ren aritmetikk uten ekstra DB-tur.
 */
function strictlyIncreasingTimestamp(
  existing: LocalScore | undefined,
  nowIso: string,
): string {
  if (!existing) return nowIso;
  // Sammenlign ØYEBLIKK, ikke strenger (#2211): det lagrede stempelet kan ha
  // serverens format (`…+00:00`, lagret av server-wins og av oppgjøret av et
  // låst avslag), og som strenger er `…:00.000Z` større enn `…:00+00:00` for
  // samme øyeblikk.
  const stored = Date.parse(existing.clientUpdatedAt);
  // Et stempel som ikke kan tolkes, kan ikke bumpes; da er nå det eneste fornuftige.
  if (Number.isNaN(stored) || Date.parse(nowIso) > stored) return nowIso;
  // nå er <= lagret → bump lagret med 1 ms for å garantere strict >.
  return new Date(stored + 1).toISOString();
}

export async function writeScore(args: WriteScoreArgs): Promise<LocalScore> {
  const id = scoreKey(args.gameId, args.userId, args.holeNumber);
  const nowIso = new Date().toISOString();

  // Lesingen skjer INNE i transaksjonen (webben leser rett utenfor sin Dexie-
  // transaksjon). Samme resultat, men les-endre-skriv blir atomisk også når en
  // drain rører den samme raden samtidig.
  return withTxn(async (txn) => {
    const existing = await getScore(txn, id);
    const clientUpdatedAt = strictlyIncreasingTimestamp(existing, nowIso);

    const row: LocalScore = {
      id,
      gameId: args.gameId,
      userId: args.userId,
      holeNumber: args.holeNumber,
      strokes:
        args.strokes !== undefined
          ? args.strokes
          : args.strokesFrom
            ? args.strokesFrom(existing?.strokes ?? null)
            : (existing?.strokes ?? null),
      putts: args.putts !== undefined ? args.putts : (existing?.putts ?? null),
      enteredBy: args.enteredBy,
      clientUpdatedAt,
      serverUpdatedAt: null,
      // Bare putter: slagene er fortsatt den de var sine.
      typedHere:
        args.strokes !== undefined || args.strokesFrom !== undefined || (existing ? existing.typedHere : false),
    };

    await putScore(txn, row);
    // Kø-id = score-id: en ny tasting på samme hull erstatter det ventende
    // elementet i stedet for å legge på et til. `createdAt = clientUpdatedAt`
    // gir køen samme rekkefølge som tastingene.
    await putQueueItem(txn, {
      id,
      scoreId: id,
      attemptCount: 0,
      lastError: null,
      createdAt: clientUpdatedAt,
    });

    return row;
  });
}
