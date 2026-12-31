// #2752: teksten i «Styr cupen», trekket og byttet. Der nettet sier det samme, er
// ordlyden nettets (`cup.manage`, `cup.withdraw`, `cup.swap` i messages/no.json),
// låst i `cupManageCopy.test.ts`. Det som er nytt i appen, står i `MANAGE_APP_TEXT`.
import type {
  AppCupFinishMatch,
  AppCupManageMatch,
  AppCupSideAward,
  AppCupSwapReserve,
  AppCupWithdrawalMatch,
} from '../../../../lib/cup/appCupManageView';
import {
  girBoxView,
  slotBoxView,
  type CupGirReport,
  type CupReportMatch,
  type CupSlotReports,
} from '../../../../lib/cup/cupSideReports';
import { undecidedNote, type UndecidedMatch, type UndecidedText } from '../../../../lib/cup/undecidedNote';
import { MAX_PERSONAL_CUP_PLAYERS } from '../../../../lib/cup/limits';
import { FINISH_DOOR_TEXT } from './finishDoor';
import { formatMessage } from './kavalkadeCopy';
import { CUP_TEXT, matchStatusLabel } from './cupCopy';
import { reportedDistance } from './endGameCopy';
import { ownEntry } from './ownEntry';
import { ROUND_TEXT } from './roundSetupCopy';

export const WITHDRAW_TEXT = {
  kicker: 'Trekk fra cupen',
  headingAdmin: 'Trekk {name} fra {cup}?',
  headingSelf: 'Trekk deg fra {cup}?',
  warning: 'Det kommer ingen inn i stedet. Matchene under spilles ikke.',
  matchesHeading: 'Dette skjer med matchene',
  untouchedHeading: 'Disse røres ikke',
  untouchedNote: 'Matcher som er i gang, ferdigspilt eller avgjort, står som de står.',
  outcomeHalved: 'halveres',
  outcomeWalkover: 'walkover til {team} — under 30 minutter før start',
  outcomePlayOn: '{partner} spiller alene',
  teeOffMissing: 'uten klokkeslett',
  playOnLegend: '{partner} står igjen alene',
  playOnYes: '{partner} spiller alene',
  playOnNo: 'La matchen avgjøres uten spill',
  playOnHelp: 'Hør med makkeren først. Du kan endre valget helt fram til matchen starter.',
  nothingPending: 'Alle matchene er enten i gang eller ferdigspilt. Det er ingenting å trekke seg fra.',
  alreadyWithdrawnSelf:
    'Du har allerede trukket deg fra cupen. Vil du inn igjen, må arrangøren angre trekket.',
  withdrawButtonAdmin: 'Registrer trekket',
  withdrawButtonSelf: 'Trekk meg',
  withdrawPending: 'Registrerer …',
  cancelButton: 'Avbryt',
  selfNote: 'Arrangøren ser trekket på cupsiden med en gang.',
  sharedRoundNote:
    'Når den andre singelen i gruppa har startet, kan ikke best ball-matchen spilles. Det hjelper ikke å angre trekket.',
  undoHeading: 'Angre trekket for {name}?',
  undoBody:
    'Matchene som ennå ikke har startet, spilles som normalt igjen. Har tee-tiden passert, starter de i løpet av et minutt.',
  undoDecidedHeading: 'Avgjort, spilles ikke',
  undoDecidedNote: 'Resultatet står, også etter at du angrer trekket.',
  undoButton: 'Angre trekket',
  undoPending: 'Angrer …',
} as const;

const WITHDRAW_ERRORS: Record<string, string> = {
  wrong_status: 'Cupen er ikke i gang.',
  not_participant: 'Du er ikke med i denne cupen.',
  no_pending_matches: 'Du har ingen matcher igjen å trekke deg fra.',
  not_withdrawn: 'Spilleren er ikke trukket.',
  match_not_eligible: 'Valget passer ikke på denne matchen.',
  withdraw_failed: 'Klarte ikke å registrere trekket. Prøv igjen.',
  not_found: 'Cupen finnes ikke.',
};

