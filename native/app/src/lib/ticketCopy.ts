// #2255: all tekst på startbilletten — spillets side i appen.
//
// Samme mønster som `homeCopy.ts`: appen har ingen i18n ennå, så teksten bor
// her som en håndkopi. Det som også står på nettsidens spillside
// (`game.home.*`), låses tegn for tegn mot `messages/no.json` i
// `ticketCopy.test.ts`. Plassen i en avsluttet runde er `finishedResultText`
// i `homeCopy.ts`, og statusmerket er de delte `STATUS_LABELS`.

import type { LiveBoardUnit } from '../../../../lib/leaderboard/liveBoard';
import { formatSignedPoints, formatVsPar } from '../../../../lib/leaderboard/vsPar';

/**
 * #2451: spillerens egen starttid i venterommet. Webbens
 * `game.waitingRoom.ownTeeOffFlight` og `ownTeeOffTeam`, uten fet skrift:
 * «Du går ut 09:10 i flight 2.» der flighten er startgruppen (fri inndeling,
 * best ball), «Du går ut 09:10 med lag 2.» i de andre lagformatene.
 */
export function ownTeeOffLine(own: { clock: string; flight: number | null; team: number | null }): string {
  if (own.flight != null) return `Du går ut ${own.clock} i flight ${own.flight}.`;
  if (own.team != null) return `Du går ut ${own.clock} med lag ${own.team}.`;
  return `Du går ut ${own.clock}.`;
}

export const TICKET_TEXT = {
  // Feltene på billetten, små etiketter i setningsstor bokstav.
  start: 'Start',
  /** Webbens `game.home.flightValueLabel`. */
  flight: 'Flight',
  /** Webbens `game.home.teamLabel`. */
  team: 'Lag',
  /** Webbens `game.home.sideLabel` (#1880: en side i duellen, ikke et lag). */
  side: 'Side',
  players: 'Spillere',
  strokes: 'Dine slag',
  /** #3042 K17: under tallet; åpner arket med alle i gruppa. */
  seeAll: 'Se alle',
  /** Verdien når tallet ikke finnes eller er skjult (reveal). */
  noValue: '—',
  /** Det samme for skjermleseren, som ellers leser streken høyt. */
  noValueSpoken: 'ikke vist',
  /** #2752: webbens `game.home.derivedNoticeHeading`. */
  derivedHeading: 'Ingen egne slag her',
  /** #2752: webbens `game.home.derivedNoticeUnknownHost`. */
  derivedUnknownHost: 'en annen runde',
  /** Webbens `game.home.registered`. */
  registered: 'Du er påmeldt',
  /** Webbens `game.home.viewOnMap`. */
  viewOnMap: 'Vis på kart',
  mapFailed: 'Fikk ikke åpnet kartet.',
  /** Webbens `game.home.addToCalendar`. */
  addToCalendar: 'Legg til i kalender',
  calendarFailed: 'Fikk ikke åpnet kalenderen.',
  calendarDenied: 'Tørny har ikke tilgang til kalenderen. Du kan slå det på i Innstillinger.',
  /** Webbens `game.home.ctaStartRound`. */
  startRound: 'Start runden',
  /** Webbens `game.home.ctaReviewAndSubmit`. */
  reviewAndSubmit: 'Gjennomgå og lever',
  /** Webbens `game.home.draftBanner`. */
  draft: 'Utkast — arrangøren planlegger fortsatt. Detaljer kan endre seg.',
  finishedNoResult: 'Runden er avsluttet.',
  notPlayer: 'Du står ikke oppført som spiller her.',
  submittedPending: 'Kortet er levert. Nå venter det på en makker.',
  /** #3174: de andre i gruppa er gjester, og en gjest godkjenner aldri. */
  submittedPendingNoPeer: 'Kortet er levert. Nå venter det på godkjenning.',
  /** #2688: i en ligaflight er det markøren som svarer, ikke en makker. */
  submittedPendingMarker: 'Kortet er levert. Nå venter det på markøren.',
  submittedApproved: 'Kortet er levert og godkjent.',
  /** #3174: arrangøren kan avslutte. Knappen «Avslutt runden» står under. */
  allDelivered: 'Alle har levert.',
  tilesLabel: 'Runden',
  tileBoard: 'Tavla',
  tileScorecard: 'Scorekort',
  tileRules: 'Regler',
  roster: 'Spillere',
  /** Toppen av spillets side (designet: «Startbillett», liten etikett). */
  topTitle: 'Startbillett',
  /** Del-knappen øverst til høyre (designets `aria-label`). */
  share: 'Del spillet',
  shareFailed: 'Fikk ikke delt lenka. Prøv igjen.',
  /** Webbens `spectate.shareText`, teksten som følger lenka. */
  shareText: 'Følg turneringen live i Tørny',
} as const;

