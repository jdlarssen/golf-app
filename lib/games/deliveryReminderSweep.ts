import { ownedScoresByPlayer } from './filledHoles';
import { cardModeOf } from '@/lib/scoring/modes/types';
import {
  flightDeliveryCandidates,
  type DeliveryGame,
  type DeliveryPlayer,
  type DeliveryScore,
} from './flightDelivery';
import { holeCountForRange } from './holeScope';
import { enteredHoles } from './nextHole';
import { awaitsFrontNine, type SegmentCard } from './segmentSiblingRules';
import { teamScoreOwnerId } from './teamCaptain';
import { deliveryCoversWholeTeam } from './teamDelivery';
import { holeRangeForGame, isFullRound } from '@/lib/scoring/holeSegment';

// Påminnelsen går til den som fører (#2200 del 2). Før gikk den bare når
// spilleren selv åpnet spillsiden, og aldri til gjester. Målt i prod: de som
// ikke leverte, hadde nesten aldri tastet et slag selv. Nå finner en sveip
// (`app/api/cron/delivery-reminder`) kortene som er ferdige, og sender
// påminnelsen til den som kan levere dem.
//
// Dette er det ene hjemmet for regelen. Den er ren TS: sveipen leser rosteret
// og slagene og spør her. Hvem som KAN levere et kort for en annen, spør den
// delte leveringsregelen (`flightDeliveryCandidates`), og hva som er et fullt
// kort, `ownedScoresByPlayer`. Ingen av dem skrives på nytt her.

/** Et kvarter etter siste hull (eierens svar 2026-09-27: «Et kvarter, én gang»). */
export const REMINDER_QUIET_MS = 15 * 60 * 1000;

/**
 * Et kort med hull igjen i en avgjort match venter lenger (#3174): gruppa kan spille
 * videre, et hull tar ofte rundt et kvarter, og kortet får påminnelsen bare én gang.
 */
export const DECIDED_QUIET_MS = 45 * 60 * 1000;

/**
 * Så lenge venter et fullt kort for hull 10–18 på hull 1–9, regnet fra det nyeste
 * slaget på de to kortene (#3174). En match kan være avgjort med hull igjen, og de
 * blir aldri ført. Da skal påminnelsen likevel komme.
 */
export const FRONT_NINE_WAIT_MS = 2 * 60 * 60 * 1000;

/** Rosterraden regelen leser: leveringsregelens rad pluss purre-stemplet. */
export type SweepPlayer = DeliveryPlayer & {
  deliver_reminder_sent_at: string | null;
};

/** En `scores`-rad med serverens skrivetid (`updated_at`, ikke telefonens klokke). */
export type SweepScore = DeliveryScore & { updated_at: string; client_updated_at: string };

/** Én påminnelse: til hvem, for hvilke kort, og hvilke av dem som er andres. */
export type ReminderGroup = {
  recipientId: string;
  cardUserIds: string[];
  /**
   * Kortene som ikke er mottakerens eget, og ikke lagets felles kort i et
   * format der én levering dekker laget. Styrer ordlyden («kortene du har
   * ført»); sveipen teller dem blant kortene den faktisk stemplet.
   */
  otherCardUserIds: string[];
};

