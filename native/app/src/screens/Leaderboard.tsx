// Native N4 (#1828): resultattabellen.
//
// Datasløyfa er hull-sidens, uendret: bundelen fra `cache_entries`, slagene fra
// SQLite, og den delte `useScoreCatchUp` (#2228) som henter slagene ved åpning,
// i forgrunnen og med nett igjen, og henger på spillets ene realtime-kanal.
// Hver merge leser den lokale basen på nytt, og tabellen regnes om fra den. Det
// er derfor tabellen oppdaterer seg når en makker taster på andre siden av
// banen, og hvorfor den står støtt i flymodus.
//
// Regnestykket er ikke her: `computeGameLeaderboard` bygger konteksten og kaller
// den DELTE motoren. Denne fila velger visning og passer på hva reveal-runden
// får lov å vise.
//
// #2579: slagspill og solo stableford har tavla fra designlerretet, og
// lagformatene (scramble, lag-stableford, shamble, best ball) lagtavla. Båndet
// er navigatorens header (`boardHeader`), så pila står i alle tilstander;
// stripa nederst ligger fast utenfor rullingen.
//
// #3113: på en avsluttet runde åpner raden på hver tavle kortet til spilleren
// (`RoundCard`); i matchplay er det navnet til en side. Reaksjonene (#2754) er
// tatt ut av appen.
import { useIsFocused } from '@react-navigation/native';
import { StatusBar } from 'expo-status-bar';
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  AccessibilityInfo,
  ActivityIndicator,
  ScrollView,
  StyleSheet,
  Text,
  View,
  type LayoutChangeEvent,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { knockoutBallOf, readMiniCupConfig } from '../../../../lib/games/miniCup';
import { reportQuote } from '../../../../lib/games/roundReportExcerpt';
import type { GameStatus } from '../../../../lib/games/status';
import { isWonOnTheCourse } from '../../../../lib/knockout/view';
import type { GameMode, ModeResult } from '../../../../lib/scoring/modes/types';
import { settlementForResult } from '../../../../lib/scoring/settlement';
import {
  ResultView,
  UNKNOWN_FORMAT_RESULT_MESSAGE,
} from '../components/leaderboard/ResultView';
import { ResultHero } from '../components/leaderboard/ResultHero';
import { RESULT_TEXT_CAP } from '../components/leaderboard/resultTextCap';
import { RoundReportCard } from '../components/leaderboard/RoundReportCard';
import {
  RoundReportQuote,
  type RoundReportQuoteVariant,
} from '../components/leaderboard/RoundReportQuote';
import { SideTournamentSection } from '../components/leaderboard/SideTournamentSection';
import { WithdrawnPlayers } from '../components/leaderboard/WithdrawnPlayers';
import { BoardStrip } from '../components/leaderboard/SoloBoard';
import { TeamStrip } from '../components/leaderboard/TeamBoard';
import { CalmNote, LeaderTable } from '../components/leaderboard/Table';
import { boardHeader, kickerHeader } from '../components/KickerHeader';
import { MatchHolesSheet } from '../components/knockout/MatchHolesSheet';
import { WebLinkButton } from '../components/WebLinkButton';
import type { LocalScore } from '../data/db';
import type { GameBundle } from '../data/gameBundle';
import { openOrReturn } from '../lib/backTo';
import { BOARD_TEAM_TEXT, BOARD_TEXT, GROUP_CARD_TEXT } from '../lib/boardCopy';
import { isGroupCard } from '../lib/groupCard';
import {
  GATE_LINK_LABEL,
  gameWebPath,
  gateMessage,
  gateReason,
} from '../lib/formatGate';
import {
  FIRST_HALF_WAITING_NOTE,
  firstHalfScope,
  grossLines,
  hasAnyStroke,
  leaderboardVisibility,
  nameLookup,
  shortNameLookup,
} from '../lib/leaderboardModel';
import {
  computeGameLeaderboard,
  type ScoringContextProblem,
  type ScoringExtras,
} from '../lib/scoringContext';
import { bundleHoleHeader } from '../lib/holeHeader';
import { RESULT_CARD_TEXT } from '../lib/resultCardCopy';
import { MINI_CUP_TEXT, miniCupT } from '../lib/miniCupCopy';
import { unknownSetupLine } from '../lib/miniCupGame';
import { KNOCKOUT_TEXT } from '../lib/knockoutCopy';
import { useBallKnockout } from '../lib/useBallKnockout';
import { useBoardSheet, type OpenerOf } from '../lib/useBoardSheet';
import { OutlinedButton } from '../components/cup/round/parts';
import { resultHeroFor, type ResultHeroModel } from '../lib/resultHero';
import { roundCardAwaitsAdmin, roundCardOpen } from '../lib/roundCardChoices';
import { SETTLEMENT_TEXT } from '../lib/settlementCopy';
import { SHOW_SETTLEMENT_IN_APP } from '../../../../lib/launchRules';
import { buildSideTournament } from '../lib/sideTournament';
import { withdrawnOnBoard } from '../lib/withdrawnBoard';
import {
  boardBand,
  hasSoloBoard,
  soloBoardFor,
  type SoloBoardModel,
  stripWithFrontNine,
  type SoloBoardStripAction,
} from '../lib/soloBoard';
import { hasPatsomeBoard, patsomeBoardFor, type PatsomeBoardModel } from '../lib/patsomeBoard';
import {
  cardOwner,
  hasTeamBoard,
  teamBandVariant,
  teamBoardBand,
  teamBoardFor,
  type TeamBoardModel,
} from '../lib/teamBoard';
import { choicesNotYetHere, useGameChoices } from '../lib/useChoices';
import { useFixedBar } from '../components/FixedBar';
import { FinalsChangedNotice } from '../components/FinalsChangedNotice';
import { GameLoadFailed } from '../components/GameLoadFailed';
import { CHOICES_MISSING_BOARD_TEXT, SEED_FAILED_TEXT } from '../lib/seedCopy';
import { frontStart, gameHoleNumbers, scoresGameId } from '../lib/segmentRound';
import { formatMessage } from '../lib/kavalkadeCopy';
import { useGameBundle, useLocalScores, useTeamScores } from '../lib/useGameData';
import { useRoundReportArrival } from '../lib/useRoundReportArrival';
import { useScoreCatchUp } from '../lib/useScoreCatchUp';
import { useSegmentSibling } from '../lib/useSegmentSibling';
import { teeShotMinimum } from '../lib/teeShotTeams';
import { useTeamTeeShots } from '../lib/useTeamTeeShots';
import { useSideWinners, type SideWinnersState } from '../lib/useSideWinners';
import type { ScreenProps } from '../navigation';
import { useIsAdmin } from '../lib/useIsAdmin';
import { useSession } from '../session';
import { fraunces, useTheme, TITLE_TEXT_CAP } from '../theme';
import { useMarkVisitRead } from '../lib/useMarkVisitRead';

