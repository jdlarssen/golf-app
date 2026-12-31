import { cardModeOf, modeCollapsesToTeamCard, type GameMode } from '@/lib/scoring/modes/types';
import { holeRangeForGame, isFullRound } from '@/lib/scoring/holeSegment';
import { canApproveScorecardFor, type FlightPlayer } from './flightScope';
import { ownedScoresByPlayer } from './filledHoles';
import { holeNumbersForRange } from './holeScope';
import { enteredAllBy } from '../league/leagueMarker';

// Levering for flighten (#2200): den som fører slagene, kan levere kortene til
// makkerne sammen med sitt eget. Målt i prod 2026-09-25: 60 % av slagene
// tastes av en medspiller, og 16 av 18 som aldri leverte, hadde ikke tastet
// ett slag selv. Leveringen var per spiller, føringen var per flight.
//
// Dette er det ENE hjemmet for «hvem kan jeg levere for» (AGENTS trap 4).
// Server-kjernen (`submitScorecardCore`), lever-siden, spillsiden og appen
// kaller alle denne funksjonen. Ingen `server-only`, så appen importerer den
// som resten av de delte reglene.
//
// Regelen tilbyr noe, den er ingen sikkerhetsgrense. I basen er det fortsatt
// `can_score_for` (0106-policyen) som bestemmer hvem som kan sette
// `submitted_at` på en makkers rad, og arrangøren kan gjenåpne et kort.

/** Rosterraden regelen leser. Kallstedet mapper ned fra sin egen form. */
export type DeliveryPlayer = FlightPlayer & {
  team_number: number | null;
  submitted_at: string | null;
  /** `users.is_guest` (#1009): en gjest kan ikke logge inn og levere selv. */
  is_guest: boolean;
};

/** En `scores`-rad, snake_case som PostgREST gir den. */
export type DeliveryScore = {
  user_id: string;
  hole_number: number;
  strokes: number | null;
  entered_by: string | null;
};

export type DeliveryGame = {
  game_mode: GameMode;
  /** `games.mode_config`: a round card (#3174) says there which holes the team shares. */
  mode_config: unknown;
  hole_from: number;
  hole_to: number;
  /** Tells half of a split cup round from a match of its own over nine holes (#3198). */
  tournament_id: string | null;
  source_game_id: string | null;
  /** The one scorecard a cup group keeps for its matches (#3174). */
  is_round_card: boolean;
};

/**
 * Hvem som kan komme på tale, før slagene er lest: steg 1 og 2 under. Egen
 * funksjon så serveren bare leser slagene til disse (et klubbspill har
 * tusenvis av slag-rader), mens regelen fortsatt har ett hjem.
 */
export function flightDeliveryPool(
  actorId: string,
  input: { players: readonly DeliveryPlayer[]; game: DeliveryGame },
): string[] {
  const { players, game } = input;
  const mode = game.game_mode;

  if (modeCollapsesToTeamCard(mode, 18)) return [];
  // A part of a cup round is delivered through its sibling (#1466). A match of its
  // own over nine holes has none, so its cards go as any other (#3198).
  if (game.tournament_id != null && !isFullRound(holeRangeForGame(game))) return [];
  if (game.source_game_id != null) return [];

  const actor = players.find((p) => p.user_id === actorId);
  if (!actor || actor.withdrawn_at != null) return [];

  const flight = [...players];
  return players
    .filter(
      (p) =>
        p.user_id !== actorId &&
        p.withdrawn_at == null &&
        p.submitted_at == null &&
        canApproveScorecardFor(flight, mode, actorId, p.user_id),
    )
    .map((p) => p.user_id);
}

/**
 * Bruker-id-ene til kortene `actorId` kan levere i tillegg til sitt eget, i
 * roster-rekkefølge. Tom liste når det ikke er noen.
 *
 * 1. **Formatet.** Ingen i format der laget fører én ball (scramble-familien,
 *    alternate-shot og patsome): lagkaskaden (#1453) leverer dem allerede. Heller
 *    ingen i en halv split-cup-runde eller et avledet spill (#1441, #1466). En
 *    match for seg over ni hull er ingen halv runde, og er med (#3198).
 * 2. **Flighten.** Kandidaten er aktiv, ikke levert, og aktøren kan føre for
 *    hen (`canApproveScorecardFor`, TS-tvillingen til `can_score_for`).
 *    Aktøren må selv være aktiv. Eget kort kan være levert allerede.
 * 3. **Fullt kort.** Hvert hull har slag, talt som `filledHolesByPlayer`.
 *    Unntaket er en gjest på et rundekort (#3174): en match er ofte avgjort før
 *    hull 18, og ingen gjest kan levere selv. Kortet kan da leveres med tomme
 *    hull, men først når aktøren har levert sitt eget. Så går det aldri med i
 *    leveringen av aktørens kort mens gjesten fortsatt spiller. Er et av de
 *    tomme hullene ett laget deler ball på, må makkeren med konto ha levert.
 * 4. **Den som fører.** For en vanlig spiller må aktøren ha tastet hvert hull.
 *    En gjest kan aldri levere selv, og to kan ha delt kortet, så der spiller
 *    det ingen rolle hvem som tastet.
 */
export function flightDeliveryCandidates(
  actorId: string,
  input: Parameters<typeof flightDeliveryCards>[1],
): string[] {
  return flightDeliveryCards(actorId, input).map((card) => card.userId);
}

/** Et kort aktøren kan levere, og hvor mange hull som står uten slag på det. */
export type DeliverableCard = { userId: string; missingHoles: number };

/** {@link flightDeliveryCandidates} med de tomme hullene, så flatene kan advare. */
export function flightDeliveryCards(
  actorId: string,
  input: {
    players: readonly DeliveryPlayer[];
    scores: readonly DeliveryScore[];
    game: DeliveryGame;
  },
): DeliverableCard[] {
  const { players, game } = input;
  const pool = new Set(flightDeliveryPool(actorId, input));
  if (pool.size === 0) return [];

  const holes = holeNumbersForRange(holeRangeForGame(game));
  const cardMode = cardModeOf(game.game_mode, game.mode_config);
  const owned = ownedScoresByPlayer({
    players,
    scores: input.scores.filter((s) => s.strokes != null),
    mode: cardMode,
  });

  const actorDelivered = players.find((p) => p.user_id === actorId)?.submitted_at != null;
  // En levering låser lagballhullene for hele laget (`holesLockedByTeam`). Et tomt
  // slikt hull venter derfor til makkeren med konto har levert selv.
  const partnerStillPlays = (guest: DeliveryPlayer) =>
    guest.team_number != null &&
    players.some(
      (p) =>
        p.user_id !== guest.user_id &&
        p.team_number === guest.team_number &&
        !p.is_guest &&
        p.withdrawn_at == null &&
        p.submitted_at == null,
    );
  const guestMayLack = (guest: DeliveryPlayer, missing: readonly number[]) =>
    missing.length === 0 ||
    (game.is_round_card &&
      actorDelivered &&
      !(partnerStillPlays(guest) && missing.some((hole) => modeCollapsesToTeamCard(cardMode, hole))));

  return players.flatMap((p) => {
    if (!pool.has(p.user_id)) return [];
    const rows = owned.get(p.user_id) ?? [];
    const filled = new Set(rows.map((row) => row.hole_number));
    const missing = holes.filter((hole) => !filled.has(hole));
    const allowed = p.is_guest ? guestMayLack(p, missing) : missing.length === 0 && enteredAllBy(rows, actorId);
    return allowed ? [{ userId: p.user_id, missingHoles: missing.length }] : [];
  });
}
