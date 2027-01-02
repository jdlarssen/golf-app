// native/app/src/lib/endGameCopy.ts
// Native N6c (#1856): fra typet avslag til en setning arrangøren kan lese, og
// de faste tekstene avslutt-skjermen viser.
//
// Samme arbeidsdeling som `rosterCopy.ts`: datalaget svarer med koder, skjermen
// viser tekst, oversettelsen bor ett sted. Ingen `default`-gren i switchen —
// legger noen til en kode i `EndRoundFailure`, faller `tsc` på den manglende
// returverdien. Det er hele grunnen til at fila finnes.
//
// **Én årsak, én setning.** Avslutningen kan avvises av femten forskjellige
// grunner, og de betyr helt ulike ting for arrangøren: «noen mangler
// godkjenning» løses av en medspiller, «du har ikke lov» løses ikke i appen i
// det hele tatt. Én generisk «noe gikk galt» over alle fjorten kostet N6b tre
// feilsøkingsrunder — den gjentas ikke her.
//
// **Ordforrådet er webbens der webben har et.** «Ingen kvalifiserte» og
// «Klarte ikke å lagre vinnerne. Prøv igjen.» er `admin.game.sideWinners.*`
// tegn for tegn; nett-linja deles med `rosterCopy.ts`. Slot-etikettene
// («Lengste drive #1», «Nærmest pinnen #1») er de samme i appen og i webbens
// admin-skjema, og som i appens egen matchplay-seksjon.
import type { EndRoundFailure } from '../data/endGame';
// Kun typen: `data/remind.ts` drar med seg supabase-klienten og sync-triggerne,
// og en copy-modul skal ikke koble på noe av det. `import type` forsvinner i
// kompileringen, så koden her er fortsatt ren tekst.
import type { ReminderFailure } from '../data/remind';
import { formatNameList } from './display';
import { FINISH_DOOR_TEXT } from './finishDoor';
import { GENERIC_DB, OFFLINE_NOTE } from './rosterCopy';
import { fillCopy } from './sideTournamentCopy';
import { WEB_LINK_TEXT } from './webLink';
import type { DeliveryCounts, FinishSlot } from './endGamePlan';

/**
 * Veien ut når et kort mangler godkjenning (K7-18), fra `approvalHelpFor`:
 * `peer` en medspiller godkjenner, `on_behalf` bare arrangøren kan
 * («Godkjenn på vegne av gruppa»), `own_card` arrangørens eget kort uten noen
 * som kan godkjenne det.
 */
export type ApprovalHelp = 'peer' | 'on_behalf' | 'on_behalf_and_own' | 'own_card';

/**
 * Hvorfor avslutningen ikke gikk gjennom.
 *
 * @param reason koden fra `finishRound`.
 * @param names navnene bak `blockedUserIds` — skjermen slår dem opp i
 *   rosteret først, for datalaget kjenner bare id-er.
 * @param approvalHelp bare for `not-all-approved`: hvem som kan godkjenne.
 */