export const SWAP_TEXT = {
  heading: 'Bytt spiller',
  outLabel: 'Hvem går ut?',
  inLabel: 'Hvem går inn?',
  submitButton: 'Bytt',
  submitPending: 'Bytter …',
  cancelButton: 'Avbryt',
  noReserves: 'Alle du kan bytte inn står allerede i matchen.',
  otherGroup: 'Gruppe {n}',
  alsoPlays: '{name} spiller også i gruppe {n}. Husk å bytte hen ut der etterpå.',
  otherStarted: '{name} spiller i gruppe {n}, som har startet. Der kan du ikke bytte hen ut.',
  otherWithdrawal: '{name} spiller i gruppe {n}, der noen har trukket seg. Der kan du ikke bytte hen ut.',
} as const;

/** Under navnet til en som kan gå inn (#3174). */
export function reserveDetail(player: AppCupSwapReserve): string | undefined {
  if (player.withdrawn) return MANAGE_TEXT.withdrawnChip;
  return player.otherGroup ? formatMessage(SWAP_TEXT.otherGroup, { n: player.otherGroup }) : undefined;
}

/** Ber bare om et bytte til når den andre gruppa kan byttes i. */
export function otherGroupLine({ name, otherGroupBlocked }: AppCupSwapReserve, n: number): string {
  const text = otherGroupBlocked === 'already_started'
    ? SWAP_TEXT.otherStarted
    : otherGroupBlocked
      ? SWAP_TEXT.otherWithdrawal
      : SWAP_TEXT.alsoPlays;
  return formatMessage(text, { name, n });
}

const SWAP_ERRORS: Record<string, string> = {
  not_found: 'Fant ikke matchen.',
  already_started: 'Matchen er i gang. Nå er det for sent å bytte.',
  match_has_withdrawal: 'Matchen har et registrert trekk, så du kan ikke bytte spillere.',
  player_not_in_match: 'Spilleren står ikke i denne matchen lenger.',
  already_in_match: 'Den spilleren er allerede med i matchen.',
  wrong_team: 'Spilleren er på det andre laget og kan ikke byttes inn her.',
  not_candidate: 'Den spilleren kan du ikke bytte inn i denne cupen.',
  profile_incomplete: 'Spilleren må fylle ut profilen sin før hen kan settes inn.',
  not_member: 'Spilleren er ikke medlem av klubben lenger.',
  swap_failed: 'Klarte ikke å bytte spilleren. Prøv igjen.',
  too_many_players:
    'Cupen er full — en personlig cup tar maks {cap} spillere. Fjern en deltaker først, eller bytt inn en som allerede er påmeldt.',
};

/** `cup.manage`. */
export const MANAGE_TEXT = {
  withdrawnChip: 'Trukket',
  withdrawLink: 'Trekk fra cupen',
  undoWithdrawLink: 'Angre trekk',
  playOnPendingHeading: 'Valg som venter',
  playerSwapped: 'Spilleren er byttet.',
  playerWithdrawn: 'Trekket er registrert. Kortet for hver match viser hva som skjedde.',
  playerWithdrawnPartial: 'Trekket er registrert. Matcher som rakk å starte, spilles som normalt.',
  withdrawalUndone: 'Trekket er angret. Matchene står som før.',
  withdrawalUndonePartial: 'Trekket er angret. Matcher som alt er avgjort, spilles ikke.',
  playOnSaved: 'Valget er lagret.',
} as const;

