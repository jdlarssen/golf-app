// native/app/src/screens/CreateGame.tsx
// Native N6a (#1854): opprett-veiviseren — arrangement (#2753), format med
// oppsett, bane og tid, spillere, «Klar?».
//
// **Fem steg i ÉN skjerm**, som nettets veiviser (#3097), ikke fem skjermer i
// stacken. Toppen er navigatorens: pila, «Nytt spill · Steg 2 av 5» og
// stripen (`kickerHeader` med `progress`). Pila går ett steg tilbake gjennom
// sperra under, som sveipet og Android-tilbake. Utkastet lever i
// minnet og forkastes hvis arrangøren går ut; draft-lagring og gjenopptak er
// web-eid (kontraktens Key Decision), og med lokal steg-state slipper vi å
// tre halve utkast gjennom navigasjons-parametre.
//
// **Skjermen bestemmer ingenting om golf.** Den samler valg og gir dem til
// `publishGame`, som kjører den delte `buildGameInsertPayload`. Alt som kan
// avvise en runde — spillerantall, lagbalanse, `mode_config`, tee-off i
// fortiden — bor der. Det eneste denne fila håndhever selv er spillertaket
// (så ingen blir stille droppet, se `rosterLimits.ts`), at man er på nett, og
// at lista ikke bare har gjester (#3097, `guestOnlyRoster`, som på nettet).
//
// **Opprettelsen går aldri i sync-køen.** Den er ikke idempotent: et
// dobbelttrykk eller en kø-retry ville laget to runder. Offline svarer vi
// derfor rolig i stedet for å la det se ut som en databasefeil.
import { usePreventRemove } from '@react-navigation/native';
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Platform, ScrollView, StyleSheet, Text, View } from 'react-native';
import { Tap } from '../components/Tap';
import { kickerHeader } from '../components/KickerHeader';
import { ClubPicker } from '../components/create/ClubPicker';
import { CourseStep } from '../components/create/CourseStep';
import { FormatStep } from '../components/create/FormatStep';
import { useFixedBar } from '../components/FixedBar';
import { PlayersStep, teeChoiceNote } from '../components/create/PlayersStep';
import { useTypedGuest } from '../components/create/useTypedGuest';
import { useTypedInviteEmail } from '../components/create/useTypedInviteEmail';
import { playerTeeOf } from '../components/create/TeeSign';
import { MixedRoundRules } from '../components/create/MixedRoundRules';
import { PlayerTray } from '../components/create/PlayerTray';
import { TeamsStep } from '../components/create/TeamsStep';
import { MixedRoundFlow, mixedRoundBack, type MixedRoundPage } from '../components/create/MixedRoundFlow';
import { seatFourPlayers } from '../../../../lib/games/fourSeats';
import { draftName, type MixedRoundDraft } from '../../../../lib/games/mixedRoundDraft';
import { MIXED_SETUP_TEXT, SETUP_NAME } from '../lib/mixedRoundSetupCopy';
import {
  applyAssignment,
  balancedAssignment,
  balancePlayersOf,
  randomAssignment,
  shambleCountFor,
  startGroupsForDraft,
  teamScreenModel,
} from '../lib/teamScreen';
import { FOOTER_TEXT, instructionText, missingLine, pickerSubtitleText, PLAYERS_TEXT } from '../lib/teamsCopy';
import { pickerSubtitle, stepFourInstruction } from '../../../../lib/wizard/pickerSubtitle';
import { stepFourPlayers } from '../../../../lib/wizard/stepFourPlayers';
import { playerTarget } from '../../../../lib/wizard/playerTarget';
import { DEFAULT_TEE_INTERVAL_MINUTES, type TeeInterval } from '../../../../lib/games/flightTeeTimes';
import { fetchFriends } from '../data/friends';
import { RegistrationChoice } from '../components/create/RegistrationChoice';
import { KnockoutDrawStep } from '../components/create/KnockoutDrawStep';
import { MiniCupSetup } from '../components/create/MiniCupSetup';
import { MINI_CUP_SETUP_TEXT, semifinalsLine } from '../lib/formatSetupCopy';
import { SummaryStep, type SettingsEntry } from '../components/create/SummaryStep';
import { SeatsAndDeadline, type ChecklistRow } from '../components/create/ReadyParts';
import {
  playersSummary,
  playersRowParts,
  readyChecklist,
  sourceKeyFor,
  formatRowParts,
  type MissingForPublishCode,
} from '../../../../lib/wizard/readyChecklistRules';
import { readySettingsRows } from '../../../../lib/wizard/readySettingsRules';
import {
  capInBounds,
  capStep,
  flightsOfFour,
  showsSeatsAndDeadline,
  showsWaitlist,
} from '../../../../lib/wizard/seatsAndDeadlineRules';
import { fitsPlayerCount, organizerCapBounds, registrationPlayerCap } from '../../../../lib/wizard/fitsPlayerCount';
import { PLAYER_COUNT_DEFAULT } from '../../../../lib/wizard/playerCount';
import { startTeamSize } from '../../../../lib/games/teamFormatLimits';
import { buildTeamNamesPayload, validateTeamCardName, type TeamNames } from '../../../../lib/games/teamNames';
import { isTeeOffInPast } from '../../../../lib/games/gamePayload';
import { isMatchplayFamily, isStablefordFamily } from '../../../../lib/scoring/modes/types';
import {
  defaultHcpAllowancePct,
  defaultTeamHandicapPct,
  defaultTeamHandicapRule,
} from '../../../../lib/games/formatSetupDefaults';
import { formatTeeOffLongDate } from '../../../../lib/format/teeOff';
import {
  READY_TEXT,
  SUMMARY_TEXT,
  checklistTeeOffText,
  deadlineProblemText,
  invitationWhen,
  playersSummaryText,
  publishLabel,
  settingsValueText,
  teeName,
} from '../lib/readyCopy';
import type { FeeDraft } from '../components/create/FeeAndPrizes';
import { activePrizeSlots, countPrizesInPlay, emptyPrizeDraft, prizeShapeFor } from '../../../../lib/games/prizes';
import type { CommonSetup, SetupSection, SetupText } from '../components/create/SetupStep';
import { SetupStep } from '../components/create/SetupStep';
import { TypeStep } from '../components/create/TypeStep';
import {
  fetchCourses,
  fetchRosterCandidates,
  newGameId,
  publishGame,
  type CourseOption,
  type RosterCandidate,
} from '../data/createGame';
import { fetchClubOptions } from '../data/clubOptions';
import { addTeeToCourse, fetchPendingProposalSince } from '../data/courseChange';
import { createKnockout, fetchMyKnockouts } from '../data/knockout';
import { fetchRecentCourses } from '../data/recentCourses';
import type { CreatedGuest } from '../data/guests';
import { fetchFormatCatalog, type FormatIntent } from '../data/formatCatalog';
import { fetchOwnProfile } from '../data/profile';
import { isDeviceOnline } from '../data/syncTriggers';
import { hasHcpAllowanceField } from '../lib/allowanceCopy';
import { APP_MODE_LABELS, type AppGameMode } from '../lib/appFormats';
import { shortDisplayNames } from '../lib/display';
import { ARRANGEMENT_TEXT, CLUB_TEXT, type AppIntent } from '../lib/arrangementCopy';
import { WIZARD_TEXT, wizardKicker } from '../lib/formatPickCopy';
import { isValidClubChoice, startClubId } from '../../../../lib/wizard/clubChoice';
import {
  gameModeSupportsTeams,
  organiserStartsOnRoster,
  rosterOptionalAtPublish,
  type RegistrationMode,
} from '../../../../lib/games/registration';
import {
  REGISTRATION_TEXT,
  type AppRegistrationType,
} from '../lib/registrationCopy';
import { averagePctToSumPct } from '../../../../lib/games/teamHandicapUnit';
import { guestOnlyGroups, guestOnlyRoster } from '../../../../lib/games/guestOnlyRoster';
import { inviteEmailRoom } from '../../../../lib/wizard/playerTarget';
import { guestGroupsNote, GUESTS_ONLY_NOTE } from '../lib/guestCopy';
import { canRepeatWeekly } from '../../../../lib/games/weeklyRepeatRule';
import { repeatWeeklyNextText } from '../lib/repeatWeeklyCopy';
import { eveningReminderPreviewText } from '../lib/eveningReminderCopy';
import { inboxPerson } from '../../../../lib/notifications/inboxPerson';
import { summarizeFlightMates } from '../../../../lib/games/eveningBeforeRules';
import { backTo, openOrReturn } from '../lib/backTo';
import { useLeaveWhenFocused } from '../lib/useLeaveWhenFocused';
import { useOnResume } from '../lib/useOnResume';
import { FILTER_FIELDS, firstBlockedWordLine } from '../lib/moderationCopy';
import { usePageLock } from '../lib/pageLock';
import {
  createFailureBelongsOnWeb,
  describeCreateGameFailure,
} from '../lib/createGameCopy';
import {
  describePlayerCounts,
  maxPlayersForMode,
  rosterFitsMode,
  teamLayoutFor,
} from '../lib/rosterLimits';
import { resolveTeeGender, teeAvailability } from '../lib/teeChoice';
import { defaultTeeOffDate } from '../lib/teeOffChoice';
import { WHERE_WHEN_TEXT } from '../lib/whereWhenCopy';
import { createKnockoutFailure } from '../lib/knockoutCopy';
import { canDrawByHandicap, drawKnockout, kindOfDraw, swapInDraw, type Draw, type DrawWay } from '../lib/knockoutSetup';
import { DRAW_TEXT, guestBallText, KNOCKOUT_READY_TEXT, round1Text, round2ForText, wrongCountText } from '../lib/knockoutSetupCopy';
import { playerCountChoices, type KnockoutPlayers } from '../../../../lib/knockout/playerCounts';
import { ballGameName, ballTeeOffs } from '../../../../lib/knockout/roundPlan';
import { KNOCKOUT_DEFAULT_ROUND2_FOR, type KnockoutRound2For } from '../../../../lib/knockout/setup';
import { FOUR_SEAT_PAIRINGS, type FourSeatPairing } from '../../../../lib/games/fourSeats';
import { MINI_CUP_DEFAULT_TIE, MINI_CUP_PLAYERS } from '../../../../lib/games/miniCup';
import type { StartType } from '../../../../lib/games/startType';
import {
  DEFAULT_HOLE_CHOICE,
  fitHoleChoice,
  holeChoiceLabelKey,
  holeRangeUnder,
  modeHasHoleChoice,
  type HoleChoice,
} from '../../../../lib/games/holeChoice';
import { hasSideTournament, longestDriveForHoles, longestDriveWhenOn, longestDriveWithPrizes } from '../../../../lib/games/sideCategories';
import { slotHolesWithin } from '../../../../lib/games/sideSlotHoles';
import { isFullRound } from '../../../../lib/scoring/holeSegment';
import {
  draftRosterRows,
  defaultGameName,
  draftNeedsTeamAssignment,
  draftRegistration,
  effectiveTeamSize,
  isFixedGroupOfFour,
  hasSeatsInSetup,
  isParStableford,
  isScrambleFamily,
  mixedRoundDraftOf,
  mixedRoundReady,
  resolveRegistration,
  rosterForRegistration,
  teamsWithPlayers,
  teeOffInstant,
  withoutUnusedChoices,
  type DraftPlayer,
  type GameDraft,
  type ModeSetup,
  type TeeGenderUi,
} from '../lib/wizardPayload';
import {
  KEYBOARD_SCROLL_PROPS, SearchScrollView,
  KEYBOARD_TAP_PROPS,
  useBottomInsetUnlessKeyboard,
  useKeyboardShown,
} from '../components/KeyboardInset';
import type { ScreenProps } from '../navigation';
import { useSession } from '../session';
import { FONTS, PILL, fraunces, interLine, useTheme, TITLE_TEXT_CAP } from '../theme';
import { deviceTimeZone } from '../lib/deviceTimeZone';
import { zoneOffsetLabel } from '../../../../lib/format/zoneTime';

const STEPS = ['type', 'format', 'course', 'players', 'summary'] as const;
type Step = (typeof STEPS)[number];

/** Toppen på steget: «Nytt spill · Steg N av 5» og stripen, som nettets `WizardTop`. */
export function wizardTopOptions(stepIndex: number) {
  return kickerHeader(wizardKicker(stepIndex + 1, STEPS.length), WIZARD_TEXT.entry, {
    backLabel: WIZARD_TEXT.back,
    progress: (stepIndex + 1) / STEPS.length,
  });
}

/** #3209: toppen på en side som hører til én del av Byttelag: uten steg og stripe. */
const MIXED_PART_TOP = kickerHeader(MIXED_SETUP_TEXT.setupTitle, WIZARD_TEXT.entry, { backLabel: WIZARD_TEXT.back });

/**
 * #2435: lagstørrelsen følger kompis-antallet. Står størrelsen på en som ikke
 * går opp, flyttes den til den nærmeste som gjør det (`startTeamSize`, nettets
 * regel). Uten lagvalg i formatet er svaret tomt.
 */
function teamSizeForCount(mode: AppGameMode, setup: ModeSetup, count: number): Partial<ModeSetup> {
  if (isStablefordFamily(mode)) {
    const current = setup.stablefordTeamSize ?? 1;
    const next = startTeamSize(mode, count, current) as 1 | 2;
    return next === current ? {} : { stablefordTeamSize: next };
  }
  if (isScrambleFamily(mode) || mode === 'shamble') {
    const current = effectiveTeamSize(mode, setup);
    const next = startTeamSize(mode, count, current) as 2 | 3 | 4;
    return next === current ? {} : { teamSize: next };
  }
  return {};
}

/**
 * Én henting med de to tilstandene som betyr noe: har vi dataen, og feilet
 * forsøket? Alle tre lesningene kaster ved feil (husets regel), og en tom
 * liste er et gyldig svar — derfor er `failed` et eget flagg og ikke «data er
 * tom».
 */
function useRemote<T>(fetcher: () => Promise<T>): {
  data: T | null;
  failed: boolean;
  reload: () => void;
} {
  const [data, setData] = useState<T | null>(null);
  const [failed, setFailed] = useState(false);
  // Teller opp per «prøv igjen». Effekten kjører på nytt av seg selv, i stedet
  // for at knappen kaller `setFailed` synkront under render — en setState rett
  // i en effekt-kropp gir kaskaderendring (react-hooks/set-state-in-effect).
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let cancelled = false;
    fetcher()
      .then((value) => {
        if (cancelled) return;
        setData(value);
        setFailed(false);
      })
      .catch(() => {
        if (!cancelled) setFailed(true);
      });
    return () => {
      cancelled = true;
    };
  }, [attempt, fetcher]);

  const reload = useCallback(() => setAttempt((n) => n + 1), []);

  return { data, failed, reload };
}

