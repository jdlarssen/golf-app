// native/app/src/lib/leagueCopy.ts
// #2638 Del 2: tekstene på ligaskjermene i appen (tegningene 1–6).
//
// Der nettsiden har samme tekst, er appens streng nettsidens ordrett, og
// `leagueCopy.test.ts` låser det mot `messages/no.json`: avslagene ved start
// (`liga.player.runde.errorMap`), «Har spilt / I gang / Mangler», rundechipene,
// kolonneoverskriftene i tabellen og innstillingskortet. Resten finnes bare i
// appen.
//
// **Datoer i enhetens lokaltid, ingen `Intl`** (samme grunn som
// `homeDates.ts`: Hermes mangler ICU-tidssonene). Klokkeslettet skrives
// «23.59» som på tegningene.
import { firstName, sharesFirstName } from '../../../../lib/firstName';
import { formatShortDateNb, formatShortDateNbWithYear } from '../../../../lib/format/date';
import { MAX_FLIGHT_PLAYERS } from '../../../../lib/league/flightRules';
import type {
  AppLeagueJoinView,
  AppLeagueParticipant,
  AppLeagueRound,
  AppLeagueView,
  LeagueCardResponse,
} from '../../../../lib/league/appLeagueView';
import { formatRoundCell, isPointsCell } from '../../../../lib/league/standingsFormat';
import type { LeagueFormat, LeagueScoring, LeagueStatus, StandingsModel } from '../../../../lib/league/types';
import type {
  ClubLeagueJoinFailure,
  ClubLeagueLeaveFailure,
  LeagueJoinFailure,
  LeagueLoadFailure,
  LeagueStartFailure,
} from '../data/league';
import { OFFLINE_NOTE } from './rosterCopy';
import { WEB_LINK_TEXT } from './webLink';

export const LEAGUE_TEXT = {
  /** Toppen på ligasiden (`liga.player.kicker`). */
  kicker: 'Liga',
  /** Toppen på startskjermen (`liga.player.runde.kicker`). */
  startKicker: 'Start runde',
  /** Seksjonen på Hjem (tegning 1). */
  homeSection: 'Ligaene dine',
  homeNoOpenRound: 'Ingen åpen runde nå',
  homeNotStarted: 'Ikke startet ennå',
  /** #2839: raden for en klubbliga du kan melde deg på, i klubbseksjonen på Hjem. */
  homeNotJoined: 'Ikke påmeldt · meld deg på før start',
  /** #2839: blokken til venstre på ligaraden, i klokkens sted (en liga har ingen klokke). */
  homeSeasonLabel: 'Liga',
  homeSeasonNote: 'starter',
  notPlayed: 'Ikke spilt',
  /** #2980: ordet etter tallet ditt i rundelista (`liga.player.myResultUnit`). */
  myResultUnit: 'poeng',
  /** `liga.player.playedBy.*`. */
  delivered: 'Har spilt',
  notCounting: 'Teller ikke',
  inProgress: 'I gang',
  missing: 'Mangler',
  /** Spilleren selv i «hvem har spilt» (`liga.player.playedBy.you`, med stor forbokstav først i lista). */
  you: 'Deg',
  /** `liga.player.playedBy.unknownPlayer`. */
  unknownPlayer: 'Ukjent spiller',
  /** `liga.player.seasonTableHeading`. */
  seasonTable: 'Sesongtabell',
  /** `liga.player.roundsHeading`. */
  rounds: 'Runder',
  playRound: 'Spill runden',
  youDelivered: 'Du har levert',
  /** Runden din er avsluttet, men kortet teller ikke i tabellen. */
  notCountingYou: 'Runden er avsluttet og teller ikke for deg.',
  /** `liga.player.runde.missingSetup`. */
  missingSetup: 'Runden mangler bane eller tee — arrangøren fullfører oppsettet snart.',
  /** `liga.standings.colRank` og `colPlayer`. */
  colRank: '#',
  colPlayer: 'Spiller',
  /** `liga.standings.groupNotRanked` og `groupNotRankedYet`. */
  groupNotRanked: 'Ikke rangert',
  groupNotRankedYet: 'Ikke rangert ennå',
  /** `liga.standings.emptyState`. */
  standingsEmpty: 'Ingen resultater ennå — første runde teller når flights er levert.',
  /** `liga.player.noRoundsYet`. */
  noRounds: 'Ingen runder er satt opp ennå.',
  /** Feil og uten nett (tegning 6). */
  loadFailed: 'Fikk ikke tak i ligaen. Sjekk nettet og prøv igjen.',
  retry: 'Prøv igjen',
  retrying: 'Prøver …',
  stale: 'Viser lagret liga — fikk ikke kontakt med serveren.',
  needNetToStart: 'Du trenger nett for å starte runden.',
  notFound: 'Fant ikke ligaen. Den kan ha blitt slettet, eller du er ikke med i den.',
  loading: 'Henter ligaen …',
  /** Kvitteringen etter «Bli med» (`liga.join.joinedBanner`, #2748). */
  joinedBanner: 'Du er med i ligaen.',
  /** «Del lenka» på ligasiden (#2748). Overskriften er `liga.shareLink.heading`. */
  shareHeading: 'Del ligaen',
  shareButton: 'Del lenka',
} as const;

