// Native N3 (#1825): hull-føringen — appens viktigste flate.
//
// Alt som vises kommer fra enheten: bundelen fra `cache_entries`, slagene fra
// SQLite. Nettet gjør tre ting i bakgrunnen — seeder ned det serveren har,
// lytter på realtime, og drainer køen etter hvert tapp. Faller nettet bort midt
// i runden, merkes det ikke her.
//
// Å taste for en makker er lov (`enteredBy` = meg): flighten fører for
// hverandre på banen, og `can_enter_strokes_for` (0286) er porten som avgjør om
// skrivingen står seg på serveren.
//
// N4 (#1828): i lag-formatene som slår ÉN ball — scramble-familien og
// alternate-shot-matchplay — er kortet lagets, ikke spillerens. Da tegnes ett
// kort per lag, og hvert tapp går til kapteinens rad via den delte
// `scoreOwnerForHole`. Tallene på kortet (lagets tildelte slag) kommer fra
// motoren; se `lib/teamPlay.ts` for hvorfor de ikke regnes her.
//
// #1832: wolf og bingo bango bongo får hver sin seksjon her, fordi halve
// regnestykket deres ikke er slag i det hele tatt — det er valg og
// prestasjoner, ført på hullet. De to seksjonene er additive: de legger seg
// over og under de vanlige kortene, og resten av skjermen merker dem ikke.
//
// #2252: scoreskinna fra nettsiden (#2251). Flighten står som kompakte rader,
// og store knapper nederst viser resultatet før trykket. Ett trykk fører
// scoren og går videre til neste som mangler. Bingo Bango Bongo beholder
// kortene (`formatUsesScoreRail`). Visningen bor i `HoleView`, som monteres
// på nytt per hull: skinnas valg og ventende skrivinger hører til ETT hull og
// skal ikke følge med når «Neste» bare bytter parameteren.
//
// #2252 del 2: sollys. Bryteren ved pokalen gjør hullsiden hvit og svart med
// tykke kanter og store mål, uansett telefonens lys/mørk. Hele skjermen, også
// laste- og feilgrenene, står i en `ThemeScope`, så alt som henter farger fra
// `useTheme()` følger med. Statuslinja er appens, så den settes her mens
// hullsiden står.
//
// #2385: siden er designlerretets (`Main` og `Hull-sollys`), identisk. Toppen
// er den delte raden med spillnavnet i gull og sol-knappen og pokalen til
// høyre (i sollys bare den svarte «Sollys på»-pillen). Hullstripa står
// øverst, uten sidemarg på siden: hver del har sin egen luft. Skinna er et
// ark som ligger fast nederst mens lista ruller under det. Eierens svar: i
// sollys (uten stripe) bytter man hull ved å sveipe på hullnummeret, og siden
// går selv videre når alle i flighten har score. Putter er skjult siden
// eierens «Skjul» 01.12.2026 (#3042 funn 1).
//
// #2735 (eierens svar, snur #2385 og #2635): mens slagene føres, viser siden
// bare brutto. Formene regnes av slagene mot par, og verken knappene, radene
// eller «Stryk» viser poeng.
//
// #2752: hullene er spillets. På en delt cup-dag er hull 1–9 og hull 10–18 to
// spill, og siden blar over grensen med `navigation.replace`, så ingenting fra det
// ene spillet følger med til det andre. En avledet kamp føres ikke, og sendes til
// spillets side, som på nettet.
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import {
  AccessibilityInfo,
  ActivityIndicator,
  PanResponder,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { Tap } from '../components/Tap';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useIsFocused } from '@react-navigation/native';
import { StatusBar } from 'expo-status-bar';
import { knockoutBallOf } from '../../../../lib/games/miniCup';
import { isUnknownMixedRoundSetup } from '../../../../lib/games/mixedRound';
import type { GameStatus } from '../../../../lib/games/status';
import { isSingleFlightGame } from '../../../../lib/games/flightScope';
import { holeOneIsNext } from '../../../../lib/games/holeOneIsNext';
import { enteredHoles, groupOrder } from '../../../../lib/games/nextHole';
import { syncChipState } from '../../../../lib/sync/roundSyncState';
import { parForPlayer } from '../../../../lib/games/parDisplay';
import { scoreOwnerForHole } from '../../../../lib/games/scoreOwner';
import {
  revealState,
  shouldHideNetto,
  type ScoreVisibility,
} from '../../../../lib/games/visibility';
import { nameInitials } from '../../../../lib/names/initials';
import {
  formatUsesScoreRail,
  railStrokes,
  signedStrokes,
  strikeStrokes,
  strokeTerm,
} from '../../../../lib/scorecard/scoreRail';
import {
  firstEntryStrokes,
  nextStrokes,
  type StrokeEntry,
} from '../../../../lib/scorecard/strokeEntry';
import { deliveryCoversWholeTeam } from '../../../../lib/games/teamDelivery';
import type { GameMode, ScoringGender } from '../../../../lib/scoring/modes/types';
import { teeStarterToStore } from '../../../../lib/games/foursomesTeeOrder';
import type { MatchStrokeField } from '../../../../lib/scoring/allocatedStrokes';
import {
  formatCapturesPutts,
  isStablefordFamily,
  modeCollapsesToTeamCard,
} from '../../../../lib/scoring/modes/types';
import {
  wolfPointsBeforeHole,
  wolfRotationRule,
} from '../../../../lib/scoring/modes/wolfTurn';
import { KEYBOARD_TAP_PROPS } from '../components/KeyboardInset';
import { kickerHeader } from '../components/KickerHeader';
import { BingoBangoBongoCard } from '../components/hole/BingoBangoBongoCard';
import { FlightRow } from '../components/hole/FlightRow';
import { HoleHero } from '../components/hole/HoleHero';
import { HoleSideContests } from '../components/hole/HoleSideContests';
import { HoleStrip, type StripMeasure } from '../components/hole/HoleStrip';
import { MatchStandings } from '../components/hole/MatchStandings';
import { MiniCupLine } from '../components/hole/MiniCupLine';
import { PatsomeSegmentBanner } from '../components/hole/PatsomeSegmentBanner';
import {
  ScoreRail,
  type RailOption,
} from '../components/hole/ScoreRail';
import { SpecificValueSheet } from '../components/hole/SpecificValueSheet';
import { SaveErrorBanner } from '../components/hole/SaveErrorBanner';
import { SunlightToggle } from '../components/hole/SunlightToggle';
import { SyncChip } from '../components/hole/SyncChip';
import { SyncSheet } from '../components/hole/SyncSheet';
import { TeeShotPicker } from '../components/hole/TeeShotPicker';
import { TeeStarterPicker } from '../components/hole/TeeStarterPicker';
import { WolfChoiceCard } from '../components/hole/WolfChoiceCard';
import { WolfOrderStrip } from '../components/hole/WolfOrderStrip';
import { PokalHankerIcon } from '../components/icons/Icons';
import { FinalsChangedNotice } from '../components/FinalsChangedNotice';
import { SyncBanner } from '../components/sync/SyncBanner';
import { UnsavedChoiceNotice } from '../components/UnsavedChoiceNotice';
import type { LocalScore, LocalTeeShot } from '../data/db';
import type { BundleGame, BundleHole, BundlePlayer, GameBundle } from '../data/gameBundle';
import { onStrokeReplaced } from '../data/strokeReplaced';
import { drainQueue } from '../data/syncWorker';
import { writeScore } from '../data/writeScore';
import { writeTeeShot } from '../data/writeTeeShot';
import { writeTeeStarter } from '../data/writeTeeStarter';
import { LOCAL_SAVE_FAILED, type LocalSaveAction } from '../lib/actionFeedback';
import { landingTap } from '../lib/haptics';
import { backTo, openOrReturn } from '../lib/backTo';
import { bundleHoleHeader, holeTopLine } from '../lib/holeHeader';
import { miniCupHoleFor } from '../lib/miniCupGame';
import { mixedRoundHoleFor } from '../lib/mixedRoundGame';
import { groupHoleLeft, openHoleFor } from '../lib/roundDone';
import { filledByGroup, holeMatches, ownSideFirst, roundTeams, seatStrokes } from '../lib/roundMatches';
import { seatStrokesText } from '../lib/roundMatchesCopy';
import {
  boundaryLink,
  bridgeHole,
  frontStart,
  gameHoleNumbers,
  gameRange,
  isDerivedGame,
  roundHole,
  roundHoleNumbers,
} from '../lib/segmentRound';
import { useSegmentSibling } from '../lib/useSegmentSibling';
import { bridgeLabel } from '../lib/ticketCopy';
import { displayName, shortDisplayNames, shortNamesByUserId } from '../lib/display';
import { TEE_STARTER_TEXT, foursomesQuestion, teeHint } from '../lib/holesCopy';
import { nameLookup } from '../lib/leaderboardModel';
import { seatRoundStrokes, showsRoundStrokes } from '../lib/groupStrokes';
import {
  findInRoster,
  resolveFlight,
  scribeEntry,
  toRoster,
  type RosterEntry,
} from '../lib/roster';
import { isGameOrganiser } from '../lib/gameOrganiser';
import { reopenHint } from '../lib/rosterCopy';
import { teeShotLabelOrder, teeShotMinimum, teeShotTeams } from '../lib/teeShotTeams';
import {
  computeGameLeaderboard,
  matchCourseHandicaps,
  playerExtraForHole,
} from '../lib/scoringContext';
import {
  buildTeamCards,
  cardModeFor,
  filledHolesForOwner,
  findMyTeamCard,
  lockedHolesFor,
  myTeamCaptainId,
  showsTeeStarterPicker,
  teamExtraForHole,
  teamExtraOutcome,
  teeStarterIdFor,
  type TeamCard,
} from '../lib/teamPlay';
import { teamNameOf } from '../lib/teamDisplay';
import { useGameChoices, type GameChoices } from '../lib/useChoices';
import { useGameBundle, useLocalScores, useTeamScores } from '../lib/useGameData';
import { usePuttsTracking, type PuttsTracking } from '../lib/usePuttsTracking';
import { useScoreCatchUp } from '../lib/useScoreCatchUp';
import { useScoreRail, type ScoreRailSeat } from '../lib/useScoreRail';
import { useGivenUpTeeShotCount } from '../lib/useGivenUpTeeShotCount';
import { useTeamTeeShots } from '../lib/useTeamTeeShots';
import { effectiveTeeStarter, useTeeStarters } from '../lib/useTeeStarters';
import { setSunlight, useSunlight } from '../lib/sunlight';
import {
  wolfHoleState,
  wolfOrderStrip,
  wolfStake,
  wolfStandings,
  wolfTurnFromEngine,
} from '../lib/wolfHole';
import type { ScreenProps } from '../navigation';
import { useSession } from '../session';
import { FONTS, interLine, SUNLIGHT_THEME, TAP, ThemeScope, useTheme } from '../theme';
import { useMarkVisitRead } from '../lib/useMarkVisitRead';
import { useDeviceOnline } from '../lib/useDeviceOnline';
import { useRoundSyncState } from '../lib/useRoundSyncState';
import { syncChipText } from '../lib/syncChipCopy';
import { GameLoadFailed } from '../components/GameLoadFailed';
import { HOLE_TEXT_CAP } from '../components/hole/holeTextCap';