/**
 * Det veiviseren faktisk VELGER om en spiller.
 *
 * `teeGender` er OVERSTYRINGEN, ikke settet: `null` betyr «følg profilen», og
 * profilverdien kopieres aldri hit. En kopi ville stått igjen på herretee for
 * spillere som er i lista før kandidatene er hentet — deg selv, alltid — til
 * noen oppdaterte den, og en effekt som synker den inn er nettopp
 * kaskaderendringen lint-regelen advarer mot. Settet utledes i `players`.
 */
interface PickedPlayer {
  userId: string;
  teamNumber: number | null;
  /** #3097 PR 5: flighten i best ball fra lagskjermen. Utelatt = lagets standard. */
  flightNumber?: number | null;
  teeGender: TeeGenderUi | null;
  /**
   * #3105: spillerens egen tee fra tee-tegnet. Utelatt eller `null` = rundens.
   * Gjelder bare på den valgte banen (`players` slår den opp der).
   */
  teeBoxId?: string | null;
}

/**
 * Typene i steg 1 (#2753). Klubb-turnering står bare for den som får flisen på
 * nettet (serveren avgjør, `GET /api/games/club-options`), og «Solo / test»
 * finnes ikke i appen (eierens valg 01.11).
 */
const INTENTS: readonly AppIntent[] = ['kompis', 'cup'];
const INTENTS_WITH_CLUB: readonly AppIntent[] = ['kompis', 'klubb', 'cup'];

/** Du i spillerlista fra start: med i en kompisrunde, ikke i en klubbturnering. */
function startRoster(intent: AppIntent | null, userId: string): PickedPlayer[] {
  return intent === 'klubb' ? [] : [{ userId, teamNumber: null, teeGender: null }];
}

