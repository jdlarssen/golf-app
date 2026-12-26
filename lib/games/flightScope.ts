/**
 * Én-flight-regelen og flight-inndeling for solo-formater (#543).
 *
 * Kjerne-regel (eier-beslutning 2026-06-11):
 *   Et spill er «én flight» (alle ser og fører for hverandre) når antall
 *   AKTIVE (ikke-trukkede) spillere ≤ 4, ELLER formatet er wolf. Wolf er
 *   alltid én gruppe uansett spillertall (3–5 er vanlig).
 *
 * Flight-inndeling er bare relevant for spill med > 4 aktive spillere der
 * formatet er flight-løst by design (solo-buildere setter flight = null).
 * Matchplay-familien og lag-formatene har flight = side/lag, styrt av
 * validatorene i gamePayload.ts. For dem er flighten ingen fri gruppering:
 * `flightIsFreeGrouping` er regelen, og `eligibleForFlightAssignment` holder
 * dem utenfor inndelingen uansett hvor mange som er påmeldt (#2290). Når en
 * lagspiller bytter lag, setter `teamScope.flightForTeam` flighten.
 *
 * Erstatter den null-only-grenen i 0088 (coscore_flightless_small_games):
 * RLS-hjelperne `can_score_for` og `same_flight_or_solo` oppdateres i
 * migrasjon 0095 til å tillate på tvers av sider/lag ved ≤4 aktive ELLER wolf.
 * Slagene har siden 0286 sin egen hjelper, `can_enter_strokes_for`: samme
 * gruppe, men den som fører, kan ha trukket seg.
 */

import { isSoloFormat, type GameMode } from '@/lib/scoring/modes/types';

/** Maks antall spillere per fysisk flight på banen. */
export const MAX_FLIGHT_SIZE = 4;

/**
 * Minimal spiller-rad slik flight-scope-kalkulatorer trenger den.
 * Holdes løs fra Supabase `game_players`-raden — kallsteder mapper ned.
 */
export type FlightPlayer = {
  user_id: string;
  flight_number: number | null;
  withdrawn_at: string | null;
  /**
   * #2661: the marker the player named for this card in a simulator league
   * (`game_players.marker_user_id`). Optional: only the approval surfaces
   * read it, and a card that names one has no attestant in the flight
   * (`canApproveScorecardFor`).
   */
  marker_user_id?: string | null;
  /**
   * `users.is_guest` (#1009). A guest cannot log in, so nobody waits for one to
   * approve a card (`peersForApproval`). Optional: only the approval surfaces
   * read it, and `organizerApprovalRow` requires it.
   */
  is_guest?: boolean;
};

/** Returnerer bare aktive (ikke-trukkede) spillere. */
export function activePlayers<T extends Pick<FlightPlayer, 'withdrawn_at'>>(
  players: readonly T[],
): T[] {
  return players.filter((p) => p.withdrawn_at == null);
}

/**
 * True når spillet er én fysisk flight — alle aktive spillere er i samme
 * gruppe. Gjelder ALLE formater ved ≤4 aktive spillere, pluss wolf
 * uavhengig av spillertall (3–5 er vanlig, alltid én gruppe).
 *
 * Trukkede spillere (withdrawn_at != null) teller aldri mot kapasiteten
 * (presedens: 0088/#544).
 */
export function isSingleFlightGame(
  gameMode: GameMode,
  players: FlightPlayer[],
): boolean {
  if (gameMode === 'wolf') return true;
  return activePlayers(players).length <= MAX_FLIGHT_SIZE;
}

/**
 * Hvem som vises som kort på hull-siden (#543), delt av webbens
 * `holePagePlayers.ts` og appens `roster.ts` (#2228).
 *
 * Én flight (`isSingleFlightGame`) → alle aktive. Ellers aktive i samme
 * flight som meg, bortsett fra når jeg selv ikke har flight: da hele det
 * aktive rosteret (arven fra flight-løse spill). Trukkede spillere står aldri
 * på banen (#386/#387-presedensen).
 */
