// native/app/src/lib/createGameCopy.test.ts
// Paritets-porten mellom appens opprett-feilmeldinger og webbens
// `messages/no.json` → `wizard.errors.*`.
//
// Samme grep som `sideTournamentCopy.test.ts`: kilden leses fra node-siden
// (testen bundles aldri) og likheten kreves tegn for tegn. Rettes en melding på
// web uten at appen følger etter, blir CI rød i stedet for at to flater sier
// hver sin ting om samme feil.
//
// Porten er to regnskap (#1904). `FAILURE_MAP` klassifiserer hver kode i
// `CreateGameFailure` — webbens nøkkel eller `null` for app-egne — så en ny
// kode (unionen arver `GameValidationErrorCode` fra webben) gir rød `tsc` til
// noen har valgt. Og hver nøkkel under `wizard.errors` er enten vist av en kode
// eller står på `WEB_ONLY` med en begrunnelse, så en ny web-melding gir rødt
// til noen har tatt stilling til om appen skal vise den.
import source from '../../../../messages/no.json';
import type { CreateGameFailure } from '../data/createGame';
import {
  describeCreateGameFailure,
  describePendingOthers,
  describeTeeCount,
  PENDING_SELF_NOTE,
  SIDE_HOLE_TEXT,
  sideHoleRowA11y,
  sideHoleRowLabel,
  sideHoleSheetIntro,
  sideHoleSheetTitle,
  sideHoleValue,
} from './createGameCopy';

const wizardErrors = source.wizard.errors as Record<string, string>;

type WizardErrorKey = keyof typeof source.wizard.errors;

// Kartet, ikke lista, er porten: en ny kode i unionen uten rad her gir rød `tsc`.
// Verdien er webbens nøkkel appen viser ordrett, eller `null` der appen skriver
// selv fordi webben ikke har koden.
const FAILURE_MAP = {
  name_required: 'name_required',
  course_required: 'course_required',
  tee_required: 'tee_required',
  bad_allowance: 'bad_allowance',
  bad_min_tee_shots: 'bad_min_tee_shots',
  duplicate_player: 'duplicate_player',
  mode_required: 'mode_required',
  unsupported_mode_size_combo: 'unsupported_mode_size_combo',
  mode_locked_after_publish: 'mode_locked_after_publish',
  invalid_game_mode: 'invalid_game_mode',
  bad_registration_mode: 'bad_registration_mode',
  bad_registration_type: 'bad_registration_type',
  team_registration_unsupported_mode: 'team_registration_unsupported_mode',
  // #2482: appens veiviser setter ikke cap/frist ennå, men unionen er delt
  // med webben (bad_registration_cap, bad_signup_deadline,
  // signup_deadline_after_tee_off er plain strenger og speiles likt;
  // registration_cap_below_held er rediger-eneste og har et plural-parameter
  // webben fyller ut, derfor null + WEB_ONLY under).
  bad_registration_cap: 'bad_registration_cap',
  bad_signup_deadline: 'bad_signup_deadline',
  signup_deadline_after_tee_off: 'signup_deadline_after_tee_off',
  signup_deadline_passed: 'signup_deadline_passed',
  registration_cap_below_held: null,
  tee_off_required: 'tee_off_required',
  tee_off_in_past: 'tee_off_in_past',
  bad_side_ld_count: 'bad_side_ld_count',
  bad_side_ctp_count: 'bad_side_ctp_count',
  bad_side_ld_holes: 'bad_side_ld_holes',
  bad_side_ctp_holes: 'bad_side_ctp_holes',
  db_game: 'db_game',
  db_players: 'db_players',
  // #3019: ordfilteret og lengdetaket i databasen (0259).
  blocked_word: 'blocked_word',
  text_too_long: 'text_too_long',
  // #2479: lagnavnet på lagkortet.
  team_name_too_short: 'team_name_too_short',
  team_name_too_long: 'team_name_too_long',
  mini_cup_hidden_standings: 'mini_cup_hidden_standings',
  mini_cup_shotgun: 'mini_cup_shotgun',
  mixed_round_setup_unreadable: 'mixed_round_setup_unreadable',
  mixed_round_shotgun: 'mixed_round_shotgun',
  // #1858 og #1882: webbens tekster for disse fem navnga ett format under en
  // kode som fyrer for mange — nå er de format-agnostiske, og appen speiler
  // dem igjen.
  bad_team: 'bad_team',
  team_balance: 'team_balance',
  too_many_players_for_mode: 'too_many_players_for_mode',
  bad_flight: 'bad_flight',
  min_players_for_mode: 'min_players_for_mode',
  // #3097: gjestesperren, ordrett fra webbens publisering.
  only_guests: 'only_guests',
  db_guests: null,
  not_guest: null,
  not_authenticated: null,
  unsupported_mode: null,
  db_format: null,
  offline: null,
  already_started: null,
  rls_denied: null,
  no_rows: null,
  orphan_game: null,
} as const satisfies Record<CreateGameFailure, WizardErrorKey | null>;

