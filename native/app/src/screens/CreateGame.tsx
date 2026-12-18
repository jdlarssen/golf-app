// native/app/src/screens/CreateGame.tsx
// Native N6a (#1854): opprett-veiviseren — arrangement (#2753), format,
// oppsett, bane og tid, spillere, publiser.
//
// **Seks steg i ÉN skjerm**, ikke fem skjermer i stacken. Utkastet lever i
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
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { Tap } from '../components/Tap';
import { ClubPicker } from '../components/create/ClubPicker';
import { CourseStep } from '../components/create/CourseStep';
import { FormatStep } from '../components/create/FormatStep';
import { PlayersStep } from '../components/create/PlayersStep';
import { RegistrationChoice } from '../components/create/RegistrationChoice';
import { SummaryStep, type SettingsEntry } from '../components/create/SummaryStep';
import { SeatsAndDeadline, type ChecklistRow } from '../components/create/ReadyParts';
import {
  playersSummary,
  sourceKeyFor,
  formatRowParts,
} from '../../../../app/[locale]/admin/games/new/sections/readyChecklistRules';
import { readySettingsRows } from '../../../../app/[locale]/admin/games/new/sections/readySettingsRules';
import {
  capInBounds,
  capStep,
  flightsOfFour,
  showsSeatsAndDeadline,
} from '../../../../app/[locale]/admin/games/new/sections/seatsAndDeadlineRules';
import { effectiveRegistrationCap, organizerCapBounds } from '../../../../lib/wizard/fitsPlayerCount';
import { isTeeOffInPast } from '../../../../lib/games/gamePayload';
import { isMatchplayFamily } from '../../../../lib/scoring/modes/types';
import {
  defaultHcpAllowancePct,
  defaultTeamHandicapPct,
  defaultTeamHandicapRule,
} from '../../../../lib/games/formatSetupDefaults';
import { formatTeeOffLongDate } from '../../../../lib/format/teeOff';
import {
  READY_TEXT,
  cardWhenText,
  checklistTeeOffText,
  invitationWhen,
  playersSummaryText,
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
import type { CreatedGuest } from '../data/guests';
import { fetchFormatCatalog, type FormatIntent } from '../data/formatCatalog';
import { fetchOwnProfile } from '../data/profile';
import { isDeviceOnline } from '../data/syncTriggers';
import { hasHcpAllowanceField } from '../lib/allowanceCopy';
import { APP_MODE_LABELS, type AppGameMode } from '../lib/appFormats';
import { ARRANGEMENT_TEXT, CLUB_TEXT, type AppIntent } from '../lib/arrangementCopy';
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
import { guestOnlyRoster } from '../../../../lib/games/guestOnlyRoster';
import { inviteEmailRoom } from '../../../../lib/wizard/playerTarget';
import { GUESTS_ONLY_NOTE } from '../lib/guestCopy';
import { canRepeatWeekly } from '../../../../lib/games/weeklyRepeatRule';
import { repeatWeeklyNextText } from '../lib/repeatWeeklyCopy';
import { openOrReturn } from '../lib/backTo';
import { useLeaveWhenFocused } from '../lib/useLeaveWhenFocused';
import { FILTER_FIELDS, firstBlockedWordLine } from '../lib/moderationCopy';
import {
  createFailureBelongsOnWeb,
  describeCreateGameFailure,
  describeMissingTeams,
  describePendingOthers,
  PENDING_SELF_NOTE,
} from '../lib/createGameCopy';
import {
  describePlayerCounts,
  maxPlayersForMode,
  rosterFitsMode,
  teamLayoutFor,
} from '../lib/rosterLimits';
import { resolveTeeGender, teeAvailability } from '../lib/teeChoice';
import {
  defaultGameName,
  draftNeedsTeamAssignment,
  draftRegistration,
  effectiveTeamSize,
  isParStableford,
  isScrambleFamily,
  resolveRegistration,
  rosterForRegistration,
  teeOffInstant,
  type DraftPlayer,
  type GameDraft,
  type ModeSetup,
  type TeeGenderUi,
} from '../lib/wizardPayload';
import { KEYBOARD_SCROLL_PROPS, useBottomInsetUnlessKeyboard } from '../components/KeyboardInset';
import type { ScreenProps } from '../navigation';
import { useSession } from '../session';
import { useTheme } from '../theme';

const STEPS = ['type', 'format', 'setup', 'course', 'players', 'summary'] as const;
type Step = (typeof STEPS)[number];

const STEP_TITLES: Record<Step, string> = {
  type: 'Arrangement',
  format: 'Format',
  setup: 'Oppsett',
  course: 'Bane og tid',
  players: 'Spillere',
  summary: 'Oppsummering',
};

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
  teeGender: TeeGenderUi | null;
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

/** Neste hele time, minst en time fram. Tee-off skal aldri starte tomt. */
function defaultTeeOff(): Date {
  const date = new Date();
  date.setMinutes(0, 0, 0);
  date.setHours(date.getHours() + 2);
  return date;
}

export function CreateGame({ navigation, route }: ScreenProps<'CreateGame'>) {
  const { userId } = useSession();
  const { ui } = useTheme();
  const bottomInset = useBottomInsetUnlessKeyboard();

  const [step, setStep] = useState<Step>('type');
  const [intent, setIntent] = useState<AppIntent | null>(null);
  // #2753: klubben en klubbturnering hører til. Tom streng = ingen valgt, som
  // nettets `groupId`.
  const [clubId, setClubId] = useState('');
  const [gameMode, setGameMode] = useState<AppGameMode | null>(null);
  const [nameTouched, setNameTouched] = useState(false);
  const [common, setCommon] = useState<CommonSetup>({
    name: '',
    requirePeerApproval: false,
    scoreVisibility: 'live',
    sideTournamentEnabled: false,
    sideLdCount: 0,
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
  const [courseId, setCourseId] = useState<string | null>(null);
  const [teeBoxId, setTeeBoxId] = useState<string | null>(null);
  const [teeOff, setTeeOff] = useState<Date>(defaultTeeOff);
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
  // #3097 PR 2: «Plasser og frist» på «Klar?», bare ved påmelding. Ventelista
  // står på fra start, som på nettet (#2482 F3).
  const [registrationCap, setRegistrationCap] = useState<number | null>(null);
  const [signupDeadline, setSignupDeadline] = useState<Date | null>(null);
  const [waitlistEnabled, setWaitlistEnabled] = useState(true);
  // #3097: gjestene laget med «+ Gjest» i denne veiviseren, og adressene fra
  // «E-post». Gjestene står i lista til veiviseren lukkes, valgt eller ikke.
  const [guests, setGuests] = useState<RosterCandidate[]>([]);
  const [inviteEmails, setInviteEmails] = useState<string[]>([]);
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
  // #2753: om du får «Klubb-turnering», og klubbene med medlemmene. Feiler
  // hentingen, står flisen ikke, som når oppslaget feiler på nettet.
  const clubOptions = useRemote(fetchClubOptions);
  const clubs = useMemo(() => clubOptions.data?.clubs ?? [], [clubOptions.data]);
  const intents = clubOptions.data?.canCreateClubGame ? INTENTS_WITH_CLUB : INTENTS;
  // #2757: tilbake fra «Ny bane» med en bane, lagret eller «Bruk denne». Banen
  // velges selv om lista ennå ikke har den: `CourseStep` viser raden så snart den
  // er hentet. Tee står tom, som på nettet (#2485). Under render og ikke i en
  // effekt, så steget aldri tegnes med den gamle banen. Parameteren nulles etterpå,
  // ellers ville en ny `focus` valgt banen igjen, og samme bane kunne ikke velges to
  // ganger.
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
      setCourseReturns((n) => n + 1);
      courses.reload();
    }
  }
  useEffect(() => {
    if (createdCourseId) navigation.setParams({ createdCourseId: undefined });
  }, [createdCourseId, navigation]);
  const candidates = useRemote(fetchRosterCandidates);
  // Spillerne veiviseren tilbyr: klubbens medlemmer i en klubbturnering (du med),
  // ellers venner og medspillere.
  const rosterSource = useMemo<RosterCandidate[] | null>(
    () => (intent === 'klubb' ? (clubOptions.data?.membersByClub[clubId] ?? []) : candidates.data),
    [candidates.data, clubId, clubOptions.data, intent],
  );
  // Alle veiviseren kjenner navn og profil for: lista, pluss gjestene (#3097).
  const knownPlayers = useMemo<RosterCandidate[]>(
    () => [...(rosterSource ?? []), ...guests],
    [guests, rosterSource],
  );
  const guestIds = useMemo(() => new Set(guests.map((g) => g.id)), [guests]);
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
  // `addListener` gir avmeldingen tilbake.
  useEffect(
    () => navigation.addListener('focus', profile.reload),
    [navigation, profile.reload],
  );

  // Din egen profil er ikke fullført (#2441). Leses fra din egen rad:
  // `roster_candidates` gir aldri kalleren tilbake. Mens profilen hentes, eller
  // når lesingen feiler, sier vi ikke at noe mangler.
  const selfPending =
    profile.data !== null && profile.data.profileCompletedAt === null;

  // Den valgte teen, slått opp i den valgte banen. Tee-id-ene er unike, men
  // oppslaget går gjennom banen fordi `courses` bærer dem nøstet.
  const selectedTee = useMemo(() => {
    const course = (courses.data ?? []).find((c) => c.id === courseId) ?? null;
    return course?.tees.find((t) => t.id === teeBoxId) ?? null;
  }, [courses.data, courseId, teeBoxId]);

  /** Hvilke tee-sett den valgte teen rater. Ingen tee valgt → alle tre. */
  const teeAvail = useMemo(() => teeAvailability(selectedTee), [selectedTee]);

  const registration = useMemo(
    () =>
      resolveRegistration({
        clubScoped: intent === 'klubb',
        gameMode,
        mode: registrationModeChoice,
        type: registrationTypeChoice,
        letFriendsSkipGate,
      }),
    [gameMode, intent, letFriendsSkipGate, registrationModeChoice, registrationTypeChoice],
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
  const players = useMemo<DraftPlayer[]>(
    () =>
      rosterForRegistration(picked, registration).map((p) => ({
        userId: p.userId,
        teamNumber: p.teamNumber,
        teeGender: resolveTeeGender(
          p.teeGender,
          p.userId === userId
            ? profile.data
            : (knownPlayers.find((c) => c.id === p.userId) ?? null),
          teeAvail,
        ),
        // #3097: raden skrives av ruta, ikke av innlegget (`publishGame`).
        ...(guestIds.has(p.userId) ? { isGuest: true } : {}),
      })),
    [registration, knownPlayers, guestIds, picked, profile.data, teeAvail, userId],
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
      if (mode === gameMode) return;
      setGameMode(mode);
      // Lag betyr forskjellige ting per format (fire lag i best ball, to sider
      // i matchplay). Et tall fra forrige format ville vært feil her, så
      // tildelingen nullstilles — spillerne selv står.
      setPicked((prev) => prev.map((p) => ({ ...p, teamNumber: null })));
      // Oppsettet nullstilles av samme grunn: feltene er modus-spesifikke, og
      // de fleste har ingen UI utenfor sitt eget format. `stablefordTeamSize`
      // var det verste tilfellet (se `isParStableford`), men en allowance eller
      // en kr-per-poeng fra forrige format hører like lite hjemme her.
      setSetup({});
      setSetupText({ allowance: '', krPerUnit: '' });
      // #2840 del 4: et format uten lag kan ikke ha lagpåmelding. Valget går tilbake
      // til Individuelt, som `useGameFormState` gjør på nettet.
      if (!gameModeSupportsTeams(mode)) setRegistrationTypeChoice('solo');
      setCommon((prev) =>
        nameTouched ? prev : { ...prev, name: defaultGameName(mode) },
      );
    },
    [gameMode, nameTouched],
  );

  const togglePlayer = useCallback(
    (candidate: RosterCandidate) => {
      setPicked((prev) => {
        if (prev.some((p) => p.userId === candidate.id)) {
          return prev.filter((p) => p.userId !== candidate.id);
        }
        // Taket teller lista slik den lagres (`rosterForRegistration`, #2840).
        const onRoster = rosterForRegistration(prev, registration).length;
        if (gameMode && onRoster >= maxPlayersForMode(gameMode, effectiveTeamSize(gameMode, setup))) {
          return prev;
        }
        // `teeGender: null` — tas en spiller bort og legges til igjen, faller
        // hen tilbake på profilen sin. Samme som på web.
        return [...prev, { userId: candidate.id, teamNumber: null, teeGender: null }];
      });
    },
    [gameMode, registration, setup],
  );

  // #3097: en ny gjest står valgt i lista med kategorien fra skjemaet, som
  // nettets `addGuestPlayer`. Taket gjelder som for de andre (`togglePlayer`).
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
        if (gameMode && onRoster >= maxPlayersForMode(gameMode, effectiveTeamSize(gameMode, setup))) {
          return prev;
        }
        return [...prev, { userId: guest.id, teamNumber: null, teeGender: guest.tee }];
      });
    },
    [gameMode, registration, setup],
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
        setPicked((prev) => prev.map((p) => ({ ...p, teamNumber: null })));
      }
      setSetup((prev) => ({ ...prev, ...patch }));
    },
    [gameMode, setup],
  );

  const assignTeam = useCallback((playerId: string, teamNumber: number) => {
    setPicked((prev) =>
      prev.map((p) => (p.userId === playerId ? { ...p, teamNumber } : p)),
    );
  }, []);

  const assignTee = useCallback((playerId: string, teeGender: TeeGenderUi) => {
    setPicked((prev) =>
      prev.map((p) => (p.userId === playerId ? { ...p, teeGender } : p)),
    );
  }, []);

  // Andel-teksten er ett felt i skjemaet, men to kolonner: greensome har sin
  // egen (`greensome_allowance_pct`), de fire med webbens AllowanceField
  // skriver `hcp_allowance_pct` (#1980). Teksten nullstilles ved formatbytte.
  const allowancePct =
    setupText.allowance === '' ? undefined : Number(setupText.allowance);
  const resolvedSetup = useMemo<ModeSetup>(
    () => ({
      ...setup,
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
    [gameMode, setup, setupText],
  );

  // #2460: bare Kompis, aldri en klubbturnering eller en cup (`canRepeatWeekly`,
  // samme regel som nettet). Appen har ingen «Nå» og ingen liga.
  const repeatWeeklyAllowed =
    intent === 'kompis' &&
    canRepeatWeekly({
      tournamentId: null,
      leagueRoundId: null,
      sourceGameId: null,
      groupId: null,
      teeOffNow: false,
    });
  const repeatWeekly = repeatWeeklyAllowed && repeatWeeklyChoice;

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
  const sentInviteEmails = useMemo(
    () =>
      gameMode && organiserOnRoster
        ? inviteEmails.slice(
            0,
            inviteEmailRoom({ cap: maxPlayersForMode(gameMode, teamSize), selected: players.length }),
          )
        : [],
    [gameMode, inviteEmails, organiserOnRoster, players.length, teamSize],
  );

  const draft = useMemo<GameDraft | null>(() => {
    if (!gameMode) return null;
    return {
      name: common.name,
      gameMode,
      courseId,
      teeBoxId,
      teeOffAt: teeOffInstant(teeOff),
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
      setup: resolvedSetup,
      entryFeeKr: fee.entryFee === '' ? 0 : Number(fee.entryFee),
      paymentLink: fee.paymentLink,
      prizes: fee.prizes,
      groupId: intent === 'klubb' && clubId !== '' ? clubId : null,
      registrationMode: registration.mode,
      registrationType: registration.type,
      letFriendsSkipGate: registration.letFriendsSkipGate,
      repeatWeekly,
      inviteEmails: sentInviteEmails,
      registrationCap: capInBounds(
        registrationCap,
        organizerCapBounds(gameMode, { team_size: effectiveTeamSize(gameMode, resolvedSetup) }),
      ),
      signupDeadlineAt: signupDeadline ? teeOffInstant(signupDeadline) : null,
      waitlistEnabled,
    };
  }, [allowancePct, clubId, common, courseId, fee, gameMode, intent, players, registration, registrationCap, repeatWeekly, resolvedSetup, sentInviteEmails, signupDeadline, teeBoxId, teeOff, waitlistEnabled]);

  // #2570, #3097: bare gjester og ingen e-post betyr at ingen kan føre slag.
  // Samme regel som nettets «Klar?» og publisering (`guestOnlyRoster`).
  const guestsOnly =
    draft !== null &&
    guestOnlyRoster({
      playerIds: draft.players.map((p) => p.userId),
      guestIds,
      inviteEmailCount: draft.inviteEmails?.length ?? 0,
    }) === 'block';

  // Settes rett før `replace` til spillet, så sperra under slipper den gjennom.
  const leavingRef = useRef(false);
  // `busy` is drawn one render late; the ref stops a second tap before that.
  const publishing = useRef(false);
  const leaveWhenFocused = useLeaveWhenFocused(navigation);

  const publish = useCallback(async () => {
    // Dobbelttrykk-låsen står FØRST: to gjennomkjøringer samtidig ville kjempet
    // om den samme raden.
    if (busy || publishing.current || !draft) return;
    // #3019: ordfilteret før skrivingen, med feltets navn (tegning 14). Linja står
    // der publiseringens andre feil står.
    const blocked = blockedWordInDraft(draft);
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
    publishing.current = true;
    setBusy(true);
    setFailure(null);
    try {
      const result = await publishGame(draft, gameId);
      if (result.ok) {
        // `replace`, ikke `navigate`: en ferdig veiviser skal ikke ligge igjen
        // bak spillet i stacken — «tilbake» fra runden hører hjemme på Hjem.
        // A screen opened on top (a push notification) stays in front; the
        // game opens when the wizard is in front again.
        const createdGameId = result.gameId;
        leaveWhenFocused(() => {
          leavingRef.current = true;
          navigation.replace('GameHome', { gameId: createdGameId });
        });
        return;
      }
      setFailure({
        text: describeCreateGameFailure(result.error),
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
  }, [busy, draft, gameId, navigation, leaveWhenFocused]);

  const stepIndex = STEPS.indexOf(step);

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
    else if (!busy) setStep(STEPS[stepIndex - 1]!);
  });
  const clubChosen = isValidClubChoice({
    intent: intent === 'klubb' ? 'klubb' : 'kompis',
    groupId: clubId,
    clubIds: clubs.map((c) => c.id),
  });
  const blocker = stepBlocker(step, intent, gameMode, clubChosen, common.name, courseId, teeBoxId);

  // Cup lages i sin egen veiviser (#2752). Den legges oppå typevalget, så
  // tilbake derfra står du her igjen med Cup valgt.
  const goNext = () => {
    if (step === 'type' && intent === 'cup') {
      openOrReturn(navigation, 'CreateCup');
      return;
    }
    setStep(STEPS[stepIndex + 1]!);
  };

  // Belte og seler, som webbens #721-backstop: ingen skal kunne publiseres på et
  // tee-sett teen ikke rater — banehandicapet fryses fra det settet ved start.
  // Med klem-ved-lesning slår den i praksis bare ut på en tee helt uten rating,
  // og der er veien ut linja i spillersteget: velg en annen tee.
  const everyoneOnRatedTee = players.every((p) => teeAvail[p.teeGender]);

  return (
    <ScrollView
      {...KEYBOARD_SCROLL_PROPS}
      // #1954 D3: luften under innholdet står over systemlinja, og ikke mens tastaturet er oppe (useBottomInsetUnlessKeyboard).
      contentContainerStyle={[ui.scroll, { paddingBottom: 20 + bottomInset }]}
      testID="create-screen"
    >
      <Text style={ui.sectionTitle} testID="create-progress">
        {`Steg ${stepIndex + 1} av ${STEPS.length} · ${STEP_TITLES[step]}`}
      </Text>

      {step === 'type' ? (
        <TypeStep intents={intents} selected={intent} onSelect={selectIntent} />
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
        />
      ) : null}

      {step === 'setup' && gameMode ? (
        <SetupStep
          mode={gameMode}
          common={common}
          onCommon={(patch) => {
            if (patch.name !== undefined) setNameTouched(true);
            setCommon((prev) => ({ ...prev, ...patch }));
          }}
          setup={setup}
          onSetup={changeSetup}
          text={setupText}
          onText={(patch) => setSetupText((prev) => ({ ...prev, ...patch }))}
          fee={fee}
          onFee={(patch) => setFee((prev) => ({ ...prev, ...patch }))}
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
            setTeeBoxId(null);
          }}
          onTee={setTeeBoxId}
          onTeeOff={setTeeOff}
          onRetry={courses.reload}
          onCreateCourse={(search) => navigation.navigate('CreateCourse', { name: search })}
          // Mens profilen hentes, og om lesingen feiler, står den som
          // «ikke admin». Å skjule en knapp et øyeblikk er en bedre feil enn å
          // love en dør som er låst, og steget har ingen feillinje for
          // profilen: det handler om bane og tid.
          isAdmin={profile.data?.isAdmin === true}
        />
      ) : null}

      {step === 'players' && gameMode ? (
        <PlayersStep
          candidates={rosterSource}
          failed={intent === 'klubb' ? false : candidates.failed}
          meId={userId}
          selfPending={selfPending}
          mode={gameMode}
          players={players}
          teamLayout={teamLayout}
          teeAvailability={teeAvail}
          onToggle={togglePlayer}
          onTeam={assignTeam}
          onTee={assignTee}
          onRetry={candidates.reload}
          guests={guests}
          inviteEmails={inviteEmails}
          onAddGuest={addGuest}
          onAddEmail={addInviteEmail}
          onRemoveEmail={removeInviteEmail}
          club={intent === 'klubb'}
          // #2840 del 4: påmeldingsvalget for en kompisrunde. Klubbturneringen har det
          // ikke: den er låst til «Jeg velger dem nå» og Individuelt (#643).
          registration={
            intent === 'klubb' ? null : (
              <RegistrationChoice
                mode={registration.mode}
                type={registration.type}
                letFriendsSkipGate={registration.letFriendsSkipGate}
                supportsTeams={gameModeSupportsTeams(gameMode)}
                organiserOffRoster={!organiserOnRoster}
                onMode={setRegistrationModeChoice}
                onType={setRegistrationTypeChoice}
                onLetFriendsSkipGate={setLetFriendsSkipGate}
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
          cardWhen={(() => {
            const when = invitationWhen(draft.teeOffAt);
            return when ? cardWhenText(when) : null;
          })()}
          cardDetails={cardDetails(draft, gameMode, courses.data)}
          checklist={readyChecklistRows({
            draft,
            mode: gameMode,
            courses: courses.data,
            guestsOnly,
            clubScoped: intent === 'klubb',
            warnings: summaryWarnings(draft, gameMode, {
              // #2753: startsperren gjelder bare spillerne på lista. En arrangør som
              // ikke spiller en klubbturnering, stoppes ikke av egen profil.
              selfPending: selfPending && draft.players.some((p) => p.userId === userId),
              othersPending: othersPendingCount(draft, rosterSource, userId),
              rosterOptional,
            }),
            goTo: (target) => setStep(target),
          })}
          seats={
            showsSeatsAndDeadline(registration.mode, intent === 'klubb') ? (
              <SeatsAndDeadlineFor
                draft={draft}
                mode={gameMode}
                cap={draft.registrationCap ?? null}
                onCap={setRegistrationCap}
                deadline={signupDeadline}
                onDeadline={setSignupDeadline}
                waitlist={waitlistEnabled}
                onWaitlist={setWaitlistEnabled}
              />
            ) : null
          }
          settings={readySettings({
            draft,
            mode: gameMode,
            text: setupText,
            setup: resolvedSetup,
            sheet: (sections) => (
              <SetupStep
                sections={sections}
                mode={gameMode}
                common={common}
                onCommon={(patch) => setCommon((prev) => ({ ...prev, ...patch }))}
                setup={setup}
                onSetup={changeSetup}
                text={setupText}
                onText={(patch) => setSetupText((prev) => ({ ...prev, ...patch }))}
                fee={fee}
                onFee={(patch) => setFee((prev) => ({ ...prev, ...patch }))}
              />
            ),
          })}
          repeatWeekly={
            repeatWeeklyAllowed
              ? {
                  value: repeatWeekly,
                  onChange: setRepeatWeekly,
                  nextText: repeatWeeklyNextText(draft.teeOffAt),
                }
              : null
          }
          selfPending={selfPending && draft.players.some((p) => p.userId === userId)}
          // #1979: veien ut av «profilen din mangler noe». `EditProfile` ligger i
          // samme stack, og `returnTo` gjør at Lagre kommer TILBAKE hit. Veiviseren
          // står montert under, og fokus-lytteren henter profilen på nytt.
          onEditProfile={() => navigation.navigate('EditProfile', { returnTo: 'CreateGame' })}
          missingLine={courseId === null || teeBoxId === null ? READY_TEXT.missingPrefix(
            [courseId === null ? 'bane' : null, teeBoxId === null ? 'tee-boks' : null].filter(Boolean).join(', '),
          ) : null}
          error={failure?.text ?? null}
          errorAction={failure?.action ?? null}
          busy={busy}
          canPublish={courseId !== null && teeBoxId !== null && everyoneOnRatedTee && !guestsOnly}
          onPublish={() => void publish()}
        />
      ) : null}

      <View style={styles.nav}>
        <Tap
          testID="create-back"
          accessibilityRole="button"
          // While the game is being created, back does nothing, as the swipe
          // and the header arrow: the answer lands on the step it came from.
          disabled={busy}
          accessibilityState={{ disabled: busy }}
          style={[ui.buttonSecondary, styles.navButton, busy && styles.dimmed]}
          onPress={() =>
            stepIndex === 0
              ? navigation.goBack()
              : setStep(STEPS[stepIndex - 1]!)
          }
        >
          <Text style={ui.buttonSecondaryText}>
            {stepIndex === 0 ? 'Avbryt' : 'Tilbake'}
          </Text>
        </Tap>

        {step === 'summary' ? null : (
          <Tap
            testID="create-next"
            accessibilityRole="button"
            style={[ui.button, styles.navButton, blocker !== null && styles.dimmed]}
            disabled={blocker !== null}
            onPress={goNext}
          >
            <Text style={ui.buttonText}>Neste</Text>
          </Tap>
        )}
      </View>

      {blocker && step !== 'summary' ? (
        <Text style={ui.muted} testID="create-next-hint">
          {blocker}
        </Text>
      ) : null}
    </ScrollView>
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
  return firstBlockedWordLine([
    { field: FILTER_FIELDS.round, value: draft.name },
    ...saved.flatMap((prize) => [
      { field: FILTER_FIELDS.prize, value: prize.description, other: 'en annen' as const },
      { field: FILTER_FIELDS.sponsor, value: prize.sponsor },
    ]),
  ]);
}

/** Hva som mangler før steget er ferdig, eller `null` når det er det. */
function stepBlocker(
  step: Step,
  intent: AppIntent | null,
  gameMode: AppGameMode | null,
  clubChosen: boolean,
  name: string,
  courseId: string | null,
  teeBoxId: string | null,
): string | null {
  if (step === 'type' && intent === null) return ARRANGEMENT_TEXT.noIntent;
  if (step === 'format' && gameMode === null) return 'Velg et format for å gå videre.';
  if (step === 'format' && !clubChosen) return CLUB_TEXT.noClub;
  if (step === 'course' && (courseId === null || teeBoxId === null)) {
    return 'Velg både bane og tee.';
  }
  return null;
}

/** En merknad om spillerne på «Klar?» (antall, lag, profiler). Stopper ikke publiseringen. */
interface SummaryWarning {
  key: string;
  text: string;
  /** Din egen profil: «Rediger profil» står under sjekklista. */
  action?: 'profile';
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
 * status og «Endre» til steget valget bor på. Verdiene lages med nettets
 * regler (`playersSummary`, `formatRowParts`, `sourceKeyFor`).
 *
 * - Bane er rød uten bane eller tee, Tee-off rød når tiden har passert, og
 *   Spillere rød når lista bare har gjester (#2570): de tre stopper knappen.
 * - Spillere er gul med merknadene som ikke stopper (antall, lag, profiler).
 */
export function readyChecklistRows({
  draft,
  mode,
  courses,
  guestsOnly,
  clubScoped,
  warnings,
  goTo,
}: {
  draft: GameDraft;
  mode: AppGameMode;
  courses: CourseOption[] | null;
  guestsOnly: boolean;
  clubScoped: boolean;
  warnings: readonly SummaryWarning[];
  goTo: (step: 'format' | 'course' | 'players') => void;
}): ChecklistRow[] {
  const { course, tee } = draftCourse(draft, courses);
  const missingCourse = [course ? null : 'bane', tee ? null : 'tee-boks'].filter(Boolean) as string[];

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
    .join(', ');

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
  const playersValue =
    ids.length === 0 && source ? source : [playersSummaryText(summary), source].filter(Boolean).join(SEPARATOR);

  return [
    {
      key: 'course',
      label: READY_TEXT.courseLabel,
      status: missingCourse.length > 0 ? 'block' : 'ok',
      value:
        missingCourse.length > 0
          ? READY_TEXT.missingPrefix(missingCourse.join(', '))
          : [course?.name, tee ? teeName(tee.name) : null].filter(Boolean).join(', '),
      onEdit: () => goTo('course'),
    },
    {
      key: 'format',
      label: READY_TEXT.formatLabel,
      status: 'ok',
      value: formatValue,
      onEdit: () => goTo('format'),
    },
    {
      key: 'teeOff',
      label: READY_TEXT.teeOffLabel,
      status: teeOffPast ? 'block' : 'ok',
      value: teeOffPast ? TEE_OFF_PAST : when ? checklistTeeOffText(when) : '',
      onEdit: () => goTo('course'),
    },
    {
      key: 'players',
      label: READY_TEXT.playersLabel,
      status: guestsOnly ? 'block' : warnings.length > 0 ? 'warn' : 'ok',
      value: guestsOnly
        ? GUESTS_ONLY_NOTE
        : [playersValue, ...warnings.map((w) => w.text)].join(SEPARATOR),
      onEdit: () => goTo('players'),
    },
  ];
}

/** Nettets `wizard.sections.basics.teeOffPastError`. */
const TEE_OFF_PAST = 'Tee-off kan ikke være i fortiden. Velg et tidspunkt fra nå av.';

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
    sideEnabled: draft.sideTournamentEnabled === true,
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
      flights={flightsOfFour(cap)}
      onLess={() => bounds && onCap(capStep(cap, -1, bounds))}
      onMore={() => bounds && onCap(capStep(cap, 1, bounds))}
      deadlineText={text ? text.charAt(0).toUpperCase() + text.slice(1) : null}
      deadlineAfterTeeOff={
        deadlineIso !== null && draft.teeOffAt !== null && new Date(deadlineIso) > new Date(draft.teeOffAt)
      }
      deadline={deadline}
      onDeadline={onDeadline}
      showsWaitlist={
        registration.mode === 'open' &&
        registration.type !== 'team' &&
        effectiveRegistrationCap(mode, modeConfig, cap) !== null
      }
      waitlist={waitlist}
      onWaitlist={onWaitlist}
    />
  );
}

/**
 * Hvor mange av de andre du har valgt som ikke har fullført profilen (#2441).
 * Deg selv teller ikke her: din egen profil har sin egen merknad.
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
  profiles: { selfPending: boolean; othersPending: number; rosterOptional: boolean },
): SummaryWarning[] {
  const warnings: SummaryWarning[] = [];

  // #2753, #2840: når spillerne kan melde seg på selv (en klubbturnering, eller en
  // kompisrunde med påmelding), sjekkes antallet formatet krever ved start, som på
  // nettet (`rosterOptionalAtPublish`).
  if (!profiles.rosterOptional && !rosterFitsMode(mode, draft.players.length)) {
    warnings.push({
      key: 'fit',
      text: `${APP_MODE_LABELS[mode]} spilles med ${describePlayerCounts(mode)}. Du har ${draft.players.length}.`,
    });
  }

  // Web-paritet: en spiller uten lag droppes fra runden i stedet for å stoppe
  // publiseringen. Da MÅ det stå her — en runde med færre folk enn arrangøren
  // valgte er verre enn en advarsel.
  if (draftNeedsTeamAssignment(draft)) {
    const missing = draft.players.filter((p) => p.teamNumber === null).length;
    if (missing > 0) {
      warnings.push({
        key: 'teams',
        text: describeMissingTeams(missing),
      });
    }
  }

  // #2441 (eierens valg B): uferdige profiler stopper ikke publiseringen, bare
  // starten. Derfor merknader, og ingen av dem rører `canPublish`.
  if (profiles.selfPending) {
    warnings.push({ key: 'pending-self', text: PENDING_SELF_NOTE, action: 'profile' });
  }
  if (profiles.othersPending > 0) {
    warnings.push({
      key: 'pending-others',
      text: describePendingOthers(profiles.othersPending),
    });
  }

  return warnings;
}

const styles = StyleSheet.create({
  nav: { flexDirection: 'row', gap: 12, marginTop: 24 },
  navButton: { flex: 1 },
  dimmed: { opacity: 0.5 },
});