export function CreateGame({ navigation, route }: ScreenProps<'CreateGame'>) {
  const { userId } = useSession();
  const { colors, ui } = useTheme();
  const bottomInset = useBottomInsetUnlessKeyboard();
  const keyboardShown = useKeyboardShown();

  const [step, setStep] = useState<Step>('type');
  const [intent, setIntent] = useState<AppIntent | null>(null);
  // #2753: klubben en klubbturnering hører til. Tom streng = ingen valgt, som
  // nettets `groupId`.
  const [clubId, setClubId] = useState('');
  const [gameMode, setGameMode] = useState<AppGameMode | null>(null);
  // #3097: «Dere er − 4 + spillere» på steg 2, bare i en kompisrunde. Antallet
  // styrer lista og lagstørrelsen; det lagres ikke med runden.
  const [playerCount, setPlayerCountRaw] = useState(PLAYER_COUNT_DEFAULT);
  const [nameTouched, setNameTouched] = useState(false);
  const [common, setCommon] = useState<CommonSetup>({
    name: '',
    requirePeerApproval: false,
    scoreVisibility: 'live',
    sideTournamentEnabled: false,
    sideLdCount: 0,
    sideLdRaised: false,
    sideCtpCount: 0,
    sideLdHoles: [],
    sideCtpHoles: [],
  });
  const [setup, setSetup] = useState<ModeSetup>({});
  const [setupText, setSetupText] = useState<SetupText>({
    allowance: '',
    krPerUnit: '',
  });
  // #2749: kontingent og premiebord. Står ved formatbytte: lagringen beskjærer
  // slottene formatet ikke har, som på nettet.
  const [fee, setFee] = useState<FeeDraft>(() => ({
    entryFee: '',
    paymentLink: '',
    prizes: emptyPrizeDraft(),
    prizesOpen: false,
  }));
  /** En premie for lengste drive gjør antallet til arrangørens eget (#3198), som et valgt hull. */
  const changeFee = (patch: Partial<FeeDraft>) => {
    setFee((prev) => ({ ...prev, ...patch }));
    const { prizes } = patch;
    if (prizes) setCommon((prev) => longestDriveWithPrizes(prev, prizes));
  };
  const [courseId, setCourseId] = useState<string | null>(null);
  const [teeBoxId, setTeeBoxId] = useState<string | null>(null);
  // #3097 PR 4: «Senere» med nettets standard, første lørdag 09:00. Tee-off
  // skal aldri starte tomt.
  const [teeOff, setTeeOff] = useState<Date>(() => defaultTeeOffDate());
  // «Nå» på «Hvor og når?», arrangørens valg. Om det tilbys, avgjør
  // `teeOffNowAllowed` under.
  const [teeOffNowChoice, setTeeOffNowChoice] = useState(false);
  // #2258: «Shotgun-start», av fra start.
  const [startType, setStartType] = useState<StartType>('first_tee');
  // #3198: «Hull» på «Hvor og når?».
  const [holeChoiceState, setHoleChoice] = useState<HoleChoice>(DEFAULT_HOLE_CHOICE);
  // «Legg til tee» la til en tee: den velges når banene er hentet på nytt. Et
  // forslag (#3104 19.12) gir id-en, ellers navnet.
  const [pendingTee, setPendingTee] = useState<{ courseId: string; name: string; id?: string } | null>(null);
  const [picked, setPicked] = useState<PickedPlayer[]>([
    { userId, teamNumber: null, teeGender: null },
  ]);
  // #2840 del 4: hvordan spillerne kommer, og hva man melder på. Arrangørens rå valg;
  // det som lagres, avgjør `resolveRegistration` (klubb låst, format uten lag = solo).
  const [registrationModeChoice, setRegistrationModeChoice] = useState<RegistrationMode>('invite_only');
  const [registrationTypeChoice, setRegistrationTypeChoice] = useState<AppRegistrationType>('solo');
  const [letFriendsSkipGate, setLetFriendsSkipGate] = useState(false);
  // #2460: «Gjenta hver uke» på «Klar?», arrangørens valg. Om runden kan
  // gjentas i det hele tatt, avgjør `repeatWeeklyAllowed` under.
  const [repeatWeeklyChoice, setRepeatWeekly] = useState(false);
  // #2450: «Minn gjengen på runden» på «Klar?», på fra start, som på nettet.
  // Bryteren står der runden har et klokkeslett (`eveningReminderAllowed` under).
  const [eveningReminder, setEveningReminder] = useState(true);
  // #3097 PR 2: «Plasser og frist» på «Klar?», bare ved påmelding. Ventelista
  // står på fra start, som på nettet (#2482 F3).
  const [registrationCap, setRegistrationCap] = useState<number | null>(null);
  const [signupDeadline, setSignupDeadline] = useState<Date | null>(null);
  const [waitlistEnabled, setWaitlistEnabled] = useState(true);
  // #3097: gjestene laget med «+ Gjest» i denne veiviseren, og adressene fra
  // «E-post». Gjestene står i lista til veiviseren lukkes, valgt eller ikke.
  const [guests, setGuests] = useState<RosterCandidate[]>([]);
  const [inviteEmails, setInviteEmails] = useState<string[]>([]);
  // #3097 PR 5: steg 4s andre skjerm (nettets `skjerm=lag`), og «Tid mellom
  // flightene», 10 fra start som nettets veiviser.
  const [teamsScreen, setTeamsScreen] = useState(false);
  // #3199: semifinalene arrangøren valgte, med de fire de ble valgt for. Er lista
  // en annen nå, gjelder det første forslaget igjen.
  const [semifinals, setSemifinals] = useState<{ roster: string; pairing: FourSeatPairing } | null>(null);
  // #3199: et Sluttspill for åtte eller seksten. Trekningen gjelder spillerne den
  // ble trukket for: er lista en annen nå, trekkes det på nytt.
  const [knockoutPlayers, setKnockoutPlayers] = useState<KnockoutPlayers>(4);
  const [drawn, setDrawn] = useState<{ roster: string; draw: Draw } | null>(null);
  const [round2For, setRound2For] = useState<KnockoutRound2For>(KNOCKOUT_DEFAULT_ROUND2_FOR);
  // #3209: siden i oppsettet av Byttelag, også på steg 4. `null` er spillerlista.
  const [mixedPageState, setMixedPage] = useState<MixedRoundPage | null>(null);
  const [teeInterval, setTeeInterval] = useState<TeeInterval>(DEFAULT_TEE_INTERVAL_MINUTES);
  // #2479: the names typed on the team cards, raw. The shared builder trims
  // them and keeps only the teams with players.
  const [teamNames, setTeamNames] = useState<TeamNames>({});
  // The team assignment is reset on a new format or team size (below). #2479:
  // the names belong to the teams and go with them, so an old name never blocks
  // «Neste» or lands on another format's team (a single's side has no field).
  const clearTeams = useCallback(() => {
    setPicked((prev) => prev.map((p) => ({ ...p, teamNumber: null, flightNumber: null })));
    setTeamNames({});
    setSemifinals(null);
  }, []);
  const [busy, setBusy] = useState(false);
  // #1954 D2: runde-id-en lages én gang per veiviser. Når publiseringen når
  // tidstaket etter at serveren lagret, treffer neste trykk den samme raden i
  // stedet for å lage runde nummer to (`publishGame`).
  const [gameId] = useState(newGameId);
  /**
   * Feilen etter et publiseringsforsøk, og hvor veien videre går (#1891).
   *
   * Ett felt og ikke to `useState`: teksten og knappen beskriver SAMME feil, og
   * to tilstander som må settes i takt på fire steder er nettopp der de går ut
   * av takt — en knapp som blir stående etter neste, urelaterte feil.
   *
   * `action` er en DISKRIMINANT og ikke et nytt boolsk felt ved siden av det
   * gamle, av samme grunn: to flagg som må være usanne sammen er den samme
   * fella én gang til.
   */
  const [failure, setFailure] = useState<{
    text: string;
    action: 'web' | null;
  } | null>(null);

  // Formatlista følger typen (#2753). Cup har sin egen veiviser og ingen liste
  // her, så lista hentes for kompis til en annen type er valgt.
  const formatIntent: FormatIntent = intent === 'klubb' ? 'klubb' : 'kompis';
  const formats = useRemote(
    useCallback(() => fetchFormatCatalog(formatIntent), [formatIntent]),
  );
  const courses = useRemote(fetchCourses);
  // #3199: størrelsene serveren tillater. Uten svar er det bare fire.
  const myKnockouts = useRemote(fetchMyKnockouts);
  const knockoutChoices = useMemo(
    () => playerCountChoices(formatIntent === 'kompis' ? (myKnockouts.data?.sizes ?? []) : []),
    [formatIntent, myKnockouts.data],
  );
  /** `null` for fire, som er én runde og én ball, og for alle andre formater. */
  const knockoutSize = gameMode === 'mini_cup' && knockoutPlayers !== 4 ? knockoutPlayers : null;
  // #2753: om du får «Klubb-turnering», og klubbene med medlemmene. Feiler
  // hentingen, står det i steg 1 med «Prøv igjen» (#3192).
  const clubOptions = useRemote(fetchClubOptions);
  const clubs = useMemo(() => clubOptions.data?.clubs ?? [], [clubOptions.data]);
  const intents = clubOptions.data?.canCreateClubGame ? INTENTS_WITH_CLUB : INTENTS;
  // #2757: tilbake fra «Ny bane» med en bane, lagret eller «Bruk denne». Banen
  // velges selv om lista ennå ikke har den: `CourseStep` viser raden så snart den
  // er hentet. Tee står tom, som på nettet (#2485). Under render og ikke i en
  // effekt, så steget aldri tegnes med den gamle banen. Parameteren nulles etterpå,
  // ellers ville en ny `focus` valgt banen igjen, og samme bane kunne ikke velges to
  // ganger.
  // #3105: en ny bane tar med seg alle egne tee-er (de hører til banen), og en
  // ny rundens tee tar bort de egne som nå er den, som nettets `setTeeBoxId`.
  // Ellers ville et gammelt valg dukket opp igjen når arrangøren går tilbake.
  function clearOwnTees(keep: (teeId: string) => boolean = () => false) {
    setPicked((prev) =>
      prev.some((p) => p.teeBoxId && !keep(p.teeBoxId))
        ? prev.map((p) => (p.teeBoxId && !keep(p.teeBoxId) ? { ...p, teeBoxId: null } : p))
        : prev,
    );
  }
  function chooseRoundTee(id: string | null) {
    setTeeBoxId(id);
    clearOwnTees((teeId) => teeId !== id);
  }
  const createdCourseId = route.params?.createdCourseId;
  const [seenCreatedCourse, setSeenCreatedCourse] = useState<string | undefined>(undefined);
  // Nøkkelen på banesteget: en bane utenfra lukker lista og tømmer søket, også når
  // du velger samme bane som sto valgt.
  const [courseReturns, setCourseReturns] = useState(0);
  if (createdCourseId !== seenCreatedCourse) {
    setSeenCreatedCourse(createdCourseId);
    if (createdCourseId) {
      setCourseId(createdCourseId);
      setTeeBoxId(null);
      clearOwnTees();
      setCourseReturns((n) => n + 1);
      courses.reload();
    }
  }
  useEffect(() => {
    if (createdCourseId) navigation.setParams({ createdCourseId: undefined });
  }, [createdCourseId, navigation]);
  // En som sto i lista, blir stående når den hentes på nytt: hen kan være valgt.
  const seenPlayers = useRef(new Map<string, RosterCandidate>());
  const candidates = useRemote(
    useCallback(async () => {
      for (const c of await fetchRosterCandidates()) seenPlayers.current.set(c.id, c);
      return [...seenPlayers.current.values()];
    }, []),
  );
  // #3097 PR 5: «sist spilt først» på spillersteget, fra vennelista. Best-effort:
  // feiler den, står kortene etter navn (`orderPickerPlayers`).
  const friends = useRemote(fetchFriends);
  const lastPlayed = useMemo(
    () =>
      new Map(
        friends.data?.ok
          ? friends.data.data.friends.map((f) => [f.id, f.stats?.lastPlayedAt ?? null] as const)
          : [],
      ),
    [friends.data],
  );
  // #3097 PR 4: «Sist brukt» på «Hvor og når?». Best-effort: en feil gir ingen kort.
  const recentCourses = useRemote(useCallback(() => fetchRecentCourses(userId), [userId]));
  // «Legg til tee» lagret teen: velg den så snart den nye lista har den.
  if (pendingTee && courses.data) {
    const added = courses.data
      .find((c) => c.id === pendingTee.courseId)
      ?.tees.find((t) =>
        pendingTee.id ? t.id === pendingTee.id : t.name.trim().toLowerCase() === pendingTee.name.trim().toLowerCase(),
      );
    if (added) {
      setPendingTee(null);
      if (courseId === pendingTee.courseId) chooseRoundTee(added.id);
    }
  }
  // Spillerne veiviseren tilbyr: klubbens medlemmer i en klubbturnering (du med),
  // ellers venner og medspillere.
  const rosterSource = useMemo<RosterCandidate[] | null>(
    () => (intent === 'klubb' ? (clubOptions.data?.membersByClub[clubId] ?? []) : candidates.data),
    [candidates.data, clubId, clubOptions.data, intent],
  );
  // #3174: en gjest som står i spillerlista, har fått konto og er en vanlig spiller.
  const guestIds = useMemo(() => {
    const listed = new Set((rosterSource ?? []).map((c) => c.id));
    return new Set(guests.map((g) => g.id).filter((id) => !listed.has(id)));
  }, [guests, rosterSource]);
  // Alle veiviseren kjenner navn og profil for: lista, pluss gjestene (#3097).
  const knownPlayers = useMemo<RosterCandidate[]>(
    () => [...(rosterSource ?? []), ...guests.filter((g) => guestIds.has(g.id))],
    [guestIds, guests, rosterSource],
  );
  // Egen rad, kun for å vite om tee-knappen har en mottaker (#1934).
  // `useCallback` er PÅKREVD her: effekten i `useRemote` har `fetcher` i
  // dep-lista, så en fersk pilfunksjon per render ville hentet i det uendelige.
  // De tre over slipper unna fordi de er modul-nivå og dermed stabile selv.
  const profile = useRemote(
    useCallback(() => fetchOwnProfile(userId), [userId]),
  );
  // Tilbake fra «Rediger profil» (#2441): `EditProfile` går tilbake med
  // `goBack()`, så veiviseren står montert og henter ikke av seg selv. Uten ny
  // henting ville merknaden om din profil stått igjen etter at du fylte den ut.
  // `addListener` gir avmeldingen tilbake. Spillerlista følger med: en ny venn
  // godtas i Venner, som åpnes oppå veiviseren.
  const { reload: reloadProfile } = profile;
  const { reload: reloadCandidates } = candidates;
  const { reload: reloadClubs } = clubOptions;
  const reloadPeople = useCallback(() => {
    reloadProfile();
    reloadCandidates();
  }, [reloadCandidates, reloadProfile]);
  useEffect(() => navigation.addListener('focus', reloadPeople), [navigation, reloadPeople]);
  useOnResume(reloadPeople);

  // Din egen profil er ikke fullført (#2441). Leses fra din egen rad:
  // `roster_candidates` gir aldri kalleren tilbake. Mens profilen hentes, eller
  // når lesingen feiler, sier vi ikke at noe mangler.
  const selfPending =
    profile.data !== null && profile.data.profileCompletedAt === null;

  // Den valgte teen, slått opp i den valgte banen. Tee-id-ene er unike, men
  // oppslaget går gjennom banen fordi `courses` bærer dem nøstet.
  const courseTees = useMemo(
    () => (courses.data ?? []).find((c) => c.id === courseId)?.tees ?? [],
    [courses.data, courseId],
  );
  const selectedTee = useMemo(
    () => courseTees.find((t) => t.id === teeBoxId) ?? null,
    [courseTees, teeBoxId],
  );

  /** Hvilke tee-sett den valgte teen rater. Ingen tee valgt → alle tre. */
  const teeAvail = useMemo(() => teeAvailability(selectedTee), [selectedTee]);

  // #3097 PR 4: «Nå» er for gjengen på første tee: en kompisrunde, aldri en
  // klubbturnering (nettets `teeOffNowAllowed`).
  const teeOffNowAllowed = intent === 'kompis' && knockoutSize === null;
  const teeOffNow = teeOffNowAllowed && teeOffNowChoice;

  const registration = useMemo(
    () =>
      resolveRegistration({
        clubScoped: intent === 'klubb',
        gameMode,
        // Alle plassene trekkes før et sluttspill publiseres, så ingen kan melde seg på.
        mode: knockoutSize === null ? registrationModeChoice : 'invite_only',
        type: registrationTypeChoice,
        letFriendsSkipGate,
        teeOffNow,
      }),
    [gameMode, intent, knockoutSize, letFriendsSkipGate, registrationModeChoice, registrationTypeChoice, teeOffNow],
  );
  // #2840 (eierens valg): med lagpåmelding via lenken står ikke arrangøren på lista.
  // Regelen bor i `organiserStartsOnRoster`. Raden din blir stående i `picked`, så du er
  // med igjen når valget går tilbake: i appen kan du ikke krysse av deg selv.
  const organiserOnRoster = organiserStartsOnRoster(registration.mode, registration.type);
  const rosterOptional = rosterOptionalAtPublish({
    registrationMode: registration.mode,
    registrationType: registration.type,
    clubScoped: intent === 'klubb',
  });

  // Tee-settet UTLEDES i stedet for å kopieres inn i state: profilens default
  // (delt `playerGenderDefault`, junior inkludert), arrangørens overstyring der
  // den finnes, og klemmen til noe teen faktisk rater.
  //
  // Klemmen står HER, ved lesning, og ikke i en setter: banesteget ligger før
  // spillersteget, så en spiller som legges til ETTER at teen er valgt ville
  // aldri passert en klem-ved-tee-bytte. Hen ville stått med et sett teen ikke
  // rater, med chipen grå og publiseringen sperret — uten vei ut.
  //
  // Din egen tee følger DIN profil. `roster_candidates` gir aldri kalleren
  // tilbake, så et oppslag i kandidatlista ga alltid `null` for deg, og en dame
  // eller junior som arrangerte startet på herretee.
  //
  // #3105: en egen tee teller bare når den står på den valgte banen og ikke er
  // rundens, og kategorien klemmes mot den teen spilleren faktisk spiller fra.
  const players = useMemo<DraftPlayer[]>(
    () =>
      rosterForRegistration(picked, registration).map((p) => {
        // #3199: alle i et sluttspill spiller fra rundens tee, med kategorien fra profilen.
        const own = knockoutSize === null ? p : { teeBoxId: null, teeGender: null };
        const tee = playerTeeOf(courseTees, selectedTee, own.teeBoxId);
        const ownTee = tee && tee.id !== selectedTee?.id ? tee.id : null;
        return {
          userId: p.userId,
          teamNumber: p.teamNumber,
          flightNumber: p.flightNumber ?? null,
          teeGender: resolveTeeGender(
            own.teeGender,
            p.userId === userId
              ? profile.data
              : (knownPlayers.find((c) => c.id === p.userId) ?? null),
            ownTee ? teeAvailability(tee) : teeAvail,
          ),
          ...(ownTee ? { teeBoxId: ownTee } : {}),
          // #3097: raden skrives av ruta, ikke av innlegget (`publishGame`).
          ...(guestIds.has(p.userId) ? { isGuest: true } : {}),
        };
      }),
    [registration, knockoutSize, knownPlayers, guestIds, picked, profile.data, teeAvail, userId, courseTees, selectedTee],
  );

  // #2753: typebytte nullstiller formatet, klubben og spillerlista. Formatene,
  // lagene og lista er ulike per type; bane, tid og navn står.
  const selectIntent = useCallback(
    (next: AppIntent) => {
      if (next === intent) return;
      setIntent(next);
      setGameMode(null);
      setSetup({});
      setSetupText({ allowance: '', krPerUnit: '' });
      setClubId(startClubId({ intent: next, seeded: '', clubIds: clubs.map((c) => c.id) }));
      setPicked(startRoster(next, userId));
    },
    [clubs, intent, userId],
  );

  const selectMode = useCallback(
    (mode: AppGameMode) => {
      // Trykk paa formatet som ALLEREDE er valgt er en no-op. Uten denne
      // ville et uskyldig dobbelttrykk paa kortet kastet «Par», greensome-
      // andelen og kr-per-poeng uten at noe sa fra.
      if (mode === 'mini_cup') setKnockoutPlayers(knockoutChoices.find((n) => n === playerCount) ?? 4);
      if (mode === gameMode) return;
      setGameMode(mode);
      // Lag betyr forskjellige ting per format (fire lag i best ball, to sider
      // i matchplay). Et tall fra forrige format ville vært feil her, så
      // tildelingen nullstilles — spillerne selv står.
      clearTeams();
      // Oppsettet nullstilles av samme grunn: feltene er modus-spesifikke, og
      // de fleste har ingen UI utenfor sitt eget format. `stablefordTeamSize`
      // var det verste tilfellet (se `isParStableford`), men en allowance eller
      // en kr-per-poeng fra forrige format hører like lite hjemme her.
      // I en kompisrunde starter lagstørrelsen på en som går opp med antallet
      // (#2435), som `handleModeChange` på nettet.
      setSetup(intent === 'kompis' ? teamSizeForCount(mode, {}, playerCount) : {});
      setSetupText({ allowance: '', krPerUnit: '' });
      // #2840 del 4: et format uten lag kan ikke ha lagpåmelding. Valget går tilbake
      // til Individuelt, som `useGameFormState` gjør på nettet.
      if (!gameModeSupportsTeams(mode)) setRegistrationTypeChoice('solo');
      setCommon((prev) =>
        nameTouched ? prev : { ...prev, name: defaultGameName(mode) },
      );
    },
    [clearTeams, gameMode, intent, knockoutChoices, nameTouched, playerCount],
  );

  // #373, #2435: et nytt antall som formatet ikke går opp med, tar bort valget,
  // så lista åpnes igjen (nettets `setExpectedPlayerCount`). Går det opp,
  // følger lagstørrelsen antallet.
  const setPlayerCount = useCallback(
    (next: number) => {
      setPlayerCountRaw(next);
      if (!gameMode) return;
      // #3199: + og − skifter aldri størrelsen på et sluttspill. «Neste» er grå til de stemmer.
      if (gameMode === 'mini_cup' && knockoutChoices.length > 1) return;
      if (!fitsPlayerCount(gameMode, next)) {
        setGameMode(null);
        setSetup({});
        setSetupText({ allowance: '', krPerUnit: '' });
        clearTeams();
        return;
      }
      const patch = teamSizeForCount(gameMode, setup, next);
      if (Object.keys(patch).length === 0) return;
      clearTeams();
      setSetup((prev) => ({ ...prev, ...patch }));
      // Ny lagstørrelse, ny standard for lag-handicap, som når kortet trykkes.
      if (patch.teamSize !== undefined && isScrambleFamily(gameMode)) {
        setSetupText((prev) => ({ ...prev, allowance: '' }));
      }
    },
    [clearTeams, gameMode, knockoutChoices, setup],
  );
  const chooseKnockoutPlayers = (next: KnockoutPlayers) => {
    setKnockoutPlayers(next);
    setPlayerCountRaw(next);
  };
  const rosterCap = gameMode
    ? (knockoutSize ?? maxPlayersForMode(gameMode, effectiveTeamSize(gameMode, setup)))
    : null;

  const togglePlayer = useCallback(
    (candidate: RosterCandidate) => {
      setPicked((prev) => {
        if (prev.some((p) => p.userId === candidate.id)) {
          return prev.filter((p) => p.userId !== candidate.id);
        }
        // Taket teller lista slik den lagres (`rosterForRegistration`, #2840).
        const onRoster = rosterForRegistration(prev, registration).length;
        if (rosterCap !== null && onRoster >= rosterCap) return prev;
        // `teeGender: null` — tas en spiller bort og legges til igjen, faller
        // hen tilbake på profilen sin. Samme som på web.
        return [...prev, { userId: candidate.id, teamNumber: null, teeGender: null }];
      });
    },
    [registration, rosterCap],
  );

  // #3097: en ny gjest står valgt i lista. `teeGender: null` som i `togglePlayer`:
  // gjestens egen kategori klemmes på nytt for hver tee (#3174). Taket gjelder også her.
  const addGuest = useCallback(
    (guest: CreatedGuest) => {
      setGuests((prev) => [
        ...prev,
        {
          id: guest.id,
          name: guest.name,
          nickname: null,
          hcpIndex: guest.hcpIndex,
          gender: guest.gender,
          level: guest.level,
          pending: false,
          isGuest: true,
        },
      ]);
      setPicked((prev) => {
        const onRoster = rosterForRegistration(prev, registration).length;
        if (rosterCap !== null && onRoster >= rosterCap) return prev;
        return [...prev, { userId: guest.id, teamNumber: null, teeGender: null }];
      });
    },
    [registration, rosterCap],
  );

  const addInviteEmail = useCallback((email: string) => {
    setInviteEmails((prev) => (prev.includes(email) ? prev : [...prev, email]));
  }, []);
  const removeInviteEmail = useCallback((email: string) => {
    setInviteEmails((prev) => prev.filter((e) => e !== email));
  }, []);

  // A new team size makes the chosen teams wrong (a pair is not a four-ball),
  // so the team choices are cleared, as a new format clears them. The players
  // stay.
  const changeSetup = useCallback(
    (patch: Partial<ModeSetup>) => {
      if (
        gameMode &&
        patch.teamSize !== undefined &&
        patch.teamSize !== effectiveTeamSize(gameMode, setup)
      ) {
        clearTeams();
      }
      setSetup((prev) => ({ ...prev, ...patch }));
    },
    [clearTeams, gameMode, setup],
  );

  // #3097 PR 5: lagskjermen gir nye lag og flights for lista. Kategoriene står.
  const applyTeams = useCallback((next: readonly DraftPlayer[]) => {
    const byId = new Map(next.map((p) => [p.userId, p] as const));
    setPicked((prev) =>
      prev.map((p) => {
        const n = byId.get(p.userId);
        return n ? { ...p, teamNumber: n.teamNumber, flightNumber: n.flightNumber ?? null } : p;
      }),
    );
  }, []);

  const assignTee = useCallback((playerId: string, teeGender: TeeGenderUi) => {
    setPicked((prev) =>
      prev.map((p) => (p.userId === playerId ? { ...p, teeGender } : p)),
    );
  }, []);

  // #3105: tee-tegnet. Rundens tee lagres som «ingen egen», som nettets
  // `setPlayerTeeBox`. Kategorien klemmes ved lesning (`players`).
  const assignTeeBox = useCallback(
    (playerId: string, nextTeeId: string) => {
      setPicked((prev) =>
        prev.map((p) =>
          p.userId === playerId ? { ...p, teeBoxId: nextTeeId === teeBoxId ? null : nextTeeId } : p,
        ),
      );
    },
    [teeBoxId],
  );

  // Andel-teksten er ett felt i skjemaet, men to kolonner: greensome har sin
  // egen (`greensome_allowance_pct`), de fire med webbens AllowanceField
  // skriver `hcp_allowance_pct` (#1980). Teksten nullstilles ved formatbytte.
  const allowancePct =
    setupText.allowance === '' ? undefined : Number(setupText.allowance);
  const rosterKey = players.map((p) => p.userId).join();
  const resolvedSetup = useMemo<ModeSetup>(
    () => ({
      ...setup,
      ...(gameMode === 'mini_cup' && semifinals?.roster === rosterKey
        ? { miniCupPairing: semifinals.pairing }
        : {}),
      greensomeAllowancePct:
        gameMode === 'greensome_matchplay' && setupText.allowance !== ''
          ? Number(setupText.allowance)
          : undefined,
      krPerUnit:
        setupText.krPerUnit === '' ? undefined : Number(setupText.krPerUnit),
      // #2753 D3b: arrangøren skriver prosent av lagets snitt; den delte
      // byggeren vil ha prosent av summen. Tomt = formatets standard, 0 = brutto.
      teamHandicapSumPct:
        gameMode && isScrambleFamily(gameMode) && setupText.allowance !== ''
          ? averagePctToSumPct(Number(setupText.allowance), effectiveTeamSize(gameMode, setup))
          : undefined,
      // #3002 (F24): patsome bruker andel-teksten til andelen på hull 1–6.
      // Den skriver aldri `hcp_allowance_pct`: hull 7–18 regner av fullt
      // banehandicap. Tomt = 85, formatets start.
      patsomeFourballAllowancePct:
        gameMode === 'patsome' && setupText.allowance !== ''
          ? Number(setupText.allowance)
          : undefined,
    }),
    [gameMode, rosterKey, semifinals, setup, setupText],
  );

  // #2460: bare Kompis, aldri en klubbturnering, en cup eller «Nå»
  // (`canRepeatWeekly`, samme regel som nettet). Appen har ingen liga.
  const repeatWeeklyAllowed =
    intent === 'kompis' &&
    canRepeatWeekly({
      tournamentId: null,
      leagueRoundId: null,
      sourceGameId: null,
      groupId: null,
      teeOffNow,
      isKnockoutBall: knockoutSize !== null,
      gameMode,
    });
  const repeatWeekly = repeatWeeklyAllowed && repeatWeeklyChoice;
  // #2450: rundene fra «Nytt spill» er alltid frittstående (cuper og ligaer
  // lages ikke her), så bare «Nå» skjuler bryteren: da finnes ingen kveld før.
  // Valget sendes uansett.
  const eveningReminderAllowed = !teeOffNow;

  const teamLayout = gameMode
    ? teamLayoutFor(
        gameMode,
        isParStableford(gameMode, resolvedSetup),
        effectiveTeamSize(gameMode, resolvedSetup),
      )
    : null;
  // #3097: adressene som sendes. De formatet ikke har plass til, sendes ikke
  // (`inviteEmailRoom`, samme tak som `PlayersStep` viser), og uten liste på
  // skjermen (lagpåmelding via lenken) sendes ingen.
  const teamSize = teamLayout?.size;
  const takesEmails = gameMode !== null && organiserOnRoster && knockoutSize === null && !hasSeatsInSetup(gameMode);
  const emailRoom = takesEmails
    ? inviteEmailRoom({ cap: maxPlayersForMode(gameMode, teamSize), selected: players.length })
    : 0;
  const sentInviteEmails = useMemo(() => inviteEmails.slice(0, emailRoom), [emailRoom, inviteEmails]);
  const typedGuest = useTypedGuest();
  const typedEmail = useTypedInviteEmail({ added: inviteEmails, room: emailRoom, onAdd: addInviteEmail });

  // #3198: valget følger formatet og banen, som i nettets `useGameFormState`: et
  // format uten valget gir alle 18, og det gjør «Siste ni» på en bane med 9 hull
  // også. Et sidehull runden ikke spiller, går tilbake til «Velg hull senere».
  // Settes under tegningen, og bare når verdien endrer seg.
  const nineHoles = (courses.data ?? []).find((c) => c.id === courseId)?.nineHoles ?? false;
  const holeChoice = fitHoleChoice(holeChoiceState, { mode: gameMode, nineHoles });
  if (holeChoice !== holeChoiceState) setHoleChoice(holeChoice);
  const holeRange = holeRangeUnder({ kind: 'choice', choice: holeChoice }, gameMode);
  const sideLdHoles = slotHolesWithin(common.sideLdHoles, holeRange);
  const sideCtpHoles = slotHolesWithin(common.sideCtpHoles, holeRange);
  if (sideLdHoles !== common.sideLdHoles || sideCtpHoles !== common.sideCtpHoles) {
    setCommon((prev) => ({ ...prev, sideLdHoles, sideCtpHoles }));
  }
  // Mens formatet er tomt, venter hullene, og da venter lengste drive også.
  if (gameMode !== null && longestDriveForHoles(common, holeRange) !== common) {
    setCommon((prev) => longestDriveForHoles(prev, holeRange));
  }
  // Står sideturneringen på, har den en konkurranse også når runden kortes til ni hull.
  const chooseHoles = (next: HoleChoice) => {
    setHoleChoice(next);
    // Bare når runden blir ni hull: en 0 satt på ni hull er arrangørens egen.
    if (!isFullRound(holeRange)) return;
    const range = holeRangeUnder({ kind: 'choice', choice: next }, gameMode);
    setCommon((prev) =>
      prev.sideTournamentEnabled
        ? { ...prev, ...longestDriveWhenOn(prev, prev.sideCtpCount, range) }
        : prev,
    );
  };

  const draft = useMemo<GameDraft | null>(() => {
    if (!gameMode) return null;
    return withoutUnusedChoices({
      name: common.name,
      gameMode,
      courseId,
      teeBoxId,
      // «Nå»: tiden settes ved publisering (`publishGame`), så den står tom her.
      teeOffAt: teeOffNow ? null : teeOffInstant(teeOff),
      // #3099: runden husker sonen telefonen står i.
      timezone: deviceTimeZone(),
      teeOffNow,
      startType,
      holeChoice,
      teeIntervalMinutes: teeInterval,
      // Shamble har andelen i sitt eget oppsett, og bare med Netto (#2570).
      hcpAllowancePct:
        hasHcpAllowanceField(gameMode) ||
        (gameMode === 'shamble' && (resolvedSetup.shambleScoring ?? 'net') === 'net')
          ? allowancePct
          : undefined,
      requirePeerApproval: common.requirePeerApproval,
      scoreVisibility: common.scoreVisibility,
      sideTournamentEnabled: common.sideTournamentEnabled,
      sideLdCount: common.sideLdCount,
      sideCtpCount: common.sideCtpCount,
      sideLdHoles: common.sideLdHoles,
      sideCtpHoles: common.sideCtpHoles,
      players,
      teamNames,
      setup: resolvedSetup,
      entryFeeKr: fee.entryFee === '' ? 0 : Number(fee.entryFee),
      paymentLink: fee.paymentLink,
      prizes: fee.prizes,
      groupId: intent === 'klubb' && clubId !== '' ? clubId : null,
      registrationMode: registration.mode,
      registrationType: registration.type,
      letFriendsSkipGate: registration.letFriendsSkipGate,
      repeatWeekly,
      eveningReminder,
      inviteEmails: sentInviteEmails,
      registrationCap: capInBounds(
        registrationCap,
        organizerCapBounds(gameMode, { team_size: effectiveTeamSize(gameMode, resolvedSetup) }),
      ),
      signupDeadlineAt: signupDeadline ? teeOffInstant(signupDeadline) : null,
      waitlistEnabled,
    });
  }, [allowancePct, clubId, common, courseId, eveningReminder, fee, gameMode, holeChoice, intent, players, registration, registrationCap, repeatWeekly, resolvedSetup, sentInviteEmails, signupDeadline, startType, teamNames, teeBoxId, teeInterval, teeOff, teeOffNow, waitlistEnabled]);

  // #3097 PR 2: en passert tee-off gjør Tee-off-raden rød og knappen grå, som
  // nettets `canPublish` (`teeOffInPast`). `publishGame` sjekker det samme.
  const teeOffPast = draft?.teeOffAt != null && isTeeOffInPast(draft.teeOffAt);

  // #2570, #3097: bare gjester og ingen e-post betyr at ingen kan føre slag.
  // Samme regel som nettets «Klar?» og publisering (`guestOnlyRoster`).
  const guestsOnly =
    draft !== null &&
    guestOnlyRoster({
      playerIds: draft.players.map((p) => p.userId),
      guestIds,
      inviteEmailCount: draft.inviteEmails?.length ?? 0,
    }) === 'block';

  // #3199: trekningen som gjelder lista slik den er nå.
  const drawRoster = players.map((p) => p.userId).sort().join();
  const draw = knockoutSize !== null && drawn?.roster === drawRoster ? drawn.draw : null;
  const guestBalls = (draw?.balls ?? []).flatMap((ball, i) => (ball.every((id) => guestIds.has(id)) ? [i + 1] : []));

  // Settes rett før veiviseren byttes ut med kvitteringen, så sperra under slipper den gjennom.
  const leavingRef = useRef(false);
  // `busy` is drawn one render late; the ref stops a second tap before that.
  const publishing = useRef(false);
  const pageLock = usePageLock();
  /** For alt på «Klar?» som bytter side eller endrer runden: ingenting skjer før siden er sett. */
  const whenSeen =
    <A extends unknown[]>(act: (...args: A) => void) =>
    (...args: A) => {
      if (!pageLock.isNew()) act(...args);
    };
  const leaveWhenFocused = useLeaveWhenFocused(navigation);

  const publish = useCallback(async () => {
    // Dobbelttrykk-låsen står FØRST: to gjennomkjøringer samtidig ville kjempet
    // om den samme raden. Et dobbelttrykk på «Neste: Klar?» treffer også hit.
    if (busy || publishing.current || !draft || pageLock.isNew()) return;
    // #3019: ordfilteret før skrivingen, med feltets navn (tegning 14). Linja står
    // der publiseringens andre feil står.
    const isKnockout = knockoutSize !== null;
    const blocked = isKnockout
      ? firstBlockedWordLine([{ field: FILTER_FIELDS.round, value: draft.name }])
      : blockedWordInDraft(draft);
    if (blocked) {
      setFailure({ text: blocked, action: null });
      return;
    }
    // #1954 D2 (kontrollrunden på #2622): én nett-setning for opprettelsen,
    // den samme som et tidsavbrudd gir, og den samme som resten av appen.
    if (!isDeviceOnline()) {
      setFailure({ text: describeCreateGameFailure('offline'), action: null });
      return;
    }
    if (isKnockout && (draft.hcpAllowancePct ?? 0) > 100) {
      setFailure({ text: describeCreateGameFailure('bad_allowance'), action: null });
      return;
    }
    publishing.current = true;
    setBusy(true);
    setFailure(null);
    try {
      if (isKnockout) {
        const { courseId, teeBoxId, teeOffAt, timezone } = draft;
        if (!draw || !courseId || !teeBoxId || !teeOffAt || !timezone) throw new Error('knockout is not complete');
        const answer = await createKnockout({
          id: gameId,
          name: draft.name.trim() || defaultGameName('mini_cup'),
          tie: draft.setup?.miniCupTie ?? MINI_CUP_DEFAULT_TIE,
          draw: kindOfDraw(draw),
          round2For,
          allowancePct: draft.hcpAllowancePct ?? 100,
          eveningReminder,
          balls: draw.balls,
          courseId,
          teeBoxId,
          firstTeeOffAt: teeOffAt,
          intervalMinutes: teeInterval,
          timezone,
        });
        if (answer.ok) {
          leaveWhenFocused(() => {
            leavingRef.current = true;
            backTo(navigation, 'Knockout', { knockoutId: answer.id });
          });
          return;
        }
        const names = answer.userIds.flatMap((id) => knownPlayers.find((p) => p.id === id)?.name || []);
        setFailure({ text: createKnockoutFailure({ ...answer, names, size: knockoutSize }), action: null });
        setBusy(false);
        return;
      }
      const result = await publishGame(draft, gameId);
      if (result.ok) {
        // #3097 PR 6: publiseringen lander på kvitteringen, som nettets
        // `/games/[id]/klar`. Den tar veiviserens plass (`backTo`, regel 3 i
        // §Tilbake): en ferdig veiviser ligger aldri igjen i stacken, og
        // tilbake fra spillet gir kvitteringen. A screen opened on top (a push
        // notification) stays in front; the receipt opens when the wizard is
        // in front again.
        const { gameId: createdGameId, emailInvites } = result;
        leaveWhenFocused(() => {
          leavingRef.current = true;
          backTo(navigation, 'GameReady', { gameId: createdGameId, ...(emailInvites && { emailInvites }) });
        });
        return;
      }
      // Lista må hentes på nytt for å ha med den som har fått konto.
      if (result.error === 'not_guest') (intent === 'klubb' ? reloadClubs : reloadCandidates)();
      const inRound = guests.filter((g) => draft.players.some((p) => p.userId === g.id && p.isGuest));
      setFailure({
        // Svaret sier ikke hvilken gjest det gjelder. Med én gjest er det gitt.
        text: describeCreateGameFailure(result.error, inRound.length === 1 ? inRound[0]?.name : undefined),
        action: createFailureBelongsOnWeb(result.error) ? 'web' : null,
      });
    } catch {
      // `publishGame` svarer nettfeil med en kode; et kast her er noe annet.
      setFailure({ text: describeCreateGameFailure('db_game'), action: null });
    } finally {
      publishing.current = false;
    }
    // Bevisst utenfor `finally`: på suksess er skjermen borte, og knappen skal
    // ikke låses opp igjen på vei ut.
    setBusy(false);
  }, [busy, draft, draw, eveningReminder, gameId, guests, intent, knockoutSize, knownPlayers, navigation, leaveWhenFocused, pageLock, reloadCandidates, reloadClubs, round2For, teeInterval]);

  const stepIndex = STEPS.indexOf(step);

  // #3097 PR 5: lagskjermen, nettets andre skjerm på steg 4. Den finnes for
  // lagformatene og singles matchplay, og vises bare når den har innhold
  // (`teamsAssignmentParts`), så den står aldri tom.
  const personOf = (id: string) =>
    id === userId
      ? profile.data
        ? { name: profile.data.name, nickname: profile.data.nickname, hcpIndex: profile.data.hcpIndex, pending: selfPending }
        : null
      : (knownPlayers.find((c) => c.id === id) ?? null);
  // #3097: to Ola i samme spill skal ikke begge stå som «Ola» i lagsteget.
  const shortNameById = new Map<string, string>();
  const playingPeople = players.flatMap((p) => {
    const who = personOf(p.userId);
    return who ? [{ id: p.userId, name: who.name, nickname: who.nickname }] : [];
  });
  shortDisplayNames(playingPeople).forEach((short, i) => shortNameById.set(playingPeople[i]!.id, short));
  const shortNameOf = (id: string) => shortNameById.get(id) ?? '';
  const hcpOf = (id: string) => {
    const who = personOf(id);
    return who && !who.pending ? who.hcpIndex : null;
  };
  // #2450: «Slik ser den ut», varselet slik den første i flight 1 får det, som
  // nettets `eveningReminderPreview`: flightens tid, spillerens tee og fornavnene
  // på de andre i flighten. Uten startgrupper går runden ut samlet, uten flight.
  const eveningReminderPreview = (d: GameDraft) => {
    if (!d.teeOffAt) return null;
    const group = startGroupsForDraft(d)[0];
    const [first, ...mates] = group?.players ?? [];
    const own = first ? d.players.find((p) => p.userId === first.user_id)?.teeBoxId : undefined;
    const tee = first ? playerTeeOf(courseTees, selectedTee, own) : selectedTee;
    const { flight_mates, flight_mates_more } = summarizeFlightMates(
      // Som serveren (`inboxPerson`); appens spillerliste har ingen adresse å maskere.
      mates.map((m) => inboxPerson(personOf(m.user_id)?.name)?.short ?? null),
    );
    return eveningReminderPreviewText({
      gameName: d.name,
      teeOffAt: group?.teeOffAt ?? d.teeOffAt,
      courseName: draftCourse(d, courses.data).course?.name ?? null,
      teeName: tee?.name ?? null,
      flight: group ? group.group : null,
      mates: flight_mates,
      more: flight_mates_more,
    });
  };
  const balancePlayers = balancePlayersOf(players, (id) => {
    const who = personOf(id);
    return who ? { name: who.name, hcpIndex: who.hcpIndex, pending: who.pending } : null;
  });
  const teamModel = gameMode
    ? teamScreenModel({ mode: gameMode, setup: resolvedSetup, picks: players, balance: balancePlayers })
    : null;
  const hasTeamsScreen = teamModel !== null && (teamModel.format.requiresTeams || teamModel.format.isMatchplay);
  const teamsScreenHasContent =
    teamModel !== null &&
    (teamModel.parts.sides || teamModel.parts.teams || teamModel.parts.flights || teamModel.parts.tee);
  const showTeamsScreen = step === 'players' && teamsScreen && hasTeamsScreen && teamsScreenHasContent;
  // #3199: Minicup har semifinalene der lagformatene har lagene. Ikke
  // `hasTeamsScreen`: den tar bort valget av tee per spiller på velgeren.
  const isMiniCup = gameMode === 'mini_cup';
  const showMiniCupScreen = step === 'players' && teamsScreen && isMiniCup && knockoutSize === null;
  const showDrawScreen = step === 'players' && teamsScreen && draw !== null;
  const secondScreen = showTeamsScreen || showMiniCupScreen || showDrawScreen;
  // Et ukjent handicap (profilen er ikke ferdig) kan ikke stå i rekkefølgen.
  const drawPlayers = players.map((p) => ({ userId: p.userId, hcpIndex: hcpOf(p.userId) }));
  const drawAgain = (way: DrawWay) => setDrawn({ roster: drawRoster, draw: drawKnockout(way, drawPlayers) });
  /** Skjermen etter spillerlista: lagene, semifinalene eller trekningen. */
  const openSecondScreen = () => {
    if (knockoutSize !== null && draw === null) drawAgain(drawn?.draw.way ?? 'random');
    setTeamsScreen(true);
    setStep('players');
  };
  const knockoutNameOf = (id: string) =>
    shortNameOf(id) || (id === userId ? MINI_CUP_SETUP_TEXT.you : MINI_CUP_SETUP_TEXT.unknownPlayer);
  const miniCupNames = players.map(
    (p) => knockoutNameOf(p.userId),
  );
  const miniCupPairing = resolvedSetup.miniCupPairing ?? FOUR_SEAT_PAIRINGS[0];
  const miniCupTie = resolvedSetup.miniCupTie ?? MINI_CUP_DEFAULT_TIE;
  const mixedPage = step === 'players' && gameMode === 'mixed_round' ? mixedPageState : null;
  // Navnene leses fra lista hver gang: bytter arrangøren en spiller, får den nye plassen.
  const mixedNames = () =>
    [1, 2, 3, 4].map((seat) => {
      const id = players.find((p) => p.teamNumber === seat)?.userId ?? '';
      return shortNameOf(id) || (id === userId ? MIXED_SETUP_TEXT.you : MIXED_SETUP_TEXT.unknown);
    });
  /** Fram i oppsettet, eller et valg på siden som står. */
  const openMixedPage = (next: MixedRoundPage | 'ready', mixedRound?: MixedRoundDraft) => {
    if (pageLock.isNew()) return;
    if (mixedRound) changeSetup({ mixedRound });
    if (next === 'ready') goNext();
    else setMixedPage(next);
  };
  /** Fra spillerlista: alle fire får plassen sin, og en som har en, beholder den. */
  const openMixedSetup = () => {
    applyTeams(
      seatFourPlayers(players.map((p) => ({ ...p, team_number: p.teamNumber }))).map((p) => ({
        ...p,
        teamNumber: p.team_number,
        flightNumber: p.flight_number,
      })),
    );
    openMixedPage({ at: 'templates' });
  };
  // #3097: nettets regel for steg 4 (`stepFourPlayers`): «Neste» er grå med
  // «Mangler: …» når lista ikke stemmer med formatet. En valgfri lista og en tom
  // liste slipper gjennom, som nettets `canAdvance`.
  const stepFour =
    gameMode && teamModel
      ? stepFourPlayers({
          gameMode,
          teamSize: teamModel.format.teamSize,
          shambleCount: shambleCountFor(resolvedSetup),
          selectedPlayerIds: players.map((p) => p.userId),
          teamByPlayer: Object.fromEntries(
            players.flatMap((p) => (p.teamNumber === null ? [] : [[p.userId, p.teamNumber] as const])),
          ),
          flightByPlayer: Object.fromEntries(
            players.flatMap((p) => (p.flightNumber == null ? [] : [[p.userId, p.flightNumber] as const])),
          ),
        })
      : null;
  // #3199: en Minicup med fem kan aldri starte, så der stopper for mange også når
  // lista er valgfri.
  const tooManyForMiniCup = isMiniCup && players.length > MINI_CUP_PLAYERS;
  const knockoutCountText = knockoutSize === null ? null : wrongCountText(knockoutSize, players.length);
  const playersOk =
    knockoutSize !== null
      ? knockoutCountText === null
      : (rosterOptional && !tooManyForMiniCup) || players.length === 0 || (stepFour?.valid ?? true);
  const playersBlock = playersOk ? null : (knockoutCountText ?? (stepFour?.missing ? missingLine(stepFour.missing) : ''));
  // #2479: a name on a team card follows the signup's rule (3–40 characters),
  // checked before «Neste» like the rest of the screen. Teams without players
  // are not saved, so their names do not block.
  const teamNameBlock = (() => {
    for (const team of [...teamsWithPlayers(players)].sort((a, b) => a - b)) {
      const error = validateTeamCardName(teamNames[team]);
      if (error) {
        return describeCreateGameFailure(error.code === 'teamNameTooShort' ? 'team_name_too_short' : 'team_name_too_long');
      }
    }
    return null;
  })();
  const pickTarget = gameMode
    ? knockoutSize ?? playerTarget({
        gameMode,
        intent: intent === 'klubb' ? 'klubb' : 'kompis',
        expectedPlayerCount: intent === 'kompis' ? playerCount : undefined,
      })
    : null;
  // Linja under tittelen, som nettets: velgeren «Best ball · 4 spillere, 2 lag à 2»
  // (`pickerSubtitle`), lagskjermen «Velg …» (`stepFourInstruction`).
  const stepSubtitle =
    step !== 'players' || !gameMode || !teamModel || showMiniCupScreen || showDrawScreen || mixedPage
      ? null
      : showTeamsScreen
        ? (() => {
            const instruction = stepFourInstruction({ gameMode, teamSize: teamModel.format.teamSize });
            return instruction ? instructionText(instruction) : null;
          })()
        : pickerSubtitleText(
            APP_MODE_LABELS[gameMode],
            pickerSubtitle({ gameMode, target: pickTarget, teamSize: teamModel.format.teamSize }),
          );
  // Tilbake fra «Klar?» går til lagskjermen når den gjelder, som nettets `goPrev`.
  const teamsScreenApplies =
    (hasTeamsScreen && teamsScreenHasContent && organiserOnRoster) || (isMiniCup && players.length > 0);

  // #2746 (`docs/user-flows.md` §Tilbake): pila, sveipet og Android-tilbake går
  // ett steg tilbake, som «Tilbake»-knappen. På første steg står ingen sperre,
  // og veiviseren lukkes. `replace` til spillet er også en fjerning, så
  // `leavingRef` slipper den gjennom, samme mønster som `EndGame.tsx`. Mens
  // publiseringen pågår, gjør tilbake ingenting, så svaret lander på steget det
  // ble sendt fra. Hooken bytter tilbakekall hver render, så `stepIndex` og
  // `busy` er alltid ferske. Etter kildekoden går sveipet på iOS samme vei som
  // pila (`onNativeDismissCancelled`), men det er ikke prøvd på en telefon.
  usePreventRemove(stepIndex > 0, ({ data }) => {
    if (leavingRef.current) navigation.dispatch(data.action);
    else if (busy) return;
    else if (secondScreen) setTeamsScreen(false);
    else if (mixedPage) setMixedPage(mixedRoundBack(mixedPage, mixedRoundDraftOf(setup).template));
    else {
      const prev = STEPS[stepIndex - 1]!;
      setTeamsScreen(prev === 'players' && teamsScreenApplies);
      setMixedPage(prev === 'players' ? { at: 'setup' } : null);
      setStep(prev);
    }
  });
  // #3097: toppen følger steget. Før tegningen, så kickeren aldri står ett steg bak.
  const onMixedPart = mixedPage !== null && mixedPage.at !== 'templates' && mixedPage.at !== 'setup';
  useLayoutEffect(() => {
    navigation.setOptions(onMixedPart ? MIXED_PART_TOP : wizardTopOptions(stepIndex));
  }, [navigation, onMixedPart, stepIndex]);
  // #3097 tillegg 5, punkt 6: hvert steg starter øverst, også når du går tilbake.
  // Uten dette arver steget rulleposisjonen fra forrige steg.
  const scrollRef = useRef<ScrollView>(null);
  // Brettet på spillersteget ligger over innholdet; polstringen under er like høy som det.
  const bar = useFixedBar();
  useLayoutEffect(() => {
    scrollRef.current?.scrollTo({ y: 0, animated: false });
    pageLock.opened();
  }, [step, secondScreen, mixedPage?.at, pageLock]);
  const clubChosen = isValidClubChoice({
    intent: intent === 'klubb' ? 'klubb' : 'kompis',
    groupId: clubId,
    clubIds: clubs.map((c) => c.id),
  });
  // Steg 3: en passert tid stopper «Neste», som nettets `stepValid` (`teeOffInPast`).
  const stepTeeOffPast = !teeOffNow && isTeeOffInPast(teeOffInstant(teeOff));
  // Setningen står rødt i steget, så her er den tom og bare gjør «Neste» grå.
  const formatCountBlock =
    step === 'format' && isMiniCup && knockoutChoices.length > 1 && wrongCountText(knockoutPlayers, playerCount) ? '' : null;
  const blocker =
    step === 'players'
      ? (playersBlock ??
        (showTeamsScreen ? teamNameBlock : showDrawScreen && guestBalls.length > 0 ? guestBallText(guestBalls) : null))
      : (formatCountBlock ?? stepBlocker(step, intent, gameMode, clubChosen, courseId, teeBoxId, stepTeeOffPast));

  // Cup lages i sin egen veiviser (#2752). Den legges oppå typevalget, så
  // tilbake derfra står du her igjen med Cup valgt.
  const goNext = () => {
    if (step === 'type' && intent === 'cup') {
      openOrReturn(navigation, 'CreateCup');
      return;
    }
    setTeamsScreen(false);
    setMixedPage(null);
    setStep(STEPS[stepIndex + 1]!);
  };
  // #3097: et trykk på en flis velger typen og går videre, som nettets
  // `handleIntentSelect`. Cup åpner sin egen veiviser.
  const chooseIntent = (next: AppIntent) => {
    selectIntent(next);
    if (next === 'cup') openOrReturn(navigation, 'CreateCup');
    else setStep('format');
  };
  // Nettets regel: på steg 2 står «Neste» først når et format er valgt, rett
  // under oppsettet. «Klar?» har publiseringsknappen sin.
  // Brettet på velgeren (nettets `PlayerTray`): «Neste: lagene» når lagskjermen har
  // innhold eller lista er påkrevd, ellers «Neste: Klar?».
  const trayToTeams =
    hasTeamsScreen && players.length > 0 && (teamsScreenHasContent || !rosterOptional);
  const trayToMiniCup = isMiniCup && players.length > 0;
  const showTray = step === 'players' && gameMode !== null && !secondScreen && !mixedPage && organiserOnRoster;
  // #3097 tillegg 5, punkt 12: på Android krymper KeyboardInset roten til rett over
  // tastaturet, og brettet (`position: absolute`, bunn 0) legger seg da over de
  // nederste dp-ene av rullefeltet, der Android ruller det fokuserte feltet til.
  // Gjesteskjemaet og e-postfeltene endte under brettet. Mens tastaturet er oppe
  // vises derfor ikke brettet, og polstringen under innholdet er den vanlige. På
  // iOS dekker tastaturet selv brettet, og iOS ruller feltet over tastaturet.
  const trayShown = showTray && !(Platform.OS === 'android' && keyboardShown);
  // #3097 PR 5: på velgeren står knappen i brettet. Lagskjermen, og steget uten
  // liste (lagpåmelding via lenken), har «Neste».
  const showNext =
    step === 'format' ? gameMode !== null : step === 'players' ? !showTray && !mixedPage : step !== 'summary';
  const registrationShown = !(intent === 'klubb' || teeOffNow || knockoutSize !== null || hasSeatsInSetup(gameMode));
  const stepTitle =
    step === 'type'
      ? ARRANGEMENT_TEXT.title
      : step === 'format'
        ? WIZARD_TEXT.formatTitle
        : step === 'course'
          ? WHERE_WHEN_TEXT.title
          : showMiniCupScreen
            ? APP_MODE_LABELS.mini_cup
            : // `KnockoutDrawStep` har tittelen ved siden av knappen.
              showDrawScreen
              ? null
              : step === 'players' && !mixedPage && (showTeamsScreen || !registrationShown)
                ? PLAYERS_TEXT.title
                : null;

  // Belte og seler, som webbens #721-backstop: ingen skal kunne publiseres på et
  // tee-sett teen ikke rater — banehandicapet fryses fra det settet ved start.
  // Med klem-ved-lesning slår den i praksis bare ut på en tee helt uten rating,
  // og der er veien ut linja i spillersteget: velg en annen tee.
  // #3105: hver mot teen hen spiller fra.
  const everyoneOnRatedTee = players.every((p) =>
    p.teeBoxId ? teeAvailability(playerTeeOf(courseTees, selectedTee, p.teeBoxId))[p.teeGender] : teeAvail[p.teeGender],
  );

  const setupSheet = (sections: readonly SetupSection[]) =>
    gameMode ? (
      <SetupStep
        holeRange={holeRange}
        startType={startType}
        sections={sections}
        mode={gameMode}
        common={common}
        onCommon={(patch) => setCommon((prev) => ({ ...prev, ...patch }))}
        setup={setup}
        onSetup={changeSetup}
        text={setupText}
        onText={(patch) => setSetupText((prev) => ({ ...prev, ...patch }))}
        fee={fee}
        onFee={changeFee}
      />
    ) : null;

  const tray =
    trayShown && gameMode ? (
      <PlayerTray
        selected={players.map((p) => ({ id: p.userId, name: personOf(p.userId)?.name ?? null }))}
        target={pickTarget}
        buttonLabel={
          gameMode === 'mixed_round'
            ? MIXED_SETUP_TEXT.nextSetup
            : trayToTeams
              ? teamModel?.format.requiresTeams
                ? FOOTER_TEXT.nextTeams
                : FOOTER_TEXT.nextSides
              : trayToMiniCup
                ? knockoutSize !== null ? DRAW_TEXT.next : MINI_CUP_SETUP_TEXT.next
                : FOOTER_TEXT.nextReady
        }
        canAdvance={
          trayToTeams ? teamsScreenHasContent : playersOk && (gameMode !== 'mixed_round' || players.length === 4)
        }
        // Nettets `nextDisabledHint`: «Mangler: …» fra `stepFourPlayers`.
        disabledHint={playersBlock || null}
        onNext={() => {
          // #3199: en skrevet adresse blir lagt til, eller stopper steget ved feltet.
          if (takesEmails && !typedEmail.settle()) return;
          // #3174: en gjest som er skrevet, men ikke lagt til, stopper steget ved feltet.
          if (!typedGuest.settle()) return;
          if (gameMode === 'mixed_round') openMixedSetup();
          else if (trayToTeams || trayToMiniCup) openSecondScreen();
          else goNext();
        }}
        bottomInset={bottomInset}
        onHeight={bar.onBarHeight}
        inPage={!bar.fixed}
      />
    ) : null;

  return (
    <View style={[styles.root, { backgroundColor: colors.bg }]} onLayout={bar.onAreaLayout} testID="create-area">
    <SearchScrollView
      ref={scrollRef}
      {...KEYBOARD_SCROLL_PROPS}
      {...KEYBOARD_TAP_PROPS}
      // #1954 D3: luften under innholdet står over systemlinja, og ikke mens tastaturet er oppe (useBottomInsetUnlessKeyboard).
      // Med brettet står systemlinja under brettet, ikke under innholdet.
      contentContainerStyle={[ui.scroll, { paddingBottom: trayShown ? (bar.fixed ? bar.height : 0) : 20 + bottomInset }]}
      testID="create-screen"
    >
      {stepTitle ? (
        <Text
          style={[styles.stepTitle, showMiniCupScreen && styles.miniCupTitle, { color: colors.text }]}
          accessibilityRole="header"
          // «Sluttspill» skal ha plass på én linje på største skrift.
          maxFontSizeMultiplier={showMiniCupScreen ? 2.9 : TITLE_TEXT_CAP}
          testID="create-step-title"
        >
          {stepTitle}
        </Text>
      ) : null}
      {stepTitle && stepSubtitle ? (
        <Text style={[styles.stepSubtitle, { color: colors.muted }]} testID="create-step-subtitle">
          {stepSubtitle}
        </Text>
      ) : null}

      {step === 'type' ? (
        <TypeStep
          intents={intents}
          selected={intent}
          onSelect={chooseIntent}
          onRetryClubs={clubOptions.failed && clubOptions.data === null ? reloadClubs : null}
        />
      ) : null}

      {step === 'format' ? (
        <FormatStep
          beforeList={
            intent === 'klubb' && clubs.length > 0 ? (
              <ClubPicker
                clubs={clubs}
                selected={clubId}
                onSelect={(id) => {
                  if (id === clubId) return;
                  setClubId(id);
                  // Lista er den valgte klubbens medlemmer.
                  setPicked(startRoster('klubb', userId));
                }}
              />
            ) : null
          }
          entries={formats.data}
          failed={formats.failed}
          selected={gameMode}
          onSelect={selectMode}
          onRetry={formats.reload}
          playerCount={intent === 'kompis' ? playerCount : null}
          onPlayerCount={setPlayerCount}
          knockout={{
            choices: knockoutChoices,
            players: knockoutPlayers,
            onPlayers: chooseKnockoutPlayers,
            onRetrySizes: formatIntent === 'kompis' && myKnockouts.data?.ok === false ? myKnockouts.reload : null,
          }}
          teamSize={gameMode && isParStableford(gameMode, setup) ? 2 : gameMode ? effectiveTeamSizeFor(gameMode, setup) : 1}
          // Formatets eget oppsett står rett under det valgte formatet (#2454).
          setup={
            gameMode ? (
              <SetupStep
                holeRange={holeRange}
                startType={startType}
                mode={gameMode}
                common={common}
                onCommon={(patch) => setCommon((prev) => ({ ...prev, ...patch }))}
                setup={setup}
                onSetup={changeSetup}
                text={setupText}
                onText={(patch) => setSetupText((prev) => ({ ...prev, ...patch }))}
                fee={fee}
                onFee={changeFee}
                playerCount={intent === 'kompis' ? playerCount : null}
              />
            ) : null
          }
        />
      ) : null}

      {step === 'course' ? (
        <CourseStep
          key={courseReturns}
          courses={courses.data}
          failed={courses.failed}
          courseId={courseId}
          teeBoxId={teeBoxId}
          teeOff={teeOff}
          onCourse={(id) => {
            setCourseId(id);
            // Teene hører til banen. Beholdt tee fra forrige bane ville vært en
            // fremmed rad i `tee_boxes` og gitt et banehandicap fra feil bane.
            // Har banen bare én tee, er den valgt, som nettets `setCourseId`.
            const tees = (courses.data ?? []).find((c) => c.id === id)?.tees ?? [];
            setTeeBoxId(tees.length === 1 ? tees[0]!.id : null);
            clearOwnTees();
          }}
          onTee={chooseRoundTee}
          onTeeOff={setTeeOff}
          onRetry={courses.reload}
          recentCourses={recentCourses.data ?? []}
          teeOffNow={teeOffNowAllowed ? { value: teeOffNow, onChange: setTeeOffNowChoice } : undefined}
          shotgun={
            gameMode && isFixedGroupOfFour(gameMode)
              ? undefined
              : { value: startType === 'shotgun', onChange: (on) => setStartType(on ? 'shotgun' : 'first_tee') }
          }
          holes={
            gameMode && modeHasHoleChoice(gameMode) ? { value: holeChoice, onChange: chooseHoles } : undefined
          }
          onAddTee={courseId ? (tee) => addTeeToCourse(courseId, tee) : undefined}
          loadPendingSince={courseId ? () => fetchPendingProposalSince(courseId, userId) : undefined}
          onTeeAdded={(name, id) => {
            if (!courseId) return;
            setPendingTee({ courseId, name, id });
            courses.reload();
          }}
          onCreateCourse={(search) => navigation.navigate('CreateCourse', { name: search })}
          // Mens profilen hentes, og om lesingen feiler, står den som
          // «ikke admin». Å skjule en knapp et øyeblikk er en bedre feil enn å
          // love en dør som er låst, og steget har ingen feillinje for
          // profilen: det handler om bane og tid.
          isAdmin={profile.data?.isAdmin === true}
        />
      ) : null}

      {showTeamsScreen && gameMode && teamModel && draft ? (
        <TeamsStep
          model={teamModel}
          players={players}
          nameOf={shortNameOf}
          hcpOf={hcpOf}
          onPlayers={applyTeams}
          onBalance={() => {
            const dealt = balancedAssignment(gameMode, resolvedSetup, balancePlayers);
            if (dealt) applyTeams(applyAssignment(players, dealt));
          }}
          onRandom={() => {
            const drawn = randomAssignment(gameMode, resolvedSetup, players.map((p) => p.userId));
            if (drawn) applyTeams(applyAssignment(players, drawn));
          }}
          startGroups={startGroupsForDraft(draft)}
          teeInterval={teeInterval}
          onTeeInterval={setTeeInterval}
          teeAvailability={teeAvail}
          teeRatings={selectedTee?.ratings ?? null}
          tees={courseTees}
          roundTee={selectedTee}
          teeNote={teeChoiceNote(teeAvail, courseTees.length)}
          onTee={assignTee}
          onTeeBox={assignTeeBox}
          teamNames={teamNames}
          onTeamName={(team, name) => setTeamNames((cur) => ({ ...cur, [team]: name }))}
        />
      ) : null}

      {showMiniCupScreen ? (
        <MiniCupSetup
          names={miniCupNames}
          pairing={miniCupPairing}
          tie={miniCupTie}
          onPairing={(pairing) => setSemifinals({ roster: rosterKey, pairing })}
          onTie={(tie) => changeSetup({ miniCupTie: tie })}
        />
      ) : null}

      {showDrawScreen && draw && knockoutSize !== null && draft?.teeOffAt ? (
        <KnockoutDrawStep
          size={knockoutSize}
          draw={draw}
          nameOf={knockoutNameOf}
          canDrawByHandicap={canDrawByHandicap(drawPlayers)}
          teeOffAt={draft.teeOffAt}
          intervalMinutes={teeInterval}
          tie={miniCupTie}
          round2For={round2For}
          allowancePct={draft.hcpAllowancePct ?? 100}
          allowanceField={setupSheet(['handicap'])}
          onDraw={drawAgain}
          onSwap={(one, other) => setDrawn({ roster: drawRoster, draw: swapInDraw(draw, one, other) })}
          onInterval={setTeeInterval}
          onTie={(tie) => changeSetup({ miniCupTie: tie })}
          onRound2For={setRound2For}
        />
      ) : null}

      {mixedPage ? (
        <MixedRoundFlow
          page={mixedPage}
          onPage={openMixedPage}
          draft={mixedRoundDraftOf(setup)}
          onDraft={(mixedRound) => {
            if (!pageLock.isNew()) changeSetup({ mixedRound });
          }}
          names={mixedNames()}
          onDone={() => openMixedPage('ready')}
        />
      ) : null}

      {step === 'players' && gameMode && !secondScreen && !mixedPage ? (
        <PlayersStep
          knockoutSize={knockoutSize}
          candidates={rosterSource}
          failed={intent !== 'klubb' && candidates.failed && candidates.data === null}
          meId={userId}
          selfPending={selfPending}
          mode={gameMode}
          players={players}
          teamLayout={teamLayout}
          teeAvailability={teeAvail}
          teeRatings={selectedTee?.ratings ?? null}
          tees={courseTees}
          roundTee={selectedTee}
          teePerPlayer={!hasTeamsScreen && knockoutSize === null}
          lastPlayed={lastPlayed}
          self={profile.data ? { name: profile.data.name, nickname: profile.data.nickname, hcpIndex: profile.data.hcpIndex } : null}
          onToggle={togglePlayer}
          onTee={assignTee}
          onTeeBox={assignTeeBox}
          onRetry={candidates.reload}
          guests={guests}
          inviteEmails={inviteEmails}
          onAddGuest={addGuest}
          typedEmail={typedEmail}
          typedGuest={typedGuest}
          onRemoveEmail={removeInviteEmail}
          club={intent === 'klubb'}
          // #2840 del 4: påmeldingsvalget for en kompisrunde. Klubbturneringen har det
          // ikke: den er låst til «Jeg velger dem nå» og Individuelt (#643).
          // #3097 PR 4: med «Nå» starter runden før noen kan melde seg på, så
          // valget står ikke (nettets `showsPlayerSource`).
          registration={
            !registrationShown ? null : (
              <RegistrationChoice
                mode={registration.mode}
                type={registration.type}
                letFriendsSkipGate={registration.letFriendsSkipGate}
                supportsTeams={gameModeSupportsTeams(gameMode)}
                organiserOffRoster={!organiserOnRoster}
                onMode={setRegistrationModeChoice}
                onType={setRegistrationTypeChoice}
                onLetFriendsSkipGate={setLetFriendsSkipGate}
                subtitle={stepSubtitle}
              />
            )
          }
          listHeading={
            registration.mode === 'invite_only' ? REGISTRATION_TEXT.listInvite : REGISTRATION_TEXT.listOptional
          }
          organiserOnRoster={organiserOnRoster}
          rosterOptional={rosterOptional}
        />
      ) : null}

      {step === 'summary' && draft && gameMode ? (
        <SummaryStep
          name={common.name}
          onName={(name) => {
            setNameTouched(true);
            setCommon((prev) => ({ ...prev, name }));
          }}
          checklist={readyChecklistRows({
            draft,
            mode: gameMode,
            courses: courses.data,
            guestsOnly,
            clubScoped: intent === 'klubb',
            // #3097: «Dere er N» fra steg 2 (bare kompis), som nettets `readyChecklist`.
            expectedPlayerCount: intent === 'kompis' ? playerCount : undefined,
            warnings: knockoutSize === null ? summaryWarnings(draft, gameMode, { rosterOptional, guestIds }) : [],
            // #2441, #2753: startsperren gjelder bare spillerne på lista. En arrangør
            // som ikke spiller en klubbturnering, stoppes ikke av egen profil.
            pendingProfiles:
              (selfPending && draft.players.some((p) => p.userId === userId) ? 1 : 0) +
              othersPendingCount(draft, rosterSource, userId),
            goTo: whenSeen((target) => {
              setMixedPage(null);
              setStep(target);
            }),
            knockout:
              draw && draft.teeOffAt && knockoutSize !== null
                ? {
                    draw: [KNOCKOUT_READY_TEXT.drawn[kindOfDraw(draw)], MINI_CUP_SETUP_TEXT.ties[miniCupTie].title].join(SEPARATOR),
                    round1: round1Text(teeOff, ballTeeOffs(draft.teeOffAt, teeInterval, draw.balls.length)),
                    round2: round2ForText(knockoutSize)[round2For].title,
                    onEdit: whenSeen(openSecondScreen),
                  }
                : null,
            semifinals: isMiniCup && knockoutSize === null
              ? {
                  value: [
                    players.length === MINI_CUP_PLAYERS
                      ? semifinalsLine(miniCupPairing, miniCupNames)
                      : MINI_CUP_SETUP_TEXT.readyBySeat,
                    MINI_CUP_SETUP_TEXT.ties[miniCupTie].title,
                  ].join(SEPARATOR),
                  onEdit: whenSeen(openSecondScreen),
                }
              : null,
            setup:
              gameMode === 'mixed_round'
                ? {
                    value: SETUP_NAME[draftName(mixedRoundDraftOf(setup))],
                    onEdit: whenSeen(() => {
                      setMixedPage({ at: 'setup' });
                      setStep('players');
                    }),
                  }
                : null,
          })}
          rules={
            gameMode === 'mixed_round' ? (
              <MixedRoundRules
                rules={mixedRoundDraftOf(setup)}
                onChange={whenSeen((change) => changeSetup({ mixedRound: { ...mixedRoundDraftOf(setup), ...change } }))}
              />
            ) : undefined
          }
          checklistNote={
            knockoutSize !== null
              ? KNOCKOUT_READY_TEXT.note
              : isMiniCup
                ? MINI_CUP_SETUP_TEXT.readyNote
                : gameMode === 'mixed_round'
                  ? MIXED_SETUP_TEXT.lockedAfterPublish
                  : null
          }
          seats={
            showsSeatsAndDeadline(registration.mode, intent === 'klubb') ? (
              <SeatsAndDeadlineFor
                draft={draft}
                mode={gameMode}
                cap={draft.registrationCap ?? null}
                onCap={whenSeen(setRegistrationCap)}
                deadline={signupDeadline}
                onDeadline={setSignupDeadline}
                waitlist={waitlistEnabled}
                onWaitlist={whenSeen(setWaitlistEnabled)}
              />
            ) : null
          }
          settings={readySettings({
            draft,
            mode: gameMode,
            text: setupText,
            setup: resolvedSetup,
            sheet: setupSheet,
          // Et sluttspill lagres uten penger, sideturnering og godkjenning av scorekort.
          }).filter((row) => knockoutSize === null || row.key === 'handicap')}
          repeatWeekly={
            repeatWeeklyAllowed
              ? {
                  value: repeatWeekly,
                  onChange: whenSeen(setRepeatWeekly),
                  nextText: repeatWeeklyNextText(draft.teeOffAt),
                }
              : null
          }
          eveningReminder={
            eveningReminderAllowed
              ? {
                  value: eveningReminder,
                  onChange: whenSeen(setEveningReminder),
                  preview: eveningReminderPreview(draw ? ballADraft(draft, draw) : draft),
                }
              : null
          }
          selfPending={selfPending && draft.players.some((p) => p.userId === userId)}
          // #1979: veien ut av «profilen din mangler noe». `EditProfile` ligger i
          // samme stack, og `returnTo` gjør at Lagre kommer TILBAKE hit. Veiviseren
          // står montert under, og fokus-lytteren henter profilen på nytt.
          onEditProfile={whenSeen(() => navigation.navigate('EditProfile', { returnTo: 'CreateGame' }))}
          missingLine={courseId === null || teeBoxId === null ? READY_TEXT.missingPrefix(
            [courseId === null ? 'bane' : null, teeBoxId === null ? 'tee-boks' : null].filter(Boolean).join(', '),
          ) : teeOffPast ? READY_TEXT.teeOffPast : null}
          error={failure?.text ?? null}
          errorAction={failure?.action ?? null}
          publishText={publishLabel({
            playerCount: draft.players.length,
            format: APP_MODE_LABELS[gameMode],
            course: draftCourse(draft, courses.data).course?.name ?? null,
          })}
          busy={busy}
          canPublish={
            courseId !== null &&
            teeBoxId !== null &&
            everyoneOnRatedTee &&
            !guestsOnly &&
            !teeOffPast &&
            (knockoutSize === null || (draw !== null && guestBalls.length === 0)) &&
            (gameMode !== 'mixed_round' || mixedRoundReady(draft))
          }
          onPublish={() => void publish()}
        />
      ) : null}

      {/* #2260 på nettet: «Neste» står alene, 52 pt og 16 fra kanten. Pila i
          toppen er veien tilbake. */}
      {showNext ? (
        <Tap
          testID="create-next"
          accessibilityRole="button"
          accessibilityState={{ disabled: blocker !== null }}
          style={[styles.next, { backgroundColor: colors.primary }, blocker !== null && styles.dimmed]}
          disabled={blocker !== null}
          onPress={goNext}
        >
          <Text style={[styles.nextText, { color: colors.onPrimary }]}>{WIZARD_TEXT.next}</Text>
        </Tap>
      ) : null}

      {blocker && showNext ? (
        <Text style={[styles.nextHint, { color: colors.muted }]} testID="create-next-hint">
          {blocker}
        </Text>
      ) : null}
      {bar.fixed ? null : tray}
    </SearchScrollView>
    {bar.fixed ? tray : null}
    </View>
  );
}

