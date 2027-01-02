// native/app/src/lib/rosterCopy.ts
// Native N6b (#1855): fra typet feilkode til en setning arrangøren kan lese.
//
// Samme arbeidsdeling som `actionFeedback.ts`: datalaget svarer med koder,
// skjermen viser tekst, og oversettelsen bor ett sted. To unioner møtes her —
// `RosterActionFailure` (roster-skrivingene) og `StartRoundFailure` (starten).
//
// **Ordforrådet er webbens der webben har et.** Start-kodene er
// `game.errors.*` i `messages/no.json` tegn for tegn; det samme gjelder
// `bad_team`, `team_full`, `bad_flight` og `flight_full`, som roster-skrivingene
// deler med webbens flight-side, og `cup-roster-locked`, som er webbens
// `game.players.errorMessages.cup_roster_locked` (#1937). Resten er app-egne
// koder uten fasit, skrevet i husets stemme. Ingen av setningene er oversatt fritt: en arrangør som får
// «laget er fullt» på nettsiden og noe annet i appen begynner å lure på om det
// er to forskjellige regler.
//
// Ingen `default`-gren i noen av switch-ene. Legger noen til en kode i en av
// unionene, faller `tsc` på den manglende returverdien — som er hele poenget
// med å ha ett oversettelses-hjem.
import type { StartsAloneReason } from '../../../../lib/games/startsWithoutRound';
import { MODE_LABELS } from '../../../../lib/scoring/modes/types';
import type { InviteFailure } from '../data/inviteToGame';
import type { RosterActionFailure } from '../data/rosterActions';
import type { SelfWithdrawFailure } from '../data/withdrawSelf';
import type { StartRoundRefusal } from '../data/startGame';
import { MIXED_ROUND_TEXT } from './mixedRoundCopy';
import { WEB_LINK_TEXT } from './webLink';

/**
 * Fallbacken når serveren svarte med noe vi ikke har en egen setning for. Én
 * formulering for alle feilene: roster-, avslutt- og godkjennings-copyen
 * (`endGameCopy.ts`, `actionFeedback.ts`) leser den herfra. Serverens egen
 * tekst vises aldri, den logges der den oppstår (#2228).
 */
export const GENERIC_DB = 'Noe gikk galt mot serveren.';

/**
 * Nett-linja. Én formulering for alle skrivingene, så den ikke driver fra
 * hverandre — også avslutt-copyen (`endGameCopy.ts`) leser den herfra.
 *
 * #1954: ber spilleren prøve igjen. Ingen av handlingene som bruker den
 * (levering, godkjenning, roster, avslutning, trekk, innlogging) legges i kø,
 * så den gamle «Koble til, så går det gjennom» lovet noe som ikke skjedde. Det
 * er bare slagene som går gjennom av seg selv, og de har sin egen tekst.
 */
export const OFFLINE_NOTE = 'Du er uten nett. Prøv igjen når nettet er tilbake.';

/** Når hentingen feilet, og siden viser den forrige runden. */
export const STALE_NOTE = 'Viser lagret informasjon — fikk ikke kontakt med serveren.';

/**
 * Bekreftelsen før «Start runden nå» (#1980). Flippen er enveis, så appen spør
 * som webben gjør. `message` er webbens `admin.game.buttons.startRoundConfirm`
 * tegn for tegn (låst i `OrganiserSection.test.tsx`).
 */
export const START_ROUND_CONFIRM = {
  title: 'Start runden nå',
  message: 'Starter du runden nå? Spillere kan begynne å taste slag. Redigering låses.',
  confirm: 'Start runden',
} as const;

/** #3174: samme bekreftelse for en match som startes uten runden sin (`startsWithoutRound`). */
export const START_MATCH_CONFIRM = {
  title: 'Start matchen nå',
  message: 'Starter du matchen nå? Banehandicap låses for hver spiller.',
  confirm: 'Start matchen',
} as const;

/** #3174: kvitteringen for starten, og matchene som ikke ble med. */
export function startedText(isMatch: boolean, notStarted = 0): string {
  const started = `${isMatch ? 'Matchen' : 'Runden'} er i gang.`;
  if (notStarted === 0) return started;
  const [matches, them] = notStarted === 1 ? ['1 match', 'den'] : [`${notStarted} matcher`, 'dem'];
  return `${started} ${matches} startet ikke. Åpne «Styr cupen» for å starte ${them}.`;
}