export function describeEndRoundFailure(
  reason: EndRoundFailure,
  names: readonly string[] = [],
  approvalHelp: ApprovalHelp = 'peer',
): string {
  const who = formatNameList(names);
  switch (reason) {
    case 'no-session':
      return 'Du er ikke logget inn lenger. Logg inn på nytt.';
    case 'offline':
      return OFFLINE_NOTE;
    case 'not-found':
      return 'Fant ikke runden. Den er kanskje slettet.';
    case 'cup-game':
      return 'Denne runden hører til en cup. Den avslutter du fra cupen.';
    case 'match-on-round':
      return FINISH_DOOR_TEXT.web.body;
    case 'cup-not-manager':
      return 'Det er arrangøren av cupen som avslutter matchene.';
    case 'not-active':
      return 'Runden er ikke i gang lenger. Noen andre rakk kanskje å avslutte den.';
    case 'no-players':
      return 'Det står ingen spillere i runden.';
    case 'not-all-submitted':
      return who
        ? `${who} har fortsatt ikke levert. Kryss av, så avslutter du likevel.`
        : 'Noen har fortsatt ikke levert. Kryss av i lista, så avslutter du likevel.';
    case 'not-all-approved': {
      // K9-3: flere navn gir flertall, som i `withdraw-after-submit` under.
      const plural = names.length > 1;
      const cards = who ? `${plural ? 'Kortene' : 'Kortet'} til ${who}` : 'Et kort';
      // K7-18: «En medspiller må godkjenne» er en blindvei når ingen kan.
      if (approvalHelp === 'on_behalf') {
        return `${cards} mangler godkjenning, og ingen medspiller kan godkjenne ${plural ? 'dem' : 'det'}. Trykk «${END_GAME_TEXT.approveOnBehalf}» i lista, så kan du avslutte.`;
      }
      if (approvalHelp === 'on_behalf_and_own') {
        return `${cards} mangler godkjenning. ${END_GAME_TEXT.unapprovedNoteOnBehalfAndOwn}`;
      }
      if (approvalHelp === 'own_card') return END_GAME_TEXT.ownCardNoPeer;
      return `${cards} mangler godkjenning. En medspiller må godkjenne før du avslutter.`;
    }
    case 'withdrawal-unsupported':
      return 'I dette formatet kan du ikke trekke en spiller.';
    case 'withdraw-after-submit': {
      // Flertall endrer bare eiendelen — norsk bøyer ikke verbet etter antall.
      const cards = names.length > 1 ? 'kortene sine' : 'kortet sitt';
      const lead = who
        ? `${who} leverte ${cards} i mellomtiden`
        : 'Et kort kom inn i mellomtiden';
      // «ingen ble trukket» er ikke pynt: arrangøren MÅ vite at avkryssingen
      // ikke ble utført halvveis, ellers leter hen etter en trukket spiller
      // som ikke finnes.
      return `${lead}, så ingen ble trukket. Sjekk listen og prøv igjen.`;
    }
    case 'withdraw-after-submit-partial': {
      // Her BLE noen trukket: vakta på selve skrivet (#1896) slo til etter at
      // de første i bunken alt var skrevet. Alltid én person, alltid ett kort.
      // Lista på skjermen refreshes, og setningen må ikke love noe annet enn
      // det den da viser.
      const lead = who
        ? `${who} leverte kortet sitt i mellomtiden`
        : 'Et kort kom inn i mellomtiden';
      return `${lead}. De andre du huket av er alt trukket. Sjekk listen og prøv igjen.`;
    }
    case 'db-withdraw':
      return who
        ? `Fikk ikke trukket ${who}. Prøv igjen.`
        : 'Fikk ikke trukket spilleren. Prøv igjen.';
    case 'db-winners':
      return 'Klarte ikke å lagre vinnerne. Prøv igjen.';
    case 'winner-withdrawn':
      // Webbens `admin.game.sideWinners.winnerWithdrawnError`, tegn for tegn.
      return 'En av vinnerne du valgte har trukket seg. Ingenting ble lagret, og spillet er ikke avsluttet. Velg på nytt fra lista.';
    case 'rls-denied':
      return 'Du har ikke lov til å avslutte denne runden.';
    case 'no-rows':
      return 'Ingenting ble endret. Du har kanskje ikke tilgang, eller noen andre rakk det først.';
    case 'db':
      return GENERIC_DB;
  }
}

// -----------------------------------------------------------------------------
// Faste tekster
// -----------------------------------------------------------------------------

/** Slot-etikettene. `{pos}` er hvilket HULL, aldri en plassering. */
const SLOT_LABELS: Record<FinishSlot['category'], string> = {
  longest_drive: 'Lengste drive #{pos}',
  closest_to_pin: 'Nærmest pinnen #{pos}',
};

/** «Lengste drive #1». */
export function slotLabel(slot: FinishSlot): string {
  return fillCopy(SLOT_LABELS[slot.category], { pos: slot.position });
}

/** #2283: «Nærmest pinnen #1 · hull 7» på raden; uten hull som før. */
export function slotRowTitle(slot: FinishSlot): string {
  return slot.hole === null ? slotLabel(slot) : `${slotLabel(slot)} · hull ${slot.hole}`;
}

/** #2283: kickeren i arket, «Kår vinneren · hull 7». Uten hull som før. */
export function sheetKickerFor(slot: FinishSlot): string {
  return slot.hole === null ? END_GAME_TEXT.sheetKicker : `${END_GAME_TEXT.sheetKicker} · hull ${slot.hole}`;
}