/**
 * Hint-linja under et utastet kort. Ordrett webbens streng
 * (`holes.scoreCard.tapInstruction` i messages/no.json) — snarveien er ny i
 * appen, og uten linja finner ingen den.
 */
const TAP_INSTRUCTION = 'Trykk kort = par. Bruk − / +.';
/**
 * #2211: merket ved navnet på et levert kort. Ordrett webbens
 * `holes.scoreCard.submittedBadge` (samme ord som `game.players.stateSubmitted`).
 * Kortet er låst: serveren fryser et levert kort, så et tall tastet her ville
 * aldri blitt lagret. Ingen admin-unntak (eierens svar 2A) — et levert kort
 * åpnes igjen med «Åpne for redigering» på spillersiden.
 */
const SUBMITTED_BADGE = 'Levert';
/**
 * Sollys (eierens svar, #2385): så lenge siden viser varselet «Går til hull n …»
 * etter siste score på hullet før den går videre. 2 sekunder (#2929): nok til
 * å lese teksten og treffe «Bli her».
 */
const AUTO_NEXT_MS = 2000;
/** Så langt sidelengs et sveip på hullnummeret må gå for å bytte hull. */
const SWIPE_DISTANCE = 40;
/** Hvor ofte skjermen leser SQLite på nytt. Samme takt som Sync-laben. */
const POLL_MS = 1500;

export function Hole(props: ScreenProps<'Hole'>) {
  const sunlight = useSunlight();
  const focused = useIsFocused();

  // Toppen er den delte raden (`kickerHeader`), som selv bytter til sollys.
  return (
    <ThemeScope theme={sunlight ? SUNLIGHT_THEME : null}>
      {/* Mørk tekst i statuslinja over den hvite siden, men bare mens
          hullsiden står øverst. Tavla og scorekortet legger seg OPPÅ
          hullsiden, som blir liggende montert under; uten fokus-sjekken
          arvet de den mørke statuslinja over sin mørke side. */}
      {sunlight && focused ? <StatusBar style="dark" /> : null}
      <HoleScreen {...props} />
    </ThemeScope>
  );
}

function HoleScreen({ route, navigation }: ScreenProps<'Hole'>) {
  const { colors, ui } = useTheme();
  const { gameId, holeNumber } = route.params;
  const { userId } = useSession();
  // #2201: flaten for påminnelsen om et hull uten slag. #2759: den står til kortet
  // er levert, så besøket merker ingenting.
  useMarkVisitRead('gameHole', gameId);
  const { bundle, loading, refresh: refreshBundle, notFound } = useGameBundle(gameId);
  const { scores: localScores, reload, loaded: scoresLoaded } = useLocalScores(gameId, POLL_MS);
  // #2067: lagets rader fra før en kontosletting ligger på den trukne
  // kapteinen. Foldes inn her, før noe annet leser slagene, så kortet, stripen
  // og «+» ser ett sett rader på den nye eieren. Skrivingen går fortsatt på
  // eier-id-en, aldri på en foldet rads `id`.
  const scores = useTeamScores(localScores, bundle);
  // #2348: lagringsbrikka leser køene her, over `HoleView` som monteres på nytt
  // per hull. Ellers startet hvert hull med tom kø og sa «Alt er lagret» til
  // første lesing svarte, også mens slag ventet.
  const sync = useRoundSyncState(gameId, localScores);
  // Wolf/BBB henter valgene sine fra serveren. De elleve andre formatene
  // svarer `null` på kilde-spørsmålet og koster ikke et eneste nettkall — og
  // før bundelen har landet vet vi ikke formatet, så vi spør ikke da heller.
  const choices = useGameChoices(gameId, bundle?.game.gameMode ?? '');
  // Putt-føring er opt-in per runde (#939), som på web. Kallet står her oppe
  // med de andre hookene fordi skjermen har tidlige `return`-er lenger nede.
  const putts = usePuttsTracking(gameId);

  // Realtime + seed henger på SPILLET, ikke på hullet: å bytte hull skal ikke
  // bygge kanalen på nytt (#1366). `useScoreCatchUp` seeder ved åpning, når
  // kanalen er tilbake etter et brudd (#2093), når appen kommer i forgrunnen og
  // når nettet er tilbake (#1980), samme hook som de andre spillskjermene
  // (#2228).
  //
  // #2580: med «Hvem sitt utslag» hentes lagenes utslag på de samme
  // tidspunktene, i samme hook. Før bundelen har landet vet vi ikke om spillet
  // har innstillingen, så da spørres det ikke.
  const minTeeShots = bundle ? teeShotMinimum(bundle.game) : null;
  const teeShots = useTeamTeeShots(gameId, { enabled: minTeeShots != null, pollMs: POLL_MS });
  useScoreCatchUp(gameId, reload, {
    live: true,
    reloadTeeShots: minTeeShots != null ? teeShots.reload : undefined,
  });
  // Avviser serveren et utslag (et kort på laget er levert), vet den noe
  // siden ikke vet. Øker antallet utslag som er gitt opp, uansett hvilken
  // drain som fant det, hentes bundelen på nytt så leveringslåsen stemmer.
  // Bare en økning teller: det som var gitt opp før siden åpnet, gjør ikke det.
  const givenUp = useGivenUpTeeShotCount(gameId, { enabled: minTeeShots != null, pollMs: POLL_MS });
  const seenGivenUp = useRef<number | undefined>(undefined);
  useEffect(() => {
    if (givenUp === undefined) return;
    if (seenGivenUp.current !== undefined && givenUp > seenGivenUp.current) void refreshBundle();
    seenGivenUp.current = givenUp;
  }, [givenUp, refreshBundle]);
  // #3174: det samme når køen byttet ut et slag: noen på laget kan ha levert.
  useEffect(() => onStrokeReplaced(gameId, () => void refreshBundle()), [gameId, refreshBundle]);

  // #2219: «Neste» bytter bare parameteren og gir ikke nytt fokus. Status
  // leses likevel på nytt ved hvert hullbytte, som på nettsiden: er runden
  // avsluttet eller lagkortet levert, låses hullet du går til. Åpningen hentes
  // av fokus i `useGameBundle`, så ikke her.
  const lastHole = useRef(holeNumber);
  useEffect(() => {
    if (lastHole.current === holeNumber) return;
    lastHole.current = holeNumber;
    void refreshBundle();
  }, [holeNumber, refreshBundle]);

  // #2752: den andre halvdelen ligger klar på telefonen, så broen virker uten nett.
  const sibling = useSegmentSibling(bundle, userId);

  // #3042 K9-2: hullstripas målinger, utenfor `HoleView` som nøkles på hullet.
  // Neste hull starter fra dem, så stripa hopper ikke fra to linjer til én.
  // Tilstanden endres bare når stripa måler noe nytt.
  const [stripMeasure, setStripMeasure] = useState<StripMeasure | null>(null);
  const rememberStrip = useCallback((next: StripMeasure) => {
    setStripMeasure((prev) => (prev && JSON.stringify(prev) === JSON.stringify(next) ? prev : next));
  }, []);

  // I en ref, så en ny bundel ikke gir `goToHole` ny identitet: sollys-effekten
  // under henger på den, og et bytte ville slettet tidtakeren midt i ventetiden.
  const bundleRef = useRef(bundle);
  useLayoutEffect(() => {
    bundleRef.current = bundle;
  }, [bundle]);

  const goToHole = useCallback(
    (next: number) => {
      const current = bundleRef.current;
      const target = current ? roundHole(current, next) : null;
      if (!target) return;
      if (target.gameId === gameId) {
        navigation.setParams({ holeNumber: next });
        return;
      }
      // Over grensen på en delt cup-dag. Toppen får formatet og banen med seg, så
      // den står mens det andre spillet leses fra telefonen.
      navigation.replace('Hole', {
        gameId: target.gameId,
        holeNumber: next,
        topLine: holeTopLine(current?.segmentSibling?.gameMode ?? '', current?.courseName ?? null),
      });
    },
    [navigation, gameId],
  );

  // #2752: samme to omdirigeringer som nettets hullside. En avledet kamp har
  // ingen føring, og et hull utenfor segmentet sender til segmentets første.
  const derived = bundle != null && isDerivedGame(bundle.game);
  const ownHoles = bundle ? gameHoleNumbers(bundle.game) : null;
  const firstOwnHole = ownHoles && !ownHoles.includes(holeNumber) ? ownHoles[0] : null;
  useEffect(() => {
    if (derived) backTo(navigation, 'GameHome', { gameId });
    else if (firstOwnHole !== null) navigation.setParams({ holeNumber: firstOwnHole });
  }, [derived, firstOwnHole, navigation, gameId]);

  // #2385 (designlerretet): toppen har spillnavnet i gull med «format · bane»
  // under, og Sollys og pokalen til høyre. I sollys står ingen tittel, som på
  // `Hull-sollys`. Et langt navn kuttes på skjermen, men leses helt.
  const sunlight = useSunlight();
  // Til bundelen er lest, står toppen fra parametrene (#2228), så den ikke
  // blankes i mellomtiden.
  const cupId = bundle?.game.isRoundCard ? bundle.game.tournamentId : null;
  const header = bundle ? bundleHoleHeader(bundle) : null;
  const gameName = header?.gameName ?? route.params.gameName ?? '';
  const topLine = header?.topLine ?? route.params.topLine ?? '';
  const isKnockoutBall = bundle ? knockoutBallOf(bundle.game.modeConfig) !== null : false;
  useLayoutEffect(() => {
    navigation.setOptions({
      ...kickerHeader(sunlight ? '' : gameName, `Hull ${holeNumber}`, {
        subtitle: topLine || undefined,
        tone: 'gold',
        sunlight,
        textCap: HOLE_TEXT_CAP,
        keepEnd: isKnockoutBall,
      }),
      headerRight: () => (
        <HoleTopTools
          sunlight={sunlight}
          // #3174: resultatene for et rundekort er cupens, ikke en plass i gruppa.
          onLeaderboard={() =>
            cupId
              ? openOrReturn(navigation, 'Cup', { cupId })
              : openOrReturn(navigation, 'Leaderboard', { gameId })
          }
        />
      ),
    });
  }, [navigation, sunlight, gameName, topLine, holeNumber, gameId, cupId, isKnockoutBall]);

  if (!bundle || derived || firstOwnHole !== null) {
    return (
      <View style={ui.centered} testID="hole-loading">
        {loading || bundle ? (
          <ActivityIndicator color={colors.primary} />
        ) : (
          <GameLoadFailed notFound={notFound} onRetry={() => void refreshBundle()} />
        )}
      </View>
    );
  }

  const roster = toRoster(bundle.players);
  const own = findInRoster(roster, userId);
  // #3174: arrangøren fører for en gruppe hen ikke spiller i. Retten er RLS (0276);
  // parameteren sier bare hvordan siden tegnes.
  const scribe = !own && bundle.game.isRoundCard ? route.params.scribe : undefined;
  const me = own ?? (scribe ? scribeEntry(roster, userId) : undefined);
  const hole = bundle.holes.find((h) => h.holeNumber === holeNumber);

  if (!me || !hole) {
    return (
      <View style={ui.centered} testID="hole-missing">
        <Text maxFontSizeMultiplier={HOLE_TEXT_CAP} style={ui.error}>
          {me ? `Fant ikke hull ${holeNumber} på denne banen.` : 'Du er ikke spiller her.'}
        </Text>
      </View>
    );
  }

  return (
    <HoleView
      key={holeNumber}
      gameId={gameId}
      holeNumber={holeNumber}
      userId={userId}
      bundle={bundle}
      me={me}
      scribe={scribe !== undefined}
      hole={hole}
      scores={scores}
      scoresLoaded={scoresLoaded}
      reload={reload}
      choices={choices}
      putts={putts}
      teeShots={
        minTeeShots != null && teeShots.loaded
          ? { minimum: minTeeShots, rows: teeShots.rows, reload: teeShots.reload }
          : null
      }
      siblingEntered={sibling.entered}
      siblingKnown={sibling.known}
      sync={sync}
      goToHole={goToHole}
      stripMeasure={stripMeasure}
      onStripMeasure={rememberStrip}
      onSubmit={() =>
        scribe
          ? openOrReturn(navigation, 'CupGroupCard', { ...scribe, gameId })
          : openOrReturn(navigation, 'Scorecard', { gameId })
      }
      onDeliverIn={(id) => openOrReturn(navigation, 'Scorecard', { gameId: id })}
    />
  );
}