/**
 * #3019: linja for det første feltet med et ord fra ordlista, eller `null`.
 * Rundenavnet først, så premiene i rekkefølgen veiviseren viser dem. Bare
 * premiene som lagres (samme slott som `countPrizesInPlay`): en premie fra et
 * format du har gått bort fra, står ikke på skjermen og skal ikke stoppe runden.
 */
export function blockedWordInDraft(draft: GameDraft): string | null {
  const shape = prizeShapeFor({
    gameMode: draft.gameMode,
    sideEnabled: draft.sideTournamentEnabled === true,
    sideLdCount: draft.sideLdCount ?? 0,
    sideCtpCount: draft.sideCtpCount ?? 0,
  });
  const prizes = draft.prizes;
  const saved = prizes
    ? activePrizeSlots(shape)
        .map((slot) => prizes[slot.key])
        .filter((prize) => prize.description.trim() !== '')
    : [];
  // #2479: the names on the teams that are saved, in team order.
  const teamNames = Object.entries(buildTeamNamesPayload(draft.teamNames ?? {}, teamsWithPlayers(draft.players))).map(
    ([, value]) => ({ field: FILTER_FIELDS.team, value }),
  );
  return firstBlockedWordLine([
    { field: FILTER_FIELDS.round, value: draft.name },
    ...teamNames,
    ...saved.flatMap((prize) => [
      { field: FILTER_FIELDS.prize, value: prize.description, other: 'en annen' as const },
      { field: FILTER_FIELDS.sponsor, value: prize.sponsor },
    ]),
  ]);
}

