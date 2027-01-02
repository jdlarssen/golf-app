// Native N3 (#1825): rosteret slik de DELTE reglene vil ha det.
//
// `gameBundle` gir camelCase (delt kontrakt med resten av appen), mens
// `lib/games/flightScope.ts` jobber på `game_players`-radens snake_case. I
// stedet for å speile flight- og attestant-reglene her — de er RLS-tvillinger
// (`can_score_for`, 0095/0106) og skal ha ETT hjem — oversetter vi rosteret én
// gang og lar de delte funksjonene svare.
//
// `player` bæres med gjennom oversettelsen, så en spiller som kommer ut av
// `pendingApprovalsFor` fortsatt har navn, lag og banehandicap å vise.
//
// #2200: det samme gjelder leveringen for flighten. Hvem jeg kan levere for, er
// den delte `flightDeliveryCards`; her er bare oversettelsen inn og
// setningene ut.
import { rotationSlotRange } from '../../../../lib/games/assignRotationSlots';
import {
  cardsWithSameGaps,
  deliversSplitDay,
  flightDeliveryCards,
  splitDayGuests,
  type DeliveryPlayer,
} from '../../../../lib/games/flightDelivery';
import {
  organizerApprovalRow,
  pendingApprovalsFor,
  resolveFlight as resolveFlightFor,
  type FlightPlayer,
} from '../../../../lib/games/flightScope';
import { isMatchplayMode } from '../../../../lib/games/matchplaySides';
import type { StampPlayer } from '../../../../lib/scorecard/scorecardStamp';
import type { GameMode } from '../../../../lib/scoring/modes/types';
import type { WolfRotationRule } from '../../../../lib/scoring/modes/wolfTurn';
import { wolfLinearHolesForSlot } from '../../../../lib/wolf/wolfLinearHolesForSlot';
import type { LocalScore } from '../data/db';
import type { TeamNames } from '../../../../lib/games/teamNames';
import type { BundleGame, BundlePlayer } from '../data/gameBundle';
import { displayName, formatNameList } from './display';
import { wolfRotationPlayers } from './wolfHole';

/** En roster-rad i den formen de delte reglene leser, med spilleren vedlagt. */
export interface RosterEntry extends FlightPlayer {
  submitted_at: string | null;
  /** Hvem som leverte kortet (#2200). Den kan ikke også godkjenne det. */
  submitted_by_user_id: string | null;
  approved_at: string | null;
  /** #3174: en gjest godkjenner aldri et kort. */
  is_guest: boolean;
  player: BundlePlayer;
}

export function toRoster(players: readonly BundlePlayer[]): RosterEntry[] {
  return players.map((player) => ({
    user_id: player.userId,
    flight_number: player.flightNumber,
    withdrawn_at: player.withdrawnAt,
    submitted_at: player.submittedAt,
    submitted_by_user_id: player.submittedByUserId,
    // #2661: a card that names a marker has no attestant in the flight.
    marker_user_id: player.markerUserId ?? null,
    approved_at: player.approvedAt,
    is_guest: player.isGuest,
    player,
  }));
}

/** Rosteret i formen den delte stempel-regelen leser. */
export function toStampPlayers(players: readonly BundlePlayer[]): StampPlayer[] {
  return players.map((player) => ({
    user_id: player.userId,
    flight_number: player.flightNumber,
    withdrawn_at: player.withdrawnAt,
    is_guest: player.isGuest,
    submitted_at: player.submittedAt,
    submitted_by_user_id: player.submittedByUserId,
    approved_at: player.approvedAt,
    approved_by_user_id: player.approvedByUserId ?? null,
    name: player.name,
    nickname: player.nickname,
    marker_user_id: player.markerUserId ?? null,
  }));
}

export function findInRoster(
  roster: readonly RosterEntry[],
  userId: string,
): RosterEntry | undefined {
  return roster.find((entry) => entry.user_id === userId);
}

/**
 * #3174: plassen til arrangøren som fører for en gruppe hen ikke spiller i. Den er
 * ingen i rosteret, og står aldri på skjermen: hullsiden trenger en som ser på. Kortet er
 * låst først når alle i gruppa har levert. Teen er den første spillerens (par på hullet).
 */
