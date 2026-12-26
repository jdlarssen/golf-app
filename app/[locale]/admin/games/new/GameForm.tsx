'use client';

import { Fragment, useActionState, useId, useState, type MouseEvent, type ReactNode } from 'react';
import { rosterLoadedIdsValue } from '@/lib/games/rosterEdit';
import { keepOnReset } from '@/components/ui/keepOnReset';
import { Banner } from '@/components/ui/Banner';
import { Button, LinkButton } from '@/components/ui/Button';
import type { SideCategoryId } from '@/lib/scoring/sideTournamentConfig';
import { isScrambleFamily, isStablefordFamily, type GameMode } from '@/lib/scoring/modes/types';
import { MIN_TEE_SHOTS_FIELD, formatTracksTeeShots, type MinTeeShots } from '@/lib/games/teeShots';
import { hcpAllowanceInPlay, showsGeneralAllowanceField } from '@/lib/games/hcpAllowance';
import { defaultHcpAllowancePct, defaultMatchAllowancePct } from '@/lib/games/formatSetupDefaults';
import { PRIZE_SLOTS, prizeFieldName, type GamePrize } from '@/lib/games/prizes';
import type { TeeBoxRatings } from '@/lib/games/teeRating';
import type {
  RegistrationMode,
  RegistrationType,
} from '@/lib/games/registration';
import type { CreateGameResult } from './actions';
import type { EditGameResult } from '../[id]/edit/actions';
import { useRefusalMessage } from './useRefusalMessage';
import { ModeSelector } from './ModeSelector';
import { TeamSizeSelector, type TeamSize } from './TeamSizeSelector';
import { useGameFormState } from './useGameFormState';
import { BasicsSection } from './sections/BasicsSection';
import { teeOffIso } from '@/lib/wizard/readyChecklistRules';
import { PlayersSection } from './sections/PlayersSection';
import { useTypedGuest } from '@/components/games/useTypedGuest';
import type { EarlierGuest } from '@/lib/games/earlierGuests';
import { PlayerTeeChoiceInputs } from './sections/PlayerTeeChoiceInputs';
import {
  TeamsAssignmentSection,
  teamsAssignmentHasContent,
} from './sections/TeamsAssignmentSection';
import { AdvancedSettingsSection } from './sections/AdvancedSettingsSection';
import { RepeatWeeklyCard } from './sections/RepeatWeeklyCard';
import { EveningReminderCard, eveningReminderPreview } from './sections/EveningReminderCard';
import { RegistrationSection } from './sections/RegistrationSection';
import { SeatsAndDeadlineCard } from './sections/SeatsAndDeadlineCard';
import { showsSeatsAndDeadline } from '@/lib/wizard/seatsAndDeadlineRules';
import { Disclosure } from '@/components/ui/Disclosure';
import { FormSection, FormSectionText, LIST_CARD_CLASS } from '@/components/ui/FormSection';
import { isTeeOffMove } from '@/lib/games/moveGameChoices';
import { SwitchRow } from '@/components/ui/Switch';
import { SmartLink } from '@/components/ui/SmartLink';
import { LockedFormatSummary } from './LockedFormatSummary';
import { useTranslations } from 'next-intl';
import { AllowanceField } from '@/components/admin/AllowanceField';
import { TeamHandicapField } from './sections/TeamHandicapField';
import { bruttoHelperKeyFor } from '@/lib/games/allowanceCopy';
import { WolfSetup } from './sections/WolfSetup';
import { NassauSetup } from './sections/NassauSetup';
import { SkinsSetup } from './sections/SkinsSetup';
import { NinesSetup } from './sections/NinesSetup';
import { ShambleSetup } from './sections/ShambleSetup';
import { PatsomeSetup } from './sections/PatsomeSetup';
import { TeeShotSection } from './sections/TeeShotSection';
import type { FourSeatPairing } from '@/lib/games/fourSeats';
import type { MiniCupTieRule } from '@/lib/games/miniCup';
import type { StartType } from '@/lib/games/startType';
import { HOLE_CHOICE_FIELD, type HoleRule } from '@/lib/games/holeChoice';
import type { EditSection } from '@/lib/games/editSections';
import { EditOverview, type EditNav } from './EditOverview';
import { useCourseFromUrl } from './useCourseFromUrl';
import type { TeeColor } from '@/lib/courses/teeColors';
import type { RecentCourse } from '@/lib/wizard/recentCourseCards';

export type CourseOption = {
  id: string;
  name: string;
  /** A 9-hole course played twice (#2484). Missing reads as an 18-hole course. */
  nineHoles?: boolean;
  /** #3104: for «Mangler en tee? Rett banen» under the tee buttons. */
  slug?: string;
  tee_boxes: {
    id: string;
    name: string;
    /**
     * #2448: `tee_boxes.color` through `isTeeColor`, for the dot on the tee
     * button. Missing or null → the dot reads the name (`teeDotColor`).
     */
    color?: TeeColor | null;
    has_mens: boolean;
    has_ladies: boolean;
    has_juniors: boolean;
    /**
     * #2455: slope, course rating and par per category, for the handicap-share
     * example on step 5. Missing (test fixtures) → the example does not show.
     */
    ratings?: TeeBoxRatings;
  }[];
};

export type PlayerOption = {
  id: string;
  name: string | null;       // null while invitee hasn't completed profile
  nickname: string | null;
  hcp_index: number;
  // Optional: the e-post-fri roster variant for non-admin create/edit flows
  // omits this so co-players' e-postadresser never reach the page payload
  // (#435). Picker fallbacks use PENDING_PLAYER_LABEL when it's absent.
  email?: string;
  pending: boolean;          // derived from profile_completed_at IS NULL
  gender: 'mens' | 'ladies' | null;  // null = not answered yet → soft-prompt on /profile
  level: 'junior' | 'normal' | 'senior';
  // #1009: true = skygge-bruker (users.is_guest). Driver «Gjest»-chipen i
  // spiller-velgeren. Optional så eldre call-sites (edit-roster, liga) slipper
  // å thread'e flagget før de trenger det.
  isGuest?: boolean;
};