export function resolveFlight<T extends FlightPlayer>(
  gameMode: GameMode,
  players: readonly T[],
  me: FlightPlayer,
): T[] {
  const active = activePlayers(players);
  if (isSingleFlightGame(gameMode, [...players]) || me.flight_number == null) {
    return active;
  }
  return active.filter((p) => p.flight_number === me.flight_number);
}

/**
 * True når spillet trenger flight-inndeling — dvs. at det IKKE er én-flight
 * og minst én aktiv spiller mangler flight_number.
 *
 * Strukturell regel uten format-enumering: matchplay er eksakt 2/4 spillere
 * (aldri > 4). I lag-formatene settes flighten sammen med laget (CHECK
 * 0030/0095); en solo-påmeldt lagspiller mangler begge til arrangøren
 * fordeler lagene, og start-vakta spør om lag (`needsTeamAssignment`) før den
 * spør om flight.
 *
 * Brukes i start-vakta i `startScheduledGame` og i appens arrangørseksjon.
 */
export function needsFlightAssignment(
  gameMode: GameMode,
  players: FlightPlayer[],
): boolean {
  if (isSingleFlightGame(gameMode, players)) return false;
  return activePlayers(players).some((p) => p.flight_number == null);
}

/**
 * Returnerer aktive spillere uten flight_number.
 * Brukes i start-vakta for å vise hvem som mangler inndeling.
 */
export function unassignedActivePlayers(players: FlightPlayer[]): FlightPlayer[] {
  return activePlayers(players).filter((p) => p.flight_number == null);
}

/**
 * Foreslår flight-inndeling for alle aktive spillere i grupper av
 * MAX_FLIGHT_SIZE i rekkefølge (array-rekkefølge = påmeldingsrekkefølge —
 * kallsteder sorterer på `accepted_at ASC`).
 *
 * ERSTATTER hele assignment-kartet: admin trykker «Foreslå inndeling» og
 * alle aktive spillere tildeles flight 1, 2, 3 … stigende. Trukkede
 * spillere hoppes over og inkluderes ikke i forslaget.
 *
 * Returnerer `{ user_id, flight_number }` per spiller (bare aktive).
 */
export function suggestFlightSplit(
  players: FlightPlayer[],
): { user_id: string; flight_number: number }[] {
  const active = activePlayers(players);
  return active.map((p, i) => ({
    user_id: p.user_id,
    flight_number: Math.floor(i / MAX_FLIGHT_SIZE) + 1,
  }));
}

/**
 * Returnerer bruker-id-ene som kan attestere et scorekort for `userId` i
 * dette spillet. Brukes av `approve/actions.ts` (autorisasjons-gate) og
 * `submit/actions.ts` (peer-varsel-loop) slik at logikken ikke dupliseres.
 *
 * Regler:
 *   • Én-flight-spill (≤4 aktive ELLER wolf): alle andre aktive spillere er
 *     attestanter — de er i samme fysiske gruppe.
 *   • Spill med assigned flights (>4, solo-inndeling): kun spillere med
 *     samme flight_number (eksisterende oppførsel).
 *   • Spillere uten flight_number i et ikke-én-flight-spill (legacy- eller
 *     delvis-inndelte spill): ingen attestanter.
 *   • Trukkede spillere ekskluderes alltid (de er ikke på banen).
 *   • `userId` selv ekskluderes alltid.
 *   • #2200: den som leverte kortet (`submittedBy`), ekskluderes også.
 *   • Gjester ekskluderes: de kan ikke logge inn. `canApproveScorecardFor` vet
 *     ikke om gjester, for den skal være lik regelen i basen. Leveringen
 *     (`submitScorecardCore`) leser ikke feltet; `notify` hopper over gjester.
 */