/**
 * Sollys og pokalen oppe til høyre i toppen (#2385). Begge har 44 pt å treffe
 * på: pokalen er en 44 pt-knapp, og sollys-pillen løftes dit av `hitSlop`.
 */
function HoleTopTools({ sunlight, onLeaderboard }: { sunlight: boolean; onLeaderboard: () => void }) {
  const { colors } = useTheme();
  // I sollys står bare den svarte pillen (Hull-sollys); pokalen er borte.
  return (
    <View style={styles.topTools}>
      <SunlightToggle on={sunlight} onToggle={() => setSunlight(!sunlight)} />
      {sunlight ? null : (
        <Tap
          onPress={onLeaderboard}
          style={styles.topIcon}
          testID="hole-leaderboard"
          accessibilityRole="button"
          accessibilityLabel="Vis resultatene"
        >
          <PokalHankerIcon color={colors.text} size={20} strokeWidth={1.8} />
        </Tap>
      )}
    </View>
  );
}

/**
 * Ett sete på hullet: en spiller, eller et lag i lagformatene. Raden, skinna
 * og «Annet»-arket leser alle herfra.
 */
type HoleSeat = ScoreRailSeat & {
  /** Navnet i skinna og i raden. */
  name: string;
  /** Fornavnet (eller lagets navn): «Neste: X →» og raden i sollys. */
  shortName: string;
  /** Navnet skjermleseren får i raden, med «(deg)» eller «(ditt lag)». */
  a11yName: string;
  initial: string;
  /** Slagene setet får på hullet. `null` = motoren kunne ikke svare. */
  extraStrokes: number | null;
  /** Setet får ingen slag på noe av spillets hull («Scratch»). */
  scratchRound: boolean;
  /** #3042 K17: summen for runden, eller `null` når den ikke vises. */
  roundStrokes: number | null;
  /** #3174: slagene på et rundekort, over matchene på hullet. Utelatt ellers. */
  matchStrokes?: { text: string; label: string } | null;
  /** #3199: hvem setet møter i minicupen, og slagene det får der. Utelatt ellers. */
  matchLine?: string | null;
  submitted: boolean;
  note: string | null;
  /** Raden slagene skrives til (`scoreOwnerForHole` i lagformatene). */
  owner: string;
};