export type InitialValues = {
  name?: string;
  course_id?: string;
  tee_box_id?: string;
  /** Format: 'YYYY-MM-DDTHH:mm' in the round's zone (`timezone`; matches datetime-local input). */
  scheduled_tee_off_at?: string;
  /**
   * #3099: the stored round's time zone (`games.timezone`). Only an existing
   * round has one; a new round, a rematch included, takes the device's zone.
   */
  timezone?: string;
  /**
   * #2463: «Nå» is chosen on step 3 (the tee-off is set when the game is
   * published). Omitted = a time. Only the wizard reads it for Kompis and Solo.
   */
  tee_off_now?: boolean;
  /** #2460: «Gjenta hver uke» as stored. Omitted = off. */
  repeat_weekly?: boolean;
  /**
   * #2460: the stored game is a cup match or a league round, so it can never
   * repeat (`canRepeatWeekly`). The form decides club and «Nå» from its own
   * state; these links it cannot see in an edit.
   */
  repeat_weekly_linked?: boolean;
  /** #2450: «Minn gjengen på runden» as stored. Omitted = on (the column's default). */
  evening_reminder?: boolean;
  /**
   * #2450: the stored game is a cup match, a league round or a derived game,
   * so it gets no reminder (`isStandaloneRound`). Like `tee_interval_linked`,
   * the form cannot see those links in an edit.
   */
  evening_reminder_linked?: boolean;
  /**
   * #2451: minutes between the flights as stored (8, 10 or 12), null when
   * everyone goes out together. Omitted = a new round, which starts on the
   * default (10).
   */
  tee_interval_minutes?: number | null;
  /**
   * #2451: the stored game is a cup match or a league round, so it has no
   * start times per flight. Like `repeat_weekly_linked`, the form cannot see
   * those links in an edit.
   */
  tee_interval_linked?: boolean;
  /** #3199: the stored game is in a cup, so best ball has no flight to choose. */
  cup_linked?: boolean;
  /**
   * #2479: the teams' names as stored (team number → name). Omitted = a new
   * round, where every team is «Lag N» until the organiser names it.
   */
  team_names?: Record<number, string>;
  /** #2258: «Shotgun-start». Omitted = first tee. */
  start_type?: StartType;
  /**
   * #3198: the holes as stored, and whether the organiser may change them
   * (`storedRoundHoles`). Omitted = a new round (`newRoundHoles`).
   */
  hole_rule?: HoleRule;
  hcp_allowance_pct?: string;
  /**
   * #3199: the stored round is a ball in a knockout for eight or sixteen, so the
   * share of the handicap is shown and not chosen. Only an edit sets it.
   */
  knockout_ball?: boolean;
  require_peer_approval?: boolean;
  /** 'live' (default) shows netto immediately; 'reveal' hides it until the game finishes. */
  score_visibility?: 'live' | 'reveal';
  /**
   * When true, the score_visibility radios are disabled (status === 'active' |
   * 'finished'). The edit page already redirects away from those states, so in
   * practice this is always false today — but threading the flag through
   * matches the task spec and future-proofs against a status-based edit page
   * variant that might allow reading the form while locked.
   */
  lock_score_visibility?: boolean;
  /** Whether the side-tournament module is enabled for this game. Default false. */
  side_tournament_enabled?: boolean;
  /** Antall LD-vinnere (0/1/2). Krever side_tournament_enabled=true. */
  side_ld_count?: number;
  /** Only in a wizard draft: the form set the longest drive to 1 itself (`longestDriveWhenOn`, #3198). */
  side_ld_raised?: boolean;
  /** Antall CTP-vinnere (0/1/2). Krever side_tournament_enabled=true. */
  side_ctp_count?: number;
  /**
   * #2283: hullet for hver LD-/CTP-plass (`games.side_ld_holes`/`side_ctp_holes`):
   * ett element per plass, null = «Velg hull senere». Null/utelatt = ingen hull valgt.
   */
  side_ld_holes?: readonly (number | null)[] | null;
  side_ctp_holes?: readonly (number | null)[] | null;
  /**
   * Kategorier som er slått av for dette spillet. Tomt array = Full pakke
   * (alle på). Kategori-config-UI-en er fjernet (#1139): nye spill får alltid
   * Full pakke. Feltet lastes fortsatt for eldre spill (lese-siden leser
   * `games.side_disabled_categories`), men konsumeres ikke lenger av noen picker.
   */
  side_disabled_categories?: readonly SideCategoryId[];
  /** Lås feltene (når status er active/finished). */
  lock_side_tournament?: boolean;
  /** The category each player of a saved round has. The form works out which ones the organiser chose. */
  player_genders?: Record<string, 'M' | 'D' | 'J'>;
  /** A wizard draft's own: only the categories the organiser chose. Wins over `player_genders`. */
  player_category_choices?: Record<string, 'M' | 'D' | 'J'>;
  /**
   * #3105: a player's own tee where it differs from the round's (pid → tee
   * id). A missing key = the round's tee.
   */
  player_tee_boxes?: Record<string, string>;
  /**
   * #1009: gjester lagt til i veiviser-økta (skygge-brukere opprettet via
   * createGuestForWizard). De ligger ikke i den pre-fetchede `players`-lista,
   * så de må følge med når wizard-en bytter til full-form-visningen — ellers
   * mister chips/lag-oppslag navnene deres.
   */
  extra_players?: PlayerOption[];
  players?: Array<{
    user_id: string;
    // Widened to `number | null` ved prop-grensen siden 0030 gjorde
    // team/flight nullable for solo-modus (stableford). deriveAssignmentsFromInitial
    // validerer/narrower bare når feltet er satt (1..MAX_TEAM_NUMBER, #2148) — null-rader hopper
    // over team/flight-state og lar lag-tilordnings-grid stå tom.
    team_number: number | null;
    flight_number: number | null;
  }>;
  /**
   * Valgt spillmodus. Innført med epic #41 fase 4. Defaulter til
   * `'best_ball'` så eksisterende edit-flyt for pre-multi-mode-spill
   * fungerer uten endring.
   */
  game_mode?: GameMode;
  /**
   * Lagstørrelse. Defaulter til 2 (matcher dagens best-ball-flyt) hvis
   * mode = best_ball, eller 1 hvis mode = stableford. Initialiserings-
   * logikken i GameForm-state-en sikrer at verdien alltid matcher modus.
   */
  team_size?: TeamSize;
  /**
   * Lås modus + lagstørrelse (når status er scheduled/active/finished).
   * Backend mode-lock-guard har siste ord, men UI-en skal vise låste
   * felter for å unngå at admin trigger en validation error utilsiktet.
   */
  lock_game_mode?: boolean;
  /**
   * Texas scramble: lag-handicap-prosent (NGF-aggregat), prosent av summen
   * som i mode_config. 0–100 % av lagets snitt (#2566); feltet viser snittet.
   * Default settes når lagstørrelse endres (25 for 2-mannslag, 15 for
   * 3-mannslag, 10 for 4-mannslag).
   */
  texas_team_handicap_pct?: string;
  /**
   * Ambrose (#284): lag-handicap-prosent (standard Ambrose-formel), prosent av
   * summen. 0–100 % av lagets snitt (#2566), kan være fraksjonell (12,5 for
   * 4-mannslag). Default settes via `ambroseDefaultPct(teamSize)` når
   * lagstørrelse endres.
   */
  ambrose_team_handicap_pct?: string;
  /**
   * Florida Scramble (#283): lag-handicap-prosent (fast startverdi), prosent av
   * summen. 0–100 % av lagets snitt (#2566), heltall default (15 for
   * 3-mannslag, 10 for 4-mannslag). Default settes via
   * `defaultFloridaHandicapPct(teamSize)` når lagstørrelse endres.
   */
  florida_team_handicap_pct?: string;
  /**
   * #3002 (F23): how the scramble team handicap is taken. `'ngf'` = NGF's
   * weighting per player, `'pct'` = the organiser's share. `null` = a stored
   * game without the key (created before #3002): the field shows «Egen
   * prosent» and posts no rule. Absent = a new game, which starts on
   * `defaultTeamHandicapRule`.
   */
  team_handicap_rule?: 'ngf' | 'pct' | null;
  /**
   * #3002 (F24): patsome's share on holes 1–6. `null` = a stored game without
   * the key (the full handicap, no share posted). Absent = a new game, 85.
   */
  patsome_fourball_allowance_pct?: number | null;
  /**
   * Cup-link (#47): kobler spillet til en parent tournament-rad. Settes når
   * admin lander på `/admin/games/new?tournament_id=...` fra cup-detalj-
   * siden. Rendres som hidden inputs på form-en og leses i actions.ts.
   */
  tournament_id?: string;
  tournament_match_label?: string;
  /**
   * Fourball matchplay (#217): allowance-prosent (0..100) som pre-fylles inn
   * i netto/brutto-toggle-en i wizarden. Settes når admin lander via cup-link
   * med `?game_mode=fourball_matchplay`, slik at match-en arver cup-radens
   * `tournaments.fourball_allowance_pct`. Brukes IKKE for andre modi.
   */
  fourball_allowance_pct?: number;
  /**
   * Foursomes matchplay (#218): allowance-prosent (0..100) som pre-fylles inn
   * i netto/brutto-toggle-en i wizarden. Settes når admin lander via cup-link
   * med `?game_mode=foursomes_matchplay`, slik at match-en arver cup-radens
   * `tournaments.foursomes_allowance_pct`. Brukes IKKE for andre modi.
   */
  foursomes_allowance_pct?: number;
  /**
   * Greensome matchplay (#289): allowance-prosent (0..100) som pre-fylles inn
   * i netto/brutto-toggle-en i wizarden. Settes når admin lander via cup-link
   * med `?game_mode=greensome_matchplay`, slik at match-en arver cup-radens
   * `tournaments.greensome_allowance_pct`. Brukes IKKE for andre modi.
   */
  greensome_allowance_pct?: number;
  /**
   * Chapman matchplay (#290): allowance-prosent (0..100) som pre-fylles inn i
   * netto/brutto-toggle-en. Settes når admin lander via cup-link med
   * `?game_mode=chapman_matchplay`, arver cup-radens `chapman_allowance_pct`.
   * Brukes IKKE for andre modi.
   */
  chapman_allowance_pct?: number;
  /**
   * Gruesome matchplay (#291): allowance-prosent (0..100) som pre-fylles inn i
   * netto/brutto-toggle-en. Settes når admin lander via cup-link med
   * `?game_mode=gruesome_matchplay`, arver cup-radens `gruesome_allowance_pct`.
   * Brukes IKKE for andre modi.
   */
  gruesome_allowance_pct?: number;
  /**
   * Round Robin (#280): allowance-prosent (0..100) for matchplay-scoring.
   * Pre-fylles fra DB i edit-flyt; nye spill defaulter til 85 (WHS-standard
   * for matchplay) i useGameFormState.
   */
  round_robin_allowance_pct?: number;
  /**
   * Wolf (#274): scoring-modus ('gross' eller 'net'). Pre-fylles fra DB i
   * edit-flyt; nye spill defaulter til 'net' i useGameFormState.
   */
  wolf_scoring?: 'gross' | 'net';
  /**
   * #937: valgfri kr-verdi per enhet for pengeoppgjør (veddemålsformater).
   * Pre-fylles fra DB i edit-flyt; udefinert = uten penger.
   */
  kr_per_unit?: number;
  /**
   * #1049: startkontingent i hele kr per spiller. Pre-fylles fra DB i edit-flyt;
   * udefinert / 0 = ingen kontingent.
   */
  entry_fee_kr?: number;
  /**
   * #1049: Vipps-nummer eller betalingslenke. Pre-fylles fra DB i edit-flyt.
   */
  payment_link?: string;
  /**
   * #2482: «Plasser og frist». The organiser's cap (null = none), the
   * deadline as an Oslo `datetime-local` ('' = none) and the waiting list.
   * Pre-filled from the DB in the edit flow; a new game has no cap, no
   * deadline and the list on.
   */
  registration_cap?: number | null;
  signup_deadline?: string;
  waitlist_enabled?: boolean;
  /**
   * #1051: premiebord (premie + valgfri sponsor per slott). Pre-fylles fra DB
   * i edit-flyt; udefinert / tomt = ingen premier. Beskjæres til gyldige slott
   * for modusen + side-counts ved lagring (gamePayload).
   */
  prizes?: GamePrize[];
  /**
   * Nassau (#276): scoring-modus ('gross' eller 'net'). Pre-fylles fra DB i
   * edit-flyt; nye spill defaulter til 'net' i useGameFormState.
   */
  nassau_scoring?: 'gross' | 'net';
  /**
   * Skins (#275): scoring-modus ('gross' eller 'net'). Pre-fylles fra DB i
   * edit-flyt; nye spill defaulter til 'net' i useGameFormState.
   */
  skins_scoring?: 'gross' | 'net';
  /**
   * Nines / Split Sixes (#278): variant ('nines' eller 'split_sixes'). Pre-fylles
   * fra DB i edit-flyt; nye spill defaulter til 'nines' i useGameFormState.
   */
  nines_variant?: 'nines' | 'split_sixes';
  /**
   * Minicup (#3199): who meets in the semifinals, and what decides a match that
   * ends all square. Set in the app; the web only carries them on.
   */
  mini_cup_pairing?: FourSeatPairing;
  mini_cup_tie?: MiniCupTieRule;
  /** Byttelag (#3209): the setup as JSON. Set in the app; the web only carries it on. */
  mixed_round_setup?: string;
  /**
   * Nines / Split Sixes (#278): scoring-modus ('gross' eller 'net'). Pre-fylles
   * fra DB i edit-flyt; nye spill defaulter til 'net' i useGameFormState.
   */
  nines_scoring?: 'gross' | 'net';
  /**
   * Acey Deucey (#279): scoring-modus ('gross' eller 'net'). Pre-fylles fra DB
   * i edit-flyt; nye spill defaulter til 'net' i useGameFormState.
   */
  acey_deucey_scoring?: 'gross' | 'net';
  /**
   * Shamble / Champagne Scramble (#285): variant ('shamble' eller 'champagne').
   * Pre-fylles fra DB i edit-flyt; nye spill defaulter til 'shamble' i useGameFormState.
   */
  shamble_variant?: 'shamble' | 'champagne';
  /**
   * Shamble / Champagne Scramble (#285): antall score som teller per hull (1/2/3).
   * Shamble-preset låser til 2 server-side; Champagne lar arrangør velge 1/2/3.
   */
  shamble_count?: 1 | 2 | 3;
  /**
   * Shamble / Champagne Scramble (#285): scoring-modus ('gross' eller 'net').
   * Pre-fylles fra DB i edit-flyt; nye spill defaulter til 'net' i useGameFormState.
   */
  shamble_scoring?: 'gross' | 'net';
  /**
   * #2580 «Hvem sitt utslag»: minimum tee shots per player, or null when the
   * setting is off. Filled from mode_config via readMinTeeShots in
   * buildEditInitialValues; the wizard's session draft keeps it too.
   */
  min_tee_shots?: MinTeeShots | null;
  /**
   * Patsome (#286): scoring-modus ('gross' eller 'net'). Pre-fylles fra DB i
   * edit-flyt; nye spill defaulter til 'net' i useGameFormState.
   */
  patsome_scoring?: 'gross' | 'net';
  /**
   * Self-påmelding (#199). Defaultes til 'invite_only' + 'solo' for å
   * bevare dagens flyt. Edit-flyten leverer eksisterende valg fra DB.
   */
  registration_mode?: RegistrationMode;
  registration_type?: RegistrationType;
  /**
   * #369: «Slipp venner direkte inn» for manual_approval-spill. Kun
   * relevant + gyldig når registration_mode = 'manual_approval'. Edit-flyten
   * pre-fyller fra DB; nye spill defaulter til false.
   */
  let_friends_skip_gate?: boolean;
  /**
   * Klubb-tilknytning (#442). Valgfritt — satt i create-flyten når admin
   * velger en klubb i veiviseren. «Rediger spill» (GameForm) får den bare for
   * en klubb-turnering som alt er `invite_only` og ikke er en cup-match
   * (#2433, `buildEditFormInitialValues`), så medlemmene kan melde seg på og
   * lista kan stå tom. Revansjen får den aldri.
   */
  group_id?: string;
};