/** Grunnen over «Start matchen nå». Nettets `admin.game.errors`. */
export const START_ALONE_TEXT: Record<StartsAloneReason, string> = {
  match_left_behind: 'Runden startet uten denne matchen. Du kan starte den her.',
  match_round_decided: 'Runden denne matchen hører til, ble avgjort da noen trakk seg. Du kan starte matchen her.',
};

/**
 * Selv-frafall (#1917) — etikettene og bekreftelsen begge flatene deler.
 *
 * ⚠️ Handlingen går via `POST`/`DELETE /api/games/[id]/withdraw-self`, aldri en
 * skriving: `guard_game_players_self_update` vakt (c) (0147, uendret i 0168)
 * nekter en ikke-admin å røre `withdrawn_at` på sin egen rad, og appen skriver
 * alltid under RLS. Vakta skal stå — ruta er svaret på den, ikke en omvei rundt.
 *
 * Fram til nå sto det en setning i stedet for knappen: «Du kan ikke trekke deg
 * selv herfra. Det ordner du på nettsiden.» #1891 ga den en lenke; #1917 ga den
 * handlingen, og da er henvisningen en beskrivelse av en app som ikke finnes
 * lenger.
 *
 * Teksten ligger her og ikke i skjermene fordi arrangør-seksjonen, avslutt-
 * skjermen og trukket-banneret viser den samme handlingen. Tre flater med hver
 * sin ordlyd ville lest som tre forskjellige handlinger.
 */
export const WITHDRAW_SELF = {
  label: 'Trekk meg',
  confirmTitle: 'Trekk deg fra runden?',
  // Samme todeling som avslutt-skjermens `withdrawHint`: ute av rangeringen,
  // men slagene slettes ikke. Radene i `scores` blir liggende, og spilleren kan
  // fortsatt åpne sitt eget kort.
  confirmBody: 'Du teller ikke med i resultatene. Slagene blir liggende.',
  confirmCta: 'Trekk meg',
  undoLabel: 'Angre trekk',
  undoTitle: 'Angre frafallet?',
  undoBody: 'Du teller med i resultatene igjen.',
  undoCta: 'Angre',
  // #2358: trukket-banneret når arrangøren trakk spilleren. Da finnes ingen
  // angre-knapp — det er arrangørens trekk å angre.
  withdrawnBySelf: 'Du er trukket fra dette spillet.',
  withdrawnByOrganiser: 'Arrangøren har trukket deg fra dette spillet. Er det feil, si fra til arrangøren.',
} as const;

/** Ruta svarer det samme i en ferdig runde, så setningen er sann for begge. */
export const GAME_LOCKED = 'Spillet er i gang eller ferdig. Du kan ikke endre spillerne nå.';

/**
 * En vanlig spiller trekker seg fra spillets side (#1954 A1).
 *
 * Webbens ord tegn for tegn (`game.home.withdrawLink` og `game.withdraw.*`,
 * låst i `rosterCopy.test.ts`): nettsiden har en egen bekreftelsesside, appen
 * stiller det samme spørsmålet i en dialog. Advarselen skiller før start
 * (påmeldingen slettes) fra under runden (ute av rangeringen, kan angres).
 */
export const PLAYER_WITHDRAW = {
  link: 'Trekk deg fra spillet',
  bodyPreStart:
    'Du forsvinner fra påmeldingslista og scorekortet åpner ikke for deg ved tee-off. Arrangøren får automatisk beskjed hvis du var på lag.',
  bodyActive:
    'Du trekker deg fra et pågående spill. Scorene dine teller ikke i resultatet, og scorekortet ditt låses. Du kan angre så lenge spillet pågår.',
  confirmCta: 'Trekk meg fra spillet',
  /** Webbens `game.withdraw.errors.withdraw_failed`. */
  failed: 'Klarte ikke å trekke deg fra spillet. Prøv igjen, eller si fra til arrangøren.',
  /** Webbens `game.withdraw.errors.game_locked`. */
  locked: 'Spillet er i gang eller ferdig. Du kan ikke trekke deg nå.',
  /**
   * Webbens `game.withdraw.captainHasTeamBody`: serverens nei for en kaptein med et lag som har takket ja.
   * Den siste setningen er appens: nettet har en egen tekst når påmeldingen er stengt, appen har én for begge.
   */
  captainHasTeam:
    'Du er kaptein, og noen på laget har takket ja. På lagsiden kan du gi kapteinsrollen til en av dem som har plass i runden, eller fjerne dem fra laget. Da kan du trekke deg. Er påmeldingen stengt, må arrangøren ta deg ut av runden.',
} as const;