/** Det som er nytt i appen. */
export const MANAGE_APP_TEXT = {
  kicker: 'Styr cupen',
  roomLink: 'Styr cupen',
  playersHeading: 'Spillere',
  matchesHeading: 'Matcher som ikke har startet',
  noMatches: 'Alle matchene er i gang eller ferdigspilt.',
  swapLink: 'Bytt spiller',
  stale: 'Viser lagret cup. Fikk ikke kontakt med serveren. Du trenger nett for å trekke eller bytte spillere.',
  needsNet: 'Du trenger nett for å gjøre dette. Sjekk nettet og prøv igjen.',
  loading: 'Henter cupen …',
  loadFailed: 'Fikk ikke tak i cupen. Prøv igjen.',
  notFound: 'Fant ikke cupen. Den finnes ikke, eller du har ikke tilgang.',
  notManager: 'Det er arrangøren som styrer cupen.',
  retry: 'Prøv igjen',
  swapSummary: '{in} går inn for {out}.',
  swapBundled: 'Byttet gjelder alle matchene på denne dagen.',
  playOnQuestion: 'Skal {partner} spille alene, eller avgjøres matchen uten spill?',
} as const;

/** `cup.manage`: avslutningen. */
export const FINISH_TEXT = {
  button: 'Avslutt cupen',
  pending: 'Avslutter …',
  sideAwardsHint: 'Registrer alle sidepoeng før du kan avslutte cupen: {awards}',
  notSubmitted:
    'Noen matcher mangler leverte scorekort: {matches}. Du kan avslutte cupen likevel. Slagene til dem som ikke har levert, teller fortsatt.',
  unstarted: 'Ikke startet ennå: {matches}. Avslutter du cupen nå, gir {count, plural, one {matchen} other {matchene}} ingen poeng.',
  unstartedMany: '{count} matcher er ikke startet ennå. Avslutter du cupen nå, gir de ingen poeng.',
  anywayButton: 'Avslutt likevel',
  anywayPending: 'Avslutter …',
  failed:
    'Disse matchene lot seg ikke avslutte: {matches}. Prøv igjen. De som allerede er avsluttet, står.',
  failedPlain: 'Klarte ikke å avslutte cupen.',
  alreadyFinished: 'Cupen er allerede avsluttet.',
  finishedNotice: 'Cupen er avsluttet. Resultatet er sendt til alle deltakere.',
} as const;

/** `admin.game.cta`: matchene som følger runden når den avsluttes (#3174). */
export const MATCHES_FINISH_TEXT = {
  finishToo: '{count, plural, one {Matchen} other {De # matchene}} på runden avsluttes samtidig.',
  neverStarted:
    '{count, plural, one {Denne matchen} other {Disse matchene}} startet aldri og gir ingen poeng: {matches}. Skal {count, plural, one {den} other {de}} telle, må du starte {count, plural, one {den} other {dem}} først.',
} as const;

const matchNames = (labels: readonly (string | null)[]) => labels.map((label) => label ?? CUP_TEXT.matchFallback).join(', ');

/** Nettets `matchesFinishNote`, én linje per setning. */
export function matchesFinishLines({ playing, neverStarted }: { playing: number; neverStarted: readonly (string | null)[] }): string[] {
  const count = neverStarted.length;
  return [
    ...(playing > 0 ? [formatMessage(MATCHES_FINISH_TEXT.finishToo, { count: playing })] : []),
    ...(count > 0 ? [formatMessage(MATCHES_FINISH_TEXT.neverStarted, { count, matches: matchNames(neverStarted) })] : []),
  ];
}

/** Kampene som mister poengene når cupen avsluttes nå. Over fem: bare antallet, som på nettet. */
export function unstartedText(labels: readonly (string | null)[] | undefined): string | null {
  if (!labels || labels.length === 0) return null;
  const template = labels.length > 5 ? FINISH_TEXT.unstartedMany : FINISH_TEXT.unstarted;
  return formatMessage(template, { count: labels.length, matches: matchNames(labels) });
}

/** `cup.undecided`: startede matcher uten resultat (#3174). */
export const UNDECIDED_TEXT: Record<UndecidedText, string> = {
  item: '{match} (hull {holes} mangler slag)',
  itemMany: '{match} ({count} hull mangler slag)',
  more: 'og {count} til',
  finish: 'Ikke avgjort: {match}. Avslutter du nå, gir matchen ingen poeng.',
  finishMany: 'Ikke avgjort:\n{matches}\nAvslutter du nå, gir matchene ingen poeng.',
  fix: 'Skal {count, plural, one {den} other {de}} telle, må {holes, plural, one {hullet} other {hullene}} føres først. Er kortet levert, må du åpne det igjen.',
  fixFinished: 'Er runden avsluttet, må en administrator åpne den først.',
};