export function scribeEntry(roster: readonly RosterEntry[], userId: string): RosterEntry | undefined {
  const playing = roster.filter((entry) => entry.withdrawn_at === null);
  const [first] = playing;
  if (!first) return undefined;
  const open = playing.some((entry) => entry.submitted_at === null);
  return {
    ...first,
    user_id: userId,
    submitted_at: open ? null : first.submitted_at,
    submitted_by_user_id: null,
    marker_user_id: null,
    approved_at: null,
    player: { ...first.player, userId, teamNumber: null },
  };
}

/**
 * Hvem som vises som kort på hull-siden. Regelen bor i den delte
 * `resolveFlight` (`lib/games/flightScope.ts`), samme som webbens hull-side
 * bruker (#2228): ≤4 aktive spillere eller wolf betyr én fysisk gruppe, og da
 * ser alle alle. Ellers er det spillere med samme `flight_number`, bortsett
 * fra når jeg selv ikke har en flight, der hele rosteret vises (arven fra
 * flight-løse spill). Trukkede spillere er aldri med: de står ikke på banen.
 */
export function resolveFlight(
  roster: readonly RosterEntry[],
  gameMode: GameMode,
  me: RosterEntry,
): RosterEntry[] {
  return resolveFlightFor(gameMode, roster, me);
}

/**
 * Kortene jeg kan godkjenne nå.
 *
 * Gaten er webbens `PendingApprovalsBanner.tsx:29` (#2220): lista finnes bare
 * når runden krever godkjenning (`requirePeerApproval`) OG pågår. Uten den ba
 * appen makkerne godkjenne i vanlige runder, der RLS (0106) lar dem sende
 * kortet tilbake, og i avsluttede, der skrivingen svarer «ikke aktivt».
 *
 * Hvem som kan attestere hvem er den delte `pendingApprovalsFor`, uendret.
 * Gaten er et spørsmål om spillet, ikke om attestanten, og står derfor her.
 */
export function pendingApprovals(
  roster: readonly RosterEntry[],
  game: Pick<BundleGame, 'gameMode' | 'status' | 'requirePeerApproval'>,
  approverUserId: string,
): RosterEntry[] {
  if (!game.requirePeerApproval || game.status !== 'active') return [];
  return pendingApprovalsFor([...roster], game.gameMode as GameMode, approverUserId);
}

/**
 * Arrangørens eget kort i ventelista (#2213, #2200): kan en medspiller godkjenne
 * det, eller ingen? Regelen er den delte `organizerApprovalRow`, som webbens
 * avslutt-side bruker. Arrangøren er `games.created_by` og aldri admin i appen,
 * så egen rad gir aldri `can_approve`.
 *
 * Ingen kan godkjenne kortet når eneste mulige makker leverte det (den som
 * leverte, godkjenner ikke), eller de andre er trukket eller gjester. Da er veien ut å åpne
 * kortet igjen og avslutte likevel.
 *
 * #2661: i en simulatorliga venter kortet på markøren spilleren valgte
 * (`card_awaits_marker`), og runden avsluttes av seg selv når det er godkjent.
 */
export function ownCardApproval(
  roster: readonly RosterEntry[],
  gameMode: GameMode,
  organiserUserId: string,
): 'own_card_needs_peer' | 'own_card_no_peer' | 'card_awaits_marker' {
  const row = organizerApprovalRow(
    [...roster],
    gameMode,
    { userId: organiserUserId, isAdmin: false },
    organiserUserId,
  );
  if (row === 'card_awaits_marker' || row === 'own_card_no_peer') return row;
  return 'own_card_needs_peer';
}

/**
 * Kan arrangøren godkjenne `cardUserId`s kort på vegne av gruppa? Den samme
 * delte regelen (`organizerApprovalRow`). #2661: et kort som venter på en
 * markør i en simulatorliga, godkjennes av markøren, ikke av den som startet
 * flighten; porten svarer 403, så knappen ville bare feilet.
 */
export function canApproveOnBehalf(
  roster: readonly RosterEntry[],
  gameMode: GameMode,
  organiserUserId: string,
  cardUserId: string,
): boolean {
  return (
    organizerApprovalRow([...roster], gameMode, { userId: organiserUserId, isAdmin: false }, cardUserId) ===
    'can_approve'
  );
}