/** #2712: et levert kort i en simulatorliga (`game.withdraw.errors.card_delivered`). */
const CARD_DELIVERED = 'Kortet ditt er levert. Da kan du ikke trekke deg fra runden.';

/**
 * Hvorfor en spillers eget trekk ikke gikk (#1954 A1), med webbens ord der
 * webben har dem: kapteinens nei får `captainHasTeamBody`, en startet runde
 * `errors.game_locked`, og resten av ruta webbens generelle feiltekst. Det bare
 * appen kan møte (ingen nett, ingen sesjon, manglende adresse i bygget) har
 * ingen webbtekst og får appens egne setninger.
 */
export function describePlayerWithdrawFailure(reason: SelfWithdrawFailure): string {
  switch (reason) {
    case 'captain_has_team':
      return PLAYER_WITHDRAW.captainHasTeam;
    case 'offline':
    case 'network':
      return OFFLINE_NOTE;
    case 'no-web-base-url':
      return WEB_LINK_TEXT.missingBaseUrl;
    case 'unauthorized':
      return 'Logg inn på nytt og prøv igjen.';
    // #2712: webbens `game.withdraw.errors.card_delivered`, ordrett.
    case 'card_delivered':
      return CARD_DELIVERED;
    case 'game_locked':
      return PLAYER_WITHDRAW.locked;
    case 'not_registered':
    case 'not_found':
    case 'withdrawn_by_other':
    case 'withdraw_failed':
      return PLAYER_WITHDRAW.failed;
  }
}

/** Webbens `game.withdraw.heading` med spillets navn satt inn. */
export function playerWithdrawConfirmTitle(gameName: string): string {
  return `Trekk deg fra «${gameName}»?`;
}

/**
 * Gjenåpning av et levert kort (#2220).
 *
 * `label`, `done` og bekreftelsen ({@link reopenConfirmBody}) er webbens ord
 * tegn for tegn: `admin.game.buttons.reopenScorecard`,
 * `game.players.statusMessages.scorecard_reopened` og
 * `admin.game.buttons.reopenScorecardConfirm` (låst i `rosterCopy.test.ts`).
 * Tittelen, bekreft-knappen og hintene er appens egne.
 *
 * Hintene står der et levert kort møter eieren sin, på scorekortet og på
 * hullet, så en feiltasting etter levering ikke leses som en blindvei. Bare
 * arrangøren kan åpne kortet, som på nettsiden («Dette kan bare angres av
 * arrangøren.»). Arrangøren som selv har levert, får vite hvor knappen står.
 */
export const REOPEN_SCORECARD = {
  label: 'Åpne for redigering',
  confirmTitle: 'Åpne kortet igjen?',
  confirmCta: 'Åpne',
  done: 'Scorekortet er åpnet igjen. Spilleren kan rette og levere på nytt.',
  playerHint: 'Er noe feil, kan arrangøren åpne kortet igjen.',
  organiserHint: 'Er noe feil, åpner du kortet igjen under Arrangør på spillets side.',
} as const;

/**
 * En gjest har ingen konto, så en annen i gruppa retter kortet og leverer det.
 * `matesLocked`: har den andre levert sitt eget kort, kan hen ikke føre for
 * gjesten før det også er åpnet (`seatLocked` i `Hole.tsx`).
 */
export type GuestCard = { matesLocked: boolean };

function guestNextStep({ matesLocked }: GuestCard): string {
  const fix = 'En i gruppa må rette det og levere på nytt.';
  return matesLocked
    ? `${fix} Har alle i gruppa levert, må du også åpne kortet til den som skal rette.`
    : fix;
}