/**
 * «Bli med i liga» (#2748): skjermen ligalenka åpner. Ordene er nettsidens
 * (`liga.join`, låst i testen) så langt de rekker.
 */
export const LEAGUE_JOIN_TEXT = {
  kicker: 'Bli med i liga',
  placeSimulator: 'Simulator',
  placeAnyCourse: 'Valgfri bane per runde',
  noRounds: 'Rundene er ikke satt opp ennå.',
  invite: 'Trykk «Bli med», så står du på lista med en gang.',
  joinButton: 'Bli med',
  allPlayed: 'Alle rundene som er satt opp, er spilt.',
  closed: 'Ligaen er avsluttet, så du kan ikke bli med lenger.',
  seeTable: 'Se tabellen',
  profileIncomplete: 'Du mangler handicap på profilen. Fyll det inn, så kan du bli med.',
  completeProfile: 'Fyll ut profilen',
  notFound: 'Fant ikke ligaen. Lenken kan være slått av.',
  readFailed: 'Fikk ikke sjekket påmeldingen. Prøv igjen.',
  saveFailed: 'Klarte ikke å lagre. Prøv igjen.',
  // `liga.player.joinPending`.
  joinPending: 'Melder deg på …',

  // --- App-egent ----------------------------------------------------------
  toHome: 'Til Hjem',
  /** Linja i innloggingsbåndet når en ligalenke venter. Ligaen vises ikke før innloggingen. */
  loginTitle: 'Logg inn for å bli med i ligaen',
  loginBody: 'Etterpå ser du ligaen og kan bli med.',
} as const;

/**
 * Medlemmets påmelding og avmelding på ligasiden (#2839), med nettets ord:
 * `liga.player.join*`, `liga.player.leaveLink` og `liga.player.meldAv.*`.
 */
export const LEAGUE_SELF_TEXT = {
  joinHeading: 'Bli med i ligaen',
  joinSubtitle: 'Du er medlem i klubben. Meld deg på før ligaen starter.',
  joinButton: 'Bli med i ligaen',
  joinPending: 'Melder deg på …',
  leaveLink: 'Meld deg av ligaen',
  /** `liga.player.meldAv.heading`, med `{name}`. */
  leaveHeading: 'Meld deg av «{name}»?',
  leaveSubtitle: 'Du tas ut av sesong-tabellen, men kan bli med igjen så lenge ligaen ikke har startet.',
  leaveButton: 'Meld meg av',
  leavePending: 'Melder deg av …',
  cancel: 'Avbryt',
  /** `liga.player.joinErrors.join_failed` og `meldAv.errors.leave_failed`. */
  failed: 'Noe gikk galt. Prøv igjen.',
} as const;