function HoleView({
  gameId,
  holeNumber,
  userId,
  bundle,
  me,
  scribe,
  hole,
  scores,
  scoresLoaded,
  reload,
  choices,
  putts,
  teeShots,
  siblingEntered,
  siblingKnown,
  sync,
  goToHole,
  stripMeasure,
  onStripMeasure,
  onSubmit,
  onDeliverIn,
}: {
  gameId: string;
  holeNumber: number;
  userId: string;
  bundle: GameBundle;
  me: RosterEntry;
  /** #3174: arrangøren fører uten å spille. `me` er da ingen i gruppa. */
  scribe: boolean;
  hole: BundleHole;
  scores: LocalScore[];
  /** SQLite er lest minst én gang (`useLocalScores`). */
  scoresLoaded: boolean;
  reload: () => Promise<unknown>;
  choices: GameChoices;
  putts: PuttsTracking;
  /**
   * #2580: «Hvem sitt utslag». Null når spillet ikke har innstillingen, eller
   * før den lokale basen er lest (tellingen og låsene ville vært feil).
   */
  teeShots: { minimum: number; rows: LocalTeeShot[]; reload: () => Promise<void> } | null;
  /** #2752: hullene jeg har ført i den andre halvdelen av en delt cup-dag, og når. `null`: ingen vet. */
  siblingEntered: ReadonlyMap<number, number> | null;
  /** De samme hullene når slagene er hentet, ellers `null` (#3174). Knappene spør her, stripa spør `siblingEntered`. */
  siblingKnown: readonly number[] | null;
  /** #2348: rundens køer (`useRoundSyncState`), lest i hullskjermen. */
  sync: ReturnType<typeof useRoundSyncState>;
  goToHole: (next: number) => void;
  /** #3042 K9-2: hullstripas siste målinger, og hvor nye meldes. */
  stripMeasure: StripMeasure | null;
  onStripMeasure: (measure: StripMeasure) => void;
  onSubmit: () => void;
  /** #3174: leveringen i det andre spillet på en delt cup-dag. */
  onDeliverIn: (gameId: string) => void;
}) {
  const { colors, ui } = useTheme();
  // Skinna ligger fast over bunnen av siden (designet); lista ruller under den,
  // og slutter så høyt at siste rad kan rulles fram over skinna.
  const [railHeight, setRailHeight] = useState(0);
  // #1954 D3: uten skinne (låst hull) står innholdet selv nederst, og da skal
  // det ende over systemlinja. Med skinne gjør skinna det (`ScoreRail`).
  const insets = useSafeAreaInsets();
  const sunlight = useSunlight();
  const { extras, refresh: refreshChoices } = choices;
  // Setet «Annet»-arket er åpent for, eller `null`.
  const [sheetSeatId, setSheetSeatId] = useState<string | null>(null);
  // Hvilken skriving til den lokale basen som sist feilet (#2228), eller
  // `null`. Neste som går gjennom, fjerner banneret.
  const [saveFailed, setSaveFailed] = useState<LocalSaveAction | null>(null);
  // #2751: telefonen fikk ikke lagret utslagsvalget. Står i velgeren, så hullet
  // kan føres som før.
  const [teeStarterFailed, setTeeStarterFailed] = useState(false);
  // #2348: arket «Trygt på telefonen» er åpent eller ikke. Køene leses i
  // hullskjermen (`sync`), så det står gjennom et hullbytte.
  const online = useDeviceOnline();
  const [syncSheetOpen, setSyncSheetOpen] = useState(false);

  const roster = toRoster(bundle.players);
  const mode = bundle.game.gameMode as GameMode;
  const cardMode = cardModeFor(bundle.game);
  // #2751: utslagsvalget, slik telefonen kjenner det. Bundelens valg går foran
  // (`effectiveTeeStarter`). Et valg makkeren gjorde, kommer med bundelen, som
  // hentes på nytt ved hvert hullbytte.
  const teeStarters = useTeeStarters(gameId, {
    enabled: mode === 'patsome' || mode === 'foursomes_matchplay',
    pollMs: POLL_MS,
  });
  // Hvilke formater som i det hele tatt fanger putter er DELT regel — samme
  // uttrykk som webbens `HoleScoreList` gater på. Appen kopierer den ikke.
  // Siden #3042 funn 1 svarer den nei for alle format, så bryteren og
  // putte-raden vises aldri.
  const capturesPutts = formatCapturesPutts(mode);
  // #2252: alle formater unntatt Bingo Bango Bongo fører slag på skinna.
  const usesRail = formatUsesScoreRail(mode);
  const isStableford = isStablefordFamily(mode);
  // #2219: i en blind runde som pågår viser wolf-kortet verken poengtall eller
  // innsats. Samme delte regel som scorekortet og resultatlista.
  const hideNetto = shouldHideNetto(
    revealState(
      bundle.game.scoreVisibility as ScoreVisibility,
      bundle.game.status as GameStatus,
    ),
  );
  const seated = resolveFlight(roster, mode, me);
  const flight = bundle.game.isRoundCard ? ownSideFirst(seated, userId) : seated;
  const par = parForPlayer(
    { mens: hole.parMens, ladies: hole.parLadies, juniors: hole.parJuniors },
    me.player.teeGender as ScoringGender,
  );
  // Kollapser dette hullet til ett lagkort? Spørsmålet er per HULL (patsome
  // bytter halvveis, og et rundekort har egne strekk), og laget mitt må faktisk ha
  // en aktiv kaptein. Arrangøren som fører, har ikke noe lag og ser begge.
  const myCaptainId = myTeamCaptainId(roster, userId);
  const collapsed = (scribe || myCaptainId != null) && modeCollapsesToTeamCard(cardMode, holeNumber);
  const roundTeamBall = collapsed && bundle.game.isRoundCard === true;
  // Delte hull er ikke det samme som felles levering: i Patsome deler laget hull
  // 7–18, men hver spiller leverer sitt eget kort (#2751).
  const teamDelivers = myCaptainId != null && deliveryCoversWholeTeam(mode);
  // Arrangøren leverer ikke for gruppa. Siste hull fører til gruppas scorekort.
  const deliverLabel = scribe || me.submitted_at != null ? 'Til scorekortet' : teamDelivers ? 'Lever lagets kort' : 'Lever scorekort';
  const nameOf = nameLookup(bundle.players);
  // #2580: lagene i flighten med utslagsvalg (scramble: ett per lagkort,
  // shamble: flightens lag), i samme rekkefølge som på nettet. Lagkortets
  // navnelinje står da i knappenes rekkefølge.
  const teeShotTeamsHere = teeShots
    ? teeShotTeams(bundle.players, flight.map((entry) => entry.player.teamNumber))
    : [];
  const labelOrder = teeShots ? teeShotLabelOrder(teeShotTeamsHere) : undefined;
  const teamsHere = roundTeamBall ? roundTeams(bundle, flight, userId) : [];
  const teamCards = roundTeamBall
    ? teamsHere
    : collapsed
      ? buildTeamCards(flight, nameOf, labelOrder, teamNameOf(bundle.game))
      : [];
  const myCard = findMyTeamCard(teamCards, userId);
  // Hull-stripen teller radene JEG fører i: lagets i de kollapsede modiene,
  // mine egne ellers. Den delte regelen svarer per hull.
  // Den som fører for en hel gruppe, er ferdig med hullet når alle fire har slag.
  const myFilled = scribe
    ? [...filledByGroup(bundle, scores)]
    : filledHolesForOwner(scores, cardMode, userId, myCaptainId);
  // #2752: hullene spillet eier, og hele runden spilleren blar i. For et vanlig
  // spill er de like. Siste hull i runden er også det «av N» står for.
  const ownHoles = gameHoleNumbers(bundle.game);
  const lastOwnHole = ownHoles[ownHoles.length - 1];
  const roundHoles = roundHoleNumbers(bundle);
  const roundLength = roundHoles[roundHoles.length - 1];
  const hasNext = roundHoles.includes(holeNumber + 1);
  const hasPrev = roundHoles.includes(holeNumber - 1);
  // Første halvdel leverer ikke selv: broen tar plassen til «Lever» (#1466).
  const bridge = bridgeHole(bundle, siblingKnown);
  // #3174: er hull 10–18 ført først, leverer hull 9 hele runden.
  const onBridge = () => (bridge?.deliver ? onDeliverIn(bridge.gameId) : bridge && goToHole(bridge.holeNumber));
  const leavesRow =
    holeNumber === lastOwnHole && bridge != null && (bridge.deliver === true || bridge.holeNumber !== holeNumber + 1);
  const onwards = bridge && (bridge.deliver ? 'Lever scorekort' : bridgeLabel(bridge.holeNumber));
  const boundary = boundaryLink(bundle, holeNumber);
  const byUserHole = new Map(
    scores.map((row) => [`${row.userId}#${row.holeNumber}`, row]),
  );
  // Defensivt, som på web: et levert kort eller et spill som ikke lenger er
  // aktivt skal ikke kunne tastes på. RLS stopper det uansett — dette er bare
  // for at knappene ikke skal love noe de ikke kan holde. På et lagkort er det
  // lagets stempel som gjelder: leverer én makker, er kortet frosset for alle.
  const mySubmittedAt = collapsed && !scribe ? (myCard?.submittedAt ?? null) : me.submitted_at;
  const closed = bundle.game.status !== 'active';
  // #3209: et oppsett av Byttelag appen ikke kjenner, kan ha én ball per lag. Da
  // føres ingenting her, og linja under hullnummeret sier hvorfor.
  const unknownSetup = isUnknownMixedRoundSetup(mode, bundle.game.modeConfig);
  const myLocked = closed || mySubmittedAt != null || unknownSetup;
  // #3174: i en gruppe på et rundekort er en rad låst når kortet på den er levert.
  // Den som har levert sitt eget, kan fortsatt føre for de andre. Ellers låser
  // mitt kort hele siden.
  const seatLocked = (submittedAt: string | null) =>
    submittedAt != null || (bundle.game.isRoundCard ? closed : myLocked);
  // #3174: leverer hver spiller sitt eget kort, låser makkerens levering bare
  // slagene. Veien til levering følger mitt eget kort.
  const canDeliver = !myLocked || (bundle.game.status === 'active' && !deliveryCoversWholeTeam(mode) && me.submitted_at == null);
  // Badgen hentes fra motoren, og bare når vi faktisk skal tegne lagrader.
  // Wolf og BBB kollapser aldri (`modeCollapsesToTeamCard` dekker
  // scramble-familien, alternate shot og patsome fra hull 7), så dette
  // kallstedet trenger ingen valg — wolf-grenen under har sitt eget.
  // Et rundekort har ingen egne slag: matchene har dem (#3174).
  const leaderboard = collapsed && !roundTeamBall ? teamExtraOutcome(bundle, scores) : null;

  const isWolf = mode === 'wolf';
  const isBingoBangoBongo = mode === 'bingo_bango_bongo';
  // #2314: ulven på hullet er motorens (`wolfTurnFromEngine`), så appen,
  // nettsiden og tavla viser samme ulv. Uten valgene svarer adapteren
  // `missing-choices`, og da faller regelen tilbake på poengene vi har.
  const wolfOutcome = isWolf ? computeGameLeaderboard(bundle, scores, extras) : null;
  const wolfResult = wolfOutcome?.ok ? wolfOutcome.result : null;
  const wolfRule = wolfRotationRule(bundle.game.modeConfig);
  // Stillingen før hullet: det er den regelen og catch-up-linja ser.
  const wolfPointsBefore = wolfPointsBeforeHole(
    wolfResult?.kind === 'wolf' ? wolfResult.holes : undefined,
    holeNumber,
  );
  const wolf = isWolf
    ? wolfHoleState({
        holeNumber,
        myUserId: userId,
        gameStatus: bundle.game.status,
        players: bundle.players,
        choices: extras.wolfChoices,
        pointsByUser: wolfPointsBefore,
        engineTurn: wolfTurnFromEngine(wolfResult, holeNumber),
        rule: wolfRule,
        standings: wolfStandings(wolfResult),
        // #2313/#2314: valget ganger gevinsten med innsatsen, men i en blind
        // runde som pågår røper innsatsen et delt hull, så der står ingen tall.
        hideNumbers: hideNetto,
        stake: hideNetto ? 1 : wolfStake(wolfResult, holeNumber),
      })
    : null;
  // #2314: «Wolf-rekkefølgen» under hullhodet, for alle i en aktiv wolf-runde.
  const wolfOrder = wolf
    ? wolfOrderStrip({
        holeNumber,
        myUserId: userId,
        gameStatus: bundle.game.status,
        players: bundle.players,
        choices: extras.wolfChoices,
        pointsBefore: wolfPointsBefore,
        rule: wolfRule,
        currentWolfUserId: wolf.wolfUserId,
      })
    : null;

  // Setene på hullet. I lagformatene er setet lagets: kapteinens rad, og
  // hvert tapp går dit via den delte `scoreOwnerForHole`.
  // «Scratch» belongs to a seat with no strokes on any of the game's holes,
  // not to one that just has none on this hole.
  const strokeIndexOf = (n: number) =>
    bundle.holes.find((h) => h.holeNumber === n)?.strokeIndex ?? null;
  const noStrokesOnRound = (extraFor: (holeNumber: number, strokeIndex: number) => number | null) =>
    ownHoles.every((n) => {
      const si = strokeIndexOf(n);
      return si != null && extraFor(n, si) === 0;
    });
  // #3042 K17: summen over rundens hull, fra samme funksjon som hullets slag.
  // En avledet match viser ingen sum i radene.
  const showRoundSum = showsRoundStrokes(bundle.game) && !isDerivedGame(bundle.game);
  const roundSum = (extraFor: (holeNumber: number, strokeIndex: number) => number | null) =>
    showRoundSum ? (seatRoundStrokes(bundle, extraFor)?.total ?? null) : null;
  // #3097: i sollys-visningen og «hopp til» står kortnavnet alene; to Ola i
  // flighten skal ikke begge stå som «Ola».
  const flightShortNames = shortNamesByUserId(flight.map((entry) => entry.player));
  // #3199: matchene i en minicup, regnet av de lokale slagene. #3209: delen i Byttelag.
  const mixedRound = mixedRoundHoleFor(bundle, scores, { userId, holeNumber, standingsHidden: hideNetto });
  const cup = mixedRound ?? miniCupHoleFor(bundle, scores, userId, holeNumber);
  const seats: HoleSeat[] = collapsed
    ? teamCards.map((card) => {
        const row = byUserHole.get(`${card.captainId}#${holeNumber}`);
        const isMine = card.teamNumber === myCard?.teamNumber;
        const teeStarter = teeStarterNameFor({
          card,
          gameMode: mode,
          chosen: effectiveTeeStarter(bundle.game, teeStarters.rows, card.teamNumber),
          holeNumber,
          nameOf,
        });
        return {
          id: card.captainId,
          score: row?.strokes ?? null,
          putts: row?.putts ?? null,
          locked: seatLocked(card.submittedAt),
          name: card.label,
          shortName: card.label,
          a11yName: isMine ? `${card.label} (ditt lag)` : card.label,
          initial: teamsHere.find((team) => team.teamNumber === card.teamNumber)?.initial ?? String(card.teamNumber),
          extraStrokes: leaderboard
            ? teamExtraForHole(leaderboard, card.teamNumber, holeNumber, hole.strokeIndex)
            : null,
          scratchRound: leaderboard
            ? noStrokesOnRound((n, si) => teamExtraForHole(leaderboard, card.teamNumber, n, si))
            : false,
          matchStrokes: roundTeamBall ? seatStrokesText(seatStrokes(bundle, card.captainId, holeNumber)) : undefined,
          roundStrokes: leaderboard
            ? roundSum((n, si) => teamExtraForHole(leaderboard, card.teamNumber, n, si))
            : null,
          submitted: card.submittedAt != null,
          note: teeStarter ? teeHint(teeStarter) : null,
          owner: scoreOwnerForHole(cardMode, holeNumber, userId, card.captainId),
        };
      })
    : flight.map((entry) => {
        const row = byUserHole.get(`${entry.user_id}#${holeNumber}`);
        const name = displayName(entry.player);
        const extraOn = (strokeIndex: number) =>
          playerExtraForHole(
            bundle.game,
            entry.player,
            strokeIndex,
            matchCourseHandicaps(bundle),
          );
        // #3174: et rundekort har ingen egne slag. Hver match har sine.
        const inMatches = bundle.game.isRoundCard
          ? seatStrokes(bundle, entry.user_id, holeNumber)
          : undefined;
        return {
          id: entry.user_id,
          score: row?.strokes ?? null,
          putts: row?.putts ?? null,
          locked: seatLocked(entry.submitted_at),
          name,
          shortName: flightShortNames.get(entry.user_id) ?? name,
          a11yName: entry.user_id === userId ? `${name} (deg)` : name,
          initial: nameInitials(entry.player.name),
          // `null` = configen peker på et annet format: da vises ingen badge.
          // I en minicup og i Byttelag gir matchen på hullet slagene (#3199, #3209).
          extraStrokes: cup
            ? cup.strokes(entry.user_id)
            : inMatches === undefined
              ? extraOn(hole.strokeIndex)
              : null,
          scratchRound: inMatches === undefined && noStrokesOnRound((_n, si) => extraOn(si)),
          matchStrokes: inMatches === undefined ? undefined : seatStrokesText(inMatches),
          matchLine: cup ? cup.seatLine(entry.user_id) : undefined,
          roundStrokes: roundSum((_n, si) => extraOn(si)),
          submitted: entry.submitted_at != null,
          note: null,
          owner: entry.user_id,
        };
      });
  // Siden er låst når ingen rad kan føres.
  const locked = bundle.game.isRoundCard ? closed || seats.every((seat) => seat.locked) : myLocked;
  // Mitt kort er levert, men siden er åpen for resten av gruppa.
  const forOthers = !scribe && !locked && me.submitted_at != null;
  // Alt er låst her, men gruppa har hull igjen som jeg kan føre.
  const openHoleForGroup = locked && !scribe ? groupHoleLeft(bundle, scores, userId) : null;
  // Arrangøren som fører, og en som har trukket seg, har ikke noe eget kort å levere.
  const lockedWithoutCard = () => {
    const waiting = bundle.players.filter((player) => player.withdrawnAt == null && player.submittedAt == null);
    if (waiting.length === 0) return 'Alle kortene i gruppa er levert. Føringen er låst.';
    return openHoleFor(bundle, scores, waiting.map((player) => player.userId)) !== null
      ? 'Dette hullet er låst. Du kan fortsatt føre på andre hull.'
      : 'Laget har levert, så slagene er låst.';
  };
  // #3174: stillingen i matchene mine på hullet, regnet av de lokale slagene.
  const matchesHere = bundle.game.isRoundCard ? holeMatches(bundle, scores, userId, holeNumber) : null;
  const seatOf = (seatId: string) => seats.find((seat) => seat.id === seatId);

  // #2751: «Hvem slår ut?» for laget mitt. Medlemmene leses fra hele rosteret,
  // uavhengig av hvem flighten viser.
  const myTeamNumber = me.player.teamNumber;
  const myTeamEntries =
    myTeamNumber == null
      ? []
      : roster.filter((entry) => entry.player.teamNumber === myTeamNumber && entry.withdrawn_at == null);
  const myTeamShortNames = shortDisplayNames(myTeamEntries.map((entry) => entry.player));
  const pickerShown =
    myTeamNumber != null &&
    showsTeeStarterPicker({
      gameMode: mode,
      chosen: effectiveTeeStarter(bundle.game, teeStarters.rows, myTeamNumber),
      holeNumber,
      memberIds: myTeamEntries.map((entry) => entry.user_id),
      userId,
      locked,
      range: gameRange(bundle.game),
    });
  // Lagret verdi er den som har oddetallshullene. I foursomes gjelder svaret hullet
  // spørsmålet nevner, så et svar på hull 10 lagrer makkeren (#3198).
  const pickTeeStarter = async (chosenId: string) => {
    if (myTeamNumber == null) return;
    const teeStarterId =
      mode === 'patsome'
        ? chosenId
        : teeStarterToStore(chosenId, holeNumber, myTeamEntries.map((entry) => entry.user_id));
    try {
      await writeTeeStarter({ gameId, teamNumber: myTeamNumber, teeStarterId });
    } catch (err: unknown) {
      console.error('[Hole] utslagsvalget ble ikke lagret', err);
      setTeeStarterFailed(true);
      return;
    }
    setTeeStarterFailed(false);
    await teeStarters.reload();
    await drainQueue('utslagsvalg');
    await teeStarters.reload();
  };

  // Én vei inn i den lokale basen for alle trykkene på hullet (#2228). Feiler
  // skrivingen, sier et banner fra (og skjermleseren, som CompleteProfile) i
  // stedet for at trykket forsvinner stille. Lesingen og drainen kjøres bare
  // når scoren faktisk ble lagret. Kallet avviser aldri og svarer om det
  // lagret, så skinna kan rulle tilbake.
  //
  // #2928: et ført slag eller en ført putt gir et lett dunk med en gang, før
  // skrivingen. Dunket sier at trykket tok; feiler lagringen, sier banneret fra
  // som før. Nullstill og utslag er stille, så dunket alltid betyr «ført».
  const saveLocally = async (
    input: Parameters<typeof writeScore>[0],
    action: LocalSaveAction,
  ): Promise<boolean> => {
    if (action === 'strokes' || action === 'putts') landingTap();
    try {
      await writeScore(input);
    } catch (err: unknown) {
      console.error('[Hole] lagring feilet', err);
      setSaveFailed(action);
      AccessibilityInfo.announceForAccessibility(LOCAL_SAVE_FAILED[action]);
      return false;
    }
    setSaveFailed(null);
    await reload();
    void drainQueue('tasting');
    return true;
  };

  // #2580: «Hvem sitt utslag ble brukt?». Bare til `team_tee_shots` og køen
  // (`writeTeeShot`), aldri via `writeScore`. Feiler skrivingen, sier banneret
  // fra, som for slagene. Avviser serveren valget, har den lokale raden fått
  // serverens verdi tilbake (leses på nytt under), og banneret forklarer
  // avslaget; bundelen hentes på nytt av `useGivenUpTeeShotCount` i skjermen.
  const pickTeeShot = async (teamNumber: number, teeShotBy: string | null) => {
    if (!teeShots) return;
    try {
      await writeTeeShot({ gameId, teamNumber, holeNumber, teeShotBy, enteredBy: userId });
    } catch (err: unknown) {
      console.error('[Hole] utslaget ble ikke lagret', err);
      setSaveFailed('teeShot');
      AccessibilityInfo.announceForAccessibility(LOCAL_SAVE_FAILED.teeShot);
      return;
    }
    setSaveFailed(null);
    await teeShots.reload();
    await drainQueue('utslag');
    await teeShots.reload();
  };

  // Alle slag-veiene skriver likt: SLAG alene (putter utelates, så mergen i
  // writeScore beholder dem), så les tilbake og drain køen.
  // `null` er «Angre»/X, med sin egen setning hvis den feiler.
  // En regel i stedet for et tall («−»/«+») regnes ut inne i skrivingen.
  const writeStrokes = (playerUserId: string, strokes: StrokeEntry | null): Promise<boolean> =>
    saveLocally(
      {
        gameId,
        userId: playerUserId,
        holeNumber,
        ...(typeof strokes === 'function' ? { strokesFrom: strokes } : { strokes }),
        enteredBy: userId,
      },
      strokes === null ? 'clear' : 'strokes',
    );

  // Skinna skriver via setet. Et låst sete avvises også her, ikke bare i
  // knappene: et ark som sto åpent, eller et sent trykk, skal ikke nå fram.
  const setSeatScore = async (seatId: string, strokes: StrokeEntry): Promise<boolean> => {
    const seat = seatOf(seatId);
    if (!seat || seat.locked) return false;
    return writeStrokes(seat.owner, strokes);
  };

  // «Angre» og X i arket: eksplisitt `null`, IKKE et utelatt felt. Utelatt
  // betyr «behold» i writeScore-mergen, og da ville et feiltastet slag blitt
  // stående.
  const clearSeatScore = async (seatId: string): Promise<boolean> => {
    const seat = seatOf(seatId);
    if (!seat || seat.locked) return false;
    return writeStrokes(seat.owner, null);
  };

  // Putter skrives alene. Å sende `strokes` med ville vasket ut slaget som
  // står der, fordi `writeScore` merger (#939).
  const setSeatPutts = async (seatId: string, next: number): Promise<boolean> => {
    const seat = seatOf(seatId);
    if (!seat || seat.locked) return false;
    return saveLocally(
      {
        gameId,
        userId: seat.owner,
        holeNumber,
        putts: next,
        enteredBy: userId,
      },
      'putts',
    );
  };

  // #2929: sollys har ingen putt-rad (`Hull-sollys`). Ventet skinna på putter
  // der, sto den fast på setet uten noe å trykke på, og siden gikk aldri videre.
  const railPutts = capturesPutts && putts.enabled && !sunlight;
  const rail = useScoreRail({
    seats,
    loaded: scoresLoaded,
    mySeatId: collapsed ? (myCard?.captainId ?? null) : userId,
    par,
    puttsTracking: railPutts,
    onSetScore: setSeatScore,
    onSetPutts: setSeatPutts,
    clearScoreFor: clearSeatScore,
  });

  // Det knappene viser før trykket: navnet på resultatet mot hullets par.
  // Aldri netto (#2635), og ingen poeng (#2735).
  const railSeat = rail.activeSeatId == null ? undefined : seatOf(rail.activeSeatId);
  const railOptions: RailOption[] = railSeat
    ? railStrokes(par).map((strokes) => ({ strokes, term: strokeTerm(strokes, par) }))
    : [];
  const railSkipSeat = rail.skipToSeatId == null ? undefined : seatOf(rail.skipToSeatId);

  // «Stryk» i «Annet»-arket: bare stableford-familien, netto dobbel bogey for
  // setet arket er åpent for, uten poeng (#2735). Kan motoren ikke svare på
  // slagene setet får, finnes ingen netto dobbel bogey å sette, og da står
  // ikke knappen.
  const sheetSeat = sheetSeatId == null ? undefined : seatOf(sheetSeatId);
  const sheetStrike =
    isStableford && sheetSeat && sheetSeat.extraStrokes != null
      ? { value: strikeStrokes(par, sheetSeat.extraStrokes), label: 'Stryk' }
      : undefined;

  // Kortveien (Bingo Bango Bongo): «−»/«+» og tapp på kortet, som før.
  // Revisjonen 20.11 (p18): tallet regnes ut fra det som er lagret, inne i
  // skrivingen (`strokesFrom`). Skjermens tilstand henger etter til neste
  // lesing, så to raske trykk ga ett slag.
  const adjustStrokes = async (playerUserId: string, delta: number) => {
    await saveLocally(
      {
        gameId,
        userId: playerUserId,
        holeNumber,
        strokesFrom: (current) => nextStrokes({ current, par, delta }),
        enteredBy: userId,
      },
      'strokes',
    );
  };

  // Tapp på selve kortet er en SNARVEI TIL FØRSTE FØRING — som på web. Står det
  // alt et tall der, er tappet en no-op: en tommel på avveie skal ikke kunne
  // viske ut en ærlig retting. Bruk «−»/«+» eller «Angre» i stedet.
  const setFirstEntryStrokes = async (playerUserId: string) => {
    const current = byUserHole.get(`${playerUserId}#${holeNumber}`)?.strokes ?? null;
    if (current != null) return;
    await writeStrokes(playerUserId, firstEntryStrokes(par));
  };

  // Sollys (eierens svar, #2385): har alle i flighten fått score på hullet,
  // går siden selv til neste hull. Bare når det skjer her, ikke når man åpner
  // et hull som alt er ferdig. Utgangspunktet settes derfor først når scorene
  // er lest fra SQLite (før det er lista tom fordi den ikke er lest), og hvert
  // hull har sin egen `HoleView` (`key`).
  //
  // #2929: siden sier fra i 2 sekunder først («Går til hull n …», «Bli her»),
  // og venter til skinna står uten aktivt sete. Da er puttene for siste sete
  // ført (putter på), og et trykk på et navn (setet festes) eller et slag som
  // ikke ble lagret (rullet tilbake) stopper hoppet, så en retting aldri
  // lander på neste hull. «Bli her» stopper det for resten av besøket.
  // Skjermleseren hopper ikke: to sekunder rekker ikke å nå en knapp med den.
  const everyoneScored = usesRail && seats.length > 0 && seats.every((seat) => seat.score != null);
  const [scoredBefore, setScoredBefore] = useState<boolean | null>(
    scoresLoaded ? everyoneScored : null,
  );
  const [jumpArmed, setJumpArmed] = useState(false);
  if (scoresLoaded && scoredBefore !== everyoneScored) {
    setScoredBefore(everyoneScored);
    // Bare i sollys (#2929): et hull som blir ferdig i vanlig modus, skal ikke
    // hoppe når sollys slås på etterpå.
    if (scoredBefore !== null) setJumpArmed(everyoneScored && sunlight);
  }
  const [stayHere, setStayHere] = useState(false);
  const [screenReader, setScreenReader] = useState<boolean | null>(null);
  useEffect(() => {
    let alive = true;
    void AccessibilityInfo.isScreenReaderEnabled()
      .then((value) => {
        if (alive) setScreenReader(value);
      })
      .catch(() => undefined);
    const sub = AccessibilityInfo.addEventListener('screenReaderChanged', setScreenReader);
    return () => {
      alive = false;
      sub.remove();
    };
  }, []);

  // Et hull en lagkamerats levering har låst, er ferdig for meg (#3174).
  const lockedForMe = lockedHolesFor(roster, userId, cardMode, ownHoles);
  const allHolesFilled = ownHoles.every((n) => myFilled.includes(n) || lockedForMe.has(n));
  // #3174: er alle i et stort spill uten flighter, er de flere grupper: da teller mine egne slag.
  const inGroup = isSingleFlightGame(mode, flight) ? flight.map((entry) => entry.user_id) : [userId, myCaptainId];
  const entered = enteredHoles(
    scores
      .filter((r) => r.strokes != null && inGroup.includes(r.userId))
      .map((r) => ({ hole_number: r.holeNumber, client_updated_at: r.clientUpdatedAt })),
  );
  // Arrangøren har ikke noe lag, så «lockedForMe» er tom: har noen levert, er alt som ellers.
  const someoneDelivered = scribe && flight.some((entry) => entry.submitted_at != null);
  // #3174: på en delt cup-dag låser leveringen også hull 1–9, som er et annet
  // spill. Har jeg ikke begynt der, er dagen én runde på 18 hull. Er 10–18 fulle,
  // står veien til hull 1 på hvert hull, med leveringen under.
  const toFrontNine = frontStart(bundle, siblingKnown) !== null;
  const toHoleOne =
    !lockedForMe.has(1) &&
    !someoneDelivered &&
    ((toFrontNine && allHolesFilled) ||
      holeOneIsNext(
        holeNumber,
        toFrontNine ? roundHoles : ownHoles,
        entered,
        bundle.game.startType ?? 'first_tee',
        lockedForMe,
      ));
  // #3199: gikk gruppa fra hull 10, er hull 9 det siste, og leveringen står der som ellers på hull 18.
  // Den som fører for andre, beholder «Neste hull».
  // #3174: et fullt kort i en shotgun viser ikke hvor gruppa startet. Da står leveringen på hvert hull, som på nettsiden.
  const endsHere =
    holeNumber !== lastOwnHole &&
    !scribe &&
    canDeliver &&
    me.submitted_at == null &&
    allHolesFilled &&
    (bundle.game.startType === 'shotgun' || groupOrder(ownHoles, 'first_tee', entered).at(-1) === holeNumber);
  const deliversHere = holeNumber === lastOwnHole || endsHere;
  // #3174: stripa sier «mangler score» om hullene gruppa har gått forbi. På en delt cup-dag er det
  // begge halvdelene. Er ingenting ført, gikk gruppa ut på hullet du står på.
  const enteredToday = new Map([...entered, ...(siblingEntered ?? [])]);
  const stripOrder = groupOrder(
    roundHoles,
    bundle.game.startType ?? 'first_tee',
    enteredToday.size > 0 ? enteredToday : new Set([holeNumber]),
  );
  const countdownOn =
    sunlight &&
    jumpArmed &&
    rail.activeSeatId == null &&
    !stayHere &&
    hasNext &&
    !toHoleOne &&
    !endsHere &&
    !leavesRow &&
    screenReader === false;
  useEffect(() => {
    if (!countdownOn) return;
    const timer = setTimeout(() => goToHole(holeNumber + 1), AUTO_NEXT_MS);
    return () => clearTimeout(timer);
  }, [countdownOn, holeNumber, goToHole]);
  // Mens noen mangler tall, har skinna tallknappene, og veien videre står i lista.
  const railHasNext = usesRail && !locked && railSeat === undefined;
  const deliverInRail = toHoleOne && railHasNext;
  // Telleren over radene: seter på skinna, spillere i kortformatene.
  const rowCount = usesRail ? seats.length : flight.length;
  const enteredCount = usesRail
    ? seats.filter((seat) => seat.score != null).length
    : flight.filter((entry) => byUserHole.get(`${entry.user_id}#${holeNumber}`)?.strokes != null)
        .length;

  // #2348: brikka vises fra første tastede hull, og alltid når noe venter
  // eller ikke ble lagret. Raden står klar hele runden, så ingenting hopper i
  // toppen når brikka dukker opp etter første trykk.
  const chipState = syncChipState(sync.state);
  const roundActive = bundle.game.status === 'active';
  // Før køene er lest, vet ingen om noe venter: da står raden tom.
  const showChip =
    sync.loaded &&
    (sync.state.pendingScoreCount + sync.state.pendingTeeShotCount > 0 ||
      sync.state.quarantinedHoles.length > 0 ||
      (roundActive && sync.scoredHoles.size > 0));

  return (
    <View style={[styles.root, { backgroundColor: colors.bg }]} testID="hole-screen">
      <ScrollView
        // Arket for nærmest pinnen over skjermen har et tekstfelt.
        {...KEYBOARD_TAP_PROPS}
        contentContainerStyle={[
          styles.scroll,
          { paddingBottom: (usesRail && !locked ? railHeight : insets.bottom) + 8 },
        ]}
        testID="hole-scroll"
      >
        {/* #2348 (eierens svar 1): brikka på egen linje rett under toppen,
            over hullstripa. */}
        {showChip || roundActive ? (
          <View style={styles.syncRow} testID="sync-chip-row">
            {showChip ? (
              <SyncChip
                state={chipState}
                text={syncChipText(chipState, {
                  pendingScoreCount: sync.state.pendingScoreCount,
                  quarantinedHoleCount: sync.state.quarantinedHoles.length,
                })}
                expanded={syncSheetOpen}
                sunlight={sunlight}
                onPress={() => setSyncSheetOpen(true)}
              />
            ) : null}
          </View>
        ) : null}
        {/* #1980: slag som strandet i køen, synlig også i butikkbygget. */}
        <View style={styles.pad}>
          <SyncBanner gameId={gameId} />
          <FinalsChangedNotice bundle={bundle} scores={scores} textCap={HOLE_TEXT_CAP} />
          <UnsavedChoiceNotice
            gameId={gameId}
            siblingGameId={bundle.segmentSibling?.gameId}
            holeOnScreen={holeNumber}
            onOpenHole={goToHole}
          />
        </View>
        {/* #2385 (designlerretet): hullstripa står øverst, uten overskrift og
            uten «Forrige»/«Neste»: de ni hullene i halvdelen du står i.
            Sollys har ingen stripe (Hull-sollys). */}
        {sunlight ? null : (
          <HoleStrip
            holeNumber={holeNumber}
            holes={roundHoles}
            order={stripOrder}
            filled={[...myFilled, ...(siblingEntered?.keys() ?? [])]}
            onGo={goToHole}
            initialMeasure={stripMeasure}
            onMeasure={onStripMeasure}
          />
        )}
        <HoleSwipe
          enabled={sunlight}
          holeNumber={holeNumber}
          canNext={hasNext}
          canPrev={hasPrev}
          label={`Hull ${holeNumber} av ${roundLength}, par ${par}, indeks ${hole.strokeIndex}`}
          onGo={goToHole}
        >
          <HoleHero
            holeNumber={holeNumber}
            totalHoles={roundLength}
            par={par}
            strokeIndex={hole.strokeIndex}
            sunlight={sunlight}
          />
        </HoleSwipe>
        {matchesHere ? <MatchStandings holeNumber={holeNumber} matches={matchesHere} /> : null}
        {cup?.line ? <MiniCupLine line={cup.line} testID={mixedRound ? 'mixed-round-line' : undefined} /> : null}
        {/* #2228 (designlerretet): telefonen fikk ikke lagret et trykk. Rett
            under hull-hodet, over flighten. */}
        {saveFailed ? (
          <SaveErrorBanner key={saveFailed} text={LOCAL_SAVE_FAILED[saveFailed]} />
        ) : null}
        <View style={styles.pad}>

        {/* #2751: Patsome-delen hullet hører til, og utslagsvalget. */}
        {mode === 'patsome' || pickerShown ? (
          <View style={styles.formatBanners}>
            {mode === 'patsome' ? <PatsomeSegmentBanner holeNumber={holeNumber} /> : null}
            {pickerShown ? (
              <TeeStarterPicker
                question={
                  mode === 'patsome'
                    ? TEE_STARTER_TEXT.patsomeQuestion
                    : foursomesQuestion(holeNumber)
                }
                options={myTeamShortNames.map((name, i) => ({
                  userId: myTeamEntries[i]!.user_id,
                  name,
                }))}
                saveFailed={teeStarterFailed}
                onPick={(chosenId) => void pickTeeStarter(chosenId)}
              />
            ) : null}
          </View>
        ) : null}

        {/* #2314: hvem er ulv på dette hullet og de tre neste. */}
        {wolfOrder ? <WolfOrderStrip strip={wolfOrder} /> : null}

        {/* #2220: et levert kort i en runde som pågår får vite hvem som kan åpne
            det. Et avsluttet spill kan bare admin åpne, på nettsiden. */}
        {(myLocked || locked) && !unknownSetup ? (
          <Text maxFontSizeMultiplier={HOLE_TEXT_CAP} style={ui.muted} testID="hole-locked">
            {closed
              ? 'Spillet er ikke aktivt. Føringen er låst.'
              : forOthers
                ? 'Kortet ditt er levert. Du kan fortsatt føre for dem i gruppa som ikke har levert.'
              : openHoleForGroup !== null
                ? 'Dette hullet er låst. Du kan fortsatt føre på andre hull.'
              : scribe || me.withdrawn_at != null
                ? lockedWithoutCard()
              : canDeliver
                ? 'Laget har levert, så slagene er låst. Du må fortsatt levere ditt eget kort.'
              : collapsed
                ? `Lagkortet er levert. Føringen er låst. ${reopenHint(isGameOrganiser(bundle.game, userId))}`
                : `Kortet ditt er levert. Føringen er låst. ${reopenHint(isGameOrganiser(bundle.game, userId))}`}
          </Text>
        ) : null}

        {/* Wolf-badgen står over radene, som på web: hvem som er Wolf avgjør
            hva slagene under er verdt. `key` på hullet nullstiller feil- og
            lagre-tilstanden når spilleren blar videre. */}
        {wolf ? (
          <WolfChoiceCard
            key={holeNumber}
            gameId={gameId}
            holeNumber={holeNumber}
            state={wolf}
            onSaved={refreshChoices}
          />
        ) : null}

        {/* #2283 (Sidekonk-hullet H1): sidekonkurransen på hullet, under Wolf
            og over flighthodet. Raden åpner arket der flighten melder inn. */}
        {scribe ? null : (
          <HoleSideContests
            gameId={gameId}
            holeNumber={holeNumber}
            userId={userId}
            bundle={bundle}
            roster={roster}
            flight={flight}
            par={par}
            online={online}
          />
        )}

        </View>

        {/* «Flighten på hull 7» og hvor mange som har tastet (designet). Sollys
            har ingen overskrift, som på artboardet. */}
        {sunlight ? null : (
          <View style={styles.flightHead}>
            <Text maxFontSizeMultiplier={HOLE_TEXT_CAP} style={[styles.flightKicker, { color: colors.muted }]} accessibilityRole="header">
              {`${roundTeamBall ? 'Lagene' : 'Flighten'} på hull ${holeNumber}`}
            </Text>
            <Text maxFontSizeMultiplier={HOLE_TEXT_CAP} style={[styles.flightCount, { color: colors.muted }]} testID="flight-count">
              {`${enteredCount} av ${rowCount} tastet`}
            </Text>
          </View>
        )}

        {usesRail ? (
          <View style={sunlight ? null : styles.flightList} testID="flight-list">
            {seats.map((seat) => (
              <FlightRow
                key={seat.id}
                seatId={seat.id}
                name={sunlight ? seat.shortName : seat.name}
                a11yName={seat.a11yName}
                sunlight={sunlight}
                initial={seat.initial}
                extraStrokes={seat.extraStrokes}
                scratchRound={seat.scratchRound}
                roundStrokes={seat.roundStrokes}
                matchStrokes={
                  seat.matchStrokes === undefined ? seat.matchLine : (seat.matchStrokes?.text ?? null)
                }
                score={seat.score}
                par={par}
                active={!locked && seat.id === rail.activeSeatId}
                locked={seat.locked}
                submitted={seat.submitted}
                note={seat.note}
                teamScore={roundTeamBall}
                onSelect={(seatId) => {
                  // Et trykk på et navn mens varselet står, virker som «Bli her»:
                  // rettingen lander på hullet du ser, og siden hopper ikke etterpå.
                  if (countdownOn) setStayHere(true);
                  rail.selectRow(seatId);
                }}
              />
            ))}
          </View>
        ) : (
          <View style={styles.pad}>
          {flight.map((entry) => (
            <PlayerCard
              key={entry.user_id}
              entry={entry}
              game={bundle.game}
              matchChs={matchCourseHandicaps(bundle)}
              hole={hole}
              score={byUserHole.get(`${entry.user_id}#${holeNumber}`)}
              isMe={entry.user_id === userId}
              locked={locked || entry.submitted_at != null}
              submitted={entry.submitted_at != null}
              onStrokes={(delta) => void adjustStrokes(entry.user_id, delta)}
              onFirstEntry={() => void setFirstEntryStrokes(entry.user_id)}
              onClearStrokes={() => void writeStrokes(entry.user_id, null)}
            />
          ))}
          </View>
        )}

        {/* #3209: hullet gir ikke poeng før alle i matchen har score. */}
        {mixedRound?.hint && !locked ? (
          <Text
            maxFontSizeMultiplier={HOLE_TEXT_CAP}
            style={[ui.muted, styles.missingHint]}
            testID="mixed-round-hint"
          >
            {mixedRound.hint}
          </Text>
        ) : null}

        {/* #2580: under flighten, ikke i skinna (Utslag-forslag-hull). */}
        {teeShots && teeShotTeamsHere.length > 0 ? (
          <TeeShotPicker
            holeNumber={holeNumber}
            gameMode={mode}
            minimum={teeShots.minimum}
            teams={teeShotTeamsHere}
            rows={teeShots.rows}
            teamNameOf={teamNameOf(bundle.game)}
            disabled={bundle.game.status !== 'active' || me.withdrawn_at != null}
            onPick={(teamNumber, teeShotBy) => void pickTeeShot(teamNumber, teeShotBy)}
          />
        ) : null}

        <View style={styles.pad}>

        {/* BBB-registreringen står under kortene, som på web: den handler om
            det flighten så, ikke om tallene over. */}
        {isBingoBangoBongo ? (
          <BingoBangoBongoCard
            key={holeNumber}
            gameId={gameId}
            holeNumber={holeNumber}
            gameStatus={bundle.game.status}
            players={flight.map((entry) => ({
              userId: entry.user_id,
              name: displayName(entry.player),
            }))}
            saved={
              extras.bingoBangoBongoHoles?.find(
                (row) => row.holeNumber === holeNumber,
              ) ?? null
            }
            loaded={extras.bingoBangoBongoHoles !== undefined}
            onSaved={refreshChoices}
          />
        ) : null}

        {/* #1954 Del B: et levert kort har ingenting mer å levere. Nettsiden sender et
            ferdig spill og et levert kort til spillsiden; her står forklaringen
            over («Føringen er låst»), uten knappen. */}
        {toHoleOne && (canDeliver || forOthers) && !(usesRail && !locked) ? (
          <Tap style={ui.button} onPress={() => goToHole(1)} testID="hole-next">
            <Text maxFontSizeMultiplier={HOLE_TEXT_CAP} style={ui.buttonText}>Neste hull · 1</Text>
          </Tap>
        ) : null}
        {(canDeliver || forOthers) && !deliverInRail && (deliversHere ? !railHasNext : allHolesFilled) ? (
          bridge ? (
            <Tap
              style={ui.button}
              onPress={onBridge}
              testID="hole-bridge"
            >
              <Text maxFontSizeMultiplier={HOLE_TEXT_CAP} style={ui.buttonText}>{onwards}</Text>
            </Tap>
          ) : (
            <Tap style={toHoleOne ? ui.buttonSecondary : ui.button} onPress={onSubmit} testID="hole-submit">
              {/* Begge veier går til Scorecard — kø-vakta og hull-dialogen har ett
                  hjem der (#1918). */}
              <Text maxFontSizeMultiplier={HOLE_TEXT_CAP} style={toHoleOne ? ui.buttonSecondaryText : ui.buttonText}>
                {deliverLabel}
              </Text>
            </Tap>
          )
        ) : locked && canDeliver ? (
          // Skinna med «Neste hull» står ikke på et låst hull.
          <Tap style={ui.button} onPress={() => goToHole(holeNumber + 1)} testID="hole-next">
            <Text maxFontSizeMultiplier={HOLE_TEXT_CAP} style={ui.buttonText}>Neste hull</Text>
          </Tap>
        ) : openHoleForGroup !== null ? (
          <Tap style={ui.button} onPress={() => goToHole(openHoleForGroup)} testID="hole-next">
            <Text maxFontSizeMultiplier={HOLE_TEXT_CAP} style={ui.buttonText}>Neste hull</Text>
          </Tap>
        ) : null}
        {boundary ? (
          <Tap
            style={ui.buttonSecondary}
            onPress={() => goToHole(boundary.holeNumber)}
            testID="hole-boundary-link"
          >
            <Text maxFontSizeMultiplier={HOLE_TEXT_CAP} style={ui.buttonSecondaryText}>{bridgeLabel(boundary.holeNumber)}</Text>
          </Tap>
        ) : null}
        </View>
      </ScrollView>

      {/* Skinna står fast i tommelsonen mens flighten ruller under den, som
          arket i designet. Et låst hull har ingenting å taste, og da står den
          ikke. */}
      {usesRail && !locked ? (
        <View
          style={styles.railDock}
          onLayout={(e) => setRailHeight(e.nativeEvent.layout.height)}
          testID="rail-dock"
        >
          <ScoreRail
            active={
              railSeat
                ? {
                    seatId: railSeat.id,
                    name: railSeat.name,
                    extraStrokes: railSeat.extraStrokes,
                    roundStrokes: railSeat.roundStrokes,
                    matchStrokes: railSeat.matchStrokes,
                    score: rail.activeScore,
                    putts: railSeat.putts,
                  }
                : null
            }
            par={par}
            options={railOptions}
            puttsTracking={railPutts}
            puttsAvailable={capturesPutts}
            skipTo={railSkipSeat ? railSkipSeat.shortName : null}
            skipPlace={railSeat && seats.filter((seat) => !seat.locked).length > 1 ? railSeat.shortName : null}
            otherTop={`${par + 4}+`}
            otherHint={
              isStableford && railSeat?.extraStrokes != null
                ? `${par + 4}+ eller stryk`
                : `${par + 4}+`
            }
            onPuttsToggle={putts.toggle}
            onPick={rail.pick}
            onOther={() => {
              if (rail.activeSeatId != null) setSheetSeatId(rail.activeSeatId);
            }}
            onStep={rail.step}
            onUndo={rail.undo}
            onSkip={rail.skip}
            onPutts={rail.pickPutts}
            nextLabel={
              toHoleOne || !deliversHere
                ? `Neste hull${toHoleOne ? ' · 1' : ''}`
                : (onwards ?? deliverLabel)
            }
            deliver={deliverInRail ? { label: deliverLabel, onPress: onSubmit } : undefined}
            countdown={countdownOn ? { hole: holeNumber + 1, ms: AUTO_NEXT_MS } : null}
            onStay={() => setStayHere(true)}
            onNext={() =>
              toHoleOne || !deliversHere
                ? goToHole(toHoleOne ? 1 : holeNumber + 1)
                : bridge
                  ? onBridge()
                  : onSubmit()
            }
          />
        </View>
      ) : null}

      <SyncSheet
        open={syncSheetOpen}
        state={sync.state}
        scoredHoles={sync.scoredHoles}
        // Spillets egne hull: køen og slagene leses for dette spillet, så den
        // andre halvdelen av en delt cupdag ville stått som «ikke tastet».
        holes={ownHoles}
        online={online}
        sunlight={sunlight}
        onGoToHole={(n) => {
          setSyncSheetOpen(false);
          // Står du alt på hullet, lukker lenka bare arket.
          if (n !== holeNumber) goToHole(n);
        }}
        onRetried={() => void sync.reload()}
        onClose={() => setSyncSheetOpen(false)}
      />
      <SpecificValueSheet
        open={sheetSeat != null && !sheetSeat.locked}
        par={par}
        // Et valg i arket går videre som et trykk på skinna.
        onPick={(value) => {
          if (sheetSeatId != null) rail.pickFor(sheetSeatId, value);
        }}
        onClear={() => {
          if (sheetSeatId != null) rail.clear(sheetSeatId);
        }}
        onClose={() => setSheetSeatId(null)}
        strike={sheetStrike}
      />
    </View>
  );
}