export function peersForApproval(
  players: FlightPlayer[],
  gameMode: GameMode,
  userId: string,
  submittedBy: string | null = null,
): string[] {
  return activePlayers(players)
    .filter(
      (p) =>
        p.is_guest !== true &&
        canApproveScorecardFor(players, gameMode, p.user_id, userId, submittedBy),
    )
    .map((p) => p.user_id);
}

/**
 * True when a fellow player can approve this card. The game screens ask here and
 * not `peersForApproval`: there `is_guest` is optional, and a screen that forgets
 * it counts the guests in.
 */
export function someoneCanApproveCard(
  players: (FlightPlayer & { is_guest: boolean })[],
  gameMode: GameMode,
  cardUserId: string,
  submittedBy: string | null,
): boolean {
  return peersForApproval(players, gameMode, cardUserId, submittedBy).length > 0;
}

/**
 * True when someone other than the organiser can approve at least one of these
 * cards as a fellow player. «En medspiller må godkjenne» is only true then, on
 * the web and in the app. The organiser is left out: that line asks for someone
 * else. The cards are read together, since the line stands above all of them.
 */
export function fellowPlayerCanApprove(
  players: (FlightPlayer & { submitted_by_user_id: string | null; is_guest: boolean })[],
  gameMode: GameMode,
  organiserUserId: string,
  cardUserIds: readonly string[],
): boolean {
  return cardUserIds.some((cardUserId) => {
    const card = players.find((p) => p.user_id === cardUserId);
    return peersForApproval(players, gameMode, cardUserId, card?.submitted_by_user_id ?? null).some(
      (peer) => peer !== organiserUserId,
    );
  });
}

/**
 * True når `approverUserId` kan attestere `ownerUserId`s scorekort i dette
 * spillet. TS-tvillingen til SQL-funksjonen `can_score_for` (migrasjon 0095) —
 * hold dem i synk: RLS er den ekte porten, dette er UI-/action-speilet.
 *
 * Krever at BEGGE er aktive (`can_score_for` krever `withdrawn_at is null` på
 * begge sider). Én-flight-spill (≤4 aktive eller wolf) → på tvers av
 * sider/lag; ellers samme tildelte flight.
 *
 * `submittedBy` er `game_players.submitted_by_user_id` på kortet (#2200). Den
 * som leverte kortet for en annen, kan ikke også godkjenne det (eierens valg
 * 2026-09-27; speiler vakta i 0191). `null` betyr ukjent leverandør, og da
 * gjelder regelen som før.
 *
 * #2661: et kort som navngir en markør (simulatorliga), har ingen attestant i
 * flighten. Markøren godkjenner gjennom serveren, ikke etter denne regelen.
 *
 * Dette er det ene hjemmet for attestant-regelen: `peersForApproval`
 * (varsling + authz) og `pendingApprovalsFor` (alle tellere og lister) er
 * derivert herfra, så flatene ikke kan divergere (AGENTS.md trap 4).
 */
export function canApproveScorecardFor(
  players: FlightPlayer[],
  gameMode: GameMode,
  approverUserId: string,
  ownerUserId: string,
  submittedBy: string | null = null,
): boolean {
  // Ingen selv-godkjenning (speiler trigger-vakta i 0103).
  if (approverUserId === ownerUserId) return false;
  if (submittedBy != null && submittedBy === approverUserId) return false;
  const approver = players.find((p) => p.user_id === approverUserId);
  const owner = players.find((p) => p.user_id === ownerUserId);
  if (!approver || !owner) return false;
  if (approver.withdrawn_at != null || owner.withdrawn_at != null) return false;
  // #2661: in a simulator league the named marker approves the card, through
  // the server (`mayApproveAsMarker`), never a flightmate. Migration 0220
  // holds the same line for a direct request.
  if (owner.marker_user_id != null) return false;
  return isFlightMate(players, gameMode, approverUserId, ownerUserId);
}

