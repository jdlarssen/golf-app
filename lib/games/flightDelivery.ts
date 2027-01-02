import { cardModeOf, modeCollapsesToTeamCard, type GameMode } from '@/lib/scoring/modes/types';
import { halfForRange, holeRangeForGame, isFullRound } from '@/lib/scoring/holeSegment';
import { canApproveScorecardFor, type FlightPlayer } from './flightScope';
import { ownedScoresByPlayer } from './filledHoles';
import { holeNumbersForRange } from './holeScope';
import { frontNineLeft } from './segmentSiblingRules';
import { enteredAllBy } from '../league/leagueMarker';
import { deliveryCoversWholeTeam } from './teamDelivery';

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
  // A part of a cup round is delivered through its sibling (#1466), and only the
  // guests go along there (`splitDayGuests`). A match of its own over nine holes
  // has no sibling, so its cards go as any other (#3198).
  if (input.game.tournament_id != null && !isFullRound(holeRangeForGame(input.game))) return [];
  return openCardsInFlight(actorId, input).map((p) => p.user_id);
}

/** The flightmates' undelivered cards the actor may keep, whatever part of a round the game is. */
function openCardsInFlight(
  actorId: string,
  { players, game }: { players: readonly DeliveryPlayer[]; game: DeliveryGame },
): DeliveryPlayer[] {
  const mode = game.game_mode;
  if (modeCollapsesToTeamCard(mode, 18)) return [];
  if (game.source_game_id != null) return [];

  const actor = players.find((p) => p.user_id === actorId);
  if (!actor || actor.withdrawn_at != null) return [];

  const flight = [...players];
  return players.filter(
    (p) =>
      p.user_id !== actorId &&
      p.withdrawn_at == null &&
      p.submitted_at == null &&
      canApproveScorecardFor(flight, mode, actorId, p.user_id),
  );
}

/**
 * #1466: holes 10–18 of a split cup day, where one delivery covers the whole
 * round. A derived match has no card of its own.
 */
export function deliversSplitDay(
  game: Pick<DeliveryGame, 'hole_from' | 'hole_to' | 'tournament_id' | 'source_game_id'>,
): boolean {
  return halfForRange(holeRangeForGame(game)) === 'back9' && game.tournament_id != null && game.source_game_id == null;
}

/**
 * #3174: the guests whose cards go in when a player with an account delivers a
 * split cup day, in roster order. A guest cannot deliver, so the card would stay
 * open until the organiser finished the match without it.
 *
 * Every hole must have strokes, on both halves: the delivery locks them both.
 * `frontNine` has every guest who is in the actor's game with holes 1–9: the holes
 * on the open card (`segmentCards`), or null when nothing is left there. A guest
 * who is not in it stays, since nobody has looked at those holes. A flightmate with an account is not here:
 * they deliver their own, and the installed apps cannot say that theirs goes along.
 */
export function splitDayGuests(
  actorId: string,
  input: {
    players: readonly DeliveryPlayer[];
    scores: readonly DeliveryScore[];
    game: DeliveryGame;
    frontNine: ReadonlyMap<string, Iterable<number> | null>;
  },
): string[] {
  const { game, players, frontNine } = input;
  const range = holeRangeForGame(game);
  const holes = holeNumbersForRange(range);
  const owned = ownedScoresByPlayer({
    players,
    scores: input.scores.filter((s) => s.strokes != null),
    mode: cardModeOf(game.game_mode, game.mode_config),
  });
  return splitDayGuestPool(actorId, input).filter((guest) => {
    const filled = new Set((owned.get(guest) ?? []).map((row) => row.hole_number));
    return (
      frontNine.has(guest) &&
      holes.every((hole) => filled.has(hole)) &&
      frontNineLeft(range, { mySubmittedAt: null }, frontNine.get(guest) ?? null).length === 0
    );
  });
}

/** Who {@link splitDayGuests} can name, before any strokes are read. */
export function splitDayGuestPool(
  actorId: string,
  input: { players: readonly DeliveryPlayer[]; game: DeliveryGame },
): string[] {
  if (!deliversSplitDay(input.game)) return [];
  // A guest's card delivered through a scoring link takes nobody along.
  if (input.players.some((p) => p.user_id === actorId && p.is_guest)) return [];
  return openCardsInFlight(actorId, input)
    .filter((p) => p.is_guest)
    .map((p) => p.user_id);
}

/**
 * #3174: the guests who owe a card that no player can deliver, in roster order. A guest
 * cannot, so it takes a player with an account who is still in the round: on the team
 * where the team has one card, in the flight where everybody has their own. Patsome has
 * neither way. The organiser then finishes without the card, and the strokes count.
 *
 * The group of a cup round card has its scoring link, so nobody there is in the answer.
 */
export function guestsNobodyDelivers(
  players: readonly DeliveryPlayer[],
  { game_mode: mode, is_round_card: isRoundCard }: Pick<DeliveryGame, 'game_mode' | 'is_round_card'>,
): Set<string> {
  if (isRoundCard) return new Set();
  const flight = [...players];
  const delivers = (p: DeliveryPlayer, guest: DeliveryPlayer) => {
    if (p.is_guest || p.withdrawn_at != null) return false;
    if (deliveryCoversWholeTeam(mode)) return p.team_number != null && p.team_number === guest.team_number;
    return !modeCollapsesToTeamCard(mode, 18) && canApproveScorecardFor(flight, mode, p.user_id, guest.user_id);
  };
  return new Set(
    players
      .filter((p) => p.is_guest && p.withdrawn_at == null && p.submitted_at == null)
      .filter((guest) => !players.some((p) => delivers(p, guest)))
      .map((guest) => guest.user_id),
  );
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
 *    Unntaket er en gjest (#3174): hen kan ha plukket opp ballen, eller matchen
 *    er avgjort, og ingen gjest kan levere selv. Kortet kan da leveres med tomme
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
    (actorDelivered &&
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

/**
 * #3174: cards that would give the same sentence about empty holes, together: the same
 * name and as many holes. In the order of the first of them.
 */
export function cardsWithSameGaps<T extends { missingHoles: number }>(
  cards: readonly T[],
  nameOf: (card: T) => string,
): T[][] {
  const groups = new Map<string, T[]>();
  for (const card of cards) {
    const key = `${card.missingHoles} ${nameOf(card)}`;
    groups.set(key, [...(groups.get(key) ?? []), card]);
  }
  return [...groups.values()];
}