/** #2283: boksen «Meldt inn fra flightene» i kåringsarket (`Sidekonk-kaaring` V1). */
export const REPORTED_TEXT = {
  heading: 'Meldt inn fra flightene',
  readFailed: 'Fikk ikke hentet det flightene har meldt inn.',
} as const;

/** «Flight 2», eller «Flighten» i et spill med én flight. */
export function reportedFlight(flightNumber: number): string {
  return flightNumber === 0 ? 'Flighten' : `Flight ${flightNumber}`;
}

/** «Flight 2 har ikke meldt inn». */
export function reportedMissing(flightNumber: number): string {
  return `${reportedFlight(flightNumber)} har ikke meldt inn`;
}

/** «Ingen flight har meldt inn på hull 7.» */
export function reportedNone(hole: number): string {
  return `Ingen flight har meldt inn på hull ${hole}.`;
}

/** Navnet på linja: fornavnet, eller «Ingen på green»/«Ingen på fairway». */
export function reportedName(category: FinishSlot['category'], name: string | null): string {
  if (name !== null) return name;
  return category === 'closest_to_pin' ? 'Ingen på green' : 'Ingen på fairway';
}

/** «1,8 m». */
export function reportedDistance(distanceM: number): string {
  return `${distanceM.toFixed(1).replace('.', ',')} m`;
}