/** Samme takt som hull-siden — en drain eller en merge skjer utenfor React. */
const POLL_MS = 1500;

const noop = () => undefined;

/** Luften over kortet når lenka under sitatet har rullet hit. */
const REPORT_SCROLL_GAP = 12;

/** Historien slik skjermen gir den til kroppen (#2632). */
type ReportView = {
  report: string;
  quote: string;
  variant: RoundReportQuoteVariant;
};

/** Stripas høyde før den er målt: 44 pt knapp, 12 pt luft og kanten. */
const STRIP_ESTIMATE = 70;
/** Stripa står 20 pt over bunnen (pluss sikker sone), som i tegningen. */
const STRIP_BOTTOM = 20;

/**
 * Skal sideturneringen vises for dette spillet?
 *
 * Tre betingelser, og alle tre er webbens. Den viktigste er `finished`:
 * sideturneringen er et post-game-reveal-element på ALLE formater der
 * (`formats/stableford.tsx:115-121`, `formats/skins.tsx:102`,
 * `renderMatchplaySideSection` returnerer `undefined` når spillet ikke er
 * avsluttet). En pågående runde viser derfor ingenting side-relatert, uansett
 * hva `sideTournamentEnabled` sier — og fyrer heller ikke hentingen.
 */
function sideTournamentVisible(bundle: GameBundle | null): boolean {
  if (bundle === null) return false;
  const { game } = bundle;
  return (
    game.status === 'finished' &&
    game.sideTournamentEnabled &&
    gateReason(game) === null
  );
}

/**
 * Defaulten for testene som rendrer kroppen direkte. `settled: true` gjør den
 * til «ferdig, ingenting å hente» — de spillene har ikke sideturnering, så
 * feltet leses aldri, og en «laster evig»-default ville vært en felle.
 */
const NO_SIDE_WINNERS: SideWinnersState = {
  rows: [],
  neverLoaded: true,
  settled: true,
};

/**
 * Hva spilleren får se når motoren ikke kan svare. Alle er rolige: en
 * resultattabell som ikke finnes er ikke en feil spilleren har gjort.
 *
 * INGEN av dem nevner nettsiden. Fram til #1844 delte `unknown-mode` og
 * `missing-config` teksten med den gatede grenen under, og lovet dermed
 * spilleren en nettside-tabell vi ikke vet finnes. De fem årsakene er fem ulike
 * ting, og sier nå hver sin.
 */
const PROBLEM_MESSAGES: Record<ScoringContextProblem, string> = {
  'unknown-mode': UNKNOWN_FORMAT_RESULT_MESSAGE,
  // `mode_config` mangler eller peker på et annet format enn `game_mode`. Det
  // er en mangel ved SELVE runden, ikke ved app-versjonen.
  'missing-config': 'Formatet er ikke satt opp for denne runden.',
  // #3199, #3209: en minicup eller Byttelag fra en nyere app.
  'unknown-setup': `${MINI_CUP_TEXT.unknownSetup}.`,
  // Wolf og BBB uten valgene: ærlig melding, ALDRI en tabell der hvert hull
  // står uavgjort. Den ville sett like autoritativ ut som en ekte stilling.
  'missing-choices': CHOICES_MISSING_BOARD_TEXT,
  'no-course': 'Banen er ikke satt for denne runden ennå.',
  'no-players': 'Ingen spillere står oppført i runden.',
};

/**
 * Én testID per årsak. Alle fem rendres gjennom det samme kallstedet, så uten
 * denne tabellen kunne en test ikke skille «appen kjenner ikke formatet» fra
 * «banen mangler» — de så like ut for testeren selv etter at tekstene ble delt.
 */
const PROBLEM_TEST_IDS: Record<ScoringContextProblem, string> = {
  'unknown-mode': 'leaderboard-unknown-format',
  'missing-config': 'leaderboard-missing-config',
  'unknown-setup': 'leaderboard-unknown-setup',
  'missing-choices': 'leaderboard-missing-choices',
  'no-course': 'leaderboard-no-course',
  'no-players': 'leaderboard-no-players',
};

/**
 * Hva kroppen skal vise, port for port. Rekkefølgen er hele poenget: gaten først
 * (et format appen ikke fører, viser den heller ingen tall for), reveal deretter
 * — FØR noe regnes ut — og først til slutt motoren.
 *
 * #2756: skjermen spør det samme for å vite om resultatets topp skal stå, så
 * stengt format, blind runde og motorproblem aldri kan vise setningen.
 */
type BoardView =
  | { kind: 'gated' }
  | { kind: 'hidden' }
  | { kind: 'gross-only' }
  | { kind: 'first-half-waiting' }
  | { kind: 'problem'; problem: ScoringContextProblem }
  | { kind: 'empty'; result: ModeResult }
  | { kind: 'table'; result: ModeResult };