export function undecidedText(matches: readonly UndecidedMatch[] | undefined): string | null {
  return undecidedNote(matches, CUP_TEXT.matchFallback, (key, values) => formatMessage(UNDECIDED_TEXT[key], values));
}

/** `cup.sideAwards`: registreringen etter runden. */
export const SIDE_AWARD_TEXT = {
  heading: 'Sidepoeng',
  empty: 'Ingen sidepoeng ble satt opp for denne cupen.',
  finishedHint: 'Cupen er avsluttet. Retter du et sidepoeng, regnes vinneren på nytt.',
  none: 'Ingen kvalifiserte',
  register: 'Registrer',
  registerPending: 'Lagrer …',
  registered: 'Vinneren er registrert.',
  registeredNone: 'Registrert: ingen vant her.',
  girCount: 'Hvor mange GIR klarte {team}?',
  girRegistered: 'GIR-tellingen er registrert.',
} as const;

/**
 * `cup.sideAwards.reported*`: det kampene har meldt inn (#2283, tegning V3). De tre
 * faste setningene; resten er byggeklosser under. Ordlyden er nettets, tegn for tegn,
 * låst mot `lib/cup/cupSideReportsCopyCases.ts` i `cupSideReportsCopy.parity.test.ts`.
 */
export const SIDE_REPORTED_TEXT = {
  heading: 'Meldt inn fra matchene',
  readFailed: 'Fikk ikke hentet det matchene har meldt inn.',
  none: 'Ingen matcher har meldt inn ennå.',
} as const;

const REPORTED_NO_ONE = { ctp: 'Ingen på green', ld: 'Ingen på fairway' } as const;
const REPORTED_MISSING = '{match} har ikke meldt inn';
const REPORTED_GIR_MAX = 'maks {max} GIR';

const SIDE_AWARD_ERRORS: Record<string, string> = {
  not_found: 'Fant ikke cupen.',
  not_a_participant: 'Spilleren er ikke med i cupens spillerliste.',
  invalid_counts: 'Tallet må være mellom 0 og {max}.',
  save_failed: 'Klarte ikke å lagre. Prøv igjen om litt.',
};

/** Det som er nytt i appen. */
export const FINISH_APP_TEXT = {
  activeHeading: 'Matcher som pågår',
  matchLink: 'Avslutt matchen',
  matchHeading: 'Avslutt {match}?',
  matchButton: 'Avslutt matchen',
  matchPending: 'Avslutter …',
  matchNotSubmitted:
    'Noen har ikke levert scorekort i {match}. Du kan avslutte matchen likevel. Slagene deres teller fortsatt.',
  matchFinished: 'Matchen er avsluttet.',
  cancel: 'Avbryt',
  back: 'Tilbake',
  registerLink: 'Registrer sidepoeng',
  notRunning: 'Cupen er ikke i gang.',
  stale: 'Viser lagret cup. Fikk ikke kontakt med serveren. Du trenger nett for å registrere og avslutte.',
  girOfMax: 'av {max}',
  /** «Registrer» stoppet: en annen har registrert noe annet imens. Valget er tatt bort, og det andre står. Som `planned_changed`. */
  awardChanged: 'En annen har endret sidepoenget, og valget ditt er ikke lagret. Gjør det på nytt hvis du vil bruke det.',
  /** Som `awardChanged`, for GIR: bare tallet den andre har endret, er byttet ut. Det du skrev for det andre laget, står. */
  girChanged: 'En annen har endret GIR-tallene. Tallet ditt kan være byttet ut, og ingenting er lagret ennå. Se over tallene, og trykk «Registrer» igjen.',
  boardFinal: 'Sluttresultat',
  boardLoading: 'Henter tavla …',
  boardFailed: 'Fikk ikke tak i tavla. Prøv igjen.',
  boardOffline: 'Fikk ikke tak i tavla. Sjekk nettet og prøv igjen.',
  boardNotFound: 'Fant ikke matchen. Tavla åpner når den er ferdig.',
} as const;