/** Ball A i sluttspillet, slik varselet kvelden før skriver om den. */
function ballADraft(draft: GameDraft, { balls }: Draw): GameDraft {
  return {
    ...draft,
    name: ballGameName(draft.name, 1, 1),
    players: balls[0]!.flatMap((id) => draft.players.find((p) => p.userId === id) ?? []),
  };
}

/** Hva som mangler før steget er ferdig, eller `null` når det er det. */
function stepBlocker(
  step: Step,
  intent: AppIntent | null,
  gameMode: AppGameMode | null,
  clubChosen: boolean,
  courseId: string | null,
  teeBoxId: string | null,
  teeOffPast: boolean,
): string | null {
  if (step === 'type' && intent === null) return ARRANGEMENT_TEXT.noIntent;
  if (step === 'format' && gameMode === null) return WIZARD_TEXT.noFormat;
  if (step === 'format' && !clubChosen) return CLUB_TEXT.noClub;
  // #3097 PR 4: nettets tre linjer for steg 3 (`wizard.disabledHint.step3*`).
  if (step === 'course' && courseId === null) return WHERE_WHEN_TEXT.blockNoCourse;
  if (step === 'course' && teeBoxId === null) return WHERE_WHEN_TEXT.blockNoTee;
  if (step === 'course' && teeOffPast) return WHERE_WHEN_TEXT.blockTeeOffPast;
  return null;
}