/**
 * Discriminated union describing which flow the form is wired for. Each `kind`
 * carries exactly the actions it needs — TypeScript narrows per call site so
 * we no longer need runtime guards to police missing/extra action props.
 */
export type GameFormMode =
  | {
      // #1379: every action here ANSWERS a refusal and redirects only when the
      // save went through, so the form is still there with what was typed.
      kind: 'create';
      createDraftAction: (formData: FormData) => Promise<CreateGameResult>;
      createAndPublishAction: (formData: FormData) => Promise<CreateGameResult>;
    }
  | {
      kind: 'edit-draft';
      gameId: string;
      saveDraftAction: (gameId: string, formData: FormData) => Promise<EditGameResult | void>;
      publishAction: (gameId: string, formData: FormData) => Promise<EditGameResult | void>;
    }
  | {
      kind: 'edit-scheduled';
      gameId: string;
      updateAction: (gameId: string, formData: FormData) => Promise<EditGameResult | void>;
    };

/**
 * #2322: what the form shows. `'full'` is every panel as a Disclosure (drafts,
 * tests); `'overview'` is «Rediger spill»'s list of parts, with no form; a part
 * shows that part alone, with every other field still mounted and posted.
 */
export type GameFormView = 'full' | 'overview' | EditSection;

type Props = {
  courses: CourseOption[];
  players: PlayerOption[];
  mode: GameFormMode;
  initialValues?: InitialValues;
  view?: GameFormView;
  /** The overview's links and start texts. Required for every view but `'full'`. */
  editNav?: EditNav;
  /** #2448: the cards on «Bane», as on the wizard's step 3 (`GameWizard`). */
  recentCourses?: RecentCourse[];
  /** #2448: Oslo's «now» from the server, for the tee-off quick picks. */
  teeOffNow?: string;
  /** #3174: the organiser's guests from before, over the guest form. `null`: not read. */
  earlierGuests?: readonly EarlierGuest[] | null;
};

/** #2448: stable default for `recentCourses`. */
const NO_RECENT_COURSES: RecentCourse[] = [];
const NO_GUESTS: readonly EarlierGuest[] = [];