function selfServiceTransportFailure(reason: 'offline' | 'no-web-base-url' | 'unauthorized'): string {
  switch (reason) {
    case 'offline':
      return OFFLINE_NOTE;
    case 'no-web-base-url':
      return WEB_LINK_TEXT.missingBaseUrl;
    case 'unauthorized':
      return 'Logg inn på nytt og prøv igjen.';
  }
}

/** Feilen under «Bli med i ligaen» (`liga.player.joinErrors.*`). */
export function describeClubLeagueJoinFailure(reason: ClubLeagueJoinFailure): string {
  switch (reason) {
    case 'offline':
    case 'no-web-base-url':
    case 'unauthorized':
      return selfServiceTransportFailure(reason);
    case 'not_draft':
      return 'Ligaen har allerede startet. Be klubb-admin om å legge deg til.';
    case 'not_member':
      return 'Du er ikke medlem av klubben.';
    case 'not_club_league':
      return 'Denne ligaen kan du ikke bli med i selv.';
    case 'not_found':
    case 'network':
    case 'save_failed':
      return LEAGUE_SELF_TEXT.failed;
  }
}

/** Feilen under «Meld meg av» (`liga.player.meldAv.errors.*`). */
export function describeClubLeagueLeaveFailure(reason: ClubLeagueLeaveFailure): string {
  switch (reason) {
    case 'offline':
    case 'no-web-base-url':
    case 'unauthorized':
      return selfServiceTransportFailure(reason);
    case 'already_played':
      return 'Du har allerede spilt en runde. Be klubb-admin om å fjerne deg.';
    case 'finished':
      return 'Ligaen er avsluttet.';
    case 'not_member':
      return 'Du er ikke med i denne ligaen.';
    case 'not_club_league':
      return 'Denne ligaen kan du ikke melde deg av selv.';
    case 'not_found':
    case 'network':
    case 'save_failed':
      return LEAGUE_SELF_TEXT.failed;
  }
}

/** Innstillingskortet (`liga.simSettings.*`). */
export const SIM_SETTINGS_TEXT = {
  summary: 'Rundeinnstillinger · Trackman',
  tee: 'Tee',
} as const;

/** Sjekklista før start i en simulatorliga (`liga.simSettings.checklist`, #2675). */
export const CHECKLIST_TEXT = {
  title: 'Sett dette i Trackman før første slag',
  lead: 'Velg bane og tee først, og still inn resten.',
  course: 'Bane',
  tee: 'Tee',
} as const;

/** Startskjermen (`liga.player.runde.*`). */
export const ROUND_START_TEXT = {
  coPlayersLegend: 'Velg medspillere',
  simulatorRule: 'Velg de som står i simulatoren sammen med deg. Markør velger du når du leverer runden.',
  markerRule: 'Velg hvem du spiller med. Du trenger minst én medspiller (markørregelen).',
  noCoPlayers: 'Ingen andre deltakere i ligaen. Du trenger minst én medspiller (markørregelen).',
  searchLabel: 'Søk etter medspiller',
  searchPlaceholder: 'Søk etter spiller',
  noMatch: 'Ingen spillere med det navnet.',
  showFewer: 'Vis færre',
  confirmSetup: 'Jeg har satt bane, tee og innstillingene i Trackman.',
  startButton: 'Start runden',
  startPending: 'Starter runden …',
  lockDelivered: 'Har levert',
  lockInProgress: 'Spiller nå',
} as const;

/** «Vis alle 9» (`liga.player.runde.showAll`, `game.submit.marker.showAll`). */
export function showAllLine(count: number): string {
  return `Vis alle ${count}`;
}

