// native/app/src/lib/createGameCopy.ts
// Native N6a (#1854): typet feilkode fra opprett-flyten → én norsk setning.
//
// Samme jobb som `actionFeedback.ts` gjør for føringen, men i egen fil fordi
// unionen er stor og halvparten av copyen er SPEILET fra webbens
// `messages/no.json` → `wizard.errors.*`. Paritetstesten leser kilden fra
// node-siden og krever tegn-for-tegn likhet for den speilede halvparten.
//
// #1858 og #1882: fem koder sto en periode med app-egen tekst fordi webbens
// strenger navnga et antall spillere eller flighter som bare stemte for noen
// formater. Webben har nå adoptert appens setninger for alle fem, så de
// speiles igjen — én tekst per feil, på begge flater, og ingen avviks-liste å
// holde i hodet.
//
// **Switchen har ingen `default`.** Det er hele poenget: en ny feilkode i
// `CreateGameFailure` gjør `tsc` rød her til noen har skrevet setningen. Ingen
// feil kan snike seg ut som `undefined`.
import { MODE_LABELS } from '../../../../lib/scoring/modes/types';
import type { CreateGameFailure } from '../data/createGame';
import { guestHasAccount } from './guestCopy';
import { PROFILE_TEXT } from './profileCopy';
import { OFFLINE_NOTE } from './rosterCopy';