/** Tekstene skjermen viser. Samlet her, ikke strødd i JSX-en. */
export const END_GAME_TEXT = {
  heading: 'Avslutt runden',
  /** Pila i toppen på lista, og «Tilbake» fra bekreft-siden (#2578). */
  backToGame: 'Tilbake til spillet',
  backToList: 'Tilbake til avslutningen',
  /** Etter spillnavnet i toppen, i `ui.kicker`. */
  kickerActive: 'I gang',
  loadFailed: 'Fikk ikke tak i runden. Sjekk nettet og prøv igjen.',
  notActive: 'Denne runden er ikke i gang, så det er ingenting å avslutte.',
  alreadyFinished: 'Runden er alt avsluttet.',
  /** Bak arrangørens eget navn i leveringslista. */
  you: '(deg)',
  deliveredHeading: 'Levert scorekort',
  showDeliveries: 'Se alle leveringene',
  hideDeliveries: 'Skjul leveringene',
  allIn: 'Alt er inne',
  notSubmitted: 'Ikke levert',
  // Små bokstaver: de står etter «Levert ·» (#2578, beslutning 2).
  approved: 'godkjent',
  awaitingApproval: 'venter på godkjenning',
  allReady:
    'Alle har levert. Avslutter du nå, låses runden og resultatene åpnes for hele gjengen.',
  missingHeading: 'Mangler kort',
  // Introen står over BEGGE radtypene, så den kan ikke si noe om hva slagene
  // gjør — de to radene svarer motsatt, og hver sin hint sier det selv.
  missingIntro: 'Huk av alle sammen, så kan du avslutte likevel.',
  withdrawLabel: 'Marker som trukket',
  // Trukket = ute av `buildModeResultForGame`s BÅDE spiller- og score-sett
  // (:308-334), altså ute av rangeringen OG sideturneringen. Radene i `scores`
  // slettes derimot aldri, og appen lar spilleren åpne sitt eget kort etterpå
  // (GameHome «Scorekort» er kun gatet på `supported`) — derfor «blir stående».
  withdrawHint:
    'Trukne spillere teller ikke i rangeringen. Slagene blir stående på scorekortet.',
  noCardLabel: 'Avslutt uten kortet',
  // IKKE samme sak: denne raden trekkes ikke, den avsluttes bare uten kort.
  // Spilleren er fortsatt med i rangeringen, så her teller slagene faktisk.
  // Webbens `game.finish.bodyWithWd` gjør nøyaktig samme todeling.
  noCardHint: 'Spilleren blir stående som ikke levert. Slagene teller fortsatt.',
  unapprovedHeading: 'Venter på godkjenning',
  // #1891: siste setning pekte til nettsiden fordi appen ikke HADDE
  // overstyringen. Nå har den den (godkjenn-knappen over), og henvisningen er
  // dermed en blindvei som beskriver en app som ikke finnes lenger. #2578:
  // ordrett fra tegningen.
  unapprovedNote:
    'En medspiller må godkjenne kortet. Be dem åpne runden, eller godkjenn det selv her.',
  // K7-18 (#3042): leverte arrangøren kortet, kan ingen medspiller godkjenne
  // det, og første setning over blir en blindvei. Da står veien som virker.
  // Tegningen har bare setningen over.
  unapprovedNoteOnBehalf:
    'Ingen medspiller kan godkjenne kortet. Trykk «Godkjenn på vegne av gruppa», så kan du avslutte.',
  /** #3174: ingen medspiller kan godkjenne noen av kortene, og ett av dem er arrangørens eget. */
  unapprovedNoteOnBehalfAndOwn:
    'Ingen medspiller kan godkjenne kortene. Godkjenn de andre på vegne av gruppa, og åpne ditt eget for redigering.',
  /**
   * Egen rad i ventelista (#1891). Ingen kan godkjenne sitt eget kort — vakta i
   * basen nekter det uansett hvem du er — så her står en forklaring i stedet
   * for en knapp som bare kunne feilet.
   */
  ownCardNeedsPeer:
    'Ditt eget kort må en medspiller godkjenne. Det kan du ikke gjøre selv.',
  /**
   * Egen rad når ingen kan godkjenne kortet (#2200): eneste makker leverte
   * det, eller de andre er trukket. Samme vei ut som nettsidens
   * `game.players.ownCard.noPeer`, med appens knapp.
   */
  /**
   * #2661: eget kort i en simulatorliga venter på markøren. Webbens
   * `game.finish.ownCardAwaitsMarker`.
   */
  ownCardAwaitsMarker: 'Markøren din godkjenner kortet. Da avsluttes runden av seg selv og teller i ligaen.',
  ownCardNoPeer:
    'Ingen medspiller kan godkjenne kortet ditt nå. Gå tilbake til spillet og åpne kortet ditt med «Åpne for redigering» under «Arrangør». Da kan du avslutte spillet selv om kortet ikke er levert. Slagene dine teller.',
  /** Både knappe-etiketten og tittelen i bekreftelsen — det er samme handling. */
  approveOnBehalf: 'Godkjenn på vegne av gruppa',
  approveConfirmCta: 'Godkjenn',
  cancel: 'Avbryt',
  awardHeading: 'Kår vinnerne',
  awardIntro:
    'Velg hvem som tok hvert hull. Ingen som kvalifiserte? Si det, så står hullet som kåret uten vinner.',
  noQualified: 'Ingen kvalifiserte',
  chooseWinner: 'Velg vinner',
  changeWinner: 'Endre',
  // Arket som glir opp (#2578, eierens valg: «Liste som glir opp»).
  sheetKicker: 'Kår vinneren',
  sheetIntro: 'Velg hvem som tok hullet. Vinneren lagres når du avslutter runden.',
  close: 'Lukk',
  noQualifiedNote: 'Hullet står som kåret uten vinner.',
  // Bare i formatene med frafall (beslutning 8): ellers er setningen usann.
  sheetWithdrawnNote: 'Spillere du huker av som trukket, står ikke i lista.',
  submit: 'Avslutt runden',
  submitHint: 'Du ser over alt før noe låses.',
  submitBusy: 'Avslutter …',
  // Bekreft-siden (#2578): en egen side, ikke en liten boks.
  confirmTitle: 'Avslutt runden?',
  confirmLead: 'Se over det som lagres. Etterpå er runden ferdig for alle.',
  savedHeading: 'Dette lagres',
  resultLabel: 'Resultatet',
  withdrawnLabel: 'Trekkes',
  noCardRowLabel: 'Uten kort',
  nextHeading: 'Så skjer dette',
  nextLocked: 'Runden låses, og resultatene står som de er.',
  // #3209: i Byttelag kan et hull uten score eller et trekk endre resultatene.
  nextLockedOnly: 'Runden låses.',
  nextBoard: 'Du kommer rett til tavla med sluttresultatet.',
  /** #3174: rundekortet har ingen egen tavle. */
  nextCup: 'Du kommer rett til cupen.',
  // #3199: en ball arrangøren ikke spiller i.
  nextKnockout: 'Du kommer rett til sluttspillet, der alle matchene står.',
  // Sant fordi appen bare flipper status: «Resultatet er klart» og resten av
  // halen sendes av `app/api/cron/finish-pipeline` (pg_cron hvert minutt).
  nextNotified: 'Spillerne får beskjed om at resultatet er klart, som regel innen et minutt.',
  // #2752: i en cup er varselet cupens. Kampene demper sine egne (#1501).
  nextNotifiedCup: 'Spillerne får beskjed når cupen avsluttes.',
  // `reopenGame` på nettsiden krever admin (`requireAdmin`). Arrangøren som
  // ikke er admin, kan ikke åpne runden igjen selv.
  reopenAdmin: 'Du kan åpne den igjen fra nettsiden.',
  reopenNotAdmin: 'Bare en administrator kan åpne runden igjen.',
  confirmCta: 'Ja, avslutt runden',
} as const;