/** «Du har spilt 7 av 18 hull». */
export function playedLine(played: number, total: number): string {
  return `Du har spilt ${played} av ${total} hull`;
}

/**
 * «Gul tee», som på designlerretet (strict-billett, eierens «identisk med
 * artboardet»). Webbens `game.home.teeInfo` sier «Tee: Gul»; appen følger
 * tegningen, ikke nettsiden, her.
 */
export function teePart(teeName: string): string {
  return `${teeName} tee`;
}

/** «85 % handicap», med hardt mellomrom så tallet og tegnet står sammen. */
export function allowancePart(pct: number): string {
  return `${pct}\u00A0% handicap`;
}

/** #2660: ligaens tak på slag etter prosenten: «maks 32 slag». */
export function maxStrokesPart(maxStrokes: number): string {
  return `maks ${maxStrokes} slag`;
}

/** Verdien i FLIGHT-feltet: «2 av 3». */
export function flightOf(flight: number, flights: number): string {
  return `${flight} av ${flights}`;
}

/** Ett felt for skjermleseren: etikett og verdi i én setning. */
export function fieldA11y(label: string, value: string): string {
  return `${label}: ${value}`;
}

/** Avatarraden for skjermleseren: «Flighten din: Du, Marte og Jonas». */
export function rosterA11y(inFlight: boolean, names: string): string {
  return `${inFlight ? 'Flighten din' : 'Med i runden'}: ${names}`;
}

/** Overskriften over formatforklaringen: «Regler: Stableford». */
export function rulesHeading(format: string): string {
  return `Regler: ${format}`;
}

export function approveButton(count: number): string {
  return `Godkjenn (${count})`;
}

/**
 * Tallet til høyre for fremdriften i stubben (#2255, eierens svar a): tavlas
 * total, i helten på Hjems enhet, kort. Poeng blir «15 p», netto slag «72
 * netto», og mot par «+3» (den delte `formatVsPar`). Et poengspill viser alltid poeng (#2738).
 */
export function stubTotal(total: number, unit: LiveBoardUnit): string {
  if (unit === 'points') return `${formatSignedPoints(total)}\u00A0p`;
  if (unit === 'net') return `${total}\u00A0netto`;
  return formatVsPar(total);
}

/** #2752: webbens `game.home.derivedNoticeBody`. */
export function derivedBody(hostName: string | null): string {
  return `Denne matchen henter scorene fra ${hostName ?? TICKET_TEXT.derivedUnknownHost}. Du taster slagene der.`;
}

/** #2752: webbens `game.home.derivedNoticeLink`. */
export function derivedLink(hostName: string | null): string {
  return `Til ${hostName ?? TICKET_TEXT.derivedUnknownHost}`;
}

/** #2752: broen fra første halvdel av en delt cup-dag. «Lever» blir denne. */
export function bridgeLabel(hole: number): string {
  return `Gå til hull ${hole}`;
}

/** #2752: webbens `game.submit.wholeRoundNotice`, uten tankestreken. */
export const WHOLE_ROUND_NOTICE = 'Denne leveringen gjelder hele runden: både hull 1–9 og 10–18.';

/** #3174: mitt kort er levert, men noen i gruppa på et rundekort har ikke levert. */
export const GROUP_HOLES_LABEL = 'Før slag for gruppa';

/** `game.submit.emptyHoleInMatch` (#3174): et hull uten slag på et kort i en cup. */
export const EMPTY_HOLE_IN_MATCH =
  'Har den ene siden i en match ingen slag på et hull, regnes hullet som ikke spilt, og matchen kan bli stående uten vinner. Plukket noen opp ballen, fører du scoren de ville fått.';