/**
 * Sollys (eierens svar, #2385): uten hullstripe bytter man hull ved å sveipe
 * sidelengs på hullnummeret, mot venstre til neste og mot høyre til forrige.
 * VoiceOver får det samme som handlingene «Neste hull» og «Forrige hull» på
 * helten, som da leses som én linje, og bare de som finnes (ikke «Forrige
 * hull» på hull 1). Utenfor sollys står helten som før.
 */
function HoleSwipe({
  enabled,
  holeNumber,
  canNext,
  canPrev,
  label,
  onGo,
  children,
}: {
  enabled: boolean;
  holeNumber: number;
  /** Er det et hull etter, eller før, dette i runden (#2752)? */
  canNext: boolean;
  canPrev: boolean;
  label: string;
  onGo: (hole: number) => void;
  children: ReactNode;
}) {
  const responder = useMemo(
    () =>
      PanResponder.create({
        onMoveShouldSetPanResponder: (_event, gesture) =>
          Math.abs(gesture.dx) > 12 && Math.abs(gesture.dx) > Math.abs(gesture.dy) * 1.5,
        onPanResponderRelease: (_event, gesture) => {
          if (gesture.dx <= -SWIPE_DISTANCE) onGo(holeNumber + 1);
          else if (gesture.dx >= SWIPE_DISTANCE) onGo(holeNumber - 1);
        },
      }),
    [holeNumber, onGo],
  );
  if (!enabled) return <>{children}</>;
  return (
    <View
      {...responder.panHandlers}
      accessible
      accessibilityLabel={label}
      accessibilityActions={[
        ...(canNext ? [{ name: 'nextHole', label: 'Neste hull' }] : []),
        ...(canPrev ? [{ name: 'previousHole', label: 'Forrige hull' }] : []),
      ]}
      onAccessibilityAction={(event) => {
        if (event.nativeEvent.actionName === 'nextHole') onGo(holeNumber + 1);
        if (event.nativeEvent.actionName === 'previousHole') onGo(holeNumber - 1);
      }}
      testID="hole-hero-swipe"
    >
      {children}
    </View>
  );
}