/** En merknad om spillerne på «Klar?» (antall eller lag). Stopper ikke publiseringen. */
interface SummaryWarning {
  key: string;
  text: string;
}

/** Banen og teen i utkastet, slått opp i lista. */
function draftCourse(draft: GameDraft, courses: CourseOption[] | null) {
  const course = (courses ?? []).find((c) => c.id === draft.courseId) ?? null;
  const tee = course?.tees.find((t) => t.id === draft.teeBoxId) ?? null;
  return { course, tee };
}

/** «Byneset North · Gul tee · Best ball» under navnet på kortet (nettets `details`). */
export function cardDetails(draft: GameDraft, mode: AppGameMode, courses: CourseOption[] | null): string {
  const { course, tee } = draftCourse(draft, courses);
  return [
    ...(course ? [course.name, ...(tee ? [teeName(tee.name)] : [])] : []),
    APP_MODE_LABELS[mode],
  ].join(' · ');
}

const SEPARATOR = ' · ';

/**
 * Sjekklista på «Klar?» (#2282): Bane, Format, Tee-off og Spillere, hver med
 * status og «Endre» til steget valget bor på. Statusen er nettets
 * (`readyChecklist`), og verdiene lages med nettets regler (`playersSummary`,
 * `formatRowParts`, `sourceKeyFor`, `playersRowParts`).
 *
 * - Bane er rød uten bane eller tee, Tee-off rød når tiden har passert, og
 *   Spillere rød når lista bare har gjester (#2570): de tre stopper knappen.
 * - Spillere er gul med appens merknader om antall og lag. På nettet stopper de
 *   knappen (rød rad, `missingForPublish`), og en rød rad slår «færre enn
 *   forventet» der; her slår merknadene den på samme måte.
 * - Ellers er Spillere gul når færre er valgt enn «Dere er N» på steg 2
 *   (#3097, `playersWarn`), som på nettet.
 */