/** The same words for a round with matches on it, as on the round's own page (#3174). */
const FINISH_ROUND_TEXT = {
  matchLink: FINISH_DOOR_TEXT.EndGame.button,
  matchButton: FINISH_DOOR_TEXT.EndGame.button,
  matchNotSubmitted:
    'Noen har ikke levert scorekort i {match}. Du kan avslutte runden likevel. Slagene deres teller fortsatt.',
  matchFinished: 'Runden er avsluttet.',
} as const;

export const finishTextOf = ({ matchesOnIt }: Pick<AppCupFinishMatch, 'matchesOnIt'>) =>
  matchesOnIt ? FINISH_ROUND_TEXT : FINISH_APP_TEXT;

const MATCH_FINISH_ERRORS: Record<string, string> = {
  not_found: 'Fant ikke matchen.',
  not_active: 'Matchen er ikke i gang lenger. Noen andre rakk kanskje å avslutte den.',
  no_players: 'Det står ingen spillere i matchen.',
  not_all_submitted: 'Noen har fortsatt ikke levert. Prøv igjen.',
  not_all_approved: 'Et levert scorekort venter på godkjenning. Det må godkjennes før matchen kan avsluttes.',
  finish_failed: 'Klarte ikke å avslutte matchen. Prøv igjen.',
};

export type CupManageNotice =
  | 'player_withdrawn'
  | 'player_withdrawn_partial'
  | 'withdrawal_undone'
  | 'withdrawal_undone_partial'
  | 'play_on_saved'
  | 'player_swapped'
  | 'player_swapped_links_off';

const NOTICES: Record<CupManageNotice, string> = {
  player_withdrawn: MANAGE_TEXT.playerWithdrawn,
  player_withdrawn_partial: MANAGE_TEXT.playerWithdrawnPartial,
  withdrawal_undone: MANAGE_TEXT.withdrawalUndone,
  withdrawal_undone_partial: MANAGE_TEXT.withdrawalUndonePartial,
  play_on_saved: MANAGE_TEXT.playOnSaved,
  player_swapped: MANAGE_TEXT.playerSwapped,
  player_swapped_links_off: `${MANAGE_TEXT.playerSwapped} ${ROUND_TEXT.linksOff}`,
};

export function manageNoticeText(notice: CupManageNotice): string {
  return NOTICES[notice];
}

const APP_FAILURES: Record<string, string> = {
  offline: MANAGE_APP_TEXT.needsNet,
  network: MANAGE_APP_TEXT.needsNet,
  unauthorized: 'Logg inn på nytt og prøv igjen.',
  not_manager: MANAGE_APP_TEXT.notManager,
};

/** Hvorfor et trekk eller et valg ikke gikk. */
export function withdrawFailureText(reason: string): string {
  return ownEntry(APP_FAILURES, reason) ?? ownEntry(WITHDRAW_ERRORS, reason) ?? WITHDRAW_ERRORS.withdraw_failed;
}

/** Hvorfor et bytte ikke gikk. */
export function swapFailureText(reason: string): string {
  const known = ownEntry(APP_FAILURES, reason) ?? ownEntry(SWAP_ERRORS, reason);
  if (known) return formatMessage(known, { cap: MAX_PERSONAL_CUP_PLAYERS });
  return SWAP_ERRORS.swap_failed;
}

/** Hvorfor et sidepoeng ikke ble lagret. */
export function sideAwardFailureText(reason: string, max?: number): string {
  const known = ownEntry(APP_FAILURES, reason) ?? ownEntry(SIDE_AWARD_ERRORS, reason) ?? SIDE_AWARD_ERRORS.save_failed;
  return formatMessage(known, { max: max ?? 0 });
}