/** The line under the waiting list: who can approve the cards (`approvalHelpFor`). */
export function unapprovedNoteFor(help: ApprovalHelp): string {
  if (help === 'on_behalf') return END_GAME_TEXT.unapprovedNoteOnBehalf;
  if (help === 'on_behalf_and_own') return END_GAME_TEXT.unapprovedNoteOnBehalfAndOwn;
  return END_GAME_TEXT.unapprovedNote;
}

/**
 * Hinten på arrangørens EGEN rad blant dem som mangler kort.
 *
 * @param withdrawalSupported `plan.withdrawalSupported` — om formatet kjenner
 *   frafall i det hele tatt (`supportsWithdrawal`).
 *
 * En funksjon og ikke to konstanter (#1934): da bor valget i ren tekst som kan
 * testes uten å rendre noe, i stedet for i en gren inne i JSX-en. Knappen under
 * lista er gatet på det samme flagget, og fram til #1934 var teksten ikke det —
 * i matchplay, scramble-familien og pott-formatene pekte den til en side som
 * bare sender arrangøren tilbake igjen. Setningen uten frafall speiler
 * {@link END_GAME_TEXT.noCardHint}: avkryssingen gjør det samme, og slagene blir
 * med.
 *
 * #1917: setningen pekte til nettsiden fordi appen ikke HADDE frafallet. Nå har
 * den det — «Trekk meg» står rett under kortet (`rosterCopy.WITHDRAW_SELF`) — og
 * en henvisning videre ville beskrevet en app som ikke finnes lenger.
 */
export function ownRowHint(withdrawalSupported: boolean): string {
  return withdrawalSupported
    ? 'Vil du trekke deg, gjør du det med knappen under. Huker du av, avslutter du runden uten kortet ditt.'
    : 'I dette formatet finnes ikke frafall. Huker du av, avslutter du runden uten kortet ditt. Slagene dine teller fortsatt.';
}

// -----------------------------------------------------------------------------
// Purring (#1889)
// -----------------------------------------------------------------------------

/**
 * Malene med innsatte tall. De ligger UTENFOR {@link END_GAME_TEXT} med vilje:
 * testen der krever ferdige setninger uten `{}`, og en halvferdig mal i den
 * tabellen ville vært nøyaktig den feilen testen finnes for å hindre.
 */
const REMIND_LABEL = 'Purr på dem som mangler ({n})';
const UNFINISHED_NOTE =
  '{m} av dem har ikke ført alle hullene ennå. Purring hjelper først da.';
// #2200: den som fører en gjests kort, leverer det selv fra scorekortet.
const GUEST_NOTE = '1 av dem er gjest. Den som fører kortet, leverer det.';
const GUESTS_NOTE = '{m} av dem er gjester. Den som fører kortene, leverer dem.';
// #3174: ingen kan levere kortet. Siste setning gjelder radene med «Avslutt uten kortet».
const GUEST_ALONE_NOTE = '1 av dem er gjest, og ingen kan levere kortet.';
const GUESTS_ALONE_NOTE = '{m} av dem er gjester, og ingen kan levere kortene.';
const WITHOUT_CARD_NOTE = ` Huk av «${END_GAME_TEXT.noCardLabel}», så teller slagene likevel.`;
const SPLIT_DAY_NOTE = '{m} av dem leverer hele runden på Bak 9 og blir purret der.';
const LAST_REMINDED_NOTE = 'Sist purret kl. {clock}';
const APPROVE_CONFIRM_BODY =
  'Godkjenn kortet til {name}? Du står som den som godkjente.';