/**
 * Hvem som skal ha leverings-påminnelse nå, og for hvilke kort.
 *
 * Et kort er med når det er fullt (hvert hull i segmentet har slag), ikke
 * levert, ikke trukket og ikke purret før. En front9-spiller med ulevert
 * back9-søsken purres via back9 (#1466) og er ikke med. På back9 venter kortet
 * til hull 1–9 også er fulle, så lenge de er uleverte: en gruppe kan gå ut på
 * hull 10 (#3174). Ventingen slutter etter `FRONT_NINE_WAIT_MS` uten nye slag.
 *
 * Mottakeren er den som tastet siste hull, når hen kan levere kortet: sitt eget,
 * lagets kort der én levering dekker laget, eller et kort leveringsregelen lar hen
 * levere for en makker. Ellers går påminnelsen til eieren, og i formatene der én
 * levering dekker laget, til lagets radeier, så laget får én påminnelse. En
 * mottaker må være aktiv og ikke gjest; finnes ingen, sendes ingenting.
 * #2814: et kort føreren har overlevert i en simulatorliga, har føreren som
 * markør (`marker_user_id`). Leveringsregelen tar det da ikke med blant
 * førerens kort, så påminnelsen går til eieren.
 * #3198: i en match for seg over færre enn 18 hull går påminnelsen til eieren
 * når eieren har konto. Leveringsregelen er bygget inn i appen, og et eldre
 * appbygg lar ikke føreren levere andres kort der. Kortet purres bare én gang,
 * så påminnelsen må gå til en som kan levere. Et gjestekort går til føreren.
 *
 * #3174: i en match som er avgjort (`decided`), og på et rundekort der alle matchene
 * er det, er også kortene med hull igjen ferdige. De venter `DECIDED_QUIET_MS` fra det
 * nyeste slaget i hele spillet. Et fullt kort venter aldri på dem: det følger kvarteret,
 * også når mottakeren er den samme.
 *
 * Kortene samles per mottaker, og gruppen går når det nyeste siste hullet i
 * hele gruppen er minst et kvarter gammelt. Da får en fører ÉN påminnelse for
 * alle kortene hen har ført, også når hull 18 ble tastet kort for kort eller et
 * hull ble rettet etterpå.
 *
 * Grupper og kort kommer i roster-rekkefølge.
 */