/** `liga.player.windowChip.*`: rundas vindu sett fra nå. */
export const WINDOW_CHIP = { open: 'Åpen', upcoming: 'Kommer', closed: 'Lukket' } as const;

export type RoundWindow = keyof typeof WINDOW_CHIP;

/** Rundas vindu nå: før det åpner, mens det er åpent, eller etter at det stengte. */
export function roundWindow(round: Pick<AppLeagueRound, 'opensAt' | 'closesAt'>, now: Date): RoundWindow {
  const t = now.getTime();
  if (t < new Date(round.opensAt).getTime()) return 'upcoming';
  if (t > new Date(round.closesAt).getTime()) return 'closed';
  return 'open';
}

/** Den åpne runden: den første i sekvens med åpent vindu, som serverens `getMyLeagues`. */
export function openRoundOf(rounds: readonly AppLeagueRound[], now: Date): AppLeagueRound | null {
  return [...rounds].sort((a, b) => a.sequence - b.sequence).find((r) => roundWindow(r, now) === 'open') ?? null;
}

/** Neste runde som ikke har åpnet ennå. */
export function nextRoundOf(rounds: readonly AppLeagueRound[], now: Date): AppLeagueRound | null {
  return [...rounds].sort((a, b) => a.sequence - b.sequence).find((r) => roundWindow(r, now) === 'upcoming') ?? null;
}

const STATUS: Record<LeagueStatus, string> = {
  draft: 'Ikke startet',
  active: 'Pågår',
  finished: 'Ferdig',
};

/** Statuspillen på ligasiden: «Pågår». */
export function leagueStatusLabel(status: LeagueStatus): string {
  return STATUS[status];
}

/** `liga.create.format*Label`. */
const FORMAT: Record<LeagueFormat, string> = {
  stroke: 'Slagspill',
  stableford: 'Stableford',
  modified_stableford: 'Modifisert Stableford',
};

const SCORING: Record<LeagueScoring, string> = { net: 'netto', gross: 'brutto', both: 'netto' };

/** Hvordan sesongen telles, slik det står i formatlinja. */
function modelPhrase(model: StandingsModel, bestN: number | null, roundCount: number): string {
  switch (model) {
    case 'best_n':
      return bestN ? `beste ${bestN} av ${roundCount}` : 'beste runder teller';
    case 'total':
      return 'sum av alle runder';
    case 'average':
      return 'snitt per runde';
    case 'points':
      return 'poeng per plassering';
  }
}

/**
 * Formatlinja under navnet: «Stableford netto 75 % · maks 32 slag · beste 5 av
 * 7». Handicapandelen står etter «netto», også ved 100 %, og taket etter den
 * (#2660). En bruttoliga spiller uten handicapslag og viser ingen av dem.
 * Samme ord som nettsidens linje (`liga.player.formatLine`).
 */
export function formatLine(view: Pick<AppLeagueView, 'league' | 'rounds'>): string {
  const { format, scoring, standingsModel, bestN, hcpAllowancePct, hcpMaxStrokes } = view.league;
  const gross = scoring === 'gross';
  // En server fra før #2660 sender ikke andelen; da står linja som før.
  const head =
    gross || hcpAllowancePct == null
      ? `${FORMAT[format]} ${SCORING[scoring]}`
      : `${FORMAT[format]} ${SCORING[scoring]} ${hcpAllowancePct}\u00A0%`;
  const cap = !gross && hcpMaxStrokes != null ? `maks ${hcpMaxStrokes} slag` : null;
  return [head, cap, modelPhrase(standingsModel, bestN, view.rounds.length)]
    .filter((part): part is string => part != null)
    .join(' · ');
}

export function isPointsBased(format: LeagueFormat): boolean {
  return format === 'stableford' || format === 'modified_stableford';
}

/**
 * Hva tallet i tabellen betyr (tegning 3): «Poeng med handicapslag». I en
 * bruttoliga og i stableford er det ikke selvsagt, så tabellen sier det.
 */