/**
 * Kortene jeg kan levere sammen med mitt eget (#2200), i roster-rekkefølge.
 * Tom liste når det ikke er noen.
 *
 * Regelen er den delte `flightDeliveryCards`, og serveren spør den samme
 * regelen igjen før den leverer. Her er bare oversettelsen: bundelens camelCase
 * og de lokale slagene inn, bundel-spillerne ut, så skjermen har navn og
 * gjeste-flagg å vise.
 *
 * Slagene er de lokale radene slik de ligger i SQLite, med `entered_by`. Det er
 * dem spilleren ser, og kø-vakta på scorekortet holder knappen igjen til de er
 * framme på serveren.
 */
export function flightDeliveryFor(
  bundle: DeliveryBundle,
  scores: readonly LocalScore[],
  actorId: string,
  frontNine: FrontNineCards = null,
): BundlePlayer[] {
  return flightCardsFor(bundle, scores, actorId, frontNine).map((card) => card.player);
}

/** #3174: kortene i spillet med hull 1–9 på en delt cup-dag (`useSegmentSibling`). `null` ellers, og til de er hentet. */
type FrontNineCards = ReadonlyMap<string, readonly number[] | null> | null;

type DeliveryBundle = {
  game: Pick<
    BundleGame,
    'gameMode' | 'modeConfig' | 'holeRange' | 'tournamentId' | 'sourceGameId' | 'isRoundCard'
  >;
  players: readonly BundlePlayer[];
};

/** Et kort jeg kan levere, og hvor mange hull som står uten slag på det. */
export interface FlightCard {
  player: BundlePlayer;
  /** Bare en gjest kan ha noen (#3174). */
  missingHoles: number;
}

/**
 * {@link flightDeliveryFor} med de tomme hullene, til advarselen på scorekortet.
 *
 * #3174: på hull 10–18 av en delt cup-dag er det bare gjestene, og bare når mitt
 * eget kort er levert: før det går gjestene med i min levering. `frontNine` er
 * kortene i spillet med hull 1–9 (`useSegmentSibling`).
 */
export function flightCardsFor(
  bundle: DeliveryBundle,
  scores: readonly LocalScore[],
  actorId: string,
  frontNine: FrontNineCards = null,
): FlightCard[] {
  const players: DeliveryPlayer[] = bundle.players.map((player) => ({
    user_id: player.userId,
    flight_number: player.flightNumber,
    withdrawn_at: player.withdrawnAt,
    team_number: player.teamNumber,
    submitted_at: player.submittedAt,
    // #2814: et kort føreren har overlevert i en simulatorliga, har føreren som
    // markør, og er da ikke lenger førerens å levere.
    marker_user_id: player.markerUserId ?? null,
    is_guest: player.isGuest,
  }));
  const game = {
    game_mode: bundle.game.gameMode as GameMode,
    mode_config: bundle.game.modeConfig,
    hole_from: bundle.game.holeRange.from,
    hole_to: bundle.game.holeRange.to,
    tournament_id: bundle.game.tournamentId,
    source_game_id: bundle.game.sourceGameId,
    is_round_card: bundle.game.isRoundCard === true,
  };
  const input = {
    players,
    scores: scores.map((score) => ({
      user_id: score.userId,
      hole_number: score.holeNumber,
      strokes: score.strokes,
      entered_by: score.enteredBy,
    })),
    game,
  };
  const delivered = players.some((player) => player.user_id === actorId && player.submitted_at != null);
  const cards = !deliversSplitDay(game)
    ? flightDeliveryCards(actorId, input)
    : delivered && frontNine
      ? splitDayGuests(actorId, { ...input, frontNine }).map((userId) => ({ userId, missingHoles: 0 }))
      : [];
  const missing = new Map(cards.map((card) => [card.userId, card.missingHoles] as const));
  return bundle.players.flatMap((player) => {
    const missingHoles = missing.get(player.userId);
    return missingHoles === undefined ? [] : [{ player, missingHoles }];
  });
}

/** «Ola», «Ola og Kari», «Ola, Kari og Per» — navnene slik rosteret viser dem. */
export function namesOf(players: readonly BundlePlayer[]): string {
  return formatNameList(players.map(displayName));
}

/**
 * Setningene over lever-knappen når jeg kan levere for makkerne (#2200).
 *
 * Første linje nevner alle kortene. Resten sier hvorfor: jeg har ført hullene
 * til de vanlige spillerne, og en gjest kan ikke levere selv. Uten gjester
 * holder det med «Du har ført alle hullene.»
 */
