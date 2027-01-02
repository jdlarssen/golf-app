// native/app/src/data/createGame.ts
// Native N6a (#1854): lesningene veiviseren trenger, og selve publiseringen.
//
// Ingen server action speiles. På DB-nivå ER opprettelsen to inserts, og
// autorisasjonen ligger i Postgres: `games creator insert` krever
// `created_by = auth.uid()` (0071, omskrevet 0092), `game_players creator
// insert` slipper arrangøren til, og `guard_game_players_invite_eligibility`
// (0115) håndhever hvem som kan legges til. Appen har ingen service-role og
// skal ikke få en.
//
// Fire ting bærer fila:
//
//  1. **Reglene er delt kode.** `buildGameInsertPayload` bygger `mode_config`
//     og eier alle valideringskodene; `isTeeOffInPast`,
//     `parseSideTournamentFromFormData`, `parsePrizesFromFormData` og
//     `acceptedAtForActor` er de samme funksjonene webben kaller. Det eneste
//     som er speilet her er REKKEFØLGEN og kolonnesettet.
//  2. **Trap 2 er ufravikelig.** PostgREST svarer `error == null` på en INSERT
//     som traff 0 rader. Begge skrivingene kjeder `.select('id')` og går
//     gjennom `expectAffected`. Stille suksess finnes ikke her.
//  3. **Kompenserende sletting (#737).** Feiler spiller-inserten, slettes den
//     nyopprettede games-raden — ellers står det igjen en tom, ødelagt runde i
//     arrangørens lister. Feiler SLETTINGEN også, sies det høyt
//     (`orphan_game`), aldri stille.
//  4. **Feil ≠ fravær.** «Formatet finnes ikke» og «vi fikk ikke sjekket
//     formatet» får hver sin kode. Webbens `isValidActiveGameMode` slår dem
//     sammen til `false`; midt i en opprettelse er det forskjell på «velg noe
//     annet» og «prøv igjen».
//
// **Gjestene og e-postene (#3097).** En gjesterad stoppes av 0115 for en
// innlogget klient, så gjestene tas ut av innlegget over og skrives av ruta
// `POST /api/games/{id}/guest-players` (`data/guests.ts`), med service-role bak
// serverens egne sjekker. Feiler den, rulles runden tilbake som når
// spiller-innlegget feiler. E-postene fra «E-post» på spillersteget sendes etter
// gjestene, gjennom den samme ruta som «Styr spillere» bruker
// (`inviteToGame.ts`), best-effort som på nettet.
//
// Skriving krever nett — opprettelsen går aldri i sync-køen (samme v1-valg som
// valg-skrivene i #1832). Skjermen gater på nett før den kaller hit.
//
// **Varslene etter opprettelsen er serverens (#2215).** Opprettelsen blir her,
// under RLS og med kompensering. Men `invite`-varselet til hver spiller er
// `server-only` (`notify()`, push, e-post), så etter en vellykket publisering
// ber appen `POST /api/games/{id}/invite-roster` sende dem. Ruta hopper over
// arrangøren, gjester, trukne og alle som alt har fått `invite` for runden, så
// et nytt forsøk dobler ingenting. Varslene er best-effort, som på webben: en
// feil logges, og publiseringen står.
import { acceptedAtForActor } from '../../../../lib/games/participantAcceptance';
import { guestOnlyRoster } from '../../../../lib/games/guestOnlyRoster';
import { parseInviteEmailList } from '../../../../lib/games/inviteEmail';
import {
  isTeeOffInPast,
  parsePrizesFromFormData,
  resolveTeeOffForSave,
  signupDeadlineAfterTeeOff,
  signupDeadlinePassed,
  teeOffZoneFromForm,
  type GameValidationErrorCode,
} from '../../../../lib/games/gamePayload';
import { holeColumns } from '../../../../lib/games/holeChoice';
import { parseSideTournamentFromFormData } from '../../../../lib/games/sideTournamentPayload';
import { stampNewGameModeConfig } from '../../../../lib/games/modeConfigEdit';
import { isMatchplayFamily } from '../../../../lib/scoring/modes/types';
import { teeChoiceToDb } from '../../../../lib/games/teeChoice';
import { teeBoxRatingsOf, type TeeBoxRatings } from '../../../../lib/games/teeRating';
import { isTeeColor, type TeeColor } from '../../../../lib/courses/teeColors';
import { textGuardError, type TextGuardError } from '../../../../lib/moderation/textGuardError';
import {
  expectAffected,
  NoRowsAffectedError,
} from '../../../../lib/supabase/affectedRows';
import { isAppSupportedMode } from '../lib/appFormats';
import { asSharedFormData } from '../lib/wizardFormData';
import { buildDraftPayload, type GameDraft } from '../lib/wizardPayload';
import { currentDeviceUserId, supabase } from '../supabase';
import type { Database } from '../../../../lib/database.types';
import { BEST_EFFORT_WAIT_MS, bestEffortCall } from './bestEffortCall';
import { addGuestRows } from './guests';
import { inviteToGame } from './inviteToGame';
import { isNetworkFailureMessage, unlessNetwork } from './timedFetch';

// -----------------------------------------------------------------------------
// Lesninger — kandidater, baner og teer
// -----------------------------------------------------------------------------