export function readyChecklistRows({
  draft,
  mode,
  courses,
  guestsOnly,
  clubScoped,
  expectedPlayerCount,
  warnings,
  pendingProfiles,
  goTo,
  semifinals = null,
  knockout = null,
  setup = null,
}: {
  draft: GameDraft;
  mode: AppGameMode;
  courses: CourseOption[] | null;
  guestsOnly: boolean;
  clubScoped: boolean;
  /** Kompis-antallet fra steg 2; `undefined` i en klubbturnering. */
  expectedPlayerCount?: number;
  warnings: readonly SummaryWarning[];
  /** Valgte spillere med uferdig profil, deg selv medregnet (nettets `pendingProfileCount`). */
  pendingProfiles: number;
  goTo: (step: 'format' | 'course' | 'players') => void;
  /** #3199: semifinalene i en Minicup og regelen ved likt. */
  semifinals?: { value: string; onEdit: () => void } | null;
  /** #3199: trekningen og de to rundene i et Sluttspill for åtte eller seksten. */
  knockout?: { draw: string; round1: string; round2: string; onEdit: () => void } | null;
  /** #3209: raden «Oppsett», bare i Byttelag. */
  setup?: { value: string; onEdit: () => void } | null;
}): ChecklistRow[] {
  const { course, tee } = draftCourse(draft, courses);

  const teamSize = isParStableford(mode, draft.setup)
    ? 2
    : effectiveTeamSizeFor(mode, draft.setup);
  const parts = formatRowParts({ teamSize });
  const formatValue = [
    APP_MODE_LABELS[mode],
    parts.teamSize === 2
      ? READY_TEXT.teamSize2
      : parts.teamSize === 3
        ? READY_TEXT.teamSize3
        : parts.teamSize !== null
          ? READY_TEXT.teamSize4
          : null,
  ]
    .filter(Boolean)
    .join(' · ');

  const teeOffPast = draft.teeOffAt !== null && isTeeOffInPast(draft.teeOffAt);
  const when = invitationWhen(draft.teeOffAt);

  const ids = draft.players.map((p) => p.userId);
  const byTeam = new Map<number, number>();
  for (const p of draft.players) {
    if (p.teamNumber !== null) byTeam.set(p.teamNumber, (byTeam.get(p.teamNumber) ?? 0) + 1);
  }
  const summary = playersSummary({
    count: ids.length,
    isSolo: !draftNeedsTeamAssignment(draft) && !isMatchplayFamily(mode),
    isMatchplay: mode === 'singles_matchplay',
    requiresTeams: draftNeedsTeamAssignment(draft),
    side1: draft.players.filter((p) => p.teamNumber === 1).length,
    side2: draft.players.filter((p) => p.teamNumber === 2).length,
    teamsCount: byTeam.size,
    isBestBall: mode === 'best_ball',
    isParStableford: isParStableford(mode, draft.setup),
    isScramble: isScrambleFamily(mode) || mode === 'shamble',
    teamSize,
    fullTeamsCount: [...byTeam.values()].filter((n) => n === teamSize).length,
    shortTeamsCount: [...byTeam.values()].filter((n) => n === teamSize - 1).length,
  });
  const registration = draftRegistration(draft);
  const source = clubScoped ? null : READY_TEXT.source[sourceKeyFor(registration.mode)];

  // Nettets statusregel. Kodene er appens sperrer: bane, tee og bare gjester.
  // Meldingene leses ikke her (radene under har sin egen tekst).
  const codes: MissingForPublishCode[] = [
    ...(course ? [] : (['course'] as const)),
    ...(tee ? [] : (['tee_box'] as const)),
    ...(guestsOnly ? (['players'] as const) : []),
  ];
  const status = Object.fromEntries(
    readyChecklist({
      codes,
      messages: codes.map(() => ''),
      teeOffPastMessage: teeOffPast ? READY_TEXT.teeOffPast : null,
      intent: clubScoped ? 'klubb' : 'kompis',
      expectedPlayerCount,
      selectedCount: ids.length,
      lockGameMode: false,
      gameMode: mode,
      guestOnly: guestsOnly ? 'block' : 'none',
    }).map((row) => [row.key, row.status]),
  ) as Record<'course' | 'format' | 'teeOff' | 'players', 'ok' | 'warn' | 'block'>;

  // Nettets `playersRowParts`: en gul rad har setningen i stedet for antallet,
  // og «Privat» og «N venter på profil» står foran den (#2441, #3209).
  const appWarn = warnings.length > 0;
  const playersStatus = status.players === 'block' ? 'block' : appWarn ? 'warn' : status.players;
  const playersValue = playersRowParts({
    status: playersStatus === 'warn' ? 'warn' : 'ok',
    selectedCount: ids.length,
    value: appWarn
      ? warnings.map((w) => w.text).join(' ')
      : playersStatus === 'warn'
        ? READY_TEXT.playersWarn(ids.length, expectedPlayerCount ?? 0)
        : playersSummaryText(summary),
    pendingNote: pendingProfiles > 0 ? READY_TEXT.pendingProfiles(pendingProfiles) : null,
    source,
  }).join(SEPARATOR);

  return [
    {
      key: 'format',
      label: READY_TEXT.formatLabel,
      status: status.format,
      value: formatValue,
      onEdit: () => goTo('format'),
    },
    ...(semifinals
      ? [{ key: 'semifinals' as const, label: MINI_CUP_SETUP_TEXT.readyLabel, status: 'ok' as const, ...semifinals }]
      : []),
    ...(knockout
      ? [{ key: 'draw' as const, label: KNOCKOUT_READY_TEXT.draw, status: 'ok' as const, value: knockout.draw, onEdit: knockout.onEdit }]
      : []),
    ...(setup ? [{ key: 'setup' as const, label: MIXED_SETUP_TEXT.setupRow, status: 'ok' as const, ...setup }] : []),
    // `Nyttspill-5-klar`: banen og teen er hver sin rad, begge til steget med banen.
    {
      key: 'course',
      label: READY_TEXT.courseLabel,
      status: status.course,
      value: course ? course.name : READY_TEXT.missingPrefix('bane'),
      onEdit: () => goTo('course'),
    },
    // #3198: bare når runden ikke er alle 18.
    ...(course && draft.holeChoice && draft.holeChoice !== DEFAULT_HOLE_CHOICE
      ? [
          {
            key: 'holes' as const,
            label: WHERE_WHEN_TEXT.holesLabel,
            status: 'ok' as const,
            value: WHERE_WHEN_TEXT[holeChoiceLabelKey(draft.holeChoice, course.nineHoles ?? false)],
            onEdit: () => goTo('course'),
          },
        ]
      : []),
    {
      key: 'tee',
      label: SUMMARY_TEXT.teeLabel,
      status: status.course,
      value: tee ? tee.name : READY_TEXT.missingPrefix('tee-boks'),
      onEdit: () => goTo('course'),
    },
    {
      key: 'teeOff',
      label: knockout ? KNOCKOUT_READY_TEXT.round1 : READY_TEXT.teeOffLabel,
      status: status.teeOff,
      value: draft.teeOffNow
        ? READY_TEXT.teeOffNow
        : teeOffPast
          ? READY_TEXT.teeOffPast
          : when
            ? withZoneLine(knockout?.round1 ?? checklistTeeOffText(when), draft)
            : '',
      onEdit: () => goTo('course'),
    },
    ...(knockout
      ? [{ key: 'round2' as const, label: KNOCKOUT_READY_TEXT.round2, status: 'ok' as const, value: knockout.round2, onEdit: knockout.onEdit }]
      : []),
    {
      key: 'players',
      label: READY_TEXT.playersLabel,
      status: playersStatus,
      value: guestsOnly ? GUESTS_ONLY_NOTE : playersValue,
      onEdit: () => goTo('players'),
    },
  ];
}