function boardView(
  bundle: GameBundle,
  scores: readonly LocalScore[],
  extras: ScoringExtras,
  userId: string | null,
): BoardView {
  const { game } = bundle;
  if (gateReason(game) !== null) return { kind: 'gated' };

  const visibility = leaderboardVisibility(
    game.scoreVisibility,
    game.status,
    game.gameMode as GameMode,
  );
  // Blind runde i et format der nettsiden ikke viser noe: ingenting her
  // heller, ikke engang brutto. Lista per format er `revealActiveTable`
  // (`lib/leaderboard/firstHalfReveal.ts`, #1981).
  if (visibility === 'hidden') return { kind: 'hidden' };
  if (visibility === 'gross-only') return { kind: 'gross-only' };

  // #1978: best ball viser bare første halvdel mens runden pågår, som webben.
  // Porten og klippet bor i `firstHalfScope` (delt med lagtavla, #2579).
  // Låskortet står i lagtavla alene: en klippet tavle har alltid `teamBoard`,
  // fordi porten åpner bare når et lag har spilt første halvdel, og da har
  // `teamBoardFor` både lag og slag å tegne. Den gamle tabellen under
  // (`ResultView` uten `teamBoard`) nås ikke klippet fra skjermen.
  const scope = firstHalfScope(bundle, scores);
  if (scope.view === 'waiting') return { kind: 'first-half-waiting' };

  const outcome = computeGameLeaderboard(scope.bundle, scope.scores, extras);
  if (!outcome.ok) return { kind: 'problem', problem: outcome.problem };

  // Bingo Bango Bongo deler ut poeng for prestasjoner, ikke for slag: en bingo
  // kan stå registrert lenge før noen har tastet et tall. Slag-vakten under
  // ville skjult den tabellen bak «ingen slag ført ennå», som er sant og
  // irrelevant. Alle andre formater regner FRA slagene og beholder vakten.
  // Slag-vakten leser den KLIPPEDE lista: en klippet tabell uten slag på de
  // ni første hullene skal si «ingen slag ført ennå», ikke tegne en tabell av
  // bare streker. (I praksis innebærer en åpen port at slagene finnes, men de
  // to må uansett være enige om hvilke slag de snakker om.)
  //
  // #3199: en minicup i gang har fire matcher før første slag, og tavla sier hvem
  // som møter hvem. #3209: Byttelag har de fire spillerne. En som ikke spiller, får ikke slagene (RLS), så for hen kan
  // «Ingen hull er spilt ennå» være usant.
  const showsBeforeStrokes =
    game.gameMode === 'bingo_bango_bongo' ||
    (hasPlacesBoard(game.gameMode) &&
      game.status === 'active' &&
      bundle.players.some((player) => player.userId === userId));
  if (!showsBeforeStrokes && !hasAnyStroke(scope.scores)) {
    return { kind: 'empty', result: outcome.result };
  }

  return { kind: 'table', result: outcome.result };
}

/**
 * Minicupen (#3199) og Byttelag (#3209) har samme side: spillnavnet i toppen,
 * «Stillingen» som overskrift, og plassene på den mørke flaten til slutt.
 */
const hasPlacesBoard = (gameMode: string | undefined) => gameMode === 'mini_cup' || gameMode === 'mixed_round';

/** «Sluttresultat · 18 hull», eller «Runde 1 av 2» i et sluttspill over to runder (tegningene «Resultatet»). */
function finalPill(bundle: GameBundle): string {
  if (readMiniCupConfig(bundle.game.modeConfig)?.bracket?.round === 1) return MINI_CUP_TEXT.roundOneOfTwo;
  const holes = formatMessage(RESULT_CARD_TEXT.holes, { n: gameHoleNumbers(bundle.game).length });
  return `${RESULT_CARD_TEXT.finalResult} · ${holes}`;
}

/** Skjermens beskjed om resultatets topp, ferdig regnet. */
type HeroView = {
  hero: ResultHeroModel;
  kicker: string;
  subtitle: string;
  /** #3199: linja gjelder deg og er det viktigste på siden: halvfet. */
  subtitleIsYours: boolean;
  note: string | null;
};

/**
 * Toppen til runden er lest, og for formatene uten egen tavle. Den er vår egen
 * som på de andre sidene: iPhonens topp tar plass fra skjermen, så et bytte fra
 * den til vår ville endret høyden på skjermen mens den åpner seg.
 */
export const resultsTopOptions = kickerHeader('Resultater', 'Resultater');