/**
 * «Anna slår ut» — utslags-hintet for siden, eller `null`.
 *
 * Regelen bor i `teamPlay`; her settes bare navnet på svaret.
 */
function teeStarterNameFor(opts: {
  card: TeamCard;
  gameMode: GameMode;
  chosen: string | null;
  holeNumber: number;
  nameOf: (userId: string) => string;
}): string | null {
  const starterId = teeStarterIdFor({
    gameMode: opts.gameMode,
    chosen: opts.chosen,
    holeNumber: opts.holeNumber,
    memberIds: opts.card.memberIds,
  });
  // Fornavnet, som på nettet og i lagkortets navnelinje.
  return starterId ? (opts.nameOf(starterId).split(' ')[0] ?? '') : null;
}

/**
 * Ett spillerkort med «−»/«+», for formatene som ikke bruker skinna (Bingo
 * Bango Bongo, #2252).
 *
 * Ingen putte-stepper: ingen av kortformatene fanger putter
 * (`formatCapturesPutts`). Endrer et framtidig format på det, er det skinna
 * som tar puttene.
 */
function PlayerCard({
  entry,
  game,
  matchChs,
  hole,
  score,
  isMe,
  locked,
  submitted,
  onStrokes,
  onFirstEntry,
  onClearStrokes,
}: {
  entry: RosterEntry;
  /** Formatet og configen — badgen viser slagene motoren regner med (#2218). */
  game: Pick<BundleGame, 'gameMode' | 'modeConfig'>;
  /** Hele rosteret med tee og hull — matchens forskjell (revisjonen 20.11) og tilleggsslag ved ulik par (#2941). */
  matchChs: MatchStrokeField;
  hole: BundleHole;
  score: LocalScore | undefined;
  isMe: boolean;
  locked: boolean;
  /** #2211: spilleren har levert — «Levert»-merket ved navnet. */
  submitted: boolean;
  onStrokes: (delta: number) => void;
  onFirstEntry: () => void;
  onClearStrokes: () => void;
}) {
  const { ui } = useTheme();
  const player: BundlePlayer = entry.player;
  // `null` = configen peker på et annet format: da vises ingen badge.
  const extra = playerExtraForHole(game, player, hole.strokeIndex, matchChs);

  // Kortflaten er selve snarveien til par. Stepperne og «Angre» inni er egne
  // Pressables, og i React Native vinner den innerste berøringen — derfor
  // trengs ingen stopPropagation slik webben må ha.
  return (
    <Tap
      style={[ui.card, locked && styles.cardLocked]}
      testID={`player-card-${entry.user_id}`}
      onPress={onFirstEntry}
      disabled={locked}
    >
      <View style={styles.cardHead}>
        <View style={styles.nameRow}>
          <Text maxFontSizeMultiplier={HOLE_TEXT_CAP} style={[ui.body, isMe && styles.meName]}>
            {displayName(player)}
            {isMe ? ' (deg)' : ''}
          </Text>
          {submitted ? (
            <View style={ui.badge}>
              <Text maxFontSizeMultiplier={HOLE_TEXT_CAP} style={ui.badgeText} testID={`player-${entry.user_id}-submitted`}>
                {SUBMITTED_BADGE}
              </Text>
            </View>
          ) : null}
        </View>
        {extra != null && extra !== 0 ? (
          <View style={ui.badge}>
            <Text maxFontSizeMultiplier={HOLE_TEXT_CAP} style={[ui.badgeText, ui.num]} testID={`player-${entry.user_id}-extra`}>
              {signedStrokes(extra)}
            </Text>
          </View>
        ) : null}
      </View>

      <Stepper
        label="Slag"
        value={score?.strokes ?? null}
        disabled={locked}
        onChange={onStrokes}
        testIDPrefix={`player-${entry.user_id}`}
      />
      <UndoStrokes
        visible={!locked && score?.strokes != null}
        label={`Nullstill scoren for ${displayName(player)}`}
        onPress={onClearStrokes}
        testID={`player-${entry.user_id}-undo`}
      />
      {score?.strokes == null && !locked ? (
        <Text maxFontSizeMultiplier={HOLE_TEXT_CAP} style={ui.muted} testID={`player-${entry.user_id}-hint`}>
          {TAP_INSTRUCTION}
        </Text>
      ) : null}
    </Tap>
  );
}