/**
 * True når to spillere går i samme flight: begge står i rosteret, de er to
 * forskjellige, og spillet er én flight eller de har samme `flight_number`.
 *
 * Flight-delen av attestant-regelen, uten aktiv-kravet. Scorekort-stempelet
 * (#2262) bruker den for å skille «Markør: Anders har godkjent» fra «Godkjent
 * av arrangøren», og en markør som trakk seg etter å ha godkjent, er fortsatt
 * markøren. `canApproveScorecardFor` legger aktiv-kravet og leverandør-vakta
 * oppå, så de to kan ikke si noe forskjellig om flighten.
 */
export function isFlightMate(
  players: FlightPlayer[],
  gameMode: GameMode,
  a: string,
  b: string,
): boolean {
  if (a === b) return false;
  const first = players.find((p) => p.user_id === a);
  const second = players.find((p) => p.user_id === b);
  if (!first || !second) return false;
  if (isSingleFlightGame(gameMode, players)) return true;
  return first.flight_number != null && first.flight_number === second.flight_number;
}

/**
 * Hva arrangørens godkjenningsflate viser på én kort-rad (#2213).
 * `card_awaits_marker` (#2661): kortet navngir en markør i en simulatorliga,
 * og markøren godkjenner det, ikke arrangøren i flighten.
 */
export type OrganizerApprovalRow =
  | 'can_approve'
  | 'own_card_needs_peer'
  | 'own_card_no_peer'
  | 'card_awaits_marker';

/**
 * Om arrangøren kan godkjenne `cardUserId`s kort på vegne av gruppa (#2213).
 *
 * En arrangør som ikke er global admin, kan aldri godkjenne sitt eget kort:
 * vakta `guard_game_players_self_update` (0168) lar hen bare nulle egen
 * godkjenning, så en knapp på egen rad ville alltid feilet. Global admin
 * slipper forbi vakta på `is_admin()`. Eget kort skiller mellom at en
 * medspiller kan godkjenne det (`peersForApproval`) og at ingen kan, for
 * eksempel når alle andre i flighten er trukket eller er gjester. Da er veien
 * videre å åpne kortet igjen og avslutte likevel.
 */
export function organizerApprovalRow(
  // #2200: required, like on `pendingApprovalsFor`: a surface that forgets to
  // read the column fails tsc instead of offering an approval the guard refuses.
  // `is_guest` is required for the same reason.
  players: (FlightPlayer & { submitted_by_user_id: string | null; is_guest: boolean })[],
  gameMode: GameMode,
  viewer: { userId: string; isAdmin: boolean },
  cardUserId: string,
): OrganizerApprovalRow {
  const card = players.find((p) => p.user_id === cardUserId);
  // #2661: in a simulator flight the marker approves (0220 refuses anyone
  // else's write). The player who started the flight is not its organiser in
  // this sense; a global admin may answer in the marker's stead, but never on
  // a card they own or delivered (`mayApproveAsMarker`).
  if (card?.marker_user_id != null) {
    const ownOrDelivered = cardUserId === viewer.userId || card.submitted_by_user_id === viewer.userId;
    return viewer.isAdmin && !ownOrDelivered ? 'can_approve' : 'card_awaits_marker';
  }
  if (viewer.isAdmin) return 'can_approve';
  if (cardUserId !== viewer.userId) return 'can_approve';
  const submittedBy = card?.submitted_by_user_id ?? null;
  return peersForApproval(players, gameMode, cardUserId, submittedBy).length > 0
    ? 'own_card_needs_peer'
    : 'own_card_no_peer';
}

/**
 * Scorekortene `approverUserId` faktisk kan godkjenne nå: levert, ikke
 * godkjent ennå, og innenfor attestant-regelen. Delt av /approve-siden,
 * spill-hjem-banneret og hjem-kortene så teller og liste aldri kan si ulike
 * ting.
 *
 * #2200: et kort `approverUserId` leverte for en annen, er ikke med. Feltet
 * `submitted_by_user_id` er påkrevd på radene, så et kallsted som glemmer å
 * lese kolonnen, feller tsc i stedet for å vise kortet likevel.
 */