export function Leaderboard({ route, navigation }: ScreenProps<'Leaderboard'>) {
  const { colors, ui } = useTheme();
  const { userId } = useSession();
  const insets = useSafeAreaInsets();
  // Båndet er skog i begge drakter, så statuslinja over det er lys. Bare mens
  // skjermen er i fokus, ellers blir den hengende på skjermen over (Hole.tsx).
  const focused = useIsFocused();
  const { gameId } = route.params;
  // #2201: «resultatet er klart» er lest når du har sett tavla.
  useMarkVisitRead('gameLeaderboard', gameId);
  const { bundle, loading, refresh, notFound } = useGameBundle(gameId);
  // #2752: en avledet kamp har ingen slag selv, og leser dem fra verten.
  const scoresId = bundle ? scoresGameId(bundle.game) : gameId;
  const { scores: localScores, reload, loaded: scoresLoaded } = useLocalScores(scoresId, POLL_MS);
  // #3174: er hull 10–18 ført på en delt cup-dag, spør stripa etter hullene mine i spillet med 1–9.
  const sibling = useSegmentSibling(bundle?.game.status === 'active' ? bundle : null, userId ?? '');
  // #2067/#2228: lagets rader følger laget. Uten foldingen mister sideturneringen
  // og den blinde bruttotabellen hullene en trukket kaptein førte.
  const scores = useTeamScores(localScores, bundle);
  // #3174: et rundekort har ingen tavle. Et varsel eller en gammel lenke hit
  // går til cupen, der resultatene er. Er cupen slettet, sier skjermen at
  // runden ikke har noen plassering.
  const groupCard = bundle != null && isGroupCard(bundle.game);
  const roundCardCup = groupCard ? bundle.game.tournamentId : null;
  useEffect(() => {
    if (roundCardCup) navigation.replace('Cup', { cupId: roundCardCup });
  }, [navigation, roundCardCup]);
  // Wolf og BBB henter halve regnestykket fra serveren. Alle andre formater
  // svarer `null` på kilde-spørsmålet og koster ikke et eneste kall — og før
  // bundelen har landet vet vi ikke formatet, så vi spør ikke da heller.
  const { extras, failed: choicesFailed } = useGameChoices(
    gameId,
    bundle?.game.gameMode ?? '',
    // Et avsluttet spill endres ikke: bare til første svar, så ingen polling.
    bundle?.game.status === 'finished' ? null : undefined,
  );
  // Valgene er på vei (første henting går): et hjul, ikke «Fikk ikke tak i
  // valgene», som skal stå bare når hentingen faktisk feilet (#2255 PR 3b).
  const choicesPending =
    bundle != null && choicesNotYetHere(bundle.game.gameMode, extras) && !choicesFailed;
  // LD/CTP-vinnerne. Samme gate som seksjonen selv, så et aktivt spill aldri
  // koster et nettkall for data det uansett ikke får vise.
  const sideWinners = useSideWinners(gameId, sideTournamentVisible(bundle));

  // Samme kanal og samme innhenting som hull-siden (#2228). Feilet hentingen
  // (uten nett), sier en linje det: et sluttresultat fra bare telefonens slag
  // ser ellers ferdig ut (#2255 PR 3a, samme som «Hull for hull»).
  //
  // #2580: lagtavla viser utslagene med «Hvem sitt utslag», hentet på de
  // samme tidspunktene. Uten innstillingen spørres det ikke.
  const minTeeShots = bundle ? teeShotMinimum(bundle.game) : null;
  const teeShots = useTeamTeeShots(gameId, { enabled: minTeeShots != null, pollMs: POLL_MS });
  const { seedFailed } = useScoreCatchUp(scoresId, reload, {
    live: true,
    reloadTeeShots: minTeeShots != null ? teeShots.reload : undefined,
  });
  const teeShotRows = minTeeShots != null && teeShots.loaded ? teeShots.rows : null;

  // #2579: tavla (solo) eller lagtavla, når formatet har den og skjermen
  // tegner den. Den samme modellen gir pillen i båndet og stripa nederst.
  const soloFormat = bundle != null && !groupCard && hasSoloBoard(bundle.game);
  const lineupFormat = bundle != null && hasTeamBoard(bundle.game);
  // #2751: Patsome har sin egen tavle, med lagtavlas bånd, stripe og marger.
  const patsomeFormat = bundle != null && hasPatsomeBoard(bundle.game);
  const teamFormat = lineupFormat || patsomeFormat;
  const boardFormat = soloFormat || teamFormat;
  const soloBoard = useMemo(
    () => (bundle && soloFormat ? soloBoardFor({ bundle, scores, userId }) : null),
    [bundle, soloFormat, scores, userId],
  );
  const teamBoard = useMemo(
    () => (bundle && lineupFormat ? teamBoardFor({ bundle, scores, userId, teeShots: teeShotRows }) : null),
    [bundle, lineupFormat, scores, userId, teeShotRows],
  );
  const patsomeBoard = useMemo(
    () => (bundle && patsomeFormat ? patsomeBoardFor({ bundle, scores, userId }) : null),
    [bundle, patsomeFormat, scores, userId],
  );
  // Lagtavlas linje i båndet regnes fra motoren uten slag: én gang per bundel.
  const teamBand = useMemo(
    () => (bundle && teamFormat ? teamBoardBand(bundle) : null),
    [bundle, teamFormat],
  );
  // #2756: et avsluttet spill som kommer gjennom alle portene, får resultatets
  // topp. Da er navigatorens topp bare pila og pillen, og resten ruller.
  const heroModel = useMemo(() => {
    if (!bundle || groupCard || bundle.game.status !== 'finished') return null;
    const view = boardView(bundle, scores, extras, userId);
    return view.kind === 'table' ? resultHeroFor({ bundle, result: view.result, userId }) : null;
  }, [bundle, groupCard, scores, extras, userId]);
  const hasHero = heroModel !== null;
  const miniCup = bundle?.game.gameMode === 'mini_cup';
  // #3199: matchene tavla viser, når den viser dem.
  const cupResult = useMemo(() => {
    if (!bundle || !miniCup) return null;
    const view = boardView(bundle, scores, extras, userId);
    return view.kind === 'table' && view.result.kind === 'mini_cup' ? view.result : null;
  }, [bundle, miniCup, scores, extras, userId]);
  // Svaret er det samme fra slag til slag, så sluttspillet leses ikke på nytt for hvert av dem.
  const asksToDecide =
    scoresLoaded &&
    cupResult?.bracket !== undefined &&
    bundle?.game.createdBy === userId &&
    cupResult.matches.some((match) => !isWonOnTheCourse(match));
  const { knockoutId, sharedPlace, knockout, canManage } = useBallKnockout(bundle?.game ?? null, userId, asksToDecide);
  const cupNameOf = useMemo(() => shortNameLookup(bundle?.players ?? []), [bundle]);
  const { sheet, openerOf, close } = useBoardSheet({
    gameId,
    status: (bundle?.game.status ?? null) as GameStatus | null,
    result: cupResult,
    knockout,
    canManage,
    nameOf: cupNameOf,
    focused,
  });
  // Står først i begge visningene under, så det er det samme arket når runden avsluttes imens.
  const matchSheet = sheet ? (
    <MatchHolesSheet
      sheet={sheet}
      onClose={close}
      onDecide={({ matchId }) => {
        close();
        if (knockoutId) navigation.push('KnockoutDecide', { knockoutId, gameId, matchId, fromBoard: true });
      }}
    />
  ) : null;
  const openKnockout = knockoutId ? () => openOrReturn(navigation, 'Knockout', { knockoutId }) : undefined;
  const pill = (soloBoard ?? teamBoard ?? patsomeBoard)?.pill ?? null;
  const placesBoard = hasPlacesBoard(bundle?.game.gameMode);
  const pillText =
    pill?.text ?? (hasHero ? (placesBoard && bundle ? finalPill(bundle) : RESULT_CARD_TEXT.finalResult) : null);
  const pillLive = pill?.live ?? false;
  useLayoutEffect(() => {
    if (!bundle) return;
    if (!boardFormat && !hasHero) {
      // Formatene uten tavle beholder toppen siden åpnet med til resultatet er klart.
      // Minicupen og Byttelag har pila og spillnavnet, som tegningene.
      navigation.setOptions(
        placesBoard
          ? kickerHeader(bundle.game.name, MINI_CUP_TEXT.boardTitle, {
              keepEnd: knockoutBallOf(bundle.game.modeConfig) !== null,
            })
          : resultsTopOptions,
      );
      return;
    }
    const band = teamBand ?? boardBand(bundle);
    navigation.setOptions(
      boardHeader({
        pill: pillText ? { text: pillText, live: pillLive } : undefined,
        ...(hasHero
          ? {}
          : {
              kicker: band.kicker,
              title: teamBand ? BOARD_TEAM_TEXT.title : BOARD_TEXT.title,
              subtitle: band.subtitle,
            }),
        variant: teamBand ? teamBandVariant(bundle.game) : 'solo',
      }),
    );
  }, [navigation, bundle, boardFormat, hasHero, teamBand, pillText, pillLive, placesBoard]);
  const bar = useFixedBar();
  const stripHeight = bar.height || STRIP_ESTIMATE;
  // #3113: raden åpner kortet til spilleren. Kroppen spør porten
  // (`roundCardOpen`) før den gir funksjonen til tavla. #3042 K16-4: en admin
  // som ikke spiller, slipper inn; svaret hentes bare når det avgjør porten.
  const viewerIsAdmin = useIsAdmin(userId, bundle != null && roundCardAwaitsAdmin(bundle, userId));
  const openCard = useCallback(
    (cardUserId: string) => openOrReturn(navigation, 'RoundCard', { gameId, userId: cardUserId }),
    [navigation, gameId],
  );

  // #2632: historien fra pressetribunen, når runden er ferdig og den finnes.
  const finishedGame = bundle?.game.status === 'finished';
  const report = finishedGame ? (bundle?.game.roundReport ?? null) : null;
  // Sveipet skriver den omtrent et minutt etter en avslutning i appen. Står
  // spilleren på tavla da, hentes spillet på nytt når raden endres.
  // Revisjonen 20.11: en blind runde viser ingenting før arrangøren avslutter.
  // Står spilleren på tavla da, hentes spillet på nytt når raden endres, så
  // avsløringen kommer uten at hun må gå ut og inn igjen. Samme kanal.
  const blindActive =
    bundle?.game.scoreVisibility === 'reveal' && bundle.game.status === 'active';
  useRoundReportArrival({
    gameId,
    waiting: focused && ((finishedGame && report === null) || blindActive),
    refresh,
  });
  const scrollRef = useRef<ScrollView>(null);
  // Kortets y regnes fra rulleflaten: kroppens egen y pluss kortets i kroppen.
  const [bodyTop, setBodyTop] = useState(0);
  const [reportTop, setReportTop] = useState(0);
  const onBodyLayout = useCallback((event: LayoutChangeEvent) => {
    setBodyTop(event.nativeEvent.layout.y);
  }, []);
  const onReportLayout = useCallback((event: LayoutChangeEvent) => {
    setReportTop(event.nativeEvent.layout.y);
  }, []);
  // Redusert bevegelse leses som i `Scorecard.tsx`; bare trykket bruker den.
  const [reduceMotion, setReduceMotion] = useState(false);
  useEffect(() => {
    let alive = true;
    void AccessibilityInfo.isReduceMotionEnabled()
      .then((value) => {
        if (alive) setReduceMotion(value);
      })
      .catch(() => undefined);
    const sub = AccessibilityInfo.addEventListener('reduceMotionChanged', setReduceMotion);
    return () => {
      alive = false;
      sub.remove();
    };
  }, []);
  const readMore = useCallback(() => {
    scrollRef.current?.scrollTo({
      y: Math.max(0, bodyTop + reportTop - REPORT_SCROLL_GAP),
      animated: !reduceMotion,
    });
  }, [bodyTop, reportTop, reduceMotion]);
  const quote = report ? reportQuote(report) : null;
  const reportFor = (variant: RoundReportQuoteVariant): ReportView | null =>
    report && quote ? { report, quote, variant } : null;
  const heroFor = (): HeroView | null => {
    if (!heroModel || !bundle) return null;
    const band = teamBand ?? boardBand(bundle);
    return {
      hero: heroModel,
      kicker: band.kicker,
      subtitle:
        sharedPlace !== null ? miniCupT('hero.done', { place: sharedPlace }) : (heroModel.subtitle ?? band.subtitle),
      subtitleIsYours: sharedPlace !== null,
      note: seedFailed ? SEED_FAILED_TEXT : null,
    };
  };

  if (!bundle || choicesPending || roundCardCup) {
    return (
      <View style={ui.centered} testID="leaderboard-loading">
        {boardFormat && focused ? <StatusBar style="light" /> : null}
        {loading || bundle ? (
          <ActivityIndicator color={colors.primary} testID="leaderboard-spinner" />
        ) : (
          <GameLoadFailed notFound={notFound} onRetry={() => void refresh()} />
        )}
      </View>
    );
  }

  if (groupCard) {
    return (
      <View style={[styles.screen, { backgroundColor: colors.bg, padding: 20, gap: 12 }]} testID="group-card-without-cup">
        {bundle.game.status === 'finished' ? (
          <Text style={ui.body}>{GROUP_CARD_TEXT.finished(bundle.game.name)}</Text>
        ) : null}
        <Text style={ui.muted}>{GROUP_CARD_TEXT.noPlacing}</Text>
      </View>
    );
  }

  const withFrontNine = (action: SoloBoardStripAction | null) => stripWithFrontNine(action, frontStart(bundle, sibling.known));
  const onStripAction = (action: SoloBoardStripAction | null) => {
    if (action?.kind === 'hole') {
      openOrReturn(
        navigation,
        'Hole',
        // #2752: broen fra første halvdel går til hull 10 i det andre spillet.
        action.gameId
          ? { gameId: action.gameId, holeNumber: action.holeNumber }
          : {
              gameId,
              holeNumber: action.holeNumber,
              ...bundleHoleHeader(bundle),
            },
      );
    } else if (action) {
      openOrReturn(navigation, 'Scorecard', { gameId });
    }
  };

  if (teamFormat) {
    const teamModel = teamBoard ?? patsomeBoard;
    const strip = teamModel?.strip ? { ...teamModel.strip, action: withFrontNine(teamModel.strip.action) } : null;
    const stripView = strip ? (
      <TeamStrip
        strip={strip}
        tabular={patsomeBoard != null || teamBoard?.variant !== 'live'}
        bottomInset={insets.bottom}
        textCap={hasHero ? RESULT_TEXT_CAP : undefined}
        onLayout={bar.onBarHeight}
        inPage={!bar.fixed}
        onAction={() => onStripAction(strip.action)}
      />
    ) : null;
    return (
      <View style={[styles.screen, { backgroundColor: colors.bg }]} onLayout={bar.onAreaLayout} testID="leaderboard-area">
        {focused ? <StatusBar style="light" /> : null}
        <ScrollView
          ref={scrollRef}
          contentContainerStyle={[
            styles.boardScroll,
            // Stripa står i full bredde mot bunnen; ingenting skal havne bak den.
            { paddingBottom: strip ? (bar.fixed ? stripHeight + 12 : 0) : STRIP_BOTTOM + insets.bottom },
          ]}
          testID="leaderboard-screen"
        >
          {seedFailed && !hasHero ? (
            <Text style={[ui.muted, styles.boardSeed]} testID="leaderboard-seed-failed">
              {SEED_FAILED_TEXT}
            </Text>
          ) : null}
          <View style={teamModel ? null : styles.plainBody} onLayout={onBodyLayout}>
            <LeaderboardBody
              bundle={bundle}
              scores={scores}
              extras={extras}
              sideWinners={sideWinners}
              teamBoard={teamBoard}
              patsomeBoard={patsomeBoard}
              resultHero={heroFor()}
              roundReport={reportFor('team')}
              onReadMore={readMore}
              onReportLayout={onReportLayout}
              onOpenCard={openCard}
              viewerIsAdmin={viewerIsAdmin}
            />
          </View>
          {bar.fixed ? null : stripView}
        </ScrollView>
        {bar.fixed ? stripView : null}
      </View>
    );
  }

  if (boardFormat) {
    const stripBottom = STRIP_BOTTOM + insets.bottom;
    const strip = soloBoard?.strip ? { ...soloBoard.strip, action: withFrontNine(soloBoard.strip.action) } : null;
    const stripView = strip ? (
      <BoardStrip
        strip={strip}
        finished={soloBoard?.variant === 'finished'}
        bottom={stripBottom}
        textCap={hasHero ? RESULT_TEXT_CAP : undefined}
        onLayout={bar.onBarHeight}
        inPage={!bar.fixed}
        onAction={() => onStripAction(strip.action)}
      />
    ) : null;
    return (
      <View style={[styles.screen, { backgroundColor: colors.bg }]} onLayout={bar.onAreaLayout} testID="leaderboard-area">
        {focused ? <StatusBar style="light" /> : null}
        <ScrollView
          ref={scrollRef}
          contentContainerStyle={[
            styles.boardScroll,
            // Sideturneringen og «Vis alle» skal ikke havne bak stripa.
            { paddingBottom: strip && bar.fixed ? stripHeight + stripBottom + 12 : stripBottom },
          ]}
          testID="leaderboard-screen"
        >
          {/* Båndets siste 8 pt, bak tavleflatens øvre kant (tegningens -8). */}
          <View style={[styles.bandTail, { backgroundColor: colors.surfaceStrong }]} />
          {seedFailed && !hasHero ? (
            <Text style={[ui.muted, styles.boardSeed]} testID="leaderboard-seed-failed">
              {SEED_FAILED_TEXT}
            </Text>
          ) : null}
          <View style={soloBoard ? null : styles.plainBody} onLayout={onBodyLayout}>
            <LeaderboardBody
              bundle={bundle}
              scores={scores}
              extras={extras}
              sideWinners={sideWinners}
              soloBoard={soloBoard}
              resultHero={heroFor()}
              roundReport={reportFor('solo')}
              onReadMore={readMore}
              onReportLayout={onReportLayout}
              onOpenCard={openCard}
              viewerIsAdmin={viewerIsAdmin}
            />
          </View>
          {bar.fixed ? null : stripView}
        </ScrollView>
        {bar.fixed ? stripView : null}
      </View>
    );
  }

  // #2756: et avsluttet spill i et format uten tavle får resultatets topp, med
  // tabellen under i vanlig luft.
  if (hasHero) {
    return (
      <View style={[styles.screen, { backgroundColor: colors.bg }]}>
        {matchSheet}
        {focused ? <StatusBar style="light" /> : null}
        <ScrollView
          ref={scrollRef}
          contentContainerStyle={[styles.boardScroll, { paddingBottom: 20 + insets.bottom }]}
          testID="leaderboard-screen"
        >
          <View onLayout={onBodyLayout}>
            <LeaderboardBody
              bundle={bundle}
              scores={scores}
              extras={extras}
              sideWinners={sideWinners}
              resultHero={heroFor()}
              onOpenKnockout={openKnockout}
              openerOf={openerOf}
              // Sitatet står i samme bånd som toppen, med lagtavlas krem. Under
              // en minicup og Byttelag går flaten med plassene opp i båndet, som solo-tavla.
              roundReport={reportFor(placesBoard ? 'solo' : 'team')}
              onReadMore={readMore}
              onReportLayout={onReportLayout}
              onOpenCard={openCard}
              viewerIsAdmin={viewerIsAdmin}
            />
          </View>
        </ScrollView>
      </View>
    );
  }

  return (
    <View style={styles.screen}>
      {matchSheet}
      {/* #1954 D3: formatene uten egen tavle; luften under står over systemlinja. */}
      <ScrollView
        ref={scrollRef}
        contentContainerStyle={
          placesBoard
            ? { paddingTop: 8, paddingHorizontal: 16, paddingBottom: 40 + insets.bottom }
            : [ui.scroll, { paddingBottom: 20 + insets.bottom }]
        }
        testID="leaderboard-screen"
      >
        {placesBoard ? (
          // Spillnavnet står i toppen (tegningen «Stillingen»).
          <Text
            accessibilityRole="header"
            maxFontSizeMultiplier={RESULT_TEXT_CAP}
            style={[styles.cupTitle, { color: colors.text }]}
          >
            {bundle.game.status === 'finished' ? RESULT_CARD_TEXT.finalResult : MINI_CUP_TEXT.boardTitle}
          </Text>
        ) : (
          <>
            <Text maxFontSizeMultiplier={TITLE_TEXT_CAP} style={ui.title}>{bundle.game.name}</Text>
            <Text style={ui.muted} testID="leaderboard-subtitle">
              {bundle.game.status === 'finished' ? 'Sluttresultat' : 'Slik står det nå'}
            </Text>
          </>
        )}
        {seedFailed ? (
          <Text style={ui.muted} testID="leaderboard-seed-failed">
            {SEED_FAILED_TEXT}
          </Text>
        ) : null}
        <FinalsChangedNotice bundle={bundle} scores={scores} textCap={RESULT_TEXT_CAP} />

        <LeaderboardBody
          bundle={bundle}
          scores={scores}
          extras={extras}
          sideWinners={sideWinners}
          roundReport={reportFor('plain')}
          onReadMore={readMore}
          onReportLayout={onReportLayout}
          onOpenCard={openCard}
          onOpenKnockout={openKnockout}
          openerOf={openerOf}
          viewerIsAdmin={viewerIsAdmin}
        />
      </ScrollView>
    </View>
  );
}