/** En spiller arrangøren kan legge til i runden. */
export interface RosterCandidate {
  id: string;
  name: string;
  nickname: string | null;
  hcpIndex: number;
  /**
   * Rå `users.gender` — DB-enumen `'mens' | 'ladies'` (0036), eller null.
   *
   * ⚠️ IKKE veiviserens `'M' | 'D' | 'J'`-alfabet. Oversettelsen skjer i
   * `defaultTeeGender` (`lib/teeChoice.ts`), som kaller den delte
   * `playerGenderDefault`. Sammenlign aldri dette feltet mot `'D'` — det er
   * alltid usant, og hver kvinne ville stille fått herretee og dermed feil
   * banehandicap.
   */
  gender: string | null;
  /**
   * Rå `users.level` — DB-enumen `player_level` (`junior | normal | senior`).
   *
   * Leses fordi `playerGenderDefault` lar `'junior'` slå kjønnet: en junior
   * skal starte på juniortee i BEGGE flater. Uten kolonnen fikk en junior
   * herretee i appen og juniortee på nettsiden — samme spiller, to sett.
   */
  level: string | null;
  /** Profilen er ikke fullført. Stopper starten, ikke publiseringen (#2441). */
  pending: boolean;
  /**
   * #3097: en gjest laget med «+ Gjest» i denne veiviseren. `roster_candidates`
   * gir aldri gjester, så bare veiviseren setter den.
   */
  isGuest?: boolean;
}

/**
 * Spillerne arrangøren kan velge blant.
 *
 * **Lista er webbens union nå (#1919 del B).** Fram til 0181 leste appen `users`
 * rett under RLS, og SELECT-policyen (0092) gir egen rad ∨ admin ∨ delt spill —
 * altså MEDSPILLERE. En venn du aldri hadde spilt med var rett og slett ikke
 * navnlesbar fra telefonen, mens nettsiden viste hele unionen. Nå spør vi
 * `public.roster_candidates`, som kaller `is_invite_eligible` (0115) — den
 * SAMME funksjonen BEFORE INSERT-triggeren håndhever med. Derfor er hver
 * kandidat lista viser per konstruksjon en kandidat innlegget slipper gjennom.
 *
 * ⚠️ **Funksjonen tar ingen bruker-id.** Kalleren er `auth.uid()` server-side,
 * så det finnes ingen id å bytte ut. `gameId` er valgfri og brukes KUN til
 * klubb-grenen — og slås bare opp når runden er din egen. Veiviseren har ingen
 * runde ennå og sender derfor ingenting; da er svaret venner ∪ medspillere.
 *
 * Gjester, slettede kontoer (#1012) og deg selv filtreres server-side. En gjest
 * legges til med «+ Gjest» i stedet (#3097, `data/guests.ts`): raden må inn via
 * service-role (0115 blokkerer klient-inserten), så den skrives av en rute.
 *
 * @param gameId runden lista skal gjelde for, når det finnes en. Gir klubb-
 *   grenen; utelates fra veiviseren.
 * @throws {Error} når spørringen feiler. Tom liste er et gyldig svar (en ny
 *   bruker uten nettverk) og betyr «du kan opprette en runde med bare deg
 *   selv» — ikke det samme som en feilet henting.
 */
export async function fetchRosterCandidates(
  gameId?: string,
): Promise<RosterCandidate[]> {
  // `p_game_id` er valgfri i signaturen, så `undefined` utelater argumentet og
  // lar SQL-defaulten (null) stå — veiviseren sender ingenting.
  //
  // Ingen `.returns<T>()`: funksjonens returtype står i `lib/database.types.ts`,
  // så radene er alt typet. Et håndskrevet type-argument her ville vært en andre
  // sannhet om den samme signaturen.
  const { data, error } = await supabase.rpc('roster_candidates', {
    p_game_id: gameId,
  });

  if (error) throw new Error(`fetchRosterCandidates: ${error.message}`);

  return (data ?? [])
    .map((row) => ({
      id: row.id,
      name: row.name,
      nickname: row.nickname,
      hcpIndex: Number(row.hcp_index),
      gender: row.gender,
      level: row.level,
      pending: row.profile_completed_at === null,
    }));
}

/** En tee-boks med hvilke tee-kjønn den faktisk har rating for. */
export interface TeeOption {
  id: string;
  name: string;
  /** #3097 PR 4: fargen på prikken (`tee_boxes.color`, #2277), `null` uten. */
  color: TeeColor | null;
  hasMens: boolean;
  hasLadies: boolean;
  hasJuniors: boolean;
  /**
   * #3097 PR 5: de ni tallene (slope, CR og par per kategori), til kategoriarket
   * på spillersteget. Valgfri: en tee bygget for hånd (tester, «Legg til tee»)
   * har dem ikke, og arket viser da bare kategoriene.
   */
  ratings?: TeeBoxRatings;
}

export interface CourseOption {
  id: string;
  name: string;
  /** #3097 PR 4: 9 hull som spilles to ganger («9 hull» på kortet, som nettet). */
  nineHoles?: boolean;
  tees: TeeOption[];
}

interface TeeBoxRow {
  id: string;
  name: string;
  color: string | null;
  archived_at: string | null;
  slope_mens: number | null;
  course_rating_mens: number | null;
  par_total_mens: number | null;
  slope_ladies: number | null;
  course_rating_ladies: number | null;
  par_total_ladies: number | null;
  slope_juniors: number | null;
  course_rating_juniors: number | null;
  par_total_juniors: number | null;
}

interface CourseRow {
  id: string;
  name: string;
  nine_holes: boolean;
  tee_boxes: TeeBoxRow[] | null;
}

const COURSE_SELECT =
  'id, name, nine_holes, tee_boxes(id, name, color, archived_at, slope_mens, course_rating_mens, par_total_mens, slope_ladies, course_rating_ladies, par_total_ladies, slope_juniors, course_rating_juniors, par_total_juniors)';

/**
 * Alle baner med teene sine, sortert på navn.
 *
 * `courses` og `tee_boxes` er åpne lesinger (`using (true)`, 0002:53-61).
 *
 * To ting speiles fra webbens `getNewGameFormData`:
 *  - **arkiv-filteret gjøres i JS.** `courses` har ingen arkiv-kolonne; kun
 *    `tee_boxes.archived_at` finnes, og webben filtrerer den etter hentingen
 *    (`newGameFormData.ts:104`) fordi filteret må gjelde den nøstede raden,
 *    ikke banen.
 *  - **tee-kjønn utledes.** En kategori er tilgjengelig først når slope,
 *    course rating OG par alle er satt — mangler ett av dem, kan ikke
 *    banehandicapet regnes ut for den spilleren.
 *
 * @throws {Error} når spørringen feiler.
 */