/** Kvitteringen. `guest` er satt når kortet er en gjests. */
export function reopenedText(guest: GuestCard | null): string {
  return guest ? `Scorekortet er åpnet igjen. ${guestNextStep(guest)}` : REOPEN_SCORECARD.done;
}

/** Webbens `admin.game.buttons.reopenScorecardConfirm` med navnet satt inn. Gjesten har appens egen. */
export function reopenConfirmBody(name: string, guest: GuestCard | null = null): string {
  if (guest) {
    return `Åpne scorekortet til ${name} for redigering? Eventuell godkjenning fjernes. ${guestNextStep(guest)}`;
  }
  return `Åpne scorekortet til ${name} for redigering? Eventuell godkjenning fjernes, og spilleren må levere på nytt.`;
}

/** Hintet ved et levert kort. Ett hjem, så scorekortet og hullet sier det samme. */
export function reopenHint(isOrganiser: boolean): string {
  return isOrganiser ? REOPEN_SCORECARD.organiserHint : REOPEN_SCORECARD.playerHint;
}

/**
 * Hvilken av de to handlingene som feilet.
 *
 * To koder leses motsatt avhengig av retningen: `not_registered` betyr «du står
 * ikke i runden» når du trekker deg og «du står ikke som trukket» når du angrer,
 * og en catch-all som sier «fikk ikke trukket deg» etter et trykk på «Angre
 * trekk» forteller spilleren det motsatte av det som skjedde. Derfor ett
 * oversettelses-hjem med en retning, ikke to switcher som kan drive fra
 * hverandre.
 */
export type SelfWithdrawAction = 'withdraw' | 'undo';

/**
 * Kode → setning for selv-frafallet. Ingen `default`-gren: legger noen en kode
 * til i {@link SelfWithdrawFailure}, faller `tsc` på den manglende returverdien.
 *
 * `no-web-base-url` og `unauthorized` sier det samme som purringen sier
 * (`describeReminderFailure`) — det er den samme mangelen i bygget og den samme
 * tapte sesjonen, og to ordlyder for én årsak ville bare gitt skjermen et valg
 * den ikke trenger å ta.
 */
export function describeSelfWithdrawFailure(
  reason: SelfWithdrawFailure,
  action: SelfWithdrawAction = 'withdraw',
): string {
  switch (reason) {
    case 'offline':
      return OFFLINE_NOTE;
    case 'no-web-base-url':
      return WEB_LINK_TEXT.missingBaseUrl;
    case 'unauthorized':
      return 'Logg inn på nytt og prøv igjen.';
    case 'not_registered':
      return action === 'undo'
        ? 'Du står ikke som trukket i denne runden.'
        : 'Du står ikke oppført i denne runden.';
    // Ferdig runde, eller et format uten frafall. Knappen vises ikke i noen av
    // dem — men rekker runden å bli avsluttet mellom tegningen og trykket, er
    // dette svaret, og da skal det si hva som gjelder og ikke bare «feil».
    case 'game_locked':
      return action === 'undo'
        ? 'Frafallet kan du ikke angre nå.'
        : 'Denne runden kan du ikke trekke deg fra nå.';
    case 'not_found':
      return 'Fant ikke runden. Den er kanskje slettet.';
    // #2712: ett forsøk per runde i en simulatorliga. Knappen vises ikke etter
    // levering, men et eldre bilde av runden kan ha den fremme.
    case 'card_delivered':
      return CARD_DELIVERED;
    // #2358: knappen vises ikke for et trekk arrangøren satte, men et eldre
    // bilde av runden kan ha den fremme.
    case 'withdrawn_by_other':
      return 'Bare arrangøren kan angre dette trekket.';
    case 'captain_has_team':
      return PLAYER_WITHDRAW.captainHasTeam;
    case 'network':
    case 'withdraw_failed':
      return action === 'undo'
        ? 'Fikk ikke angret frafallet. Prøv igjen.'
        : 'Fikk ikke trukket deg. Prøv igjen.';
  }
}

/** Knappen som åpner og lukker spillervelgeren. Kvitteringen etter «Publiser» peker på den (#3199). */
export const ADD_PLAYER = { open: 'Legg til spiller', close: 'Lukk listen' } as const;