/**
 * «Angre» — ett trykk tilbake til «—» når et slag er feiltastet.
 *
 * Vises kun når det står et tall der, akkurat som webbens lenke: uten en score
 * er det ingenting å angre, og en død knapp på kortet ville bare tatt plass.
 * Ordet og skjermleser-teksten er webbens (`holes.scoreCard.undoScore` /
 * `undoScoreAriaLabel` i messages/no.json).
 */
function UndoStrokes({
  visible,
  label,
  onPress,
  testID,
}: {
  visible: boolean;
  label: string;
  onPress: () => void;
  testID: string;
}) {
  const { ui } = useTheme();
  if (!visible) return null;
  return (
    <Tap
      style={[ui.link, styles.undo]}
      onPress={onPress}
      testID={testID}
      accessibilityRole="button"
      accessibilityLabel={label}
    >
      <Text maxFontSizeMultiplier={HOLE_TEXT_CAP} style={ui.linkText}>Angre</Text>
    </Tap>
  );
}


function Stepper({
  label,
  value,
  disabled,
  onChange,
  testIDPrefix,
}: {
  label: string;
  value: number | null;
  disabled: boolean;
  onChange: (delta: number) => void;
  testIDPrefix: string;
}) {
  const { colors, ui } = useTheme();
  const stepStyle = [
    styles.step,
    { backgroundColor: colors.primary },
    disabled && styles.stepDisabled,
  ];
  const stepTextStyle = [styles.stepText, { color: colors.onPrimary }];
  return (
    <View style={styles.stepperRow}>
      <Text maxFontSizeMultiplier={HOLE_TEXT_CAP} style={[ui.muted, styles.stepperLabel]}>{label}</Text>
      <Tap
        style={stepStyle}
        onPress={() => onChange(-1)}
        disabled={disabled}
        testID={`${testIDPrefix}-minus`}
      >
        <Text maxFontSizeMultiplier={HOLE_TEXT_CAP} style={stepTextStyle}>−</Text>
      </Tap>
      <Text maxFontSizeMultiplier={HOLE_TEXT_CAP} style={[ui.value, ui.num, styles.stepValue]} testID={`${testIDPrefix}-value`}>
        {value ?? '—'}
      </Text>
      <Tap
        style={stepStyle}
        onPress={() => onChange(1)}
        disabled={disabled}
        testID={`${testIDPrefix}-plus`}
      >
        <Text maxFontSizeMultiplier={HOLE_TEXT_CAP} style={stepTextStyle}>+</Text>
      </Tap>
    </View>
  );
}