export function describeCreateGameFailure(error: CreateGameFailure, guestName = 'En av gjestene'): string {
  switch (error) {
    // ── Speilet fra wizard.errors.* ────────────────────────────────────────
    case 'name_required':
      return 'Spillet må ha et navn.';
    case 'course_required':
      return 'Velg en bane.';
    case 'tee_required':
      return 'Velg en tee-boks.';
    case 'bad_allowance':
      return 'HCP-andelen må være et helt tall mellom 0 og 100.';
    case 'bad_min_tee_shots':
      return 'Velg et antall utslag som går opp på 18 hull for laget.';
    case 'duplicate_player':
      return 'Samme spiller kan ikke velges flere ganger.';
    case 'mode_required':
      return 'Du må velge en spillform før du kan publisere spillet.';
    case 'unsupported_mode_size_combo':
      return 'Den valgte lagstørrelsen er ikke støttet for denne spillformen ennå.';
    case 'mode_locked_after_publish':
      return 'Spillformen kan ikke endres etter at spillet er publisert. Slett spillet og opprett et nytt hvis du vil bytte spillform.';
    case 'invalid_game_mode':
      return 'Den valgte spillformen er ikke tilgjengelig. Velg en annen spillform og prøv igjen.';
    case 'bad_registration_mode':
      return 'Valget for hvem som kan melde seg på er ugyldig. Sett det på nytt under «Hvem kan melde seg på?».';
    case 'bad_registration_type':
      return 'Typen påmelding er ugyldig. Velg «Individuelt» eller «Lag».';
    case 'team_registration_unsupported_mode':
      return 'Lagpåmelding funker ikke med dette formatet. Velg «Individuelt», eller bytt til et format som spilles i lag.';

    // #2482: «Plasser og frist». Appen setter feltene på «Klar?» fra #3097 PR 2.
    case 'bad_registration_cap':
      return 'Antall plasser passer ikke med formatet. Sett et nytt tall under «Plasser og frist».';
    case 'bad_signup_deadline':
      return 'Påmeldingsfristen er ugyldig. Velg dato og klokkeslett på nytt.';
    case 'signup_deadline_after_tee_off':
      return 'Påmeldingsfristen må være før tee-off.';
    case 'signup_deadline_passed':
      return 'Påmeldingsfristen har gått ut. Velg et nytt tidspunkt, eller fjern fristen.';
    // Rediger-eneste (U12): appen har ingen rediger-flyt, så denne nås aldri
    // herfra. Webbens tekst har et spillertall-plural appen ikke kan fylle ut
    // uten parameteren, så den speiles ikke ordrett.
    case 'registration_cap_below_held':
      return 'Antall plasser kan ikke settes lavere enn antallet som alt er med.';
    case 'tee_off_required':
      return 'Tee-off-tidspunkt er påkrevd.';
    case 'tee_off_in_past':
      return 'Tee-off kan ikke være i fortiden. Velg et tidspunkt fra nå av.';
    case 'bad_side_ld_count':
      return 'Lengste drive kan spilles på 0, 1 eller 2 hull.';
    case 'bad_side_ctp_count':
      return 'Nærmest pinnen kan spilles på 0, 1 eller 2 hull.';
    case 'bad_side_ld_holes':
      return 'Lengste drive må spilles på et hull som er med i runden, og ikke på samme hull to ganger.';
    case 'bad_side_ctp_holes':
      return 'Nærmest pinnen må spilles på et hull som er med i runden, og ikke på samme hull to ganger.';
    case 'db_game':
      return 'Klarte ikke å lagre spillet. Prøv igjen om litt.';
    case 'db_players':
      return 'Klarte ikke å lagre spillerne. Prøv igjen om litt.';
    // #3019: databasen sa nei selv om veiviseren sjekket ordene før den sendte
    // (lista har drevet fra hverandre), eller navnet er over taket på 120 tegn
    // (`GAME_NAME_MAX`).
    case 'blocked_word':
      return 'Rundenavnet, en premie eller et lagnavn har et ord som ikke er lov i Tørny. Velg et annet.';
    // #2479: et lagnavn på lagkortet utenfor 3–40 tegn (`validateTeamCardName`).
    case 'team_name_too_short':
      return 'Et lagnavn må ha minst 3 tegn.';
    case 'team_name_too_long':
      return 'Et lagnavn kan ha høyst 40 tegn.';
    // #3199: finalen må være kjent på hull 10, så stillingen kan ikke skjules.
    case 'mini_cup_hidden_standings':
      return `${MODE_LABELS.mini_cup} kan ikke spilles med «Avslør på slutten». Velg «Vis alt under runden» og prøv igjen.`;
    case 'mini_cup_shotgun':
      return `${MODE_LABELS.mini_cup} må starte på hull 1. Ta bort «Shotgun-start» og prøv igjen.`;
    // #3209
    case 'mixed_round_shotgun':
      return `${MODE_LABELS.mixed_round} må starte på hull 1. Ta bort «Shotgun-start» og prøv igjen.`;
    case 'mixed_round_setup_unreadable':
      return 'Tørny kjenner ikke oppsettet på denne runden, så den ble ikke lagret.';
    case 'text_too_long':
      return 'Rundenavnet er for langt. Bruk høyst 120 tegn.';

    // #1858 og #1882: speilet igjen — webben sluttet å navngi ett format i
    // disse fem.
    case 'bad_team':
      return 'Alle spillerne må ha et lag før du publiserer.';
    case 'team_balance':
      return 'Lagene er ikke jevne. Fordel spillerne likt før du publiserer.';
    case 'too_many_players_for_mode':
      return 'Du har valgt flere spillere enn formatet tar. Ta bort noen før du publiserer.';
    case 'bad_flight':
      return 'Alle spillerne må ha en flight før du publiserer.';
    case 'min_players_for_mode':
      return 'Formatet trenger flere spillere. Legg til noen før du publiserer.';
    // #3097: gjestesperren (#2570), som nettets publisering.
    case 'only_guests':
      return 'Runden har bare gjester, og de kan ikke logge inn. Legg til deg selv eller en spiller med konto før du publiserer.';

    // ── App-egne koder ────────────────────────────────────────────────────
    case 'not_authenticated':
      return 'Du er ikke logget inn lenger. Logg inn på nytt.';
    case 'unsupported_mode':
      return 'Dette formatet opprettes på nettsiden ennå.';
    case 'db_format':
      return 'Fikk ikke sjekket formatet. Sjekk nettet og prøv igjen.';
    // #1954 D2: skrivingen eller format-sjekken kom aldri fram (også tidstaket).
    case 'offline':
      return OFFLINE_NOTE;
    // #1954 D2: et nytt trykk fant runden fra forrige forsøk, alt startet.
    case 'already_started':
      // En startet runde står øverst på Hjem («Pågår nå»), ikke under «Mine spill».
      return 'Runden er alt opprettet, og den har startet. Du finner den på forsiden under «Pågår nå».';
    case 'rls_denied':
      return 'Du har ikke lov til å opprette dette spillet.';
    case 'no_rows':
      return 'Spillet ble ikke lagret. Prøv igjen.';
    // Den ene meldingen som ikke bare sier «prøv igjen»: games-raden kan stå
    // igjen i databasen. Et nytt forsøk fra samme veiviser lager ikke en runde
    // til (samme runde-id, #1954 D2), men arrangøren skal vite at den finnes.
    // #3097: gjesteradene ble ikke skrevet. Runden er rullet tilbake, så et nytt
    // trykk lager ikke en runde til.
    case 'db_guests':
      return 'Klarte ikke å lagre gjestene. Prøv igjen om litt.';
    case 'not_guest':
      return `${guestHasAccount(guestName)} Ta gjesten ut, og legg til personen som spiller.`;
    case 'orphan_game':
      return 'Spillerne ble ikke lagret, og vi fikk ikke ryddet bort spillet. Se om det ligger under «Mine spill» — da kan du slette det og prøve på nytt.';
  }
}