/**
 * #3099: på «Klar?» står hvilken tid klokka er i når telefonen ikke står i norsk
 * tid («… kl. 10:00 · Telefonens tid, 3 timer foran norsk tid»). En runde i Norge
 * får teksten som før.
 */
function withZoneLine(text: string, draft: GameDraft): string {
  const zone = draft.timezone;
  if (!zone || zone === 'Europe/Oslo' || !draft.teeOffAt) return text;
  return `${text} · ${zoneOffsetLabel(zone, draft.teeOffAt, 'no')}`;
}

/** Lagstørrelsen i et format med lag, ellers 1. */
function effectiveTeamSizeFor(mode: AppGameMode, setup: ModeSetup | undefined): number {
  return isScrambleFamily(mode) || mode === 'shamble' ? effectiveTeamSize(mode, setup) : mode === 'best_ball' || mode === 'patsome' ? 2 : 1;
}

/**
 * INNSTILLINGER-radene (#2457) med nettets regel (`readySettingsRows`) og
 * arkene. Handicap-raden står bare der appen har et felt for formatet: ellers
 * ville «Endre» åpnet et tomt ark.
 */
export function readySettings({
  draft,
  mode,
  text,
  setup,
  sheet,
}: {
  draft: GameDraft;
  mode: AppGameMode;
  text: SetupText;
  setup: ModeSetup;
  sheet: (sections: readonly SetupSection[]) => ReactNode;
}): SettingsEntry[] {
  const teamSize = effectiveTeamSizeFor(mode, setup);
  const sumPct = setup.teamHandicapSumPct ?? (isScrambleFamily(mode) ? (defaultTeamHandicapPct(mode, teamSize as 2 | 3 | 4) ?? 0) : 0);
  const allowance =
    draft.hcpAllowancePct ?? defaultHcpAllowancePct(mode, (setup.stablefordTeamSize ?? 1) as 1 | 2);
  const prizeCount = draft.prizes
    ? countPrizesInPlay(
        draft.prizes,
        prizeShapeFor({
          gameMode: mode,
          sideEnabled: draft.sideTournamentEnabled === true,
          sideLdCount: draft.sideLdCount ?? 0,
          sideCtpCount: draft.sideCtpCount ?? 0,
        }),
      )
    : 0;
  const rows = readySettingsRows({
    gameMode: mode,
    teamSize,
    hcpAllowance: allowance,
    fourballAllowancePct: 100,
    foursomesAllowancePct: 100,
    greensomeAllowancePct: text.allowance === '' ? 100 : Number(text.allowance),
    chapmanAllowancePct: 100,
    gruesomeAllowancePct: 100,
    roundRobinAllowancePct: 100,
    texasHandicapPct: sumPct,
    ambroseHandicapPct: sumPct,
    floridaHandicapPct: sumPct,
    teamHandicapRule: setup.teamHandicapRule ?? defaultTeamHandicapRule(mode),
    entryFeeKr: String(draft.entryFeeKr ?? 0),
    scoreVisibility: draft.scoreVisibility ?? 'live',
    requirePeerApproval: draft.requirePeerApproval === true,
    // #3198: ni hull uten hullkonkurranse har ingen sideturnering, og lagres uten.
    sideEnabled: hasSideTournament(
      {
        enabled: draft.sideTournamentEnabled === true,
        ldCount: draft.sideLdCount ?? 0,
        ctpCount: draft.sideCtpCount ?? 0,
      },
      holeRangeUnder({ kind: 'choice', choice: draft.holeChoice ?? DEFAULT_HOLE_CHOICE }, mode),
    ),
    prizeCount,
  });
  const appHasHandicapField =
    hasHcpAllowanceField(mode) || mode === 'greensome_matchplay' || isScrambleFamily(mode);
  const sections: Record<SettingsEntry['key'], readonly SetupSection[]> = {
    handicap: ['handicap'],
    fee: ['fee'],
    duringRound: ['duringRound'],
    sideAndPrizes: ['side', 'prizes'],
  };
  return rows
    .filter((row) => row.visible && (row.key !== 'handicap' || appHasHandicapField))
    .map((row) => ({ key: row.key, value: settingsValueText(row), sheet: sheet(sections[row.key]) }));
}

/** «Plasser og frist» med nettets regler (`capStep`, `flightsOfFour`, U13). */
function SeatsAndDeadlineFor({
  draft,
  mode,
  cap,
  onCap,
  deadline,
  onDeadline,
  waitlist,
  onWaitlist,
}: {
  draft: GameDraft;
  mode: AppGameMode;
  cap: number | null;
  onCap: (cap: number | null) => void;
  deadline: Date | null;
  onDeadline: (deadline: Date | null) => void;
  waitlist: boolean;
  onWaitlist: (waitlist: boolean) => void;
}) {
  const modeConfig = { team_size: effectiveTeamSizeFor(mode, draft.setup) };
  const bounds = organizerCapBounds(mode, modeConfig);
  const registration = draftRegistration(draft);
  const deadlineIso = deadline ? teeOffInstant(deadline) : null;
  const local = deadline
    ? `${deadline.getFullYear()}-${String(deadline.getMonth() + 1).padStart(2, '0')}-${String(deadline.getDate()).padStart(2, '0')}T${String(deadline.getHours()).padStart(2, '0')}:${String(deadline.getMinutes()).padStart(2, '0')}`
    : null;
  const text = local ? formatTeeOffLongDate(local, 'no') : null;
  return (
    <SeatsAndDeadline
      cap={cap}
      canCap={bounds !== null}
      canAddSeat={bounds !== null && (cap === null || cap < bounds.max)}
      formatMax={registrationPlayerCap(mode, modeConfig)}
      flights={flightsOfFour(cap)}
      onLess={() => bounds && onCap(capStep(cap, -1, bounds))}
      onMore={() => bounds && onCap(capStep(cap, 1, bounds))}
      deadlineText={text ? text.charAt(0).toUpperCase() + text.slice(1) : null}
      deadlineProblem={deadlineProblemText(deadlineIso, draft.teeOffAt)}
      deadline={deadline}
      onDeadline={onDeadline}
      showsWaitlist={showsWaitlist({
        registrationMode: registration.mode,
        registrationType: registration.type,
        gameMode: mode,
        teamSize: modeConfig.team_size,
        cap,
      })}
      waitlist={waitlist}
      onWaitlist={onWaitlist}
    />
  );
}

/**
 * Hvor mange av de andre du har valgt som ikke har fullført profilen (#2441).
 * Deg selv telles for seg: din egen profil gir også «Rediger profil».
 */
function othersPendingCount(
  draft: GameDraft,
  candidates: RosterCandidate[] | null,
  userId: string,
): number {
  const pending = new Set(
    (candidates ?? []).filter((c) => c.pending).map((c) => c.id),
  );
  return draft.players.filter((p) => p.userId !== userId && pending.has(p.userId))
    .length;
}

function summaryWarnings(
  draft: GameDraft,
  mode: AppGameMode,
  { rosterOptional, guestIds }: { rosterOptional: boolean; guestIds: ReadonlySet<string> },
): SummaryWarning[] {
  const warnings: SummaryWarning[] = [];

  // #2753, #2840: når spillerne kan melde seg på selv (en klubbturnering, eller en
  // kompisrunde med påmelding), sjekkes antallet formatet krever ved start, som på
  // nettet (`rosterOptionalAtPublish`).
  if (!rosterOptional && !rosterFitsMode(mode, draft.players.length)) {
    warnings.push({
      key: 'fit',
      text: `${APP_MODE_LABELS[mode]} spilles med ${describePlayerCounts(mode)}. Du har ${draft.players.length}.`,
    });
  }

  // #3097 PR 5: en spiller uten lag blir stående på lista med tomt lag, som på
  // nettet (`unassigned_player_id`). Sjekklista sier det i Spillere-raden
  // (`playersSummary`); steg 4 stopper når lista er påkrevd, og starten stopper ellers.

  // #3174: ingen kan føre slag for et lag med bare gjester. Nettets regel og ord.
  const guestGroups = guestOnlyGroups({ gameMode: mode, players: draftRosterRows(draft), guestIds });
  if (guestGroups) warnings.push({ key: 'guests', text: guestGroupsNote(guestGroups) });

  return warnings;
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  // `Nyttspill-*`: tittelen 14 under stripen (skjermen har 20 øverst), Fraunces 26/500.
  stepTitle: { ...fraunces(500, 26, 29.9, { multiline: true }), marginTop: -6 },
  // `oppsettet.png`: tittelen står 16 fra kanten, over kortene.
  miniCupTitle: { marginHorizontal: -4 },
  // Nettets undertekst på steg 4: 13 pt dempet, 4 under tittelen.
  stepSubtitle: { ...interLine(13, 17, { multiline: true }), fontFamily: FONTS.sans, marginTop: 4 },
  next: { minHeight: 52, paddingVertical: 8, paddingHorizontal: 16, borderRadius: PILL, alignItems: 'center', justifyContent: 'center', marginTop: 18, marginHorizontal: -4 },
  nextText: { ...interLine(16, 20), fontFamily: FONTS.sansSemiBold, textAlign: 'center' },
  nextHint: { ...interLine(12, 15, { multiline: true }), fontFamily: FONTS.sans, textAlign: 'center', marginTop: 8 },
  dimmed: { opacity: 0.5 },
});