/**
 * E-post-invitasjonen (#1919) — etikettene picker-kortet bruker.
 *
 * Feltet står alltid framme når lista er åpen, ikke bare når den er tom: en
 * arrangør med to medspillere skal også kunne invitere en tredje. Tom-lista-
 * setningen peker derfor nedover i kortet i stedet for ut på nettsiden.
 */
export const INVITE_BY_EMAIL = {
  placeholder: 'E-postadresse',
  submit: 'Send invitasjon',
  /** #3174: over feltet, når en adresse er skrevet, men ikke sendt. Formen er gjestens (`GUEST_NOT_ADDED`). */
  notSent: 'Trykk «Send invitasjon» først, eller tøm feltet.',
  /** Knappen under feltet. Kvitteringen etter «Publiser» peker på den (#3199). */
  onWeb: 'Inviter på nettsiden',
  emptyList: 'Ingen flere å velge her. Inviter med e-post under.',
} as const;

/**
 * Kvitteringen etter en invitasjon som gikk gjennom.
 *
 * To setninger og ikke én, fordi de to utfallene er to forskjellige ting: en
 * registrert spiller står i runden med en gang, en ukjent adresse har fått en
 * mail hen må svare på. «Invitasjon sendt» om noen som allerede er på plass
 * ville fått arrangøren til å vente på et svar som aldri kommer.
 */
export function describeInviteSuccess(
  kind: 'added' | 'sent',
  email: string,
): string {
  return kind === 'added'
    ? `${email} er lagt til i runden.`
    : `Invitasjon sendt til ${email}.`;
}

/**
 * Kode → setning for invitasjonen. Ingen `default`-gren: legger noen en kode til
 * i {@link InviteFailure}, faller `tsc` på den manglende returverdien.
 *
 * `offline`, `no-web-base-url` og `unauthorized` sier det samme som purringen og
 * selv-frafallet sier — det er den samme mangelen i bygget og den samme tapte
 * sesjonen, og tre ordlyder for én årsak ville bare gitt skjermen et valg den
 * ikke trenger å ta.
 */
export function describeInviteFailure(reason: InviteFailure): string {
  switch (reason) {
    case 'offline':
      return OFFLINE_NOTE;
    case 'no-web-base-url':
      return WEB_LINK_TEXT.missingBaseUrl;
    case 'unauthorized':
      return 'Logg inn på nytt og prøv igjen.';
    case 'forbidden':
      return 'Bare arrangøren kan invitere til denne runden.';
    case 'not_found':
      return 'Fant ikke runden. Den er kanskje slettet.';
    case 'invalid_email':
      return 'Sjekk e-postadressen og prøv igjen.';
    case 'disposable_email':
      return 'Den adressen kan vi ikke sende til. Prøv en vanlig e-postadresse.';
    // Runden rakk å bli startet mellom tegningen og trykket. Kortet vises bare
    // før start, så dette er et kappløp, ikke en vanlig vei.
    case 'game_locked':
      return GAME_LOCKED;
    case 'cup_roster_locked':
      return describeRosterFailure('cup-roster-locked');
    case 'knockout_player_twice':
      return describeRosterFailure('in-other-ball');
    case 'game_full':
      return 'Formatet har ikke plass til flere spillere.';
    case 'invite_not_allowed':
      return 'Du kan bare invitere folk du har spilt med eller er venn med.';
    case 'rate_limited':
      return 'Mange invitasjoner på kort tid. Vent et minutt og prøv igjen.';
    case 'network':
    case 'invite_failed':
      return 'Fikk ikke sendt invitasjonen. Prøv igjen.';
  }
}

/**
 * Rundens status når et avslag gjelder den (#3199). Setningen skal bort når runden
 * har fått en annen status (`useNotice`).
 */
export const ROSTER_FAILURE_STATUS: Partial<Record<RosterActionFailure, readonly string[]>> = {
  'roster-locked': ['active'],
  'game-locked': ['active'],
  'game-finished': ['finished'],
  'not-active': ['draft', 'scheduled', 'finished'],
};

/**
 * Roster-skrivingene: legg til, fjern, lag, flight, trekk og angre.
 *
 * @param reason koden fra `RosterActionResult`.
 */
