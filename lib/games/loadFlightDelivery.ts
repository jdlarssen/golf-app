import 'server-only';
import { getAdminClient } from '@/lib/supabase/admin';
import { selectAllRows } from '@/lib/supabase/selectAllRows';
import { cardModeOf } from '@/lib/scoring/modes/types';
import {
  deliversSplitDay,
  flightDeliveryCards,
  flightDeliveryPool,
  splitDayGuestPool,
  splitDayGuests,
  type DeliveryGame,
  type DeliveryPlayer,
  type DeliveryScore,
} from './flightDelivery';
import { holeRangeForGame } from '@/lib/scoring/holeSegment';
import { reviewScoreUserIds } from './scorecardReviewData';
import { segmentCards } from './segmentCards';
import { findSegmentSibling } from './segmentSibling';

// Serverens lesing til leveringsregelen (#2200). Leverings-kjernen, lever-siden
// og spillsiden trenger de samme radene for å spørre `flightDeliveryCards`,
// så lesingen har ett hjem her, og regelen selv bor i `flightDelivery.ts`.
//
// **Authz ligger hos kalleren**, som i `submitScorecardCore`: aktøren må være
// en verifisert spiller i spillet før dette kalles. Lesingen går med
// admin-klienten, fordi slag-RLS skjuler makkernes slag i noen
// flight-oppsett, og svaret er bare navnene i aktørens egen flight.

/** Et kort aktøren kan levere, med det flatene trenger for å vise det. */
export type FlightDeliveryCard = {
  userId: string;
  name: string | null;
  isGuest: boolean;
  /** Hull uten slag. Bare en gjest på et rundekort kan ha noen (#3174). */
  missingHoles: number;
};

type RosterRow = {
  user_id: string;
  team_number: number | null;
  flight_number: number | null;
  withdrawn_at: string | null;
  submitted_at: string | null;
  marker_user_id: string | null;
  users: { name: string | null; is_guest: boolean } | null;
};

/**
 * Kortene `actorId` kan levere i tillegg til sitt eget i `gameId`, i
 * roster-rekkefølge. Leser slag bare for spillerne som kan komme på tale
 * (`flightDeliveryPool`), og laget deres der de deler ball, så et spill uten kandidater koster én roster-lesing.
 *
 * #2814: et kort som alt har en markør, er ikke med (leveringsregelen leser
 * `marker_user_id`). Det skjer bare i en simulatorliga, der føreren har
 * overlevert kortet og er markøren for det. Da blir føreren aldri bedt om å
 * overlevere samme kort to ganger.
 *
 * #3174: på hull 10–18 av en delt cup-dag er svaret gjestene alene
 * (`splitDayGuests`), og da leses også hull 1–9.
 *
 * Kaster ved lesefeil. Kalleren avgjør om det er en feil eller bare «ingen
 * kort å tilby».
 */
export async function loadFlightDeliveryCards(
  gameId: string,
  actorId: string,
  game: DeliveryGame,
): Promise<FlightDeliveryCard[]> {
  const admin = getAdminClient();
  const { data: roster, error } = await admin
    .from('game_players')
    .select(
      'user_id, team_number, flight_number, withdrawn_at, submitted_at, marker_user_id, users!game_players_user_id_fkey(name, is_guest)',
    )
    .eq('game_id', gameId)
    .returns<RosterRow[]>();
  if (error) throw new Error(`loadFlightDeliveryCards: roster: ${error.message}`, { cause: error });

  const rows = roster ?? [];
  const players: DeliveryPlayer[] = rows.map((r) => ({
    user_id: r.user_id,
    team_number: r.team_number,
    flight_number: r.flight_number,
    withdrawn_at: r.withdrawn_at,
    submitted_at: r.submitted_at,
    // #2814: a card with a marker is never another's to deliver
    // (`canApproveScorecardFor`).
    marker_user_id: r.marker_user_id,
    is_guest: r.users?.is_guest ?? false,
  }));

  // #3174: on a split cup day only the guests go along.
  const splitDay = deliversSplitDay(game);
  const pool = (splitDay ? splitDayGuestPool : flightDeliveryPool)(actorId, { players, game });
  if (pool.length === 0) return [];

  // #3174: der laget deler ball, står slagene på kapteinens rad, og kapteinen kan
  // være aktøren selv eller en som alt har levert.
  const scoreUserIds = reviewScoreUserIds(cardModeOf(game.game_mode, game.mode_config), players, pool);
  const scores = await selectAllRows(
    (from, to) =>
      admin
        .from('scores')
        .select('user_id, hole_number, strokes, entered_by')
        .eq('game_id', gameId)
        .in('user_id', scoreUserIds)
        .order('id')
        .range(from, to)
        .returns<DeliveryScore[]>(),
    'loadFlightDeliveryCards',
  );

  const byId = new Map(rows.map((r) => [r.user_id, r]));
  const cards = splitDay
    ? splitDayGuests(actorId, { players, scores, game, frontNine: await openFrontNine(gameId, actorId, game) }).map(
        (userId) => ({ userId, missingHoles: 0 }),
      )
    : flightDeliveryCards(actorId, { players, scores, game });
  return cards.map(({ userId, missingHoles }) => ({
    userId,
    missingHoles,
    name: byId.get(userId)?.users?.name?.trim() || null,
    isGuest: byId.get(userId)?.users?.is_guest ?? false,
  }));
}

/**
 * Everybody in the actor's game with holes 1–9 of the split cup day, and the
 * holes on their open card there. Null when the card is delivered or the game
 * is finished: then nothing is left to play. Empty when that game is not found,
 * as for an actor who came in for holes 10–18 alone.
 */
async function openFrontNine(
  gameId: string,
  actorId: string,
  game: DeliveryGame,
): Promise<Map<string, Iterable<number> | null>> {
  const sibling = await findSegmentSibling(actorId, {
    gameId,
    holeRange: holeRangeForGame(game),
    sourceGameId: null,
    tournamentId: game.tournament_id,
  });
  if (!sibling) return new Map();
  const admin = getAdminClient();
  const { data, error } = await admin
    .from('game_players')
    .select('user_id, submitted_at')
    .eq('game_id', sibling.gameId)
    .is('withdrawn_at', null);
  if (error) throw new Error(`loadFlightDelivery front nine: ${error.message}`);
  const cards =
    sibling.status === 'finished' || data.every((p) => p.submitted_at != null)
      ? null
      : await segmentCards(admin, [{ id: sibling.gameId, game_mode: sibling.gameMode }]);
  return new Map(data.map((p) => [p.user_id, cards?.get(p.user_id)?.filled.keys() ?? null]));
}