export function pendingApprovalsFor<
  T extends FlightPlayer & {
    submitted_at: string | null;
    approved_at: string | null;
    submitted_by_user_id: string | null;
  },
>(players: T[], gameMode: GameMode, approverUserId: string): T[] {
  return players.filter(
    (p) =>
      p.submitted_at != null &&
      p.approved_at == null &&
      canApproveScorecardFor(
        players,
        gameMode,
        approverUserId,
        p.user_id,
        p.submitted_by_user_id,
      ),
  );
}

/**
 * True when the flight in this format is a free grouping the organiser and the
 * player may move people between (#2290): a solo format (`isSoloFormat`, which
 * tells solo and pair stableford apart on `team_size`), but not wolf, which is
 * always one group.
 *
 * In the team formats and matchplay the flight is the team or the side. The
 * validators set it, and the RLS helper `can_enter_strokes_for` grants strokes
 * within the flight, so a team player moved to another flight could score for the
 * wrong team. This is the one rule every surface reads: the admin page, the
 * waiting-room picker, the organiser actions on the web, `joinFlight` and the
 * app.
 */
export function flightIsFreeGrouping(gameMode: GameMode, teamSize: number): boolean {
  return gameMode !== 'wolf' && isSoloFormat(gameMode, teamSize);
}

/**
 * True når spillet er et kandidat for flight-inndeling via admin-UI og
 * venteroms-velgeren. Betingelser:
 *   1. Flighten er en fri gruppering (`flightIsFreeGrouping`): solo-format,
 *      ikke wolf. Lag-formater og matchplay er aldri kandidater, uansett hvor
 *      mange aktive spillere påmeldingen har gitt.
 *   2. Aktive spillere > 4 (ellers er vi én-flight og trenger ingen inndeling).
 *
 * Status (scheduled eller active) sjekker kallstedet.
 *
 * Brukes av admin-siden, venterommet, arrangørhandlingene og appen, så UI og
 * vakter deler én sannhetskilde.
 */
export function eligibleForFlightAssignment(
  gameMode: GameMode,
  teamSize: number,
  players: FlightPlayer[],
): boolean {
  return (
    flightIsFreeGrouping(gameMode, teamSize) && !isSingleFlightGame(gameMode, players)
  );
}

/**
 * Does the round have a Startlista (#2289), the page where the organiser
 * splits the players into flights? While it is scheduled or in progress, and
 * only for a free flight split (`eligibleForFlightAssignment`). The one rule
 * for the Startlista's own guard, the link on «Styr spillere», the Flighter
 * row on the admin page and «Se startlista» on «Klar for i morgen?» (#2483).
 */
export function hasStartlista(
  status: string,
  gameMode: GameMode,
  teamSize: number,
  players: FlightPlayer[],
): boolean {
  return (
    (status === 'scheduled' || status === 'active') &&
    eligibleForFlightAssignment(gameMode, teamSize, players)
  );
}

/**
 * Grupperer aktive spillere i en Map keyed på flight_number, pluss en
 * `unassigned`-liste for spillere uten flight. Trukkede ekskluderes.
 *
 * Generisk: radene kommer ut med alle feltene kallstedet sendte inn.
 * Brukes av Flighter-seksjonen og Flight-kortet + fremdriften på admin-siden,
 * og av venteroms-velgeren på spill-hjem.
 */
export function flightBuckets<
  T extends Pick<FlightPlayer, 'flight_number' | 'withdrawn_at'>,
>(players: readonly T[]): {
  assigned: Map<number, T[]>;
  unassigned: T[];
} {
  const assigned = new Map<number, T[]>();
  const unassigned: T[] = [];

  for (const p of activePlayers(players)) {
    if (p.flight_number == null) {
      unassigned.push(p);
    } else {
      const bucket = assigned.get(p.flight_number) ?? [];
      bucket.push(p);
      assigned.set(p.flight_number, bucket);
    }
  }

  return { assigned, unassigned };
}