/** Which of BasicsSection's fields the open part shows. */
function basicsFieldsFor(section: EditSection | null): 'all' | 'nameAndTime' | 'course' {
  if (section === 'bane') return 'course';
  if (section === 'navn-og-tid') return 'nameAndTime';
  return 'all';
}

const TEE_OFF_PAST_HINT_ID = 'tee-off-past-hint';
const GUEST_NOT_ADDED_ID = 'guest-not-added';

/**
 * Why the save stops, when the field it is about is in another part of «Rediger»: the
 * sentence from the field, and a link to the part (#2322). A passed tee-off greys the
 * save (`canPublish`) but is not in «Mangler: …»; a guest who is typed and not added
 * (#3174) stops it when it is pressed, and is read out then.
 */
function OtherPartHint({
  id,
  text,
  href,
  row,
  role,
}: {
  id: string;
  text: string;
  href: string;
  row: 'nameAndTime' | 'players';
  role?: 'alert';
}) {
  const t = useTranslations('wizard.form.overview');
  return (
    <p id={id} role={role} className="text-center text-xs text-danger">
      {text}{' '}
      <SmartLink href={href} className="tap-extend font-semibold underline [--tap-extend:-15px_-4px]">
        {t('editLabel', { title: t(`rows.${row}`).toLocaleLowerCase() })}
      </SmartLink>
    </p>
  );
}

/**
 * One panel of the form. `'full'` keeps today's Disclosure. With one part
 * open, its panels become a section with a heading and every other panel a
 * `hidden` box: still mounted, so FormData carries its fields exactly as a
 * closed `<details>` does (Disclosure.tsx). Unmounting them would reset the
 * fields on save (#2258).
 */
function Panel({
  view,
  parts,
  title,
  heading,
  summary,
  defaultOpen,
  children,
}: {
  view: GameFormView;
  /** The parts this panel belongs to. */
  parts: readonly EditSection[];
  title: string;
  /** The heading when the panel is the open part. */
  heading: string;
  summary?: ReactNode;
  defaultOpen?: boolean;
  children: ReactNode;
}) {
  const headingId = useId();
  if (view === 'full' || view === 'overview') {
    return (
      <Disclosure title={title} summary={summary} defaultOpen={defaultOpen}>
        {children}
      </Disclosure>
    );
  }
  if (!parts.includes(view)) return <div hidden>{children}</div>;
  return (
    <section aria-labelledby={headingId} className="space-y-4">
      <h2 id={headingId} className="font-serif text-xl font-medium tracking-[-0.01em] text-text">
        {heading}
      </h2>
      {children}
    </section>
  );
}

type SaveAction = (formData: FormData) => Promise<EditGameResult | void>;
const NO_REFUSAL: EditGameResult = { error: '' };

/**
 * GameForm — stacked presentation av alle seksjoner for opprett- og edit-
 * flytene. Selve form-state og validerings-logikken lever i `useGameFormState`-
 * hooken; denne komponenten orkestrerer kun rendering + submit-knapper.
 *
 * Wizard-flyten (`GameWizard`) konsumerer samme hook men rendrer seksjonene
 * per steg istedenfor i én stacked layout. Edit-flyten bruker GameForm
 * uendret.
 */