export function describeRosterFailure(reason: RosterActionFailure): string {
  switch (reason) {
    case 'no-session':
      return 'Du er ikke logget inn lenger. Logg inn på nytt.';
    case 'offline':
      return OFFLINE_NOTE;
    // #2215: «legg til» og «åpne kortet igjen» går via ruter. Samme mangel i
    // bygget som stopper lenke-knappene, og samme setning.
    case 'no-web-base-url':
      return WEB_LINK_TEXT.missingBaseUrl;
    case 'not-found':
      return 'Fant ikke spilleren i denne runden.';
    case 'roster-locked':
      return 'Runden er i gang. Nå trekker du spillere i stedet for å fjerne dem.';
    case 'game-locked':
      return 'Spillet er i gang. Du kan ikke endre spillerne nå.';
    case 'game-finished':
      return 'Spillet er ferdig. Du kan ikke endre spillerne.';
    case 'cup-roster-locked':
      return 'Runden hører til en cup. Spillere bytter du der du styrer cupen, før runden starter.';
    case 'roster-full':
      return 'Formatet har ikke plass til flere spillere.';
    case 'in-other-ball':
      return 'Spilleren står alt i en annen ball i sluttspillet. Velg en annen spiller.';
    case 'not-active':
      return 'Spillet er ikke i gang. Da kan du ikke gjøre dette.';
    case 'no-team-mode':
      return 'Dette formatet har ingen lag å fordele spillerne på.';
    case 'withdrawal-unsupported':
      return 'I dette formatet kan du ikke trekke en spiller.';
    case 'no-seat':
      return MIXED_ROUND_TEXT.withdraw.noSeat;
    case 'bad-team':
      return 'Ugyldig lagnummer. Velg et lag fra listen.';
    case 'bad-flight':
      return 'Ugyldig flight-nummer. Velg en flight fra listen.';
    case 'team-full':
      return 'Det laget er fullt. Velg et annet lag.';
    case 'flight-full':
      return 'Den valgte flighten er full (maks 4 spillere). Velg en annen flight.';
    case 'flight-bound-to-team':
      return 'I dette formatet er laget flighten. Flytt spilleren til et annet lag i stedet.';
    case 'rls-denied':
      return 'Du har ikke lov til å endre dette.';
    case 'already-submitted':
      return 'Spilleren rakk å levere kortet først, så frafallet gikk ikke gjennom. Ingenting er endret.';
    case 'no-rows':
      return 'Ingenting ble endret. Du har kanskje ikke tilgang, eller noen andre rakk det først.';
    case 'db':
      // Hver av skrivingene tåler å kjøres på nytt.
      return `${GENERIC_DB} Prøv igjen.`;
  }
}

/**
 * Starten. Kodene er kjernens, og setningene er webbens `game.errors.*`.
 *
 * Starten går via ruta siden #2215, og kodene fra selve kallet (adresse,
 * sesjon, tilgang, nettverk og serverfeil) får setninger som finnes fra før:
 * de samme som de andre rute-kallene og roster-skrivingene bruker, og
 * db_game-setningen for alt som betyr «prøv igjen».
 *
 * To av dem avviker fra webbens `admin.game.errors.*`:
 *  - `pending_players` navngir ingen (#2207). Webbens admin-banner lister
 *    adressene; appens arrangør er ikke nødvendigvis admin, og de som mangler
 *    profil har uansett ikke navn ennå. Setningen er appens egen: publiseringen
 *    har ingen profilsperre lenger (#2441), og webbens spillside-banner trenger
 *    et antall som 409-svaret ikke har.
 *  - `rotation_player_count` (#969) har én setning per format, med det faktiske
 *    antallet påmeldte. Uten `rotationMode` finnes ingen riktig setning, og da
 *    står den generelle igjen — bedre enn å gjette på wolf.
 */