const APPROVE_ON_BEHALF_LABEL = 'Godkjenn kortet til {name} på vegne av gruppa';
const SLOT_ROW_CHOSEN = '{slot}: {name}. Endre vinner';
const SLOT_ROW_OPEN = '{slot}. Velg vinner';
const PLAYER_ONE = '1 spiller';
const PLAYERS = '{n} spillere';
const ALL_DELIVERED_LINE = '{n} av {n} kort er levert';
const OF_TOTAL = 'av {n}';
const PROGRESS_APPROVED = '{n} godkjent';
const PROGRESS_WAITING = '{n} venter på godkjenning';
const PROGRESS_MISSING = '{n} mangler kort';
const OPENS_WHEN = 'Åpner når {parts}.';
const OPENS_APPROVED = '{who} er godkjent';
const OPENS_ACKNOWLEDGED = '{who} er huket av';
const OPENS_WINNER = 'vinneren er kåret';
const OPENS_WINNERS = 'vinnerne er kåret';
const RESULT_ALL = '{players}, alle har levert';
const RESULT_SOME = '{players}, {m} har levert';
/** Skillet mellom delene i toppen, under tittelen og i linjene med tall. */
const SEP = ' · ';

/**
 * Knappeteksten med antallet purringen faktisk treffer.
 *
 * Tallet står i etiketten og ikke i en egen linje fordi det ER handlingens
 * omfang: «Purr på dem som mangler» uten tall lover noe annet enn den gjør når
 * to av fem fortsatt spiller.
 */
export function remindLabel(targets: number): string {
  return fillCopy(REMIND_LABEL, { n: targets });
}

/**
 * Setningene om dem purringen IKKE treffer — én per grunn, bare de som gjelder.
 *
 * Serveren purrer bare spillere som er ferdige uten å ha levert
 * (`selectDeliveryReminderTargets`). Setningene sier hvorfor tallet på knappen
 * er lavere enn lista over — uten dem ser differansen ut som en feil.
 *
 * Én setning per grunn og ikke én for alle (#1933): «har ikke ført alle
 * hullene» om en gjest som var ferdig, fikk arrangøren til å vente på noe som
 * aldri kom. Tallene er serverens (`countUnremindable`), ikke skjermens.
 */
export function unremindableNotes(
  counts: {
    unfinished: number;
    guests: number;
    guestsAlone: number;
    splitDay: number;
  },
  /** Radene trekker spilleren, og da teller ikke slagene. */
  withdrawalSupported: boolean,
): string[] {
  const notes: string[] = [];
  if (counts.unfinished > 0) {
    notes.push(fillCopy(UNFINISHED_NOTE, { m: counts.unfinished }));
  }
  if (counts.guests === 1) notes.push(GUEST_NOTE);
  if (counts.guests > 1) notes.push(fillCopy(GUESTS_NOTE, { m: counts.guests }));
  if (counts.guestsAlone > 0) {
    const note = counts.guestsAlone === 1 ? GUEST_ALONE_NOTE : fillCopy(GUESTS_ALONE_NOTE, { m: counts.guestsAlone });
    notes.push(withdrawalSupported ? note : note + WITHOUT_CARD_NOTE);
  }
  if (counts.splitDay > 0) {
    notes.push(fillCopy(SPLIT_DAY_NOTE, { m: counts.splitDay }));
  }
  return notes;
}

/**
 * «Sist purret kl. 14:05».
 *
 * @param clock klokkeslettet fra `formatClock` (`lib/display.ts`) — enhetens
 *   egen tid, aldri en Oslo-konvertering (Hermes har ingen ICU-tidssoner).
 *
 * Dette er det eneste som står mellom arrangøren og en dobbeltpurring:
 * eieren valgte bort en sperre, så linja ER guardrailen.
 */
export function lastRemindedNote(clock: string): string {
  return fillCopy(LAST_REMINDED_NOTE, { clock });
}

/**
 * Sammendraget under purreknappen (#2578): notatene og «Sist purret kl. …»
 * som setninger i ett avsnitt, med punktum til slutt.
 *
 * Setningene og ikke én streng: skjermen setter klokka med `tabular-nums`,
 * som tegningen. Avsnittet er `join(' ')`.
 *
 * @param clock fra `formatClock`, med kolon som i resten av appen
 *   (beslutning 1; tegningen har punktum).
 */