export function tableCaption(league: Pick<AppLeagueView['league'], 'format' | 'scoring' | 'standingsModel'>): string {
  if (league.standingsModel === 'points') return 'Poeng for plassering i hver runde';
  const gross = league.scoring === 'gross';
  if (isPointsBased(league.format)) return gross ? 'Poeng uten handicapslag' : 'Poeng med handicapslag';
  return gross ? 'Slag mot par uten handicapslag' : 'Slag mot par';
}

/** Overskriften over sesongverdien (`liga.standings.col*`): «Beste 5». */
export function valueHeader(model: StandingsModel, bestN: number | null): string {
  switch (model) {
    case 'points':
      return 'Poeng';
    case 'average':
      return 'Snitt';
    case 'best_n':
      return bestN ? `Beste ${bestN}` : 'Beste N';
    case 'total':
      return 'Totalt';
  }
}

/** `Date#getDay()`-rekkefølge: søndag først. */
const WEEKDAYS_SHORT = ['søn', 'man', 'tir', 'ons', 'tor', 'fre', 'lør'] as const;
const MONTHS_LONG = [
  'januar',
  'februar',
  'mars',
  'april',
  'mai',
  'juni',
  'juli',
  'august',
  'september',
  'oktober',
  'november',
  'desember',
] as const;

function pad(n: number): string {
  return String(n).padStart(2, '0');
}

/** «tor. 23.59», i enhetens lokaltid. */
function weekdayClock(date: Date): string {
  return `${WEEKDAYS_SHORT[date.getDay()]}. ${pad(date.getHours())}.${pad(date.getMinutes())}`;
}

/** En ren dato («2026-11-02») som kalenderdag i lokaltid, ikke UTC-midnatt. */
function parseDateOnly(iso: string): Date {
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(y, m - 1, d);
}

/** «Sesong 2. nov – 4. feb». */
export function seasonLine(seasonStart: string, seasonEnd: string): string {
  return `Sesong ${formatShortDateNb(parseDateOnly(seasonStart))} – ${formatShortDateNb(parseDateOnly(seasonEnd))}`;
}

/** Raden på Hjem: «Runde 3 · stenger tor. 23.59». */
export function homeRoundLine(label: string, closesAt: string): string {
  return `${label} · stenger ${weekdayClock(new Date(closesAt))}`;
}

/** Linja under navnet på ligalenka: «Stableford · Simulator» (nettsidens `subtitle`). */
export function joinFormatLine(league: AppLeagueJoinView['league']): string {
  const place = league.isSimulator
    ? LEAGUE_JOIN_TEXT.placeSimulator
    : (league.courseName ?? LEAGUE_JOIN_TEXT.placeAnyCourse);
  return `${FORMAT[league.format]} · ${place}`;
}

/** «7 runder · 2. nov 2026 – 7. feb 2027» (`liga.join.roundsLine`), eller at de mangler. */
export function joinRoundsLine(rounds: AppLeagueJoinView['rounds']): string {
  const first = rounds[0];
  const last = rounds[rounds.length - 1];
  if (!first || !last) return LEAGUE_JOIN_TEXT.noRounds;
  const count = rounds.length === 1 ? '1 runde' : `${rounds.length} runder`;
  return `${count} · ${formatShortDateNbWithYear(first.opensAt)} – ${formatShortDateNbWithYear(last.closesAt)}`;
}

/** `liga.join.playersLine`. Et tall, aldri navn. */
export function joinPlayersLine(count: number): string {
  return count === 0 ? 'Ingen påmeldt ennå' : `${count} påmeldt`;
}

/** «1, 2 og 3», som `formatListLocale` (Hermes mangler `Intl.ListFormat`). */
function listOf(items: readonly number[]): string {
  if (items.length < 2) return items.join('');
  return `${items.slice(0, -1).join(', ')} og ${items[items.length - 1]}`;
}