export function describeStartRefusal(refusal: StartRoundRefusal): string {
  switch (refusal.reason) {
    case 'offline':
      return OFFLINE_NOTE;
    case 'no-web-base-url':
      return WEB_LINK_TEXT.missingBaseUrl;
    case 'unauthorized':
      return 'Logg inn på nytt og prøv igjen.';
    case 'forbidden':
      return 'Du har ikke lov til å endre dette.';
    case 'not_found':
      return 'Spillet ble ikke funnet.';
    case 'not_scheduled':
      return 'Spillet kan ikke startes (det er ikke planlagt).';
    case 'derived_match_locked':
      return 'Denne matchen hører til en cuprunde og starter sammen med den.';
    case 'tee_missing':
      return 'Teen mangler. Velg tee og prøv igjen.';
    case 'tee_missing_rating':
      return 'Den valgte teen mangler rating for en spillers kjønn (M/D/J). Legg den inn med «Rett banen» under Baner, eller endre hvilken tee spilleren bruker.';
    case 'no_players':
      return 'Ingen spillere på dette spillet.';
    // #2207: ingen navneliste. Appens egen setning; profilsperren står bare
    // her ved start (#2441).
    case 'pending_players':
      return 'Noen på spillerlista har ikke fullført registreringen ennå. De må logge inn og fylle inn navn + HCP før spillet kan startes.';
    case 'incomplete_sides':
      return 'En eller begge sider mangler spillere. Alle spillere må ha en side og begge sider må være fulltallige før spillet kan startes.';
    case 'waits_for_round':
      return 'Matchen starter sammen med runden sin. Start runden, så starter matchen også.';
    case 'player_outside_matches':
      return 'Noen på runden er ikke med i noen av matchene. Fjern dem fra spillerlista før du starter runden.';
    case 'decided_by_withdrawal':
      return 'Matchen er allerede avgjort uten spill, fordi noen trakk seg. Den kan ikke startes.';
    // #2214: en avsluttet cup står fast, så kampen starter aldri.
    case 'cup_finished':
      return 'Cupen er avsluttet. Spillet kan ikke startes eller gjenåpnes.';
    case 'unassigned_teams':
      return 'Noen spillere står uten lag. Fordel dem på lag før du starter runden.';
    // #2569: et lag utenfor lagstørrelsene formatet tillater (4/4/2 à 4).
    case 'uneven_teams':
      return 'Et lag har for få eller for mange spillere. Flytt spillere mellom lagene før du starter runden.';
    case 'unassigned_flights':
      return 'Spillerne er ikke fordelt i flighter ennå. Del inn flightene før spillet kan startes.';
    case 'rotation_player_count': {
      const count = refusal.rotationActiveCount ?? 0;
      if (refusal.rotationMode === 'wolf') {
        return `Wolf trenger 3–5 spillere for å starte. Nå er ${count} påmeldt.`;
      }
      if (refusal.rotationMode === 'round_robin') {
        return `Round Robin trenger nøyaktig 4 spillere for å starte. Nå er ${count} påmeldt.`;
      }
      if (refusal.rotationMode === 'acey_deucey') {
        return `Acey Deucey trenger nøyaktig 4 spillere for å starte. Nå er ${count} påmeldt.`;
      }
      if (refusal.rotationMode === 'mini_cup') {
        return `${MODE_LABELS.mini_cup} trenger nøyaktig 4 spillere for å starte. Nå er ${count} påmeldt.`;
      }
      if (refusal.rotationMode === 'mixed_round') {
        return `Spillet trenger nøyaktig 4 spillere for å starte. Nå er ${count} påmeldt.`;
      }
      if (refusal.rotationMode === 'nines') {
        return `Nines trenger nøyaktig 3 spillere for å starte. Nå er ${count} påmeldt.`;
      }
      if (refusal.rotationMode === 'nassau') {
        return `Nassau trenger 2–16 spillere for å starte. Nå er ${count} påmeldt.`;
      }
      if (refusal.rotationMode === 'skins') {
        return `Skins trenger 2–16 spillere for å starte. Nå er ${count} påmeldt.`;
      }
      if (refusal.rotationMode === 'bingo_bango_bongo') {
        return `Bingo Bango Bongo trenger 2–4 spillere for å starte. Nå er ${count} påmeldt.`;
      }
      return `Formatet krever et annet antall spillere for å starte. Nå er ${count} påmeldt.`;
    }
    case 'db_players':
      return 'Klarte ikke å oppdatere spillerne. Prøv igjen.';
    case 'db_game':
    case 'network':
    case 'start_failed':
      return 'Klarte ikke å oppdatere spillet. Prøv igjen.';
  }
}