/** Hvorfor en kamp ikke ble avsluttet. */
export function matchFinishFailureText(reason: string): string {
  return ownEntry(APP_FAILURES, reason) ?? ownEntry(MATCH_FINISH_ERRORS, reason) ?? MATCH_FINISH_ERRORS.finish_failed;
}

/** Hvorfor cupen ikke ble avsluttet. `matches` er kampene som fortsatt pågår. */
export function cupFinishFailureText(reason: string, matches: string): string {
  if (reason === 'match_finish_failed') return formatMessage(FINISH_TEXT.failed, { matches });
  if (reason === 'not_started') return 'Cupen er ikke startet ennå, så du kan ikke avslutte den.';
  return ownEntry(APP_FAILURES, reason) ?? FINISH_TEXT.failedPlain;
}

/** «Nærmest pinnen (hull 7), GIR (hull 12)», som i nettets hint. */
export function missingAwardsLine(awards: readonly { kind: 'ctp' | 'ld' | 'gir'; holeNumber: number }[]): string {
  return awards
    .map((award) => `${sideAwardKind(award.kind)} (${formatMessage(CUP_TEXT.holeShort, { n: award.holeNumber })})`)
    .join(', ');
}

/** Når tavla ikke kunne leses. «Sjekk nettet» bare når det er nettet det står på. */
export function boardFailureText(reason: string): string {
  if (reason === 'offline' || reason === 'network') return FINISH_APP_TEXT.boardOffline;
  if (reason === 'unauthorized') return APP_FAILURES.unauthorized;
  return FINISH_APP_TEXT.boardFailed;
}

/** Når skjermen ikke fikk lest det den skal vise. */
export function manageLoadFailureText(reason: string): string {
  if (reason === 'not_found') return MANAGE_APP_TEXT.notFound;
  return ownEntry(APP_FAILURES, reason) ?? MANAGE_APP_TEXT.loadFailed;
}

/** «Singel 1 · man. 2. nov → halveres», ordrett som på nettsiden. */
export function withdrawalMatchLine(match: AppCupWithdrawalMatch): string {
  const label = match.label ?? CUP_TEXT.matchFallback;
  const when = match.when ?? WITHDRAW_TEXT.teeOffMissing;
  const { outcome } = match;
  const consequence =
    outcome.kind === 'halved'
      ? WITHDRAW_TEXT.outcomeHalved
      : outcome.kind === 'walkover'
        ? formatMessage(WITHDRAW_TEXT.outcomeWalkover, { team: outcome.teamName })
        : formatMessage(WITHDRAW_TEXT.outcomePlayOn, { partner: outcome.partnerName });
  return `${label} · ${when} → ${consequence}`;
}

export function sideAwardKind(kind: 'ctp' | 'ld' | 'gir'): string {
  if (kind === 'ctp') return CUP_TEXT.kindCtp;
  return kind === 'ld' ? CUP_TEXT.kindLd : CUP_TEXT.kindGir;
}

/** «Nærmest pinnen · hull 7 (1 av 2)», som på nettet. Plassen bare når det er flere. */
export function sideAwardTitle(award: AppCupSideAward): string {
  const head = `${sideAwardKind(award.kind)} · ${formatMessage(CUP_TEXT.holeShort, { n: award.holeNumber })}`;
  if (award.kind === 'gir' || award.slotCount <= 1) return head;
  return `${head} ${formatMessage(CUP_TEXT.slotOfCount, { slot: award.slot, count: award.slotCount })}`;
}

/** Statusen på en kamp i «Styr cupen». */
export function manageMatchStatus(match: AppCupManageMatch): string {
  return matchStatusLabel(match);
}

/** Avsenderen: kampens navn, eller «Match» når kampen ikke har et. */
function reportedSender(match: CupReportMatch): string {
  return match.matchLabel ?? CUP_TEXT.matchFallback;
}

/** «Four-ball 2 har ikke meldt inn». */
export type ReportedMissingLine = { key: string; text: string };

function reportedMissingLines(missing: readonly CupReportMatch[]): ReportedMissingLine[] {
  return missing.map((match) => ({
    key: match.gameId,
    text: formatMessage(REPORTED_MISSING, { match: reportedSender(match) }),
  }));
}