export async function fetchCourses(): Promise<CourseOption[]> {
  const { data, error } = await supabase
    .from('courses')
    .select(COURSE_SELECT)
    .order('name', { ascending: true })
    .returns<CourseRow[]>();

  if (error) throw new Error(`fetchCourses: ${error.message}`);

  return (data ?? []).map((course) => ({
    id: course.id,
    name: course.name,
    nineHoles: course.nine_holes,
    tees: toTeeOptions(course.tee_boxes),
  }));
}

/** De aktive teene på en bane, med kategoriene de rater, sortert på navn. */
function toTeeOptions(rows: TeeBoxRow[] | null): TeeOption[] {
  return (rows ?? [])
    .filter((tee) => tee.archived_at === null)
    .map((tee) => ({
      id: tee.id,
      name: tee.name,
      color: isTeeColor(tee.color) ? tee.color : null,
      ratings: teeBoxRatingsOf(tee),
      hasMens:
        tee.slope_mens !== null &&
        tee.course_rating_mens !== null &&
        tee.par_total_mens !== null,
      hasLadies:
        tee.slope_ladies !== null &&
        tee.course_rating_ladies !== null &&
        tee.par_total_ladies !== null,
      hasJuniors:
        tee.slope_juniors !== null &&
        tee.course_rating_juniors !== null &&
        tee.par_total_juniors !== null,
    }))
    .sort((a, b) => a.name.localeCompare(b.name, 'no'));
}

/**
 * #3105: teene på én bane, til tee-tegnet under «Styr spillere». Samme åpne
 * lesing og samme filter som `fetchCourses`.
 *
 * @throws {Error} når spørringen feiler.
 */
export async function fetchCourseTees(courseId: string): Promise<TeeOption[]> {
  const { data, error } = await supabase
    .from('courses')
    .select(COURSE_SELECT)
    .eq('id', courseId)
    .maybeSingle<CourseRow>();

  if (error) throw new Error(`fetchCourseTees: ${error.message}`);
  return toTeeOptions(data?.tee_boxes ?? null);
}

// -----------------------------------------------------------------------------
// Publisering
// -----------------------------------------------------------------------------

/**
 * Hvorfor en opprettelse ikke gikk gjennom.
 *
 * Halve unionen er webbens egne valideringskoder fra den delte byggeren — de
 * kommer gratis og skal ikke speiles. Resten er kodene selve skrivingen kan gi.
 *
 * Skillet som betyr noe på parkeringsplassen: `rls_denied` og
 * `unsupported_mode` er ENDELIGE («det får du ikke lov til / velg noe annet»),
 * mens `db_game`, `db_players` og `db_format` er «prøv igjen når nettet er
 * tilbake». `orphan_game` er sin egen kategori — spillet KAN finnes i DB.
 */
export type CreateGameFailure =
  | GameValidationErrorCode
  | 'not_authenticated'
  /** Formatet finnes, men appen har ingen skjermer for det. */
  | 'unsupported_mode'
  /** Formatet finnes ikke i `formats`, eller er slått av av admin. */
  | 'invalid_game_mode'
  /** Vi fikk ikke SJEKKET formatet. Ikke det samme som at det er ugyldig. */
  | 'db_format'
  /** Skrivingen eller sjekken nådde ikke fram: nettet (#1954 D2). */
  | 'offline'
  /**
   * Et nytt forsøk fant runden fra et tidligere forsøk, men den står ikke
   * lenger som planlagt (startet). Ikke suksess: utkastet kan være endret.
   */
  | 'already_started'
  | 'tee_off_required'
  | 'tee_off_in_past'
  | 'bad_side_ld_count'
  | 'bad_side_ctp_count'
  | 'bad_side_ld_holes'
  | 'bad_side_ctp_holes'
  | 'rls_denied'
  | 'no_rows'
  | 'db_game'
  | 'db_players'
  /** Spiller-inserten feilet OG kompensasjonen feilet. Raden kan stå igjen. */
  | 'orphan_game'
  /**
   * #2570: alle på lista er gjester, og ingen e-post er invitert. Ingen kan
   * logge inn og føre slag. Stavet som webbens kode (`wizard.errors.only_guests`).
   */
  | 'only_guests'
  /** #3097: gjesteradene ble ikke skrevet, og runden er rullet tilbake. */
  | 'db_guests'
  /** #3199: en gjest er ikke gjest lenger. Runden er rullet tilbake. */
  | 'not_guest'
  /**
   * #3019: databasen sa nei til rundenavnet eller en premie (ordfilteret i 0259),
   * eller navnet er over taket (`GAME_NAME_MAX`). Stavet som webbens koder.
   */
  | TextGuardError;

/**
 * #3199: the e-mail invitations that did not go out. The addresses are for the
 * receipt only: never in a log, and never in a link.
 */
export type EmailInviteProblems = {
  /** How many the server said went out. An address with an account is on the roster, and not counted. */
  sent: number;
  /** The invitation did not go out. */
  refused: string[];
  /** No answer: nobody knows whether it went out. */
  unknown: string[];
};

export type CreateGameResult =
  /** `emailInvites` is there only when an invitation did not go out for sure. */
  | { ok: true; gameId: string; emailInvites?: EmailInviteProblems }
  | { ok: false; error: CreateGameFailure };

/**
 * `message` er den rå feilteksten fra skrivingen. Er det en nettfeil (også
 * tidstaket, #1954 D2), blir «prøv igjen om litt»-kodene til nett-linja: det
 * er nettet, ikke serveren.
 */
const failed = (error: CreateGameFailure, message?: string): CreateGameResult => ({
  ok: false,
  error: error === 'db_game' || error === 'db_players' ? unlessNetwork(error, message) : error,
});

/** PostgRESTs kode for «insufficient_privilege» — RLS avviste raden. */
const RLS_DENIED_CODE = '42501';