export function flightDeliveryLines(candidates: readonly BundlePlayer[]): string[] {
  const guests = candidates.filter((player) => player.isGuest);
  const others = candidates.filter((player) => !player.isGuest);
  const lines = [
    candidates.length === 1
      ? `Lever også kortet til ${namesOf(candidates)}.`
      : `Lever også kortene til ${namesOf(candidates)}.`,
  ];
  if (guests.length === 0) {
    lines.push('Du har ført alle hullene.');
    return lines;
  }
  if (others.length > 0) {
    lines.push(`Du har ført alle hullene til ${namesOf(others)}.`);
  }
  lines.push(
    guests.length === 1
      ? `${namesOf(guests)} er gjest og kan ikke levere selv.`
      : `${namesOf(guests)} er gjester og kan ikke levere selv.`,
  );
  return lines;
}

/**
 * «Tuva mangler slag på 2 hull.», én linje per kort med tomme hull (#3174). To med samme
 * navn og like mange hull deler linja: «Anna og Anna mangler slag på 2 hull hver.»
 */
export function emptyHoleLines(cards: readonly FlightCard[]): string[] {
  const withGaps = cards.filter((card) => card.missingHoles > 0);
  return cardsWithSameGaps(withGaps, (card) => displayName(card.player)).map(
    (same) =>
      `${namesOf(same.map((card) => card.player))} mangler slag på ${same[0].missingHoles} hull${same.length > 1 ? ' hver' : ''}.`,
  );
}

/**
 * Knappen på spillhjemmet når mitt eget kort er levert og makkerkort står
 * igjen (#2200), som nettsidens `game.home.ctaDeliverFlight`. `null` = ingen.
 */
export function flightCtaLabel(count: number): string | null {
  if (count <= 0) return null;
  return count === 1 ? 'Lever kortet du har ført' : `Lever kortene du har ført (${count})`;
}

/** Lever-knappen når makkerne leveres med: mitt kort pluss deres. */
export function flightDeliveryButton(candidates: readonly BundlePlayer[]): string {
  return `Lever ${candidates.length + 1} kort`;
}

/** Knappen når mitt eget kort alt er levert, og bare makkernes står igjen. */
export function deliverForButton(candidates: readonly BundlePlayer[]): string {
  return `Lever for ${namesOf(candidates)}`;
}

/**
 * Beskjeden når serveren leverte færre makkerkort enn knappen lovet (#2200),
 * eller `null` når alle gikk. Ruta spør leveringsregelen selv over slagene på
 * serveren, og de kan være nyere enn telefonens: en makker har levert, eller
 * noen har ført et hull. Da skal ikke skjermen late som alt gikk.
 */
export function partialDeliveryNotice(
  delivered: number,
  asked: number,
  { fresh = false }: { fresh?: boolean } = {},
): string | null {
  if (delivered >= asked) return null;
  // #1954 D2: `fresh` = skjermen har lest spillet på nytt og vet at kortene
  // ikke er levert. Da faller «Noen kan ha levert det» bort.
  if (fresh) {
    if (asked === 1) return 'Makkerkortet ble ikke levert. Noen kan ha endret et hull på det i mellomtiden.';
    if (delivered === 0) {
      return `Ingen av de ${asked} makkerkortene ble levert. Noen kan ha endret hull på dem i mellomtiden.`;
    }
    if (asked - delivered === 1) {
      return `${delivered} av ${asked} makkerkort ble levert. Noen kan ha endret et hull på det siste kortet i mellomtiden.`;
    }
    return `${delivered} av ${asked} makkerkort ble levert. Noen kan ha endret hull på de andre i mellomtiden.`;
  }
  if (asked === 1) {
    return 'Makkerkortet ble ikke levert. Noen kan ha levert det eller endret et hull på det i mellomtiden.';
  }
  if (delivered === 0) {
    return `Ingen av de ${asked} makkerkortene ble levert. Noen kan ha levert dem eller endret hull på dem i mellomtiden.`;
  }
  return `${delivered} av ${asked} makkerkort ble levert. Noen kan ha levert de andre eller endret hull på dem i mellomtiden.`;
}