/** Linja til den som kommer inn etter start (`liga.join.afterStart` og `allPlayed`), eller ingenting. */
export function joinLateLine(lateJoin: AppLeagueJoinView['lateJoin']): string | null {
  switch (lateJoin.kind) {
    case 'none':
      return null;
    case 'from_next_round':
      return `Runde ${listOf(lateJoin.played)} er spilt. Du er med fra neste runde.`;
    case 'all_played':
      return LEAGUE_JOIN_TEXT.allPlayed;
  }
}

/** Feilen under «Bli med». Avslagene som bytter hele skjermen, står ikke her. */
export function describeLeagueJoinFailure(
  reason: Exclude<LeagueJoinFailure, 'not_found' | 'closed' | 'profile_incomplete'>,
): string {
  switch (reason) {
    case 'offline':
      return OFFLINE_NOTE;
    case 'no-web-base-url':
      return WEB_LINK_TEXT.missingBaseUrl;
    case 'unauthorized':
      return 'Logg inn på nytt og prøv igjen.';
    case 'read_failed':
      return LEAGUE_JOIN_TEXT.readFailed;
    case 'network':
    case 'save_failed':
      return LEAGUE_JOIN_TEXT.saveFailed;
  }
}

/** Tittelen på rundekortet: «Stenger tor. 23.59». */
export function roundClosesTitle(closesAt: string): string {
  return `Stenger ${weekdayClock(new Date(closesAt))}`;
}

/** Linja under: «10. desember · åpnet 30. november». */
export function roundWindowSub(opensAt: string, closesAt: string): string {
  const close = new Date(closesAt);
  const open = new Date(opensAt);
  return `${close.getDate()}. ${MONTHS_LONG[close.getMonth()]} · åpnet ${open.getDate()}. ${MONTHS_LONG[open.getMonth()]}`;
}

/** Datoene i rundelista: «30. nov – 10. des». */
export function roundDates(opensAt: string, closesAt: string): string {
  return `${formatShortDateNb(new Date(opensAt))} – ${formatShortDateNb(new Date(closesAt))}`;
}

/**
 * #2688: banen rundens flighter spiller, «Losby · Gul tee», på kortet for den
 * åpne runden og på hver rad i rundelista. `null` når runden ikke har bane ennå.
 */
export function roundCourseLine(round: Pick<AppLeagueRound, 'courseName' | 'teeName'>): string | null {
  if (!round.courseName) return null;
  return round.teeName ? `${round.courseName} · ${round.teeName} tee` : round.courseName;
}

/** Under «Du har levert»: «Neste runde åpner man. 14. des.». */
export function nextRoundOpens(opensAt: string): string {
  const date = new Date(opensAt);
  return `Neste runde åpner ${WEEKDAYS_SHORT[date.getDay()]}. ${formatShortDateNb(date)}.`;
}

/** Seksjonsoverskriften over kortet: «Innstillinger · Runde 3». */
export function settingsHeading(roundLabel: string): string {
  return `Innstillinger · ${roundLabel}`;
}

/**
 * En deltaker slik ligaskjermene skriver dem: fornavnet («Martin», tegningene),
 * eller hele navnet når en annen i ligaen har samme fornavn.
 */
export function participantLabel(
  participant: Pick<AppLeagueParticipant, 'name'> | undefined,
  all: readonly Pick<AppLeagueParticipant, 'name'>[],
): string {
  const name = participant?.name ?? null;
  if (!name) return LEAGUE_TEXT.unknownPlayer;
  const others = all.filter((p) => p !== participant).map((p) => p.name);
  return sharesFirstName(name, others) ? name : (firstName(name) ?? name);
}