const ALL = Object.keys(FAILURE_MAP) as CreateGameFailure[];

/** Kodene appen speiler ordrett fra webben: [kode, web-nøkkel]. */
const MIRRORED = (
  Object.entries(FAILURE_MAP) as [CreateGameFailure, WizardErrorKey | null][]
).filter((entry): entry is [CreateGameFailure, WizardErrorKey] => entry[1] !== null);

/** Nøkler under `wizard.errors` appen med vilje IKKE viser. */
const WEB_ONLY: Partial<Record<WizardErrorKey, string>> = {
  tee_missing_rating: 'ingen opprett-kode sender den; start-avslaget med samme navn speiles i rosterCopy',
  db_users: 'ingen kode på web sender den i dag',
  db_tee: 'ingen kode på web sender den i dag',
  not_editable: 'redigerings-flyten på web; appen oppretter bare',
  cup_roster_locked: 'cup-låsen i redigerings-flyten på web (#2210); appen oppretter bare',
  bundle_host_locked: 'redigerings-flyten på web (#3174); appen oppretter bare',
  finished_cup_time: 'redigerings-flyten på web (#3174); appen oppretter bare',
  unexpected: 'webbens fallback med rå kode for ukjente koder; appen har en setning per kode',
  mini_cup_setup_unreadable: 'redigerings-flyten på web (#3199); appen oppretter bare',
  knockout_setup_locked: 'redigerings-flyten på web (#3199); appen oppretter bare',
  knockout_player_twice: 'redigerings-flyten på web (#3199); appens spillerliste sier det fra `rosterCopy.ts`',
  already_created: 'webbens svar når et tidligere forsøk fra samme skjema laget runden (#3199); appens createGame har ingen slik kode',
  saved_as_draft: 'som over, når det tidligere forsøket ligger som utkast (#3199)',
  no_answer: 'webbens tapte svar (#3199); appen sier nettfeil med sin egen `offline`-tekst',
  registration_cap_below_held: '#2482: rediger-eneste (U12, `edit/actions.ts`); appen har ingen rediger-flyt og når aldri dette steget, og webbens tekst har et spillertall-plural appen ikke kan fylle ut',
};

describe('paritet med wizard.errors i messages/no.json', () => {
  it.each(MIRRORED)('%s er identisk med kilden («%s»)', (code, webKey) => {
    expect(describeCreateGameFailure(code)).toBe(wizardErrors[webKey]);
  });

  it('hver nøkkel under wizard.errors vises av en kode eller står på WEB_ONLY (#1904)', () => {
    const accounted = new Set<string>([
      ...MIRRORED.map(([, webKey]) => webKey),
      ...Object.keys(WEB_ONLY),
    ]);
    expect(Object.keys(wizardErrors).sort()).toEqual([...accounted].sort());
  });
});