/**
 * Rekkefølgen på portene er hele poenget: gaten først (et format appen ikke
 * fører, viser den heller ingen tall for), reveal deretter — FØR noe regnes ut
 * — og først til slutt motoren.
 */
export function LeaderboardBody({
  bundle,
  scores,
  extras = {},
  sideWinners = NO_SIDE_WINNERS,
  soloBoard = null,
  teamBoard = null,
  patsomeBoard = null,
  resultHero = null,
  roundReport = null,
  onReadMore,
  onReportLayout,
  onOpenCard,
  onOpenKnockout,
  openerOf,
  viewerIsAdmin = null,
}: {
  bundle: GameBundle;
  scores: readonly LocalScore[];
  /** Wolf-/BBB-valgene. Tomt for de elleve formatene som ikke bruker dem. */
  extras?: ScoringExtras;
  /**
   * LD/CTP-vinnerne fra skjermen over. Defaulten lar de mange testene som
   * rendrer kroppen direkte slippe å bry seg — de spillene har ikke
   * sideturnering, og da leses feltet aldri.
   */
  sideWinners?: SideWinnersState;
  /** Tavla (#2579) fra skjermen, eller `null` når formatet ikke har den. */
  soloBoard?: SoloBoardModel | null;
  /** Lagtavla (#2579 PR 2) fra skjermen, med best balls låskort i seg. */
  teamBoard?: TeamBoardModel | null;
  /** Patsome-tavla (#2751) fra skjermen. */
  patsomeBoard?: PatsomeBoardModel | null;
  /** Resultatets topp (#2756), når spillet er ferdig og kommer gjennom portene. */
  resultHero?: HeroView | null;
  /**
   * Historien fra pressetribunen (#2632), når runden er ferdig og den finnes.
   * Sitatet står øverst og kortet nederst, men bare i den tegnede tabellen:
   * stengt format, blind runde, motorproblem og «ingen slag ført» viser dem ikke.
   */
  roundReport?: ReportView | null;
  /** Lenka under sitatet: ruller til kortet. */
  onReadMore?: () => void;
  /** Kortets plass i kroppen, så skjermen vet hvor det er. */
  onReportLayout?: (event: LayoutChangeEvent) => void;
  /**
   * #3113: raden på tavla åpner kortet til spilleren. Kroppen gir den videre
   * bare når porten er åpen (`roundCardOpen`: avsluttet runde, og du spiller
   * eller er admin).
   */
  onOpenCard?: (userId: string) => void;
  /** #3199: «Se hele sluttspillet» under resultatet av en ball. */
  onOpenKnockout?: () => void;
  /** #3199: raden til en match i minicupen åpner den hull for hull. */
  openerOf?: OpenerOf;
  /** #3042 K16-4: adminsvaret fra skjermen (`useIsAdmin`). `null` = ikke kjent. */
  viewerIsAdmin?: boolean | null;
}) {
  const { game } = bundle;
  const { userId } = useSession();
  const nameOf = nameLookup(bundle.players);
  const shortNameOf = shortNameLookup(bundle.players);

  const view = boardView(bundle, scores, extras, userId);

  // `gateMessage` er det ene hjemmet for ordlyden, delt med føring-CTA-en.
  if (view.kind === 'gated') {
    // Knappen henger på DENNE noten alene (#1891). De to søsknene lenger nede
    // — «Appen kjenner ikke dette formatet ennå» og «Formatet er ikke satt opp
    // for denne runden» — får ingen: der vet vi ikke om nettsiden har svaret.
    return (
      <>
        <CalmNote text={gateMessage()} testID="leaderboard-gated-format" />
        <WebLinkButton
          label={GATE_LINK_LABEL}
          path={gameWebPath(game.id)}
          testID="leaderboard-gated-format-link"
        />
      </>
    );
  }

  // #1954 A3: «Trukne spillere» etter webbens regel per visning (ett hjem:
  // `lib/withdrawnBoard.ts`). Stableford-familien og slagspill har lista på
  // alle stier under, best ball bare når spillet er ferdig.
  const withdrawn = withdrawnOnBoard(game, bundle.players);
  const withdrawnSection = withdrawn.length > 0 ? <WithdrawnPlayers players={withdrawn} /> : null;

  if (view.kind === 'hidden') {
    return (
      <CalmNote
        text="Resultatet avsløres når runden avsluttes."
        testID="leaderboard-hidden"
      />
    );
  }

  if (view.kind === 'gross-only') {
    return (
      <>
        <GrossOnlyTable bundle={bundle} scores={scores} />
        {withdrawnSection}
      </>
    );
  }

  if (view.kind === 'first-half-waiting') {
    return <CalmNote text={FIRST_HALF_WAITING_NOTE} testID="leaderboard-first-half-waiting" />;
  }

  if (view.kind === 'problem') {
    // Ingen sideturnering her heller: uten et `ModeResult` finnes det ingen
    // fasit for lag-grupperingen, og en gjettet gruppering ville delt ut
    // sidepoengene til feil lag.
    return (
      <CalmNote
        text={
          view.problem === 'unknown-setup'
            ? [PROBLEM_MESSAGES[view.problem], unknownSetupLine(bundle, userId).sub].filter(Boolean).join(' ')
            : PROBLEM_MESSAGES[view.problem]
        }
        testID={PROBLEM_TEST_IDS[view.problem]}
      />
    );
  }

  const { result } = view;
  // #3113: bare tabellen etter alle portene, i en avsluttet runde du spilte
  // eller ser som admin.
  const openCard =
    onOpenCard && roundCardOpen(bundle, userId, { isAdmin: viewerIsAdmin }) ? onOpenCard : undefined;

  // Pengeoppgjøret (#2221) — null når formatet ikke spiller om penger eller
  // `kr_per_unit` mangler. Samme delte regel som nettsidens resultattavle, så de
  // to kan ikke vise ulike beløp. Det regnes fra resultatet over, altså etter
  // alle portene: en blind runde som pågår har returnert før denne linja.
  // #2561/#2749: null i appen ved lansering (rot-`lib/launchRules.ts`). Visningene tegner
  // kortet bare når `settlement` ikke er null, så det gjelder alle formater.
  const settlement = SHOW_SETTLEMENT_IN_APP
    ? settlementForResult(result, game.modeConfig, (unit) => SETTLEMENT_TEXT.units[unit])
    : null;

  // Sideturneringen ligger UNDER hovedresultatet — ikke i en fane som på
  // webben. Matchplay får dermed nøyaktig webbens plassering (der ligger den
  // allerede under duellkortet, #585), og de øvrige formatene en RN-tilpasning
  // av fanen. Appen har ingen fane-primitiv, og #1830-mandatet er
  // native-følelse framfor pikselparitet.
  const sideSection = sideTournamentVisible(bundle) ? (
    <SideTournamentSection
      {...buildSideTournament({
        bundle,
        scores,
        sideWinnerRows: sideWinners.rows,
        result,
      })}
      sideWinnersUnavailable={sideWinners.neverLoaded && sideWinners.settled}
      sideWinnersLoading={!sideWinners.settled}
    />
  ) : null;

  const knockoutLink = onOpenKnockout ? (
    <OutlinedButton label={KNOCKOUT_TEXT.seeAll} onPress={onOpenKnockout} small testID="open-knockout" />
  ) : null;

  if (view.kind === 'empty') {
    // Sideturneringen henger med: LD/CTP kåres av arrangøren og finnes selv om
    // ingen rakk å føre et slag.
    // #2752: en arrangør som ikke spiller, når kampen fra cup-rommet. RLS gir hen
    // spillet, men ikke slagene, så «ingen slag er ført» kan være usant her.
    const plays = bundle.players.some((player) => player.userId === userId);
    // #3199: en ball i et sluttspill. Matchene står på siden for hele sluttspillet.
    const inKnockout = !plays && knockoutBallOf(game.modeConfig) !== null;
    return (
      <>
        <CalmNote
          text={
            plays
              ? game.status === 'finished'
                ? 'Ingen slag ble ført i runden.'
                : 'Ingen slag er ført ennå. Tabellen fyller seg mens dere spiller.'
              : inKnockout
                ? KNOCKOUT_TEXT.notInBall
                : 'Du spiller ikke denne matchen, og her står ingen slag.'
          }
          testID="leaderboard-empty"
        />
        {inKnockout ? <View style={styles.knockoutBelowNote}>{knockoutLink}</View> : null}
        {withdrawnSection}
        {sideSection}
      </>
    );
  }

  const teamModel = teamBoard ?? patsomeBoard;
  const placesBoard = resultHero !== null && hasPlacesBoard(result.kind);
  const plainTop = resultHero !== null && !soloBoard && !teamModel && !placesBoard;
  const cardMargin = teamModel || placesBoard ? 16 : soloBoard ? 12 : plainTop ? 20 : 0;
  const table = (
    <>
      <ResultView
        result={result}
        status={game.status}
        settlement={settlement}
        nameOf={nameOf}
        soloBoard={soloBoard}
        teamBoard={teamBoard}
        patsomeBoard={patsomeBoard}
        resultInSentence={resultHero?.hero.resultInSentence ?? false}
        viewerUserId={userId}
        anyStrokes={hasAnyStroke(scores)}
        openerOf={openerOf}
        shortNameOf={shortNameOf}
        onOpenCard={openCard}
        cardOwnerOf={(ids) => cardOwner(bundle, ids)}
        teamNames={game.teamNames}
      />
      {/* #1954 A3: «Trukne spillere» rett under hovedresultatet, som på
          nettsiden, med samme sidemarg som sideturneringen. */}
      {/* #3209: tavla for Byttelag har dem selv, med poengene. */}
      {withdrawnSection && result.kind !== 'mixed_round' ? (
        <View style={soloBoard ? styles.boardSide : teamModel || placesBoard ? styles.teamSide : null}>
          {withdrawnSection}
        </View>
      ) : null}
      {/* Under tavla står sideturneringen 12 pt fra sidene, under lagtavla 16,
          som i tegningene. */}
      {(soloBoard || teamModel || placesBoard) && sideSection ? (
        <View style={soloBoard ? styles.boardSide : styles.teamSide}>{sideSection}</View>
      ) : (
        sideSection
      )}
    </>
  );
  return (
    <>
      {resultHero ? (
        <ResultHero
          hero={resultHero.hero}
          kicker={resultHero.kicker}
          subtitle={resultHero.subtitle}
          subtitleIsYours={resultHero.subtitleIsYours}
          variant={soloBoard ? 'solo' : teamModel ? 'team' : placesBoard ? 'cup' : 'plain'}
          hasQuote={roundReport !== null}
          note={resultHero.note}
        />
      ) : null}
      {roundReport ? (
        <RoundReportQuote
          quote={roundReport.quote}
          variant={roundReport.variant}
          onReadMore={onReadMore ?? noop}
        />
      ) : null}
      {plainTop ? <View style={styles.plainTable}>{table}</View> : table}
      {resultHero && knockoutLink ? <View style={styles.knockout}>{knockoutLink}</View> : null}
      {roundReport ? (
        <RoundReportCard
          report={roundReport.report}
          onLayout={onReportLayout}
          horizontalMargin={cardMargin}
        />
      ) : null}
    </>
  );
}