/** Navnene i én rad av «hvem har spilt»: «Deg» først, så de andre. */
export function playedByNames(
  userIds: readonly string[],
  meId: string,
  participants: readonly AppLeagueParticipant[],
): string {
  const byId = new Map(participants.map((p) => [p.userId, p]));
  const names = userIds
    .filter((id) => id !== meId)
    .map((id) => participantLabel(byId.get(id), participants));
  return (userIds.includes(meId) ? [LEAGUE_TEXT.you, ...names] : names).join(', ');
}

/**
 * #2815: kortet bak et resultat i sesongtabellen (`liga.card`). Overskriften,
 * undertittelen og linja over kortet er nettsidens ordrett; `leagueCopy.test.ts`
 * låser dem.
 */
export const LEAGUE_CARD_TEXT = {
  /** `liga.card.kicker`. */
  screenTitle: 'Scorekort',
  loading: 'Henter kortet …',
  /** Bare i appen: lesingen fra serveren feilet, eller kortet finnes ikke for deg. */
  loadFailed: 'Fikk ikke hentet kortet.',
  retry: 'Prøv igjen',
  /** `liga.card.unknownPlayer`. */
  unknownPlayer: 'Ukjent spiller',
} as const;

/** «Kortet til Anders Berg» (`liga.card.heading`). */
export function leagueCardHeading(name: string | null): string {
  return `Kortet til ${name ?? LEAGUE_CARD_TEXT.unknownPlayer}`;
}

/** «Runde 1 i Vinterliga» (`liga.card.subtitle`). */
export function leagueCardSubtitle(roundLabel: string, leagueName: string): string {
  return `${roundLabel} i ${leagueName}`;
}

/**
 * Linja over kortet: resultatet i runden, skrevet som tabellen skriver en
 * runde, og spillehandicapet når netto teller: «Resultat: +1 · Spillehandicap 12»
 * eller «Resultat: 34 poeng · Spillehandicap 12» (`liga.card.result`,
 * `resultPoints`, `playingHandicap`).
 */
export function leagueCardResultLine(card: Pick<LeagueCardResponse, 'format' | 'value' | 'playingHandicap'>): string {
  const points = isPointsBased(card.format);
  const value = formatRoundCell(card.value, 'total', points, comma);
  const result = points ? `Resultat: ${value} poeng` : `Resultat: ${value}`;
  return card.playingHandicap === null ? result : `${result} · Spillehandicap ${card.playingHandicap}`;
}

/** Skjermleserens navn på en celle i tabellen: «Se kortet til Martin, Runde 3» (`liga.standings.openCardAriaLabel`). */
export function openCardLabel(name: string, roundLabel: string): string {
  return `Se kortet til ${name}, ${roundLabel}`;
}

/**
 * #2980: tallet ditt i en runde i rundelista, skrevet som cella i tabellen:
 * «34» med «poeng» etter i en poengliga, «+3» alene i slagspill.
 */
export function myRoundResult(
  raw: number,
  league: Pick<AppLeagueView['league'], 'format' | 'standingsModel'>,
): { value: string; unit: string | null } {
  const pointsBased = isPointsBased(league.format);
  return {
    value: formatRoundCell(raw, league.standingsModel, pointsBased, comma),
    unit: isPointsCell(league.standingsModel, pointsBased) ? LEAGUE_TEXT.myResultUnit : null,
  };
}

/**
 * #2980: skjermleserens navn på raden. Det har med det raden sa før den ble en
 * knapp (runden, vinduet, datoene, banen), så resultatet og «Se kortet ditt»:
 * «Runde 1, Lukket, 3. nov – 13. nov, St Andrews · Gul tee, 34 poeng. Se kortet ditt.»
 * (`liga.player.myResultCardAria`).
 */
export function myRoundCardLabel(round: string, result: string): string {
  return `${round}, ${result}. Se kortet ditt.`;
}

/** #2878: skjermleserens navn på et navn i sesongtabellen: «Åpne Martin». */
export function openPersonLabel(name: string): string {
  return `Åpne ${name}`;
}