/**
 * Knappen som står under de to «det gjøres på nettsiden»-tekstene i
 * veiviseren (#1891): en tom format-liste (`FormatStep`) og
 * `unsupported_mode` etter et publiseringsforsøk (`SummaryStep`).
 *
 * Etiketten og stien bor sammen her fordi begge stedene skal ende på SAMME
 * side. Webbens `/opprett-spill` er den åpne veiviseren — ikke Sekretariatets
 * admin-flate — så den gater riktig for en vanlig arrangør.
 */
export const CREATE_ON_WEB_LABEL = 'Opprett på nettsiden';
export const CREATE_ON_WEB_PATH = '/opprett-spill';

/**
 * Peker denne feilen til webbens veiviser?
 *
 * Bare den ene: `unsupported_mode` betyr at formatet FINNES, men at appen
 * ikke har flaten for det ennå. De andre kodene løses i appen (velg færre
 * spillere, gi laget et navn) eller ikke i det hele tatt (`rls_denied`), og en
 * knapp til nettsiden ville sendt arrangøren på en tur uten svar.
 */
export function createFailureBelongsOnWeb(error: CreateGameFailure): boolean {
  return error === 'unsupported_mode';
}

/**
 * Knappen som tar arrangøren til sitt eget profilskjema (#1979).
 *
 * Re-eksportert og ikke skrevet om: profil-rommets egen inngang heter det
 * samme, og to kopier av samme knappetekst er to steder å glemme neste gang
 * eieren vil kalle den noe annet.
 */
export const EDIT_PROFILE_LABEL = PROFILE_TEXT.editRow;

/**
 * Merknadene om uferdige profiler på siste steg (#2441, eierens valg B).
 *
 * En venn uten fullført profil stopper ikke publiseringen. Sperren står ved
 * start (`startScheduledGameCore`), så dette er merknader, ikke feil. Tekstene
 * er app-egne: webbens `wizard.ready.checklist.pendingProfiles` er et tillegg
 * til spillerraden i sjekklista, og den sier ikke at runden venter.
 */
export const PENDING_SELF_NOTE =
  'Profilen din mangler navn eller handicap. Fyll det ut før runden starter.';

/** Merknaden for de andre du har valgt, når minst én av dem venter. */
export function describePendingOthers(count: number): string {
  if (count === 1) {
    return '1 spiller har ikke fullført profilen sin ennå. Runden kan ikke starte før profilen er fullført.';
  }
  return `${count} spillere har ikke fullført profilen sin ennå. Runden kan ikke starte før alle har fylt inn navn og handicap.`;
}

/** Antall teer under en bane i banevalget: «1 tee», ellers «N teer» (#2709). */
export function describeTeeCount(count: number): string {
  return count === 1 ? '1 tee' : `${count} teer`;
}

// -----------------------------------------------------------------------------
// #2283: hull for sideturneringen (`Sidekonk-oppsett` O1 på designlerretet)
// -----------------------------------------------------------------------------

export type SideHoleCategory = 'longest_drive' | 'closest_to_pin';

const SIDE_HOLE_NAME: Record<SideHoleCategory, { lower: string; title: string }> = {
  longest_drive: { lower: 'lengste drive', title: 'Lengste drive' },
  closest_to_pin: { lower: 'nærmest pinnen', title: 'Nærmest pinnen' },
};

export const SIDE_HOLE_TEXT = {
  pick: 'Velg hull',
  later: 'Velg hull senere',
  sheetKicker: 'Sideturnering',
  close: 'Lukk',
  note: 'Velger du hull, melder flighten inn på hullet. Uten hull kårer du vinneren når runden er ferdig.',
} as const;

/** «Hull for lengste drive» med én plass, «Hull for nærmest pinnen 2» med to. */
export function sideHoleRowLabel(category: SideHoleCategory, position: number, count: number): string {
  const base = `Hull for ${SIDE_HOLE_NAME[category].lower}`;
  return count > 1 ? `${base} ${position}` : base;
}

/** «Hull 7». */
export function sideHoleValue(hole: number): string {
  return `Hull ${hole}`;
}

/** Skjermleseren på raden: «Hull for nærmest pinnen 1: hull 7» / «…: ikke valgt». */
export function sideHoleRowA11y(category: SideHoleCategory, position: number, count: number, hole: number | null): string {
  return `${sideHoleRowLabel(category, position, count)}: ${hole === null ? 'ikke valgt' : `hull ${hole}`}`;
}

/** Tittelen i arket: «Nærmest pinnen 2», eller bare «Lengste drive» med én plass. */
export function sideHoleSheetTitle(category: SideHoleCategory, position: number, count: number): string {
  const title = SIDE_HOLE_NAME[category].title;
  return count > 1 ? `${title} ${position}` : title;
}

/** Linja under tittelen i arket. */
export function sideHoleSheetIntro(category: SideHoleCategory): string {
  return category === 'closest_to_pin'
    ? 'Velg hullet der flighten melder inn hvem som lå nærmest.'
    : 'Velg hullet der flighten melder inn hvem som slo lengst.';
}