export function deliveryReminderGroups(input: {
  players: readonly SweepPlayer[];
  scores: readonly SweepScore[];
  game: DeliveryGame;
  now: number;
  undeliveredSiblingUserIds?: ReadonlySet<string>;
  /** #3174: de uleverte kortene for hull 1–9, når spillet er hull 10–18 (`undeliveredFrontNineCards`). */
  frontNineCards?: ReadonlyMap<string, SegmentCard>;
  /** #3174: `isDecidedGame` sier at hullene som er igjen, ikke blir spilt. */
  decided?: boolean;
}): ReminderGroup[] {
  const { players, scores, game, now, undeliveredSiblingUserIds, frontNineCards, decided = false } = input;
  if (scores.length === 0) return [];
  const mode = game.game_mode;
  const expectedHoles = holeCountForRange(holeRangeForGame(game));
  const owned = ownedScoresByPlayer({
    players,
    scores: scores.filter((s) => s.strokes != null),
    mode: cardModeOf(mode, game.mode_config),
  });
  const byId = new Map(players.map((p) => [p.user_id, p]));

  const canRemind = (userId: string): boolean => {
    const p = byId.get(userId);
    return p != null && p.withdrawn_at == null && !p.is_guest;
  };
  // Samme predikat som leverings-kjernens lagkaskade: bare der kan en på laget
  // levere lagkameratens kort. Patsome er ikke med.
  const teamCascade = deliveryCoversWholeTeam(mode);
  const sameTeamCard = (a: string, b: string): boolean => {
    if (!teamCascade) return false;
    const team = byId.get(a)?.team_number;
    return team != null && team === byId.get(b)?.team_number;
  };
  const deliverable = new Map<string, Set<string>>();
  const canDeliverFor = (actorId: string, ownerId: string): boolean => {
    if (!deliverable.has(actorId)) {
      deliverable.set(
        actorId,
        new Set(flightDeliveryCandidates(actorId, { players, scores, game })),
      );
    }
    return deliverable.get(actorId)!.has(ownerId);
  };

  // Eiersiden: i formatene der én levering dekker laget, lagets radeier (samme
  // kaptein som leveringen og hullsiden bruker). Er radeieren en gjest, det
  // første medlemmet på laget som kan få påminnelse, så laget fortsatt får én.
  // Ellers eieren selv.
  const ownerSide = (ownerId: string): string | null => {
    const team = byId.get(ownerId)?.team_number;
    if (teamCascade && team != null) {
      const members = players.filter((p) => p.team_number === team);
      const captain = teamScoreOwnerId(members);
      if (captain != null && canRemind(captain)) return captain;
      const firstRemindable = members.find((m) => canRemind(m.user_id));
      if (firstRemindable) return firstRemindable.user_id;
    }
    return canRemind(ownerId) ? ownerId : null;
  };

  const shortOwnRound = game.tournament_id == null && !isFullRound(holeRangeForGame(game));
  const recipientFor = (ownerId: string, lastKeyer: string | null): string | null => {
    if (
      lastKeyer != null &&
      canRemind(lastKeyer) &&
      (lastKeyer === ownerId ||
        sameTeamCard(lastKeyer, ownerId) ||
        (!(shortOwnRound && canRemind(ownerId)) && canDeliverFor(lastKeyer, ownerId)))
    ) {
      return lastKeyer;
    }
    return ownerSide(ownerId);
  };

  const newestInMatch = decided ? Math.max(...scores.map((s) => Date.parse(s.updated_at))) : -Infinity;

  type Waiting = { quietMs: number; byRecipient: Map<string, { cards: string[]; newestMs: number }> };
  const fullCards: Waiting = { quietMs: REMINDER_QUIET_MS, byRecipient: new Map() };
  const openCards: Waiting = { quietMs: DECIDED_QUIET_MS, byRecipient: new Map() };
  for (const p of players) {
    if (p.submitted_at != null || p.withdrawn_at != null) continue;
    if (p.deliver_reminder_sent_at != null) continue;
    if (undeliveredSiblingUserIds?.has(p.user_id)) continue;

    const rows = owned.get(p.user_id) ?? [];
    const isFull = rows.length >= expectedHoles;
    if (!isFull && !decided) continue;

    // Siste hull: nyeste `updated_at`; ved likt tidspunkt vinner høyest hull.
    // En makker uten slag i en avgjort match har ingen rad.
    const last = rows.reduce<SweepScore | undefined>((newest, row) => {
      if (!newest) return row;
      const diff = Date.parse(row.updated_at) - Date.parse(newest.updated_at);
      return diff > 0 || (diff === 0 && row.hole_number > newest.hole_number) ? row : newest;
    }, undefined);
    const frontNine = frontNineCards?.get(p.user_id);
    const newestMs = Math.max(
      last ? Date.parse(last.updated_at) : -Infinity,
      isFull ? -Infinity : newestInMatch,
      frontNine?.newestAt ?? -Infinity,
    );
    if (now - newestMs <= FRONT_NINE_WAIT_MS && awaitsFrontNine(frontNine, enteredHoles(rows))) continue;

    const recipient = recipientFor(p.user_id, last?.entered_by ?? null);
    if (recipient == null) continue;
    const { byRecipient } = isFull ? fullCards : openCards;
    const entry = byRecipient.get(recipient) ?? { cards: [], newestMs: -Infinity };
    entry.cards.push(p.user_id);
    entry.newestMs = Math.max(entry.newestMs, newestMs);
    byRecipient.set(recipient, entry);
  }

  const dueCards = (recipientId: string): string[] => {
    const due = new Set(
      [fullCards, openCards].flatMap(({ quietMs, byRecipient }) => {
        const entry = byRecipient.get(recipientId);
        return entry != null && now - entry.newestMs >= quietMs ? entry.cards : [];
      }),
    );
    return players.filter((p) => due.has(p.user_id)).map((p) => p.user_id);
  };

  return players.flatMap((p) => {
    const cardUserIds = dueCards(p.user_id);
    if (cardUserIds.length === 0) return [];
    return [
      {
        recipientId: p.user_id,
        cardUserIds,
        otherCardUserIds: cardUserIds.filter(
          (id) => id !== p.user_id && !sameTeamCard(id, p.user_id),
        ),
      },
    ];
  });
}