describe('describeCreateGameFailure', () => {
  it('gir en ikke-tom norsk setning for hver kode', () => {
    for (const code of ALL) {
      const message = describeCreateGameFailure(code);
      expect(message.length).toBeGreaterThan(0);
      // Ingen kode skal lekke ut som identifikator på skjermen.
      expect(message).not.toContain(code);
    }
  });

  it('har unik tekst per kode — to feil skal ikke lyde likt', () => {
    const messages = ALL.map((code) => describeCreateGameFailure(code));
    expect(new Set(messages).size).toBe(messages.length);
  });

  // Den ene meldingen som ikke kan avsluttes med «prøv igjen»: games-raden kan
  // stå igjen, og et nytt forsøk ville laget runde nummer to.
  it('peker arrangøren til «Mine spill» når kompensasjonen feilet', () => {
    expect(describeCreateGameFailure('orphan_game')).toContain('Mine spill');
  });

  // #3199: et nytt forsøk med den samme gjesten får samme svar.
  it('en gjest som har fått konto: sier hvem når appen vet det, og hva du gjør', () => {
    expect(describeCreateGameFailure('not_guest')).toBe(
      'En av gjestene har trolig fått egen konto. Ta gjesten ut, og legg til personen som spiller.',
    );
    expect(describeCreateGameFailure('not_guest', 'Geir Gjest')).toBe(
      'Geir Gjest har trolig fått egen konto. Ta gjesten ut, og legg til personen som spiller.',
    );
  });

  it('skiller «du har ikke lov» fra «prøv igjen»', () => {
    expect(describeCreateGameFailure('rls_denied')).not.toContain('Prøv igjen');
    expect(describeCreateGameFailure('db_format')).toContain('prøv igjen');
  });
});

// #2441 (eierens valg B): en uferdig profil stopper ikke publiseringen, bare
// starten. Siste steg sier det som merknader. Tekstene er app-egne: webbens
// `wizard.ready.checklist.pendingProfiles` er et tillegg til spillerraden, ikke
// en merknad, og sier ikke at runden venter.
describe('merknadene om uferdige profiler (#2441)', () => {
  const notes = [PENDING_SELF_NOTE, describePendingOthers(1), describePendingOthers(3)];

  it('snakker til deg om din egen profil', () => {
    expect(PENDING_SELF_NOTE).toContain('Profilen din');
    expect(PENDING_SELF_NOTE).toContain('navn eller handicap');
  });

  it('teller de andre i entall og flertall', () => {
    expect(describePendingOthers(1)).toMatch(/^1 spiller har /);
    expect(describePendingOthers(3)).toMatch(/^3 spillere har /);
  });

  it('sier at runden ikke starter, og ingenting om publisering', () => {
    for (const note of notes) {
      expect(note).toMatch(/runden/i);
      expect(note).not.toMatch(/publiser/i);
      expect(note).not.toContain('—');
    }
  });
});

// #2709: «1 spillere mangler lag» og «1 teer» — entall når tallet er 1.
describe('tellingene i veiviseren (#2709)', () => {
  it('sier tee og teer under banen', () => {
    expect(describeTeeCount(1)).toBe('1 tee');
    expect(describeTeeCount(0)).toBe('0 teer');
    expect(describeTeeCount(4)).toBe('4 teer');
  });
});

describe('#2283: hull for sideturneringen (Sidekonk-oppsett O1)', () => {
  it('raden heter som tegningen, med nummer bare når det er to plasser', () => {
    expect(sideHoleRowLabel('longest_drive', 1, 1)).toBe('Hull for lengste drive');
    expect(sideHoleRowLabel('closest_to_pin', 2, 2)).toBe('Hull for nærmest pinnen 2');
    expect(sideHoleValue(7)).toBe('Hull 7');
    expect(SIDE_HOLE_TEXT.pick).toBe('Velg hull');
    expect(sideHoleRowA11y('closest_to_pin', 1, 2, 7)).toBe('Hull for nærmest pinnen 1: hull 7');
    expect(sideHoleRowA11y('closest_to_pin', 2, 2, null)).toBe('Hull for nærmest pinnen 2: ikke valgt');
  });

  it('arket har kicker, tittel og linje som tegningen', () => {
    expect(SIDE_HOLE_TEXT.sheetKicker).toBe('Sideturnering');
    expect(sideHoleSheetTitle('closest_to_pin', 2, 2)).toBe('Nærmest pinnen 2');
    expect(sideHoleSheetTitle('longest_drive', 1, 1)).toBe('Lengste drive');
    expect(sideHoleSheetIntro('closest_to_pin')).toBe('Velg hullet der flighten melder inn hvem som lå nærmest.');
    expect(sideHoleSheetIntro('longest_drive')).toBe('Velg hullet der flighten melder inn hvem som slo lengst.');
    expect(SIDE_HOLE_TEXT.later).toBe('Velg hull senere');
    expect(SIDE_HOLE_TEXT.note).toBe(
      'Velger du hull, melder flighten inn på hullet. Uten hull kårer du vinneren når runden er ferdig.',
    );
  });
});