/** Appens desimaltegn: komma. */
function comma(value: number, decimals: number): string {
  return value.toFixed(decimals).replace('.', ',');
}

/** Feilen på ligasiden, når det ikke finnes noen liga å vise (tegning 6). */
export function describeLeagueLoadFailure(reason: LeagueLoadFailure): string {
  switch (reason) {
    case 'not_found':
      return LEAGUE_TEXT.notFound;
    case 'no-web-base-url':
      return WEB_LINK_TEXT.missingBaseUrl;
    case 'unauthorized':
      return 'Logg inn på nytt og prøv igjen.';
    case 'offline':
    case 'network':
    case 'load_failed':
      return LEAGUE_TEXT.loadFailed;
  }
}

/** `liga.player.runde.errorMap.*`, ordrett; `{max}` satt inn. */
export const START_REFUSAL_TEXT = {
  need_marker: 'Du må velge minst én medspiller.',
  outside_window: 'Runden er ikke åpen for spill nå.',
  already_played: 'Du har allerede spilt denne runden.',
  round_not_ready: 'Runden mangler bane eller tee — si fra til arrangøren.',
  not_member: 'En eller flere av de valgte er ikke deltakere i ligaen.',
  members_failed: 'Klarte ikke å hente deltakerliste. Prøv igjen om litt.',
  league_not_active: 'Ligaen er ikke aktiv.',
  round_not_found: 'Fant ikke runden.',
  league_not_found: 'Fant ikke ligaen.',
  insert_failed: 'Noe gikk galt under oppretting av flight. Prøv igjen.',
  flight_in_progress:
    'Du er allerede med i en flight i denne runden. Spill den ferdig eller trekk deg fra den først.',
  co_player_locked:
    'En av medspillerne har allerede levert denne runden eller spiller den nå. Last inn siden på nytt og velg igjen.',
  round_check_failed: 'Klarte ikke å sjekke hvem som allerede har spilt runden. Prøv igjen om litt.',
  flight_too_large: `Det er plass til høyst ${MAX_FLIGHT_PLAYERS} spillere i en flight. Fjern noen og prøv igjen.`,
  round_read_failed: 'Klarte ikke å hente runden. Prøv igjen om litt.',
  league_read_failed: 'Klarte ikke å hente ligaen. Prøv igjen om litt.',
  settings_freeze_failed: 'Klarte ikke å låse rundeinnstillingene. Prøv igjen om litt.',
  fallback: 'Noe gikk galt, prøv igjen.',
} as const;

/**
 * Hvorfor «Start runden» ikke gikk (tegning 5b), med nettsidens ord: kjernens
 * koder får `errorMap`-teksten, og koder nettsiden ikke har egen tekst for,
 * får dens `fallback`. Det bare appen kan møte (ingen nett, ingen sesjon,
 * manglende adresse i bygget) får appens egne setninger.
 */
export function describeLeagueStartRefusal(reason: LeagueStartFailure): string {
  switch (reason) {
    case 'offline':
    case 'network':
      return OFFLINE_NOTE;
    case 'no-web-base-url':
      return WEB_LINK_TEXT.missingBaseUrl;
    case 'unauthorized':
      return 'Logg inn på nytt og prøv igjen.';
    case 'not_found':
      return START_REFUSAL_TEXT.round_not_found;
    case 'need_marker':
    case 'outside_window':
    case 'already_played':
    case 'round_not_ready':
    case 'not_member':
    case 'members_failed':
    case 'league_not_active':
    case 'round_not_found':
    case 'league_not_found':
    case 'insert_failed':
    case 'flight_in_progress':
    case 'co_player_locked':
    case 'round_check_failed':
    case 'flight_too_large':
    case 'round_read_failed':
    case 'league_read_failed':
    case 'settings_freeze_failed':
      return START_REFUSAL_TEXT[reason];
    default:
      return START_REFUSAL_TEXT.fallback;
  }
}