export function GameForm({
  courses,
  players,
  mode,
  initialValues,
  view = 'full',
  editNav,
  recentCourses = NO_RECENT_COURSES,
  teeOffNow = '',
  earlierGuests = NO_GUESTS,
}: Props) {
  const t = useTranslations('wizard.form');
  const tMove = useTranslations('game.move');
  const tAllowance = useTranslations('allowance');
  const tModes = useTranslations('modes');
  const tReg = useTranslations('wizard.sections.registration');
  const tBasics = useTranslations('wizard.sections.basics');
  const tGuests = useTranslations('game.players.earlierGuests');
  // #2570: saving a scheduled round publishes nothing; the guest stop stays
  // out of «Lagre endringer».
  const state = useGameFormState({
    initialValues,
    players,
    courses,
    publishes: mode.kind !== 'edit-scheduled',
    playersLocked: editNav?.playersLocked,
  });
  const typedGuest = useTypedGuest(
    earlierGuests,
    state.allPlayers.filter((p) => state.selectedPlayerIds.includes(p.id)),
  );
  // #2485: back from «Opprett ny bane» with the course chosen.
  useCourseFromUrl({
    ready: true,
    courseId: state.courseId,
    setCourseId: state.setCourseId,
    courses,
  });
  // #2210: captured at mount, like the selection itself (see rosterEdit.ts).
  const [rosterLoadedIds] = useState(() =>
    rosterLoadedIdsValue(initialValues?.players),
  );
  // #2480: a scheduled round whose tee-off is changed asks whether to tell
  // the group, on from the start. The answer travels in the always-mounted
  // `notify_moved` mirror below (#1011); the save tells only when the stored
  // tee-off really changed (updateGameInternal).
  const [notifyMoved, setNotifyMoved] = useState(true);
  const teeOffMoved =
    mode.kind === 'edit-scheduled' &&
    isTeeOffMove(
      // #3099: both on the round's clock (`teeOffZone` is the stored zone here).
      teeOffIso(initialValues?.scheduled_tee_off_at ?? '', state.teeOffZone),
      teeOffIso(state.scheduledTeeOffAt, state.teeOffZone),
    );
  const {
    name,
    gameMode,
    teamSize,
    isTexas,
    isAmbrose,
    isFlorida,
    isMatchplay,
    texasHandicapPct,
    setTexasHandicapPct,
    ambroseHandicapPct,
    setAmbroseHandicapPct,
    floridaHandicapPct,
    setFloridaHandicapPct,
    hcpAllowance,
    setHcpAllowance,
    fourballAllowancePct,
    setFourballAllowancePct,
    foursomesAllowancePct,
    setFoursomesAllowancePct,
    greensomeAllowancePct,
    setGreensomeAllowancePct,
    chapmanAllowancePct,
    setChapmanAllowancePct,
    gruesomeAllowancePct,
    setGruesomeAllowancePct,
    handleModeChange,
    handleTeamSizeChange,
    lockGameMode,
    orderedPayload,
    unassignedPlayerIds,
    canPublish,
    missingForPublish,
  } = state;
  // #3199: a draft that leaves Sluttspill for another format gets that format's own field.
  const isKnockoutBallForm = gameMode === 'mini_cup' && initialValues?.knockout_ball === true;

  // The latest refusal, over the button that was pressed.
  const [refused, submit] = useActionState(
    async (_prev: EditGameResult, sent: { save: SaveAction; formData: FormData }) =>
      (await sent.save(sent.formData)) ?? NO_REFUSAL,
    NO_REFUSAL,
  );
  const refusal = useRefusalMessage(refused);
  const sendTo = (save: SaveAction) => (formData: FormData) => submit({ save, formData });

  // Resolve the draft + publish server actions for the two modes that share a
  // draft/publish split (create + edit-draft). Returning `null` for
  // edit-scheduled lets the JSX collapse to one branch without runtime guards.
  function getDraftAndPublishActions(): { publish: SaveAction; draft: SaveAction } | null {
    if (mode.kind === 'create') {
      return { publish: mode.createAndPublishAction, draft: mode.createDraftAction };
    }
    if (mode.kind === 'edit-draft') {
      return {
        publish: mode.publishAction.bind(null, mode.gameId),
        draft: mode.saveDraftAction.bind(null, mode.gameId),
      };
    }
    return null;
  }
  const draftPublishActions = getDraftAndPublishActions();

  // #1379: «Mangler: …» hører til HVER knapp `canPublish` deaktiverer, ikke
  // bare publiser-knappen. edit-scheduled deler nøyaktig samme gate (inkludert
  // den nye pending-profil-regelen), så da teksten bare lå i publiser/utkast-
  // grenen ble «Lagre endringer» en død knapp uten forklaring — arrangøren
  // kunne ikke engang flytte tee-off. Grenene er gjensidig utelukkende
  // (`draftPublishActions` er null for edit-scheduled), så id-en er unik.
  const missingHint =
    !canPublish && missingForPublish.length > 0 ? (
      <p id="publish-missing" className="text-xs text-muted text-center">
        {t('missingPrefix', { items: missingForPublish.join(', ') })}
      </p>
    ) : null;

  // #909: ett-linjes sammendrag vist i kollapset tilstand for hvert panel, så
  // admin ser hva som ligger inni uten å brette ut.
  const playersSummary = t('panelPlayersSummary', {
    count: state.selectedPlayerIds.length,
  });
  const formatSummary = lockGameMode
    ? `${tModes(gameMode)} · ${t('lockedTag')}`
    : tModes(gameMode);
  // #2433: a club tournament is invite_only in the DB, but the members sign
  // up themselves; «Jeg velger dem nå» would say the opposite.
  const registrationSummary = tReg(
    state.isClubScoped
      ? 'modeClubTitle'
      : state.registrationMode === 'invite_only'
        ? 'modeInviteTitle'
        : state.registrationMode === 'manual_approval'
          ? 'modeApprovalTitle'
          : 'modeOpenTitle',
  );
  const settingsSummary = t(state.sideTournamentCounts ? 'panelSideOn' : 'panelSideOff');

  if (view === 'overview' && editNav) {
    return (
      <EditOverview
        state={state}
        editNav={editNav}
        playersSummary={playersSummary}
        formatSummary={formatSummary}
        registrationSummary={registrationSummary}
        settingsSummary={settingsSummary}
        signupHidden={isKnockoutBallForm}
      />
    );
  }
  // One part open (#2322): the save and «Avbryt» below are the part's own.
  const section = view === 'full' || view === 'overview' ? null : view;
  // #3174: a guest who is typed and not added stops the save. In another part than
  // «Spillere» the reason stands under the button, with the way to the form.
  const stopForGuest = (e: MouseEvent) => {
    if (!typedGuest.settle()) e.preventDefault();
  };
  const showGuestHint =
    section !== null && section !== 'spillere' && typedGuest.stop !== null && editNav !== undefined;
  const showTeeOffPastHint =
    section !== null && section !== 'navn-og-tid' && state.teeOffInPast && editNav !== undefined;
  const saveDescribedBy =
    [
      missingHint ? 'publish-missing' : null,
      showTeeOffPastHint ? TEE_OFF_PAST_HINT_ID : null,
      showGuestHint ? GUEST_NOT_ADDED_ID : null,
    ]
      .filter(Boolean)
      .join(' ') || undefined;

  return (
    <form ref={keepOnReset} className="space-y-6" data-testid="game-form">
      {/* Modus + lagstørrelse — hidden inputs slik at server-action mottar
          eksakt det admin valgte i tile-en. `team_size` er teknisk redundant
          (modus + ENABLED_COMBOS gir det back-end), men sender den med
          eksplisitt så form-laget er selv-dokumenterende.

          `stableford_team_size` er det stableford-validatoren faktisk leser
          for å skille solo (1) fra par-stableford (2). Sendes kun når
          modus = stableford så vi ikke smyger irrelevant felt inn i andre
          modus-payloads. */}
      <input type="hidden" name="game_mode" value={gameMode} />
      <input type="hidden" name="team_size" value={teamSize} />
      {/* #2580: always mounted, also when the section is locked — a disabled
          control does not post, and without the field a save of a scheduled
          game would drop the setting from mode_config. */}
      {formatTracksTeeShots(gameMode) && (
        <input
          type="hidden"
          name={MIN_TEE_SHOTS_FIELD}
          value={state.minTeeShots === null ? '' : String(state.minTeeShots)}
        />
      )}
      {/* The format's own choices, always mounted for the same reason: in a
          scheduled game the setup sections are disabled, and the save rebuilt
          mode_config from the defaults (net, Nines, no stake, no shamble team
          size). Acey Deucey, Patsome and the stake have no control in this
          form at all. Same fields as the wizard's FormDataInputs; where an
          enabled radio also posts, both carry the same state value. */}
      {state.isWolf && <input type="hidden" name="wolf_scoring" value={state.wolfScoring} />}
      {state.isNassau && <input type="hidden" name="nassau_scoring" value={state.nassauScoring} />}
      {state.isSkins && <input type="hidden" name="skins_scoring" value={state.skinsScoring} />}
      {state.isWagerFormat && <input type="hidden" name="kr_per_unit" value={state.krPerUnit} />}
      {state.isNines && (
        <>
          <input type="hidden" name="nines_variant" value={state.ninesVariant} />
          <input type="hidden" name="nines_scoring" value={state.ninesScoring} />
        </>
      )}
      {state.isAceyDeucey && (
        <input type="hidden" name="acey_deucey_scoring" value={state.aceyDeuceyScoring} />
      )}
      {state.isShamble && (
        <>
          <input type="hidden" name="shamble_variant" value={state.shambleVariant} />
          <input type="hidden" name="shamble_count" value={String(state.shambleCount)} />
          <input type="hidden" name="shamble_scoring" value={state.shambleScoring} />
          <input type="hidden" name="shamble_team_size" value={String(teamSize)} />
        </>
      )}
      {gameMode === 'mini_cup' && (
        <>
          <input type="hidden" name="mini_cup_pairing" value={state.miniCupPairing ?? ''} />
          <input type="hidden" name="mini_cup_tie" value={state.miniCupTie ?? ''} />
        </>
      )}
      {gameMode === 'mixed_round' && (
        <input type="hidden" name="mixed_round_setup" value={state.mixedRoundSetup ?? ''} />
      )}
      {state.isPatsome && (
        <>
          <input type="hidden" name="patsome_scoring" value={state.patsomeScoring} />
          {/* #3002 (F24): empty for a stored game without the share, so a save adds no key. */}
          <input
            type="hidden"
            name="patsome_fourball_allowance_pct"
            value={state.patsomeFourballAllowancePct ?? ''}
          />
        </>
      )}
      <input
        type="hidden"
        name="registration_mode"
        value={state.registrationMode}
      />
      <input
        type="hidden"
        name="registration_type"
        value={state.registrationType}
      />
      <input
        type="hidden"
        name="let_friends_skip_gate"
        value={state.letFriendsSkipGate ? '1' : ''}
      />
      {/* #2258: the checkbox in BasicsSection has no name; this mirror is the
          one field FormData reads, so a closed panel never loses it. */}
      <input type="hidden" name="start_type" value={state.startType} />
      {/* #3198: «Hull», always mounted for the same reason. */}
      <input type="hidden" name={HOLE_CHOICE_FIELD} value={state.holeChoice} />
      {/* #2282: the entry fee and the Vipps field have no name either (the
          wizard mirrors them in FormDataInputs). Without these two, saving a
          scheduled game wrote 0 kr and an empty link over the organiser's. */}
      <input type="hidden" name="entry_fee_kr" value={state.entryFeeKr} />
      {/* #2482: «Plasser og frist», always mounted (#1011). */}
      <input type="hidden" name="registration_cap" value={state.registrationCapForSave ?? ''} />
      <input type="hidden" name="signup_deadline" value={state.signupDeadline} />
      <input type="hidden" name="waitlist_enabled" value={state.waitlistEnabled ? '1' : ''} />
      <input type="hidden" name="payment_link" value={state.paymentLink} />
      {/* #2451: «Tid mellom flightene» in the start times part has no name;
          always mounted (#1011), empty when the round has no start times. */}
      <input type="hidden" name="tee_interval_minutes" value={state.teeIntervalForSave ?? ''} />
      {/* #2479: the teams' names, always mounted (#1011); the payload keeps the
          named teams that have players. */}
      {state.teamNamesInPlay &&
        Object.entries(state.teamNames).map(([team, name]) =>
          name.trim() ? (
            <input key={team} type="hidden" name={`team_name_${team}`} value={name} />
          ) : null,
        )}
      {initialValues?.tournament_id && (
        <>
          <input
            type="hidden"
            name="tournament_id"
            value={initialValues.tournament_id}
          />
          {initialValues.tournament_match_label && (
            <input
              type="hidden"
              name="tournament_match_label"
              value={initialValues.tournament_match_label}
            />
          )}
        </>
      )}
      {isStablefordFamily(gameMode) && (
        <input
          type="hidden"
          name="stableford_team_size"
          value={teamSize}
        />
      )}
      {isTexas && (
        <>
          <input
            type="hidden"
            name="texas_team_size"
            value={teamSize}
          />
          <input
            type="hidden"
            name="texas_team_handicap_pct"
            value={texasHandicapPct}
          />
          <input
            type="hidden"
            name="texas_team_handicap_rule"
            value={state.teamHandicapRule ?? ''}
          />
        </>
      )}
      {isAmbrose && (
        <>
          <input
            type="hidden"
            name="ambrose_team_size"
            value={teamSize}
          />
          <input
            type="hidden"
            name="ambrose_team_handicap_pct"
            value={String(ambroseHandicapPct)}
          />
          <input
            type="hidden"
            name="ambrose_team_handicap_rule"
            value={state.teamHandicapRule ?? ''}
          />
        </>
      )}
      {isFlorida && (
        <>
          <input
            type="hidden"
            name="florida_team_size"
            value={teamSize}
          />
          <input
            type="hidden"
            name="florida_team_handicap_pct"
            value={String(floridaHandicapPct)}
          />
          <input
            type="hidden"
            name="florida_team_handicap_rule"
            value={state.teamHandicapRule ?? ''}
          />
        </>
      )}
      {gameMode === 'fourball_matchplay' && (
        <input
          type="hidden"
          name="fourball_allowance_pct"
          value={String(fourballAllowancePct)}
        />
      )}
      {gameMode === 'foursomes_matchplay' && (
        <input
          type="hidden"
          name="foursomes_allowance_pct"
          value={String(foursomesAllowancePct)}
        />
      )}
      {gameMode === 'chapman_matchplay' && (
        <input
          type="hidden"
          name="chapman_allowance_pct"
          value={String(chapmanAllowancePct)}
        />
      )}
      {gameMode === 'gruesome_matchplay' && (
        <input
          type="hidden"
          name="gruesome_allowance_pct"
          value={String(gruesomeAllowancePct)}
        />
      )}
      {gameMode === 'greensome_matchplay' && (
        <input
          type="hidden"
          name="greensome_allowance_pct"
          value={String(greensomeAllowancePct)}
        />
      )}

      {/* #1051: premiebord — alle faste slott alltid serialisert (edit-pathen
          har ingen FormDataInputs-mirror; denne clusteren er alltid montert, så
          verdiene overlever selv om «Innstillinger»-disclosuren er lukket).
          Serveren beskjærer til gyldige slott for modus + side-counts. */}
      {PRIZE_SLOTS.map((slot) => (
        <Fragment key={slot.key}>
          <input
            type="hidden"
            name={prizeFieldName(slot.key, 'desc')}
            value={state.prizeDraft[slot.key].description}
          />
          <input
            type="hidden"
            name={prizeFieldName(slot.key, 'sponsor')}
            value={state.prizeDraft[slot.key].sponsor}
          />
          <input
            type="hidden"
            name={prizeFieldName(slot.key, 'logo')}
            value={state.prizeDraft[slot.key].sponsorLogoPath}
          />
        </Fragment>
      ))}

      {/* Hidden inputs that carry the structured assignment payload. The server
          action only ever sees the FormData; keeping the names server-known
          means we don't need an alternate JSON wire format. For solo-modus
          (stableford eller solo_strokeplay) sender vi tomme team/
          flight-strenger — gamePayload-validatoren oppdager modusen og
          persisterer team_number/flight_number som null uansett. */}
      {orderedPayload.map((row, i) => (
        <div key={row.user_id} className="hidden">
          <input type="hidden" name={`player_${i}_id`} value={row.user_id} />
          <input
            type="hidden"
            name={`player_${i}_team`}
            value={row.team_number ?? ''}
          />
          <input
            type="hidden"
            name={`player_${i}_flight`}
            value={row.flight_number ?? ''}
          />
        </div>
      ))}
      {/* #2209: every selected player's tee category, whatever the format —
          the M/D/J toggle lives in the «Inndeling» panel, which only renders
          for some formats. #3174: not when the players are locked. A field that
          is missing means «as stored», and the clamp would read as a change. */}
      {!editNav?.playersLocked && <PlayerTeeChoiceInputs state={state} />}
      {/* #2210: selected players without a team (or matchplay side) ride
          along so the server keeps them on the roster instead of dropping
          them. */}
      {unassignedPlayerIds.map((pid) => (
        <input
          key={pid}
          type="hidden"
          name="unassigned_player_id"
          value={pid}
        />
      ))}
      {/* #2210: who the edit form was opened with, so the save can tell a
          player the organiser removed from one who signed up meanwhile
          (lib/games/rosterEdit.ts). The create flow has no roster to diff. */}
      {mode.kind !== 'create' && (
        <input type="hidden" name="roster_loaded_ids" value={rosterLoadedIds} />
      )}
      {mode.kind === 'edit-scheduled' && (
        <input type="hidden" name="notify_moved" value={teeOffMoved && notifyMoved ? '1' : '0'} />
      )}

      {/* Section 1: Basics. #909: synlighet + sideturnering bor i
          «Innstillinger»-panelet via AdvancedSettingsSection includeVisibility
          — samme path som wizarden. Holder Grunnoppsett-panelet lett
          (bane/tee/tid/navn) så det kan stå åpent som default uten å dra med
          seg sideturnering-katalogen. Form-felt-navn er uendret. */}
      <Panel
        view={view}
        parts={['navn-og-tid', 'bane']}
        title={t('panelTitleBasics')}
        heading={section === 'bane' ? t('overview.rows.course') : t('overview.rows.nameAndTime')}
        defaultOpen
      >
        <BasicsSection
          state={state}
          courses={courses}
          recentCourses={recentCourses}
          teeOffNow={teeOffNow}
          showName
          hideHeading
          visibleFields={basicsFieldsFor(section)}
        />
        {teeOffMoved && (
          <div data-focus-inset data-testid="notify-moved" className={`mt-4 ${LIST_CARD_CLASS}`}>
            <SwitchRow
              checked={notifyMoved}
              onChange={(e) => setNotifyMoved(e.target.checked)}
              title={tMove('notifyTitle')}
              description={tMove('notifyRoster')}
            />
          </div>
        )}
      </Panel>

      {/* Section 2: Players */}
      <Panel
        view={view}
        parts={['spillere']}
        title={t('panelTitlePlayers')}
        heading={t('overview.rows.players')}
        summary={playersSummary}
      >
        <PlayersSection state={state} players={state.allPlayers} typedGuest={typedGuest} />
      </Panel>

      {/* Section 2.5: Modus + lagstørrelse — fyrer mellom spiller-listen og
          lag-tilordnings-grid-en så admin må eksplisitt velge hvordan
          spillet skal scoreres FØR det blir aktuelt å fordele lag.
          Lock-flagget gjelder edit-flyten for publiserte spill (backend
          mode-lock-guard har siste ord).

          TeamSizeSelector skjules for matchplay siden det kun finnes én
          gyldig lagstørrelse (1 spiller per side) — å vise Solo/Par/4-mann
          ville gitt misvisende valg. team_size = 1 sendes uansett via det
          skjulte hidden-input ved bunnen av form.

          #909: når modusen er låst (edit av publisert spill) erstattes den
          fulle ModeSelector-griden + TeamSizeSelector av et read-only kort.
          Velgerne emitter ingen skjema-felter (game_mode/team_size går via de
          skjulte input-ene øverst), så å droppe dem her endrer ikke form-data.
          Allowance- + setup-feltene under rendres uendret (disabled-tilstanden
          deres bestemmer hva som sendes — som før). */}
      <Panel
        view={view}
        parts={['format']}
        title={t('panelTitleFormat')}
        heading={t('overview.rows.format')}
        summary={formatSummary}
      >
        <div className="space-y-4">
        {lockGameMode ? (
          <LockedFormatSummary
            mode={gameMode}
            teamSize={teamSize}
            showTeamSize={teamSize > 1}
          />
        ) : (
          <>
            <ModeSelector
              value={gameMode}
              onChange={handleModeChange}
              disabled={lockGameMode}
            />
            {/* #2453: ShambleSetup has its own 3/4 picker, as in GameWizard. */}
            {!isMatchplay && !state.isShamble && (
              <TeamSizeSelector
                mode={gameMode}
                value={teamSize}
                onChange={handleTeamSizeChange}
                disabled={lockGameMode}
              />
            )}
          </>
        )}
        {isScrambleFamily(gameMode) && (
          <TeeShotSection
            mode={gameMode}
            teamSize={teamSize}
            value={state.minTeeShots}
            onChange={state.setMinTeeShots}
            disabled={lockGameMode}
          />
        )}
        {gameMode === 'fourball_matchplay' && (
          <AllowanceField
            fieldName="fourball_allowance_pct"
            defaultPct={defaultMatchAllowancePct('fourball_matchplay')}
            legend={t('fourball.legend')}
            description={t('fourball.description')}
            nettoHelperText={t('fourball.nettoHelper')}
            bruttoHelperText={t('fourball.bruttoHelper')}
            value={fourballAllowancePct}
            onChange={setFourballAllowancePct}
            hideHiddenInput
          />
        )}
        {gameMode === 'foursomes_matchplay' && (
          <AllowanceField
            fieldName="foursomes_allowance_pct"
            defaultPct={defaultMatchAllowancePct('foursomes_matchplay')}
            legend={t('foursomes.legend')}
            description={t('foursomes.description')}
            nettoHelperText={t('foursomes.nettoHelper')}
            bruttoHelperText={t('foursomes.bruttoHelper')}
            value={foursomesAllowancePct}
            onChange={setFoursomesAllowancePct}
            hideHiddenInput
          />
        )}
        {gameMode === 'greensome_matchplay' && (
          <AllowanceField
            fieldName="greensome_allowance_pct"
            defaultPct={defaultMatchAllowancePct('greensome_matchplay')}
            legend={t('greensome.legend')}
            description={t('greensome.description')}
            nettoHelperText={t('greensome.nettoHelper')}
            bruttoHelperText={t('greensome.bruttoHelper')}
            value={greensomeAllowancePct}
            onChange={setGreensomeAllowancePct}
            hideHiddenInput
          />
        )}
        {gameMode === 'chapman_matchplay' && (
          <AllowanceField
            fieldName="chapman_allowance_pct"
            defaultPct={defaultMatchAllowancePct('chapman_matchplay')}
            legend={t('chapman.legend')}
            description={t('chapman.description')}
            nettoHelperText={t('chapman.nettoHelper')}
            bruttoHelperText={t('chapman.bruttoHelper')}
            value={chapmanAllowancePct}
            onChange={setChapmanAllowancePct}
            hideHiddenInput
          />
        )}
        {gameMode === 'gruesome_matchplay' && (
          <AllowanceField
            fieldName="gruesome_allowance_pct"
            defaultPct={defaultMatchAllowancePct('gruesome_matchplay')}
            legend={t('gruesome.legend')}
            description={t('gruesome.description')}
            nettoHelperText={t('gruesome.nettoHelper')}
            bruttoHelperText={t('gruesome.bruttoHelper')}
            value={gruesomeAllowancePct}
            onChange={setGruesomeAllowancePct}
            hideHiddenInput
          />
        )}
        {/* Non-fourball / non-texas allowance-toggle (#266). GameForm-pathen
            har ingen sentral hidden input for hcp_allowance_pct — toggle-en
            emitter sin egen (ingen hideHiddenInput). State persisterer i
            useGameFormState via controlled-modus. #2570: shamble has its
            field under «Tellemåte» instead (ShambleSetup below). */}
        {isKnockoutBallForm && (
          <FormSection legend={t('scoring.legend')}>
            <FormSectionText>{t('scoring.knockoutBall', { pct: hcpAllowance })}</FormSectionText>
            <input type="hidden" name="hcp_allowance_pct" value={String(hcpAllowance)} />
          </FormSection>
        )}
        {showsGeneralAllowanceField(gameMode) && !isKnockoutBallForm && (
          <AllowanceField
            // #2942: a new default remounts the field, so Brutto → Netto after
            // a format switch lands on the new format's default.
            key={defaultHcpAllowancePct(gameMode, teamSize)}
            fieldName="hcp_allowance_pct"
            defaultPct={defaultHcpAllowancePct(gameMode, teamSize)}
            legend={t('scoring.legend')}
            description={t('scoring.description')}
            nettoHelperText={t('scoring.nettoHelper')}
            bruttoHelperText={tAllowance(bruttoHelperKeyFor(gameMode))}
            value={hcpAllowance}
            onChange={setHcpAllowance}
          />
        )}
        {/* Scramble-familien (#266, #284, #283): samme felt som veiviserens
            «Klar?»-steg (#2566). Arrangøren ser og skriver prosent av lagets
            snitt; feltet oversetter til den lagrede sum-prosenten, som de
            skjulte feltene øverst i skjemaet sender. `key={teamSize}` forser
            remount ved lagstørrelse-bytte så netto/brutto-minnet følger
            re-seedingen. `hcp_allowance_pct=100` er no-op for DB NOT NULL
            (reell prosent ligger i mode_config). */}
        {isTexas && (
          <>
            <TeamHandicapField
              key={teamSize}
              mode="texas_scramble"
              teamSize={teamSize}
              sumPct={texasHandicapPct}
              onSumPctChange={setTexasHandicapPct}
              rule={state.teamHandicapRule}
              onRuleChange={state.setTeamHandicapRule}
            />
            <input type="hidden" name="hcp_allowance_pct" value="100" />
          </>
        )}
        {isAmbrose && (
          <>
            <TeamHandicapField
              key={teamSize}
              mode="ambrose"
              teamSize={teamSize}
              sumPct={ambroseHandicapPct}
              onSumPctChange={setAmbroseHandicapPct}
              rule={state.teamHandicapRule}
              onRuleChange={state.setTeamHandicapRule}
            />
            <input type="hidden" name="hcp_allowance_pct" value="100" />
          </>
        )}
        {isFlorida && (
          <>
            <TeamHandicapField
              key={teamSize}
              mode="florida_scramble"
              teamSize={teamSize}
              sumPct={floridaHandicapPct}
              onSumPctChange={setFloridaHandicapPct}
              rule={state.teamHandicapRule}
              onRuleChange={state.setTeamHandicapRule}
            />
            <input type="hidden" name="hcp_allowance_pct" value="100" />
          </>
        )}
        {/* Round Robin (#280): 4-spiller roterende-partner four-ball matchplay.
            Mirrored from GameWizard step 2. AllowanceField emitter
            round_robin_allowance_pct selv (ingen hideHiddenInput her, til
            forskjell fra wizarden som har egen FormDataInputs-mirror). Trenger
            hcp_allowance_pct=100 no-op for DB NOT NULL (reell prosent ligger i
            mode_config.allowance_pct). Refs #337. */}
        {state.isRoundRobin && (
          <>
            <AllowanceField
              fieldName="round_robin_allowance_pct"
              defaultPct={defaultMatchAllowancePct('round_robin')}
              legend={t('roundRobin.legend')}
              description={t('roundRobin.description')}
              nettoHelperText={t('roundRobin.nettoHelper')}
              bruttoHelperText={t('roundRobin.bruttoHelper')}
              value={state.roundRobinAllowancePct}
              onChange={state.setRoundRobinAllowancePct}
            />
            <input type="hidden" name="hcp_allowance_pct" value="100" />
          </>
        )}
        {/* Setup-step sections: Wolf, Nassau, Skins, Nines, Shamble.
            Mirrored from GameWizard step 2 (same props from state).
            Each section emits radio inputs directly into FormData — no
            extra hidden inputs needed. Disabled follows lockGameMode so
            mode-lock after publish prevents edits here too.
            Refs: #322 */}
        {state.isWolf && (
          <WolfSetup
            scoring={state.wolfScoring}
            onScoringChange={state.setWolfScoring}
            disabled={lockGameMode}
            startType={state.startType}
          />
        )}
        {state.isNassau && (
          <NassauSetup
            scoring={state.nassauScoring}
            onScoringChange={state.setNassauScoring}
            disabled={lockGameMode}
          />
        )}
        {state.isSkins && (
          <SkinsSetup
            scoring={state.skinsScoring}
            onScoringChange={state.setSkinsScoring}
            disabled={lockGameMode}
            startType={state.startType}
          />
        )}
        {state.isNines && (
          <NinesSetup
            variant={state.ninesVariant}
            onVariantChange={state.setNinesVariant}
            scoring={state.ninesScoring}
            onScoringChange={state.setNinesScoring}
            disabled={lockGameMode}
          />
        )}
        {/* #3002: patsome's setup, mirrored from GameWizard step 2, so the
            edit shows the share on holes 1–6 it writes. Its scoring radios
            post themselves; the hidden mirrors above carry the share. */}
        {state.isPatsome && (
          <PatsomeSetup
            scoring={state.patsomeScoring}
            onScoringChange={state.setPatsomeScoring}
            fourballAllowancePct={state.patsomeFourballAllowancePct}
            onFourballAllowanceChange={state.setPatsomeFourballAllowancePct}
            disabled={lockGameMode}
            serializedExternally
          />
        )}
        {state.isShamble && (
          <ShambleSetup
            variant={state.shambleVariant}
            onVariantChange={state.setShambleVariant}
            count={state.shambleCount}
            onCountChange={state.setShambleCount}
            scoring={state.shambleScoring}
            onScoringChange={state.setShambleScoring}
            allowancePct={state.hcpAllowance}
            onAllowanceChange={state.setHcpAllowance}
            teamSize={teamSize as 3 | 4}
            onTeamSizeChange={handleTeamSizeChange as (next: 3 | 4) => void}
            disabled={lockGameMode}
          />
        )}
        {/* #2570: ShambleSetup's percentage field posts nothing itself (the
            wizard has a central hidden input); this form has none, so shamble
            gets its own. Gross shamble sends 100. */}
        {state.isShamble && (
          <input
            type="hidden"
            name="hcp_allowance_pct"
            value={
              hcpAllowanceInPlay(gameMode, state.shambleScoring)
                ? String(state.hcpAllowance)
                : '100'
            }
          />
        )}
        {state.isShamble && (
          <TeeShotSection
            mode={gameMode}
            teamSize={teamSize}
            value={state.minTeeShots}
            onChange={state.setMinTeeShots}
            disabled={lockGameMode}
          />
        )}
        </div>
      </Panel>

      {/* Section 3b: Påmelding (#199) — to akser: hvem kan melde seg på, og
          hva man melder på. Defaultes til invite_only + solo så dagens flyt
          er uendret når admin ikke aktivt velger noe annet.
          #3199: the draw fills a ball in a knockout, so the form has no sign-up for it.
          The hidden fields above post what is stored. */}
      {!isKnockoutBallForm && (
        <Panel
          view={view}
          parts={['pamelding']}
          title={t('panelTitleRegistration')}
          heading={t('overview.rows.registration')}
          summary={registrationSummary}
        >
          {/* #2433: like ReadyStep, a club tournament has no mode choice —
              membership is the invitation (#643). */}
          <RegistrationSection state={state} hideHeading hideModeChoice={state.isClubScoped} />
          {/* #2482: «Plasser og frist», the same card as on «Klar?». */}
          {showsSeatsAndDeadline(state.registrationMode, state.isClubScoped) && (
            <SeatsAndDeadlineCard state={state} />
          )}
        </Panel>
      )}

      {/* Section 4/5: Matchplay sides / team grid / flights / per-spiller-tee.
          #909: kun vist når seksjonen faktisk har innhold for gjeldende modus
          (teamsAssignmentHasContent speiler render-guardene) — ellers ville
          panelet stått tomt. Numererte interne headings («4. Lag» osv.)
          beholdes urørt. */}
      {teamsAssignmentHasContent(state) && (
        <Panel
          view={view}
          parts={['spillere']}
          title={t('panelTitleTeams')}
          heading={t('panelTitleTeams')}
        >
          {/* #2321 (orchestrator's decision 02.10): drawn as Nyttspill-4-lag,
              so no «4.»/«5.» numbering and the count in the first kicker row;
              the parts are spaced by their kickers only. */}
          <TeamsAssignmentSection
            state={state}
            players={state.allPlayers}
            hideNumbering
            showSelectedCount
          />
        </Panel>
      )}

      {/* Section 6: Settings. #909: includeVisibility løfter synlighet- +
          sideturnering-fieldsetene hit (ut av Grunnoppsett) i tillegg til
          peer-approval, slik at alle innstillinger samles i ett panel. */}
      <Panel
        view={view}
        parts={['innstillinger']}
        title={t('panelTitleSettings')}
        heading={t('overview.rows.settings')}
        summary={settingsSummary}
      >
        <AdvancedSettingsSection state={state} includeVisibility hideHeading />
        {/* #2460: turned off here; the checkbox posts itself (no mirror in
            GameForm). Not drawn for a round that may not repeat, and then
            nothing is posted and the save writes off. */}
        {state.repeatWeeklyAllowed && (
          <RepeatWeeklyCard
            name="repeat_weekly"
            checked={state.repeatWeekly}
            onChange={state.setRepeatWeekly}
            scheduledTeeOffAt={state.scheduledTeeOffAt}
          />
        )}
        {/* #2450: the switch has no name; the hidden field always carries the
            choice, also for a round the card is not drawn for (a cup match),
            so the save keeps what is stored. */}
        <input type="hidden" name="evening_reminder" value={state.eveningReminder ? '1' : ''} />
        {state.eveningReminderAllowed && (
          <EveningReminderCard
            checked={state.eveningReminder}
            onChange={state.setEveningReminder}
            preview={eveningReminderPreview({
              name: state.name,
              teeOffIso: teeOffIso(state.scheduledTeeOffAt, state.teeOffZone),
              zone: state.teeOffZone,
              courseName: state.selectedCourse?.name ?? null,
              roundTeeName: state.selectedTeeBox?.name ?? null,
              startGroups: state.startGroups,
              players: state.allPlayers,
              teeNameFor: (id) => state.playerTeeFor(id)?.name ?? null,
            })}
          />
        )}
      </Panel>

      {/* Section 6: Submit */}
      <section className="space-y-3 pt-2">
        {refusal && (
          <Banner tone="error" testId="game-form-error">
            {refusal}
          </Banner>
        )}
        {mode.kind === 'edit-scheduled' && (
          // The game is already 'scheduled', so there's no draft/publish
          // split — just a single save button. Tee-off is required (same
          // gate as publish) since you can't un-set a tee-off on a scheduled
          // game.
          <>
            <Button
              type="submit"
              formAction={sendTo(mode.updateAction.bind(null, mode.gameId))}
              onClick={stopForGuest}
              data-testid="save-changes"
              className="w-full"
              disabled={!canPublish || typedGuest.isAdding}
              aria-describedby={saveDescribedBy}
            >
              {t('saveChangesButton')}
            </Button>
            {missingHint}
            {showTeeOffPastHint && editNav && (
              <OtherPartHint
                id={TEE_OFF_PAST_HINT_ID}
                text={tBasics('teeOffPastError')}
                href={`${editNav.baseHref}?del=navn-og-tid`}
                row="nameAndTime"
              />
            )}
            {showGuestHint && (
              <OtherPartHint
                id={GUEST_NOT_ADDED_ID}
                role="alert"
                text={tGuests('notAdded')}
                href={`${editNav.baseHref}?del=spillere`}
                row="players"
              />
            )}
            {section && (
              <>
                {/* The save lands back on the overview, and a refused one
                    reopens this part (updateGameInternal). */}
                <input type="hidden" name="edit_section" value={section} />
                {editNav && (
                  <LinkButton
                    href={editNav.baseHref}
                    variant="secondary"
                    full
                    data-testid="edit-section-cancel"
                  >
                    {t('overview.cancel')}
                  </LinkButton>
                )}
              </>
            )}
          </>
        )}

        {draftPublishActions && (
          // Both 'create' and 'edit-draft' share the same publish/draft
          // contract. The helper above resolves the right pair of server
          // actions per mode; the JSX below stays mode-agnostic.
          <>
            <Button
              type="submit"
              formAction={sendTo(draftPublishActions.publish)}
              onClick={stopForGuest}
              className="w-full"
              disabled={!canPublish || typedGuest.isAdding}
              aria-describedby={missingHint ? 'publish-missing' : undefined}
            >
              {t('publishButton')}
            </Button>
            {missingHint}
            <Button
              type="submit"
              variant="secondary"
              formAction={sendTo(draftPublishActions.draft)}
              onClick={stopForGuest}
              formNoValidate
              className="w-full"
              disabled={name.trim() === '' || typedGuest.isAdding}
            >
              {t('saveDraftButton')}
            </Button>
          </>
        )}
      </section>
    </form>
  );
}