/** Reveal-runde som fortsatt går: bruttoslag, ingen plassering, ingen netto. */
function GrossOnlyTable({
  bundle,
  scores,
}: {
  bundle: GameBundle;
  scores: readonly LocalScore[];
}) {
  const lines = grossLines(bundle.players, scores);
  return (
    <View testID="leaderboard-gross-only">
      <CalmNote
        text="Runden spilles blindt. Du ser bruttoslag til arrangøren avslutter."
        testID="leaderboard-reveal-note"
      />
      <LeaderTable
        testID="leaderboard-table"
        columns={[
          { key: 'name', label: 'Navn', flex: 3 },
          { key: 'gross', label: 'Brutto', numeric: true },
          { key: 'holes', label: 'Hull', numeric: true },
        ]}
        rows={lines.map((line) => ({
          key: line.userId,
          cells: [
            line.name,
            line.holesPlayed === 0 ? '—' : line.totalGross,
            line.holesPlayed,
          ],
        }))}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  boardScroll: { flexGrow: 1 },
  bandTail: { position: 'absolute', top: 0, left: 0, right: 0, height: 8 },
  boardSeed: { paddingHorizontal: 20, paddingTop: 16, paddingBottom: 8 },
  // Notene og tomtilstanden får skjermens vanlige luft (`ui.scroll`).
  plainBody: { padding: 20, gap: 8 },
  // Tabellen under resultatets topp, som i `Resultat-B-skins`.
  plainTable: { paddingTop: 16, paddingHorizontal: 20, gap: 8 },
  cupTitle: { ...fraunces(500, 26, 31) },
  boardSide: { marginTop: 12, marginHorizontal: 12 },
  teamSide: { marginTop: 12, marginHorizontal: 16 },
  knockout: { marginTop: 18, marginHorizontal: 16 },
  knockoutBelowNote: { marginTop: 18 },
});