export function reminderNote(notes: readonly string[], clock: string | null): string[] {
  return clock ? [...notes, `${lastRemindedNote(clock)}.`] : [...notes];
}

/** «8 spillere», «1 spiller». */
export function playerCount(n: number): string {
  return n === 1 ? PLAYER_ONE : fillCopy(PLAYERS, { n });
}

/** «Lørdagsrunden · I gang». Uten `detail`: bare spillnavnet. */
export function endGameKicker(gameName: string, detail: string | null): string {
  return detail ? `${gameName}${SEP}${detail}` : gameName;
}

/** «Byneset North · 8 spillere» under tittelen. Uten bane: bare tallet. */
export function titleSubtitle(courseName: string | null, players: number): string {
  return courseName ? `${courseName}${SEP}${playerCount(players)}` : playerCount(players);
}

/** «Venter på godkjenning · 1», i `ui.kicker`. */
export function countHeading(label: string, n: number): string {
  return `${label}${SEP}${n}`;
}

/** «av 8» etter det store tallet i fremdriftskortet. */
export function ofTotal(total: number): string {
  return fillCopy(OF_TOTAL, { n: total });
}

/** «8 av 8 kort er levert» i det sterke kortet. */
export function allDeliveredLine(total: number): string {
  return fillCopy(ALL_DELIVERED_LINE, { n: total });
}

/**
 * «5 godkjent · 1 venter på godkjenning · 2 mangler kort».
 *
 * Deler som er null, står ikke (beslutning 3). Uten krav om godkjenning sier
 * linja bare hvor mange som mangler kort: «godkjent» ville vært usant der.
 */
export function progressLine(counts: DeliveryCounts, requirePeerApproval: boolean): string {
  const parts: [number, string][] = requirePeerApproval
    ? [
        [counts.approved, PROGRESS_APPROVED],
        [counts.waiting, PROGRESS_WAITING],
        [counts.missing, PROGRESS_MISSING],
      ]
    : [[counts.missing, PROGRESS_MISSING]];
  return parts
    .filter(([n]) => n > 0)
    .map(([n, template]) => fillCopy(template, { n }))
    .join(SEP);
}

/** Opptil tre navn står med navn, flere blir et tall (beslutning 4). */
function whoList(names: readonly string[]): string {
  return names.length > 3 ? playerCount(names.length) : formatNameList(names);
}

/**
 * Linja under den grå knappen: «Åpner når Jonas Berg er godkjent, Sigrid Aas
 * er huket av og vinnerne er kåret.»
 *
 * Bygget av det samme som sperrer knappen (`finishBlockers` i
 * `endGamePlan.ts`), så linja nevner nøyaktig det som gjenstår.
 *
 * @param slotCount slotene runden har: «vinneren» ved én (beslutning 5).
 */
export function opensWhenNote(
  blockers: {
    unapproved: readonly string[];
    unacknowledged: readonly string[];
    winnersOpen: boolean;
  },
  slotCount: number,
): string {
  const parts: string[] = [];
  if (blockers.unapproved.length > 0) {
    parts.push(fillCopy(OPENS_APPROVED, { who: whoList(blockers.unapproved) }));
  }
  if (blockers.unacknowledged.length > 0) {
    parts.push(fillCopy(OPENS_ACKNOWLEDGED, { who: whoList(blockers.unacknowledged) }));
  }
  if (blockers.winnersOpen) parts.push(slotCount === 1 ? OPENS_WINNER : OPENS_WINNERS);
  return fillCopy(OPENS_WHEN, { parts: formatNameList(parts) });
}

/**
 * «Resultatet» på bekreft-siden (beslutning 6): «8 spillere, alle har levert»
 * eller «7 spillere, 6 har levert».
 */
export function resultLine(players: number, delivered: number): string {
  return delivered === players
    ? fillCopy(RESULT_ALL, { players: playerCount(players) })
    : fillCopy(RESULT_SOME, { players: playerCount(players), m: delivered });
}

/**
 * Lås-linja på bekreft-siden. Bare admin kan åpne runden igjen
 * (`reopenGame` → `requireAdmin`), og alt annet enn et sikkert ja — også
 * mens profilen lastes og ved feil — gir setningen som ikke lover noe.
 */