/** Postgres' kode for «unique_violation». */
const UNIQUE_VIOLATION_CODE = '23505';

/**
 * #1954 D2: raden finnes alt, under akkurat denne primærnøkkelen. Med en id
 * veiviseren selv laget ({@link newGameId}) betyr det at et tidligere forsøk
 * lagret den, men at svaret aldri kom fram. Andre unike regler (`short_id`)
 * er fortsatt ekte feil.
 */
function isOwnEarlierWrite(
  error: { message: string; code?: string } | null,
  constraint: 'games_pkey',
): boolean {
  return error?.code === UNIQUE_VIOLATION_CODE && error.message.includes(`"${constraint}"`);
}

/**
 * En ny runde-id, laget på telefonen (#1954 D2).
 *
 * Veiviseren lager den én gang og sender den med hvert forsøk. Når innsettingen
 * når tidstaket etter at serveren faktisk lagret, treffer neste forsøk den
 * samme raden i stedet for å lage runde nummer to. uuid v4 fra
 * `crypto.getRandomValues`, som `react-native-get-random-values` gir Hermes
 * (`index.ts`). `crypto.randomUUID` finnes ikke der.
 */
export function newGameId(): string {
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  bytes[6] = (bytes[6]! & 0x0f) | 0x40;
  bytes[8] = (bytes[8]! & 0x3f) | 0x80;
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

/**
 * Les svaret på en skriving og gi den ene sannheten tilbake: traff den rader?
 *
 * Tre utfall må skilles, og hvert av dem har sin egen norske setning:
 * nektet (RLS), noe gikk galt (prøv igjen), og — den lumske — «ingen feil, men
 * heller ingen rad». `expectAffected` er husets vakt mot den siste.
 */
function readWriteResult<T>(
  result: { data: T[] | null; error: { message: string; code?: string } | null },
  context: string,
):
  | { ok: true; rows: T[] }
  | { ok: false; error: 'rls_denied' | 'no_rows' | 'db_error' | TextGuardError; message?: string } {
  // #3019: vakttriggerne i 0259 svarer med en kode i meldingen. Den blir en egen
  // kode her, så skjermen aldri viser Postgres-teksten.
  const guard = textGuardError(result.error);
  if (guard) return { ok: false, error: guard };
  if (result.error) {
    return {
      ok: false,
      error: result.error.code === RLS_DENIED_CODE ? 'rls_denied' : 'db_error',
      message: result.error.message,
    };
  }
  try {
    // Feilgrenen er alt tatt over, så bare 0-rads-kastet kan fyre her.
    return { ok: true, rows: expectAffected({ data: result.data, error: null }, context) };
  } catch (err: unknown) {
    if (err instanceof NoRowsAffectedError) return { ok: false, error: 'no_rows' };
    return { ok: false, error: 'db_error' };
  }
}

/**
 * Slå opp at formatet finnes og er aktivt, rett før skrivingen.
 *
 * Webbens `isValidActiveGameMode` erstatter den droppede
 * `games_mode_check`-CHECK-en fra 0047. Den leser med service-role; appen leser
 * samme tabell under RLS (SELECT-policyen slipper innloggede til) og deler
 * feilgrenen fra fraværs-grenen — se `db_format`.
 *
 * @returns feilkoden, eller `null` når formatet er gyldig.
 */
async function refuseUnlessModeIsActive(
  slug: string,
): Promise<'invalid_game_mode' | 'db_format' | 'offline' | null> {
  const { data, error } = await supabase
    .from('formats')
    .select('slug')
    // #1954 D2: bak en knapp; ett tidstak, ikke fire (postgrest prøver en GET
    // med nettfeil på nytt etter 1 + 2 + 4 s).
    .retry(false)
    .eq('slug', slug)
    .eq('is_active', true)
    .maybeSingle<{ slug: string }>();

  // #1954 D2: en nettfeil er nettet, ikke «fikk ikke sjekket formatet».
  if (error) return isNetworkFailureMessage(error.message) ? 'offline' : 'db_format';
  return data ? null : 'invalid_game_mode';
}

/**
 * #3198: har banen ni hull? «Siste ni» finnes ikke der, og det avgjøres mot databasen,
 * som nettets `postedNineHoles`: utkastet alene skal ikke kunne lagre de samme ni en gang til.
 * Bare «Siste ni» trenger svaret, så alle andre runder koster ingen lesing.
 */
async function courseIsNineHoles(
  draft: GameDraft,
): Promise<{ value: boolean; error?: undefined } | { value?: undefined; error: string }> {
  if (draft.holeChoice !== 'back9' || !draft.courseId) return { value: false };
  const { data, error } = await supabase
    .from('courses')
    .select('nine_holes')
    // #1954 D2: bak en knapp; ett tidstak, ikke fire.
    .retry(false)
    .eq('id', draft.courseId)
    .maybeSingle();
  if (error) {
    console.error('[publishGame] banen lot seg ikke lese', error);
    return { error: error.message };
  }
  return { value: data?.nine_holes === true };
}

/** Står egen runde med denne id-en, men ikke lenger som planlagt? Lesefeil = nei. */
async function ownRoundHasMovedOn(gameId: string): Promise<boolean> {
  const { data, error } = await supabase
    .from('games')
    .select('status')
    .retry(false)
    .eq('id', gameId)
    .maybeSingle<{ status: string }>();
  return !error && data != null && data.status !== 'scheduled';
}

/** Spiller-raden publiseringen skriver, både første gang og ved et nytt forsøk. */
type PlayerRow = Database['public']['Tables']['game_players']['Insert'] & { user_id: string };

/**
 * Spillerne i en runde et tidligere forsøk lagret (#1954 D2, gjennomgangen av
 * #2622): de som er tatt ut av utkastet siden, slettes, og de i utkastet
 * skrives inn eller over. Ingen er varslet ennå (`inviteRoster` kjører først
 * etter et vellykket forsøk), så ingen bekreftelse går tapt.
 */
async function replacePlayers(
  gameId: string,
  playerRows: PlayerRow[],
  keepIds: readonly string[],
): Promise<ReturnType<typeof readWriteResult<{ user_id: string }>>> {
  // #3097: gjestene står i `keepIds`, men ikke i `playerRows`: ruta skriver dem.
  const keep = keepIds.join(',');
  const removed = await supabase
    .from('game_players')
    .delete()
    .eq('game_id', gameId)
    .not('user_id', 'in', `(${keep})`)
    .select('user_id');
  // 0 rader er riktig her (ingen ble tatt ut), så bare feilen leses.
  if (removed.error) return { ok: false, error: 'db_error', message: removed.error.message };
  if (playerRows.length === 0) return { ok: true, rows: [] };
  return readWriteResult(
    await supabase
      .from('game_players')
      .upsert(playerRows, { onConflict: 'game_id,user_id' })
      .select('user_id'),
    'publishGame(game_players, nytt forsøk)',
  );
}

/**
 * Et nytt forsøk på en runde som nå er uten spillere (#2753): fjern dem et
 * tidligere forsøk lagret. 0 rader er riktig når det ikke fantes noen.
 */
async function clearPlayers(
  gameId: string,
): Promise<{ ok: true } | { ok: false; error: 'db_error'; message: string }> {
  const removed = await supabase.from('game_players').delete().eq('game_id', gameId).select('user_id');
  if (removed.error) return { ok: false, error: 'db_error', message: removed.error.message };
  return { ok: true };
}

/**
 * Opprett og publiser runden.
 *
 * Rekkefølgen er webbens `createGameInternal`, steg for steg:
 *
 *  1. innlogget?
 *  2. delt payload-bygging (`buildGameInsertPayload` med `'publish'`)
 *  3. formatet er støttet i appen, og aktivt i DB
 *  4. tee-off finnes, er lesbar og ikke i fortiden
 *  5. sideturneringens tellere er 0–2
 *  6. INSERT `games` (status `'scheduled'`, `created_by` = deg)
 *  7. INSERT `game_players` for spillerne med konto
 *  8. gjesteradene via ruta (#3097)
 *  9. feiler 7 eller 8 → slett games-raden igjen
 * 10. e-postene fra spillersteget (best-effort, #3097)
 * 11. be ruta sende `invite`-varslene (best-effort, #2215)
 *
 * En venn uten fullført profil stopper ikke publiseringen (#2441). Sperren står
 * ved start: `startScheduledGameCore`, bak ruta `POST /api/games/{id}/start`.
 *
 * Knappen låses av skjermen mens dette står på, så et dobbelttrykk lager ikke
 * to runder. Et nytt forsøk etter en feil gjør det heller ikke (#1954 D2):
 * `gameId` er den samme for hvert forsøk fra samme veiviser. Har et tidligere
 * forsøk lagret runden (eller spillerne) uten at svaret kom fram, svarer
 * databasen 23505 på primærnøkkelen, og publiseringen fortsetter derfra.
 *
 * @param gameId id-en runden skal få, fra {@link newGameId}. Veiviseren holder
 *   den fast; utelatt lages en ny.
 */
export async function publishGame(
  draft: GameDraft,
  gameId: string = newGameId(),
): Promise<CreateGameResult> {
  const userId = await currentDeviceUserId();
  // #3044: innloggingen er ikke fornyet. Det er nettet, ikke en utlogging.
  if (!userId) return failed('offline');

  // Appens egen gate står FØRST, foran den delte byggeren. Et format appen ikke
  // har skjermer for, skal svare «dette opprettes på nettsiden ennå» — ikke
  // `bad_team` fordi validatoren for et format vi uansett ikke kan spille,
  // savnet en lagtildeling veiviseren aldri viste.
  if (!isAppSupportedMode(draft.gameMode)) return failed('unsupported_mode');

  const nineHoles = await courseIsNineHoles(draft);
  if (nineHoles.error !== undefined) return failed('db_game', nineHoles.error);
  const { form, payload } = buildDraftPayload(draft, nineHoles.value);
  if (payload.errorCode) return failed(payload.errorCode);

  // #3097: gjestene i utkastet, og e-postene som sendes. Samme sperre som nettets
  // publisering (#2570): bare gjester og ingen e-post betyr at ingen kan føre slag.
  const guestIds = new Set(draft.players.filter((p) => p.isGuest).map((p) => p.userId));
  const inviteEmails = parseInviteEmailList(draft.inviteEmails ?? []);
  if (
    guestOnlyRoster({
      playerIds: payload.players.map((p) => p.user_id),
      guestIds,
      inviteEmailCount: inviteEmails.length,
    }) === 'block'
  ) {
    return failed('only_guests');
  }

  const modeProblem = await refuseUnlessModeIsActive(payload.game_mode);
  if (modeProblem) return failed(modeProblem);

  // Tee-off er alt et absolutt tidspunkt (`teeOffInstant` på pickerens Date).
  // Appen kaller MED VILJE ikke webbens `parseOsloDateTimeLocal`: den avgjør
  // sommer-/vintertid ved å streng-sammenligne `Intl`-utdata mot `'GMT+2'`, og
  // den sammenligningen holder ikke under Hermes. Resultatet var en tee-off
  // lagret én time feil — se `teeOffInstant` for hele historien.
  //
  // #3097 PR 4: «Nå» går gjennom nettets egen regel (`resolveTeeOffForSave`):
  // tiden er publiseringsøyeblikket, så tiden på stegene etter kan aldri gjøre
  // den passert. Runden er planlagt med tee-off nå, og starter av seg selv som
  // en «Nå»-runde fra nettet.
  // #3099: telefonens sone, sjekket av den delte regelen (ugyldig eller tom
  // gir Oslo). Runden beholder den.
  const timezone = teeOffZoneFromForm(asSharedFormData(form));
  const nowTeeOff = draft.teeOffNow
    ? resolveTeeOffForSave({ raw: '', now: true, mode: 'publish', zone: timezone })
    : null;
  const rawTeeOff =
    nowTeeOff?.ok === true ? (nowTeeOff.iso ?? '') : (form.get('scheduled_tee_off_at') ?? '').trim();
  if (!rawTeeOff) return failed('tee_off_required');
  const scheduledTeeOffAt = rawTeeOff;
  if (Number.isNaN(new Date(scheduledTeeOffAt).getTime())) {
    // Appen bygger strengen selv, så en ulesbar verdi er en programfeil hos
    // oss — den skal likevel ende i en melding og ikke i en krasj.
    return failed('tee_off_required');
  }
  // #902: en tee-off i fortiden får E1-auto-starten til å fyre med én gang og
  // nedtellingen til å gå negativ. 5 minutters slingringsmonn ligger i den
  // delte helperen, så «opprett runden idet den starter» går fint.
  if (isTeeOffInPast(scheduledTeeOffAt)) return failed('tee_off_in_past');

  // #3097 PR 2: fristen fra «Plasser og frist», bare der byggeren tar imot
  // påmeldingsinnstillinger (åpen påmelding og godkjenning). Samme sjekk som
  // nettets publisering (U13): fristen ligger før tee-off.
  const takesSignupSettings =
    payload.registration_mode === 'open' || payload.registration_mode === 'manual_approval';
  const signupDeadline = takesSignupSettings ? (draft.signupDeadlineAt ?? null) : null;
  if (signupDeadlineAfterTeeOff(signupDeadline, scheduledTeeOffAt)) {
    return failed('signup_deadline_after_tee_off');
  }
  // #3199: fristen kan gå ut mens arrangøren fyller ut resten.
  if (signupDeadlinePassed(signupDeadline)) return failed('signup_deadline_passed');

  const sideResult = parseSideTournamentFromFormData(asSharedFormData(form), payload.hole_range);
  if (!sideResult.ok) return failed(sideResult.errorCode);
  const side = sideResult.payload;

  // #2749: premiebordet fra veiviseren, gjennom den delte parseren: tomme slott
  // droppes, og slott formatet ikke har (pallplasser i matchplay, LD/CTP over
  // antallet hull), beskjæres her, som på nettet.
  const prizes = parsePrizesFromFormData(asSharedFormData(form), {
    hasPodium: !isMatchplayFamily(payload.game_mode),
    ldCount: side.ldCount,
    ctpCount: side.ctpCount,
  });

  const gameColumns = {
    name: payload.name,
    course_id: payload.course_id,
    tee_box_id: payload.tee_box_id,
    hcp_allowance_pct: payload.hcp_allowance_pct,
    require_peer_approval: payload.require_peer_approval,
    score_visibility: payload.score_visibility,
    game_mode: payload.game_mode,
    // #2625: a new game is stamped with the rules it is created under (best
    // ball and stableford rank on net to par), like the web wizard. At creation, or when a
    // draft switches format on the web (`editedModeConfig`); never on another edit.
    mode_config: stampNewGameModeConfig(payload.mode_config),
    registration_mode: payload.registration_mode,
    registration_type: payload.registration_type,
    let_friends_skip_gate: payload.let_friends_skip_gate,
    // #3097 PR 2: «Plasser og frist». Taket og lista kommer fra byggeren.
    registration_cap: payload.registration_cap,
    signup_deadline: signupDeadline,
    waitlist_enabled: payload.waitlist_enabled,
    // #2460: «Gjenta hver uke». Den delte byggeren gir av der runden ikke kan gjentas.
    repeat_weekly: payload.repeat_weekly,
    // #2450: «Minn gjengen på runden», fra den delte byggeren. Et eldre appbygg
    // uten feltet får kolonnens standard (på).
    evening_reminder: payload.evening_reminder,
    // #3097 PR 4: «Shotgun-start» (#2258), fra den delte byggeren.
    start_type: payload.start_type,
    // #3198: «Hull». Alle tre kolonnene: et nytt forsøk er en UPDATE, og den får
    // ingen hjelp av triggeren i 0274.
    ...holeColumns(payload.hole_range),
    // #3097 PR 5: minuttene mellom flightene (#2451). `null` for et format som
    // går ut samlet, fra den delte byggeren som nettets `actions.ts`.
    tee_interval_minutes: payload.tee_interval_minutes,
    entry_fee_kr: payload.entry_fee_kr,
    payment_link: payload.payment_link,
    prizes,
    // #2479: the teams' names, from the shared builder (teams with players only).
    team_names: payload.team_names,
    side_tournament_enabled: side.enabled,
    side_ld_count: side.ldCount,
    side_ctp_count: side.ctpCount,
    // #2283: hullet for hver plass; `null` = ingen hull valgt (som før). En
    // plass uten hull er et null-element, som `games_side_holes_valid` tillater;
    // den genererte typen (`int[]`) kjenner ikke null-elementer, derav castene.
    side_ld_holes: side.ldHoles as number[] | null,
    side_ctp_holes: side.ctpHoles as number[] | null,
    side_disabled_categories: side.disabledCategories,
    // Publisering setter 'scheduled', ikke 'active'. Runden startes for seg
    // («Start runden nå»), og banehandicapene fryses først da — derfor
    // `course_handicap: null` på spiller-radene under.
    status: 'scheduled' as const,
    scheduled_tee_off_at: scheduledTeeOffAt,
    // #3099: sonen klokka ble valgt i; settes én gang og endres ikke.
    timezone,
    created_by: userId,
    started_at: null,
    // #2753: klubben for en «Klubb-turnering». Triggeren sjekker at du er
    // medlem. Cup-kobling er web-eid; satt eksplisitt så kolonnesettet er
    // identisk med webbens insert.
    group_id: draft.groupId ?? null,
    tournament_id: null,
    tournament_match_label: null,
  };
  const gameInsert = await supabase
    .from('games')
    .insert({ id: gameId, ...gameColumns })
    // Uten `.select()` finnes det ikke noe radantall å sjekke (trap 2).
    .select('id');
  // #1954 D2: 23505 på primærnøkkelen betyr at et tidligere forsøk fra samme
  // veiviser lagret runden, men at svaret aldri kom fram. Arrangøren kan ha
  // rettet utkastet før dette trykket, så runden og spillerne bringes à jour med
  // utkastet slik det er NÅ (gjennomgangen av #2622). Bare egen, planlagt rad.
  const retry = isOwnEarlierWrite(gameInsert.error, 'games_pkey');
  const savedGame = retry
    ? readWriteResult<{ id: string }>(
        await supabase
          .from('games')
          .update(gameColumns)
          .eq('id', gameId)
          .eq('created_by', userId)
          .eq('status', 'scheduled')
          .select('id'),
        'publishGame(games, nytt forsøk)',
      )
    : readWriteResult<{ id: string }>(gameInsert, 'publishGame(games)');
  if (!savedGame.ok) {
    // Kontrollrunden på #2622: 0 rader på et nytt forsøk kan bety at runden fra
    // første forsøk alt har startet. Uten oppslaget ville «Spillet ble ikke
    // lagret» kommet igjen ved hvert trykk.
    if (retry && savedGame.error === 'no_rows' && (await ownRoundHasMovedOn(gameId))) {
      return failed('already_started');
    }
    return failed(savedGame.error === 'db_error' ? 'db_game' : savedGame.error, savedGame.message);
  }

  const rowAcceptedAt = new Date().toISOString();
  // Tee-settet leses fra UTKASTET, ikke ut av skjemaet vi selv nettopp bygde:
  // `draft.players[i].teeGender` er `TeeGenderUi`, så en feil her blir en
  // tsc-feil i stedet for en stille tilbakefall til herretee — og dermed feil
  // banehandicap for hver dame og hver junior i runden.
  //
  // Nøkkelen er bruker-id, ikke indeks: `orderedSlots` både sorterer på lag og
  // dropper spillere uten lagtildeling, så `payload.players` er verken samme
  // rekkefølge eller samme mengde som `draft.players`.
  const teeGenderByUser = new Map(
    draft.players.map((p) => [p.userId, p.teeGender] as const),
  );
  // #3105: spillerens egen tee leses fra utkastet på samme måte. `null` = rundens
  // tee, også når utkastet peker på den (webbens `formPlayerTeeBox`): da er det
  // ingen unntak å lagre. DB-triggeren `guard_game_players_tee_box` (0266) nekter
  // en tee fra en annen bane.
  const teeBoxByUser = new Map(
    draft.players.map((p) => [p.userId, p.teeBoxId ?? null] as const),
  );
  const ownTeeBoxId = (userId: string): string | null => {
    const own = teeBoxByUser.get(userId) ?? null;
    return own === payload.tee_box_id ? null : own;
  };
  const playerRows = payload.players.map((p) => ({
    game_id: gameId,
    user_id: p.user_id,
    team_number: p.team_number,
    flight_number: p.flight_number,
    tee_gender: teeChoiceToDb(teeGenderByUser.get(p.user_id) ?? 'M'),
    tee_box_id: ownTeeBoxId(p.user_id),
    // Fryses ved start, ikke ved opprettelse.
    course_handicap: null,
    // #463: din egen rad er bekreftet med én gang; de andre står «Ikke
    // bekreftet» til de selv sier ja. Regelen bor i delt kode.
    accepted_at: acceptedAtForActor(userId, p.user_id, rowAcceptedAt),
  }));

  // #3097: gjestene skrives av ruta under, ikke i innlegget her.
  const accountRows = playerRows.filter((row) => !guestIds.has(row.user_id));
  const guestRows = playerRows.filter((row) => guestIds.has(row.user_id));

  // #2753: en klubbturnering kan publiseres uten spillere. Da finnes det ingen
  // rader å skrive, og et innlegg av null rader ville lest som en feil.
  const savedPlayers =
    playerRows.length === 0
      ? retry
        ? await clearPlayers(gameId)
        : ({ ok: true } as const)
      : retry
        ? await replacePlayers(gameId, accountRows, playerRows.map((row) => row.user_id))
        : accountRows.length === 0
          ? ({ ok: true } as const)
          : readWriteResult(
              await supabase.from('game_players').insert(accountRows).select('user_id'),
              'publishGame(game_players)',
            );
  if (!savedPlayers.ok) {
    // Feiler kompensasjonen, MÅ det sies. En stille «noe gikk galt» ville
    // etterlatt arrangøren med en tom runde hen ikke vet finnes.
    if (!(await rollBack(gameId))) return failed('orphan_game');
    return failed(
      savedPlayers.error === 'db_error' ? 'db_players' : savedPlayers.error,
      savedPlayers.message,
    );
  }

  if (guestRows.length > 0) {
    const guests = await addGuestRows(
      gameId,
      guestRows.map((row) => ({
        userId: row.user_id,
        teamNumber: row.team_number,
        flightNumber: row.flight_number,
        tee: teeGenderByUser.get(row.user_id) ?? 'M',
      })),
    );
    if (!guests.ok) {
      // Ruta kan ha lagret radene uten at svaret kom fram. Slettingen tar dem
      // med (cascade), så runden står aldri halvferdig.
      if (!(await rollBack(gameId))) return failed('orphan_game');
      if (guests.reason === 'not_guest') return failed('not_guest');
      return failed(
        guests.reason === 'offline' || guests.reason === 'network' ? 'offline' : 'db_guests',
      );
    }
    // K14-1: ruta tar bare kategorien og klemmer den mot rundens tee. Gjestens
    // egen tee og kategori skrives her, som arrangøren skriver dem for alle
    // andre (RLS `game_players creator update`, 0071). Feiler det, rulles runden
    // tilbake som ved de andre feilene: arrangøren ser aldri en halvferdig runde.
    if (!(await saveGuestOwnTees(gameId, guestRows, retry))) {
      if (!(await rollBack(gameId))) return failed('orphan_game');
      return failed('db_guests');
    }
  }

  const emailInvites = await inviteByEmail(gameId, inviteEmails);
  await inviteRoster(gameId);
  // #3097 PR 4: «Nå» starter runden med en gang, som nettets spillside gjør når
  // arrangøren lander der etter publiseringen (E1). Samme rute som «Start runden
  // nå». Best-effort: feiler starten, står runden planlagt med tee-off nå, og
  // cron-sweepen starter den innen ett minutt.
  if (draft.teeOffNow) {
    await bestEffortCall(`/api/games/${encodeURIComponent(gameId)}/start`, '[publishGame start]', gameId);
  }
  return emailInvites ? { ok: true, gameId, emailInvites } : { ok: true, gameId };
}

/**
 * K14-1 (#3097 tillegg 4): skriv egen tee og kategori for gjestene som spiller
 * fra en annen tee enn runden. Ruta (`addGuestRows`) kjenner bare kategorien, og
 * klemmer den mot rundens tee; uten dette stod gjesten uten `tee_box_id` i basen,
 * og banehandicapet ble regnet fra rundens tee. Kategorien skrives med, fordi
 * ruta kan ha klemt den (en dame på en tee som ikke rater damer).
 *
 * Gjester på rundens tee har `tee_box_id: null` og trenger ingenting, bortsett fra
 * ved et nytt forsøk (se under). 0 rader er en feil (felle 2): da står gjesten med
 * feil tee.
 *
 * @returns `false` når en skriving feilet eller traff 0 rader.
 */
async function saveGuestOwnTees(
  gameId: string,
  guestRows: readonly PlayerRow[],
  retry: boolean,
): Promise<boolean> {
  for (const row of guestRows) {
    // Ved et nytt forsøk kan et tidligere forsøk ha lagret en egen tee som utkastet
    // ikke har lenger (gjesten er flyttet til rundens tee, eller banen er byttet),
    // og ruta overskriver ikke `tee_box_id`. Da skrives `null` også.
    if (!row.tee_box_id && !retry) continue;
    const saved = readWriteResult(
      await supabase
        .from('game_players')
        .update({ tee_box_id: row.tee_box_id ?? null, tee_gender: row.tee_gender })
        .eq('game_id', gameId)
        .eq('user_id', row.user_id)
        .select('user_id'),
      'publishGame(gjestens tee)',
    );
    if (!saved.ok) return false;
  }
  return true;
}

/**
 * #737: rull tilbake games-raden. Uten dette står det igjen en runde uten
 * spillere som ingen kan rydde. Arrangøren har DELETE-RLS på egne spill
 * (0071), og `game_players` cascade-ryddes av FK-en (0001).
 *
 * @returns `false` når slettingen feilet eller traff 0 rader: da kan raden stå.
 */
async function rollBack(gameId: string): Promise<boolean> {
  return readWriteResult(
    await supabase.from('games').delete().eq('id', gameId).select('id'),
    'publishGame(compensate)',
  ).ok;
}

type InviteOutcome = 'added' | 'sent' | 'refused' | 'unknown';

/**
 * E-postene fra spillersteget (#3097), etter at runden og gjestene er lagret.
 *
 * Best-effort, som `sendPublishInvites` på nettet: en adresse som feiler,
 * stopper aldri publiseringen, og skjermen venter høyst `BEST_EFFORT_WAIT_MS`.
 * Adressene går parallelt, og kallene får gå ferdig etter at vi slutter å vente.
 * Kjente kontoer settes rett på lista av ruta, ukjente får en invitasjon.
 *
 * #3199: adressene som ikke gikk ut, går tilbake til kvitteringen. Utfallet føres
 * per adresse, så én som ikke svarer, skjuler ikke svarene de andre fikk. Loggen
 * får bare antallet.
 *
 * @returns `undefined` når alle gikk ut.
 */
async function inviteByEmail(
  gameId: string,
  emails: readonly string[],
): Promise<EmailInviteProblems | undefined> {
  if (emails.length === 0) return undefined;
  // An address without an answer yet stays «unknown».
  const outcome = new Map<string, InviteOutcome>(emails.map((email) => [email, 'unknown']));
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timedOut = new Promise<void>((resolve) => {
    timer = setTimeout(resolve, BEST_EFFORT_WAIT_MS);
  });
  try {
    await Promise.race([
      Promise.allSettled(
        emails.map(async (email) => {
          const result = await inviteToGame(gameId, email);
          if (result.ok) outcome.set(email, result.kind);
          else if (!result.unclear) outcome.set(email, 'refused');
        }),
      ),
      timedOut,
    ]);
  } finally {
    clearTimeout(timer);
  }
  const withOutcome = (wanted: InviteOutcome) => emails.filter((email) => outcome.get(email) === wanted);
  const refused = withOutcome('refused');
  const unknown = withOutcome('unknown');
  if (refused.length + unknown.length === 0) return undefined;
  console.error('[publishGame] e-postinvitasjoner gikk ikke ut', gameId, {
    refused: refused.length,
    unknown: unknown.length,
  });
  return { sent: withOutcome('sent').length, refused, unknown };
}

/**
 * Be serveren sende `invite` til spillerne i en nyopprettet runde (#2215).
 *
 * Best-effort: runden ER opprettet når denne kalles, og et feilet varsel skal
 * aldri bli til en feil på skjermen. Da ville arrangøren trykket igjen og laget
 * runde nummer to. En feil logges bare, og skjermen venter aldri mer enn
 * `BEST_EFFORT_WAIT_MS` (`bestEffortCall`).
 */
async function inviteRoster(gameId: string): Promise<void> {
  await bestEffortCall(
    `/api/games/${encodeURIComponent(gameId)}/invite-roster`,
    '[publishGame] invite-roster',
    gameId,
  );
}