/**
 * Skal appen bekrefte deltakelsen min nå? (#463, N6b #1855)
 *
 * Webbens modell er «besøk = bekreftelse»: åpner du spillsiden, regnes du som
 * påmeldt, og `maybeAutoConfirmParticipation` setter `accepted_at`. Appen gjør
 * det samme når spill-hjem åpnes, uten noe eget UI — arrangøren ser bare at
 * merket dukker opp i rosteret.
 *
 * To gater, begge webbens:
 *  - Jeg må stå på rosteret, og `accepted_at` må fortsatt være tom. En rad som
 *    alt er bekreftet skal ikke få et nytt tidsstempel hver gang skjermen åpnes.
 *  - Et `draft` er arrangørens kladd. Ingen er invitert ennå, så det finnes
 *    ingenting å bekrefte.
 */
export function shouldConfirmParticipation(
  me: { acceptedAt: string | null } | undefined,
  gameStatus: string,
): boolean {
  if (!me || me.acceptedAt != null) return false;
  return gameStatus !== 'draft';
}

/**
 * Merkelappene som står til høyre for navnet i rosteret (#1874).
 *
 * Den ene grenen som er verdt å forklare er rotasjons-formatene (wolf og round
 * robin, se `rotationSlotRange`). Der er `team_number` = `flight_number` en
 * PLASS I ROTASJONEN, trukket ved start — ikke et lag, og ikke en ball.
 * «Flight 3 · Lag 3» leste eieren som «dere går hver for dere», og det er
 * motsatt av sant: wolf er alltid én gruppe.
 *
 *  - **Wolf:** plassen sier hvilke hull du er Wolf på, så det er det den sier.
 *    Bare den faste delen av rotasjonen — de siste hullene kan avgjøres av
 *    stillingen og annonseres av `WolfChoiceCard` når runden er der. Hvor den
 *    faste delen slutter, avhenger av spillets regel (`wolfRule`, #2314).
 *  - **Round robin:** ingen merkelapp. Rekkefølgen er rent kosmetisk for
 *    poengene, og nettsiden viser heller ingenting. Paritet, ikke utelatelse.
 *  - **Matchplay (#1880):** `team_number` er en side i duellen, så det står
 *    «Side N» — og ingen Flight, for en duell er alltid flight 1. En side
 *    utenfor {1, 2} er utdatert data og får ingen merkelapp.
 *  - **Sluttspill (#3199):** ingen merkelapp. `team_number` er plassen som sier
 *    hvem som møter hvem, og ballen er alltid én gruppe på fire.
 *  - **Alt annet:** Flight og Lag som før.
 *
 * ⚠️ **n telles av `wolfRotationPlayers`, ikke av «aktive spillere».** Webbens
 * `computeWolfContext` tar ALLE med `team_number` satt — trukne også — og n
 * styrer både rotasjonslengden og lone/blind-potten. Teller vi annerledes her,
 * sier rosteret ett sett hull og `WolfChoiceCard` et annet på samme runde.
 * Derfor tar funksjonen hele rosteret og teller selv: da finnes det ingen
 * kallsteder som kan telle feil.
 */
export function rosterMarks(
  player: BundlePlayer,
  gameMode: GameMode,
  players: readonly BundlePlayer[],
  wolfRule: WolfRotationRule = 'trailing',
  teamNames?: TeamNames,
): string[] {
  const status = rosterStatus(player, players);
  return [
    ...rosterPlacementMarks(player, gameMode, players, wolfRule, teamNames),
    ...(status ? [status] : []),
  ];
}

/**
 * Plassen i spillet — alt i `rosterMarks` unntatt statusen. Egen funksjon fordi
 * raden tegner statusen for seg, med hake (#1879).
 */