/** Én kamps svar under nærmest pinnen eller lengste drive. */
export type ReportedSlotLine = {
  key: string;
  sender: string;
  /** Vinnerens navn, eller «Ingen på green» / «Ingen på fairway». */
  name: string;
  /** Falsk: «Ingen på …», som står dempet og ikke fet. */
  answered: boolean;
  /** «1,8 m»; null når kampen ikke ga avstand. */
  distance: string | null;
};

/** Det boksen under en kåring viser: linjer, eller én setning. */
export type ReportedSlotBox = {
  lines: ReportedSlotLine[];
  missing: ReportedMissingLine[];
  /** Én setning i stedet for linjer: ingen har meldt inn, eller lesingen feilet. */
  empty: string | null;
};

/**
 * Boksen under nærmest pinnen og lengste drive. Kampene som ikke har meldt inn,
 * nevnes først når en kamp har det: ellers er det én setning, ikke en liste med
 * alle kampene. Regelen bor i `slotBoxView` (`lib/cup/cupSideReports.ts`), den
 * samme som nettets `SlotReportedBox` leser; her står bare teksten.
 */
export function reportedSlotBox(kind: 'ctp' | 'ld', reports: CupSlotReports | 'failed'): ReportedSlotBox {
  const view = slotBoxView(reports);
  if (view.kind === 'failed') return { lines: [], missing: [], empty: SIDE_REPORTED_TEXT.readFailed };
  if (view.kind === 'none') return { lines: [], missing: [], empty: SIDE_REPORTED_TEXT.none };
  return {
    lines: view.lines.map(
      (line): ReportedSlotLine => ({
        key: line.gameId,
        sender: reportedSender(line),
        name: line.name ?? REPORTED_NO_ONE[kind],
        answered: line.name !== null,
        distance: line.distanceM === null ? null : reportedDistance(line.distanceM),
      }),
    ),
    missing: reportedMissingLines(view.missing),
    empty: null,
  };
}

/** Ett lags linje under GIR-tellerne: «Rød:» står fet, resten står etter. */
export type ReportedGirTeam = {
  key: 'team1' | 'team2';
  /** «Rød:». */
  label: string;
  /** « 3 (Jonas, Marte, Sigrid) · maks 2 GIR». Label pluss rest er hele linja. */
  rest: string;
  /** Over «maks per lag»: linja står i advarselsfargen. */
  over: boolean;
};

export type ReportedGirBox = {
  teams: ReportedGirTeam[];
  missing: ReportedMissingLine[];
  empty: string | null;
};

/**
 * Boksen under begge GIR-tellerne: et lag per linje, summen over alle kampene og
 * hvem som traff. Over «maks per lag» står tallet likevel, med taket ved siden av.
 * Hva boksen viser (lagene, én setning eller feil) avgjøres av `girBoxView`
 * (`lib/cup/cupSideReports.ts`), den samme som nettets `GirReportedBox` leser.
 */
export function reportedGirBox(
  reports: CupGirReport | 'failed',
  team1Name: string,
  team2Name: string,
): ReportedGirBox {
  const view = girBoxView(reports);
  if (view.kind === 'failed') return { teams: [], missing: [], empty: SIDE_REPORTED_TEXT.readFailed };
  if (view.kind === 'none') return { teams: [], missing: [], empty: SIDE_REPORTED_TEXT.none };
  const team = (key: 'team1' | 'team2', name: string): ReportedGirTeam => {
    const sum = view[key];
    const over = sum.overMax === true;
    const who = sum.names.length > 0 ? ` (${sum.names.join(', ')})` : '';
    const max = over ? ` · ${formatMessage(REPORTED_GIR_MAX, { max: view.maxPerTeam })}` : '';
    return { key, label: `${name}:`, rest: ` ${sum.count}${who}${max}`, over };
  };
  return {
    teams: [team('team1', team1Name), team('team2', team2Name)],
    missing: reportedMissingLines(view.missing),
    empty: null,
  };
}