const styles = StyleSheet.create({
  // Rulleflaten over, skinna fast under.
  root: { flex: 1 },
  // Designet (#2385) har ingen sidemarg på selve siden: hver del har sin egen.
  scroll: { flexGrow: 1 },
  // Det som ikke er i designet (kø-banneret, låst-teksten, Wolf og BBB, kort-
  // formatenes kort og «Lever»), står med appens vanlige luft.
  pad: { paddingHorizontal: 20, gap: 8 },
  // #2348: brikkas egen linje, høyre som i artboardet; 44 høy også før brikka vises.
  syncRow: { minHeight: TAP, paddingHorizontal: 20, marginTop: 8, marginBottom: 8, alignItems: 'flex-end' },
  formatBanners: { marginTop: 10, gap: 8 },
  // Radene står 12 pt fra kanten (Main); i sollys går de kant til kant.
  flightList: { paddingHorizontal: 12 },
  flightHead: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    paddingTop: 12,
    paddingHorizontal: 20,
    paddingBottom: 4,
  },
  railDock: { position: 'absolute', left: 0, right: 0, bottom: 0 },
  // Nettleserens `normal` for Inter 10 er 12 (#2385).
  flightKicker: {
    ...interLine(12, 15),
    fontFamily: FONTS.sansSemiBold,
  },
  flightCount: { fontSize: 12, fontFamily: FONTS.sans, fontVariant: ['tabular-nums'] },
  topTools: { flexDirection: 'row', alignItems: 'center' },
  topIcon: { width: TAP, height: TAP, alignItems: 'center', justifyContent: 'center' },
  cardHead: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: 12,
  },
  // Navnet og «Levert»-merket (#2211) side om side; bryter heller enn å
  // skyve slag-badgen ut av kortet.
  nameRow: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    flexShrink: 1,
    gap: 8,
  },
  // Et låst kort (levert, eller runden er over) er grått, samme verdi som
  // webbens `ScoreCard` (#2211). Før ble bare stepperne dempet.
  cardLocked: { opacity: 0.6 },
  missingHint: { paddingHorizontal: 20, paddingTop: 10 },
  // Egen familie, ikke `fontWeight` — expo-font velger snitt på familienavn.
  // Halvfet som resten av appen; fet er sollysets (#2700).
  meName: { fontFamily: FONTS.sansSemiBold },
  stepperRow: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  stepperLabel: { width: 60 },
  step: {
    width: TAP,
    height: TAP,
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
  },
  stepDisabled: { opacity: 0.4 },
  // Venstrestilt som stepper-etikettene, ikke midtstilt som `ui.link` er.
  undo: { alignItems: 'flex-start' },
  stepText: { fontSize: 22, fontFamily: FONTS.sansSemiBold },
  stepValue: { width: 44, textAlign: 'center' },
});