export function rosterPlacementMarks(
  player: BundlePlayer,
  gameMode: GameMode,
  players: readonly BundlePlayer[],
  /** Spillets wolf-regel (`wolfRotationRule(game.modeConfig)`, #2314). */
  wolfRule: WolfRotationRule = 'trailing',
  /** #2479: the teams' names (`game.teamNames`); a named team stands with its name. */
  teamNames?: TeamNames,
): string[] {
  // Hard space (U+00A0) between the word and its number (K8-9): at the largest
  // text size a normal space let the number wrap alone onto the next line.
  const marks: string[] = [];

  // Lagnummeret er plassen i oppsettet (#3199, #3209), ikke et lag.
  if (gameMode === 'mini_cup' || gameMode === 'mixed_round') return marks;

  if (isMatchplayMode(gameMode)) {
    if (player.teamNumber === 1 || player.teamNumber === 2) {
      marks.push(teamNames?.[player.teamNumber] ?? `Side\u00A0${player.teamNumber}`);
    }
  } else if (rotationSlotRange(gameMode) === null) {
    if (player.flightNumber != null) marks.push(`Flight\u00A0${player.flightNumber}`);
    if (player.teamNumber != null) marks.push(teamNames?.[player.teamNumber] ?? `Lag\u00A0${player.teamNumber}`);
  } else if (gameMode === 'wolf' && player.teamNumber != null) {
    // Tom liste = plassen gir ikke noe svar (rotasjonen er ikke trukket ennå,
    // raden er utdatert, eller spillertallet er utenfor wolf). Da står raden
    // uten merkelapp heller enn med en gjetning.
    const holes = wolfLinearHolesForSlot(
      player.teamNumber,
      wolfRotationPlayers(players).length,
      wolfRule,
    );
    if (holes.length > 0) {
      marks.push(`Wolf på hull ${formatNameList(holes.map(String))}`);
    }
  }

  return marks;
}

/**
 * Kortets tilstand som data, eller `null` før noe er levert. Trukket vinner,
 * så Godkjent, så Levert.
 *
 * Skjermene som tegner noe ut fra tilstanden (haken i rosteret), spør denne og
 * ikke etiketten. Etiketten har navn i seg (#2200), så en sammenligning mot
 * «Levert» ville mistet haken på et kort en makker leverte.
 */
export type RosterStatusKind = 'withdrawn' | 'approved' | 'submitted';

export function rosterStatusKind(player: BundlePlayer): RosterStatusKind | null {
  if (player.withdrawnAt) return 'withdrawn';
  if (player.approvedAt) return 'approved';
  if (player.submittedAt) return 'submitted';
  return null;
}

export type RosterStatus = 'Trukket' | 'Godkjent' | 'Levert' | `Levert av ${string}`;

/**
 * «Levert», eller «Levert av Ola» når en annen leverte kortet (#2200). Delt av
 * rosteret og avslutt-skjermen, så arrangøren ser det samme begge steder.
 * Står leverandøren ikke i rosteret, eller er ukjent, står det bare «Levert».
 */
export function submittedLabel(
  player: BundlePlayer,
  players: readonly BundlePlayer[],
): 'Levert' | `Levert av ${string}` {
  const by = player.submittedByUserId;
  if (by == null || by === player.userId) return 'Levert';
  const deliverer = players.find((other) => other.userId === by);
  return deliverer ? `Levert av ${displayName(deliverer)}` : 'Levert';
}

/**
 * Etiketten for {@link rosterStatusKind}.
 *
 * #2200: har en annen enn spilleren levert kortet, står det «Levert av Ola».
 * Navnet hentes fra rosteret; står leverandøren ikke der, eller er ukjent,
 * står det bare «Levert».
 */
export function rosterStatus(
  player: BundlePlayer,
  players: readonly BundlePlayer[],
): RosterStatus | null {
  switch (rosterStatusKind(player)) {
    case 'withdrawn':
      return 'Trukket';
    case 'approved':
      return 'Godkjent';
    case 'submitted':
      return submittedLabel(player, players);
    case null:
      return null;
  }
}

/**
 * #2661: kan noen i flighten godkjenne noen av de ventende kortene? Nei når
 * hvert kort venter på markøren sin (simulatorliga) eller ingen medspiller
 * kan godkjenne det. Da skjules «En medspiller må godkjenne kortet»: den ville
 * pekt på noen som ikke kan. Den samme regelen som webbens avslutt-side.
 */
export function noFlightmateApproves(
  roster: readonly RosterEntry[],
  gameMode: GameMode,
  organiserUserId: string,
  cardUserIds: readonly string[],
): boolean {
  return (
    cardUserIds.length > 0 &&
    cardUserIds.every((cardUserId) => {
      const row = organizerApprovalRow([...roster], gameMode, { userId: organiserUserId, isAdmin: false }, cardUserId);
      return row === 'card_awaits_marker' || row === 'own_card_no_peer';
    })
  );
}