export function reopenNote(isAdmin: boolean): string {
  return isAdmin ? END_GAME_TEXT.reopenAdmin : END_GAME_TEXT.reopenNotAdmin;
}

/** Skjermleserens etikett på godkjenn-knappen: hvilket kort det gjelder. */
export function approveOnBehalfLabel(name: string): string {
  return fillCopy(APPROVE_ON_BEHALF_LABEL, { name });
}

/**
 * «Nærmest pinnen #1: Kristian Holm. Endre vinner» / «Nærmest pinnen #1. Velg vinner».
 * #2283: med hull «Nærmest pinnen #1, hull 7. Velg vinner», så skjermleseren hører
 * det raden viser.
 */
export function slotRowLabel(slot: FinishSlot, winner: string | null): string {
  const name = slot.hole === null ? slotLabel(slot) : `${slotLabel(slot)}, hull ${slot.hole}`;
  return winner === null
    ? fillCopy(SLOT_ROW_OPEN, { slot: name })
    : fillCopy(SLOT_ROW_CHOSEN, { slot: name, name: winner });
}

/** «Godkjenn kortet til Kari? Du står som den som godkjente.» */
export function approveConfirmBody(name: string): string {
  return fillCopy(APPROVE_CONFIRM_BODY, { name });
}

/**
 * Hvorfor purringen ikke gikk gjennom.
 *
 * Fire av kodene har hver sin setning fordi de krever fire helt ulike ting av
 * arrangøren: koble til nett, logge inn på nytt, innse at runden er lukket,
 * eller ta kontakt med den som bygde appen. Resten («ikke arrangør», «fant
 * ikke runden», nettverksfeil, serverfeil) ender i samme «prøv igjen» — de er
 * alle utenfor arrangørens kontroll her og nå, og fire varianter av samme
 * råd hjelper ingen.
 *
 * Ingen `default`-gren: legger ruta til en kode i `ReminderFailure`, faller
 * `tsc` på den manglende returverdien.
 */
export function describeReminderFailure(reason: ReminderFailure): string {
  switch (reason) {
    case 'offline':
      return 'Purring krever nett.';
    // Delt med lenke-knappene: den samme mangelen i bygget stopper begge, og
    // meldingen skal ikke nevne én av dem. Slette-flyten har sin egen, mer
    // spesifikke variant (`accountCopy.ts`) som navngir kontoen.
    case 'no-web-base-url':
      return WEB_LINK_TEXT.missingBaseUrl;
    case 'unauthorized':
      return 'Logg inn på nytt og prøv igjen.';
    // Samme setning som skjermens egen «ikke i gang»-tilstand: runden er
    // lukket, og da er det ingenting å purre på.
    case 'not_active':
      return END_GAME_TEXT.notActive;
    case 'network':
    case 'forbidden':
    case 'not_found':
    case 'remind_failed':
      return 'Fikk ikke purret. Prøv igjen.';
  }
}

/** Kvitteringen. Sier at varselet er sendt, ikke at det er lest. */
export const REMIND_DONE_NOTE = 'Purret. De får et varsel nå.';

/** Knappen mens kallet pågår — den er `disabled` i samme tilstand. */
export const REMIND_BUSY_LABEL = 'Purrer …';

/**
 * Samme jobb for GET-en som henter antallet.
 *
 * De fire kodene som beskriver appens egen tilstand (uten nett, uten adresse,
 * uten sesjon, lukket runde) betyr det samme uansett hvilket av de to kallene
 * som feilet, og gjenbrukes derfor uendret. Resten gjør det ikke: «Fikk ikke
 * purret» etter en feilet forhåndssjekk sier at et forsøk gikk galt, og det
 * skjedde aldri noe forsøk. Arrangøren ville lett etter en purring som ikke
 * finnes.
 */
export function describeReminderPreviewFailure(reason: ReminderFailure): string {
  switch (reason) {
    case 'network':
    case 'forbidden':
    case 'not_found':
    case 'remind_failed':
      return 'Fikk ikke sjekket hvem som kan purres. Prøv igjen.';
    case 'offline':
    case 'no-web-base-url':
    case 'unauthorized':
    case 'not_active':
      return describeReminderFailure(reason);
  }
}
