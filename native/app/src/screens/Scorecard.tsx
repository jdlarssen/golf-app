// Native N3 (#1825): scorekortet og lever-porten.
//
// #2262: kortet er et klassisk scorekort — UT og INN med HULL, PAR, SLAG og så
// POENG (stableford-familien) eller NETTO — med summene i store tall under, og
// et stempel når kortet er levert. Tallene er radene fra `buildScorecardRows`
// (som følger motoren), delt i halvdeler av den delte `buildScorecardGrid`.
// I en blind runde som pågår, viser kortet bare SLAG og BRUTTO, og hodet har
// ingen handicapdel. #2219 skjulte netto; kontrakten for #2262 (eierens svar)
// skjuler også poeng og handicapen, for de avslører det samme.
//
// Lever-knappen har webbens to porter, og de er ikke pynt:
//  1. **Kø-vakta (#668/#1370):** vi drainer først, og blokkerer så lenge køen
//     har elementer for DETTE spillet. Leverer man med usynkede slag, fryser
//     RLS kortet og avviser skrivingen; drainen retter telefonen etter
//     serveren og setter elementet i karantene (#2211, `interpretUpsertReply`),
//     men slaget kommer uansett ikke fram. Knappen er også sperret til køen er
//     lest første gang (#2219): før det vet vi ikke om den er tom.
//  2. **Manglende hull (#1793):** et komplett kort leveres uten spørsmål; er
//     det hull uten slag, spør vi først, for de låses som ikke spilt.
//
// N4 (#1828): i lag-formatene som deler én ball viser kortet LAGETS rader
// (kapteinens). #1918: «Lever lagets kort» går gjennom app→server-ruta
// (`data/submitCard.ts`), ikke rett i basen. Grunnen er RLS: appen kan bare
// skrive sin egen rad, mens rutas kjerne markerer hele lagets aktive, uleverte
// rader med service-role. Et halvlevert lag ville blokkert avslutningen av
// runden — så vi leverer ikke halvt. #2215: solo-kortet går samme vei, fordi
// varslene til makkerne og admin er serverens. Kjernen avgjør selv om kortet er
// et lagkort.
//
// #2200: den som fører, leverer for flighten. Har spilleren ført hvert hull til
// en makker, eller er makkeren en gjest med fullt kort, leverer knappen de
// kortene sammen med spillerens eget («Lever 3 kort»), og en blokk over
// knappen sier hvem og hvorfor. Hvem som kan leveres, er den delte regelen
// (`flightDeliveryFor` → `lib/games/flightDelivery.ts`) over de lokale slagene.
// Makker-kortene går med i det samme kallet til `data/submitCard.ts`
// (`alsoFor`), så appen har én vei inn for levering; ruta spør regelen igjen
// og leverer bare snittet. Er mitt eget kort alt levert, står «Lever for Ola»
// under lesevisningen, og samme kall leverer da bare makkernes kort. Kø-vakta
// gjelder begge knappene: makkernes slag skal også være framme før kortene
// fryses. Lag-formatene med én ball gir ingen makkere i den delte regelen.
//
// #2220: et kort som kan leveres, kan også rettes. «Rediger hullene» tar
// spilleren til hull 1, som nettsidens «Rediger». Uten den var et avvist,
// fullt kort en blindvei: spill-hjem sender et fullt kort hit, og radene under
// er ren visning.
//
// #2299: når alle hullene er ført og kortet kan leveres, starter skjermen med
// oppsummeringen (`RoundDoneCard`): hilsenen, tallene, dagens beste hull og det
// som svidde, og hvem i flighten som mangler hull. Alt under står som før.
// Knappene «Se over og lever scorekortet» og «Tilbake til hull 18» står i en
// fast linje over bunnen av rulla (`RoundDoneBar`, eierens valg B), som viker
// når scorekortets egen «Lever scorekort» kommer til syne: aldri to
// leverknapper. Innholdet har luft til linja nederst bare mens den står, så det
// ikke er et tomrom under knappen når linja er borte (#3044).
import { Fragment, useCallback, useEffect, useLayoutEffect, useRef, useState, type RefObject } from 'react';
import {
  AccessibilityInfo,
  Alert,
  Keyboard,
  ScrollView,
  StyleSheet,
  Text,
  View,
  type LayoutChangeEvent,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
} from 'react-native';
import { Tap } from '../components/Tap';
import { useFocusEffect } from '@react-navigation/native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { nameInitials } from '../../../../lib/names/initials';
import { deliveryCoversWholeTeam, queueGateCards } from '../../../../lib/games/teamDelivery';
import { halfForRange } from '../../../../lib/scoring/holeSegment';
import { showsNetTotal } from '../../../../lib/scorecard/netTotal';
import { resolveScorecardStamp } from '../../../../lib/scorecard/scorecardStamp';
import { firstHoleToFix, type MissingChoices } from '../../../../lib/games/missingChoices';
import type { GameMode } from '../../../../lib/scoring/modes/types';
import type { ConflictRecord, QueueItemBase } from '../../../../lib/sync/db';
import { groupConflicts } from '../../../../lib/sync/conflictGroups';
import { isBlockingDelivery, isBlockingItem } from '../../../../lib/sync/queueScope';
import {
  ScorecardGrid,
  type EnteredByName,
  type ScorecardRowKind,
  type TeeShotName,
} from '../components/scorecard/ScorecardGrid';
import {
  TeeShotLockedSubmit,
  TeeShotShortBox,
  type TeeShotShortBoxPlayer,
} from '../components/scorecard/TeeShotShortBox';
import { kickerHeader } from '../components/KickerHeader';
import {
  RoundDoneBar,
  RoundDoneCard,
  roundDoneBarHeight,
} from '../components/scorecard/RoundDoneCard';
import { ScorecardHeader } from '../components/scorecard/ScorecardHeader';
import {
  ScorecardStampMark,
  ScorecardStatusList,
} from '../components/scorecard/ScorecardStamp';
import { ScorecardTotals } from '../components/scorecard/ScorecardTotals';
import { FinalsChangedNotice } from '../components/FinalsChangedNotice';
import { SyncBanner } from '../components/sync/SyncBanner';
import { getDb, listConflictsForGame, listQueue, listTeeShotQueue } from '../data/db';
import { onStrokeReplaced } from '../data/strokeReplaced';
import { emptyHoleCanLeaveMatchOpen } from '../../../../lib/games/emptyHoleInMatch';
import { conflictText } from '../lib/syncBannerCopy';
import { ERROR_BOUNDARY_TEXT } from '../lib/errorBoundaryCopy';
import { SEED_FAILED_TEXT } from '../lib/seedCopy';
import { refreshGameBundle } from '../data/gameBundle';
import { readMissingChoices } from '../data/missingChoices';
import { submitCard } from '../data/submitCard';
import { fetchMarkerOptions } from '../data/marker';
import { useFixedBar } from '../components/FixedBar';
import { KEYBOARD_SCROLL_PROPS, SearchScrollView } from '../components/KeyboardInset';
import { MarkerPicker } from '../components/MarkerPicker';
import { UnsavedChoiceNotice } from '../components/UnsavedChoiceNotice';
import type { MarkerOptionsResponse } from '../../../../lib/league/appLeagueView';
import { drainQueue } from '../data/syncWorker';
import { describeSubmitFailure } from '../lib/actionFeedback';
import { backTo, openOrReturn } from '../lib/backTo';
import { choiceSourceFor } from '../lib/choiceSource';
import { useLeaveWhenFocused } from '../lib/useLeaveWhenFocused';
import { useSegmentSibling } from '../lib/useSegmentSibling';
import {
  bridgeHole,
  frontHolesLeft,
  gameHoleNumbers,
  gameLastHole,
  isDerivedGame,
  roundHole,
} from '../lib/segmentRound';
import { bridgeLabel, EMPTY_HOLE_IN_MATCH, GROUP_HOLES_LABEL, TICKET_TEXT, WHOLE_ROUND_NOTICE } from '../lib/ticketCopy';
import { isScoringSupported } from '../lib/formatGate';
import { bundleHoleHeader } from '../lib/holeHeader';
import {
  deliverForButton,
  flightDeliveryButton,
  emptyHoleLines,
  flightCardsFor,
  flightDeliveryFor,
  flightDeliveryLines,
  namesOf,
  partialDeliveryNotice,
  toStampPlayers,
} from '../lib/roster';
import { assignedToLine, handOverButton, handOverLine, markedByLine, returnedByLine } from '../lib/markerCopy';
import { isGameOrganiser } from '../lib/gameOrganiser';
import { reopenHint } from '../lib/rosterCopy';
import { buildRoundDoneModel, groupHoleLeft, reviewScrollTop, roundDoneBarVisible, submitInView } from '../lib/roundDone';
import {
  SCORECARD_TEXT,
  scorecardHeaderLine,
  teamScorecardKicker,
} from '../lib/scorecardHeader';
import { playerCardFor } from '../lib/playerCard';
import {
  UNKNOWN_PLAYER,
  teeShotDeliveryLock,
  teeShotMinimum,
  teeShotNameOf,
  teeShotTeam,
  teamTeeShotState,
} from '../lib/teeShotTeams';
import { CHOICES_CHECK_TEXT, goToHoleLabel, MISSING_CHOICES_TEXT, missingChoicesLine } from '../lib/missingChoicesCopy';
import { queueGuardText, queueSyncingLabel, teeShotBoxText, teeShotCountText } from '../lib/teeShotsCopy';
import { GAME_BUNDLE_TIMEOUT_MS, useGameBundle, useLocalScores, useTeamScores } from '../lib/useGameData';
import { drainedSince } from '../lib/useQueueGate';
import { useScoreCatchUp } from '../lib/useScoreCatchUp';
import { useTeamTeeShots } from '../lib/useTeamTeeShots';
import type { ScreenProps } from '../navigation';
import { useSession } from '../session';
import { CTA_TEXT_CAP, useTheme } from '../theme';
import { useMarkVisitRead } from '../lib/useMarkVisitRead';
import { GameLoadFailed } from '../components/GameLoadFailed';
import { NoticeText } from '../components/NoticeText';

const QUEUE_POLL_MS = 1500;

/** #2814: linja når kortets markør står fast, etter grunnen (`fixedMarker`). */
const FIXED_NOTE_LINE = {
  handedOver: markedByLine,
  returned: returnedByLine,
  assigned: assignedToLine,
} as const;
const FIXED_NOTE_TEST_ID = { handedOver: 'marked-by', returned: 'returned-by', assigned: 'assigned-to' } as const;

export function Scorecard({ route, navigation }: ScreenProps<'Scorecard'>) {
  const { colors, ui } = useTheme();
  const insets = useSafeAreaInsets();
  const { gameId } = route.params;
  const { userId } = useSession();
  // #2201: flaten for lever-påminnelsen (webbens /games/[id]/submit). #2759: den
  // står til kortet er levert, så besøket merker ingenting.
  useMarkVisitRead('gameSubmit', gameId);
  const { bundle, loading, refresh, notFound } = useGameBundle(gameId);
  const { scores: localScores, reload } = useLocalScores(gameId, QUEUE_POLL_MS);
  // #2067: hullene en trukket kaptein førte, teller for laget. Foldes inn før
  // noe annet leser slagene.
  const scores = useTeamScores(localScores, bundle);
  // `null` til køen er lest første gang (#2219). Da er lever-knappen sperret.
  // #2580: utslag som venter, sperrer som slagene; serveren teller bare det
  // som er framme.
  // `refused` (#3174): slagene som gikk tapt fordi laget hadde levert. Spørsmålet
  // under «Lever» sier det; da er varselet øverst ute av syne.
  const [queueCounts, setQueueCounts] = useState<{
    strokes: number;
    teeShots: number;
    refused: readonly ConflictRecord[];
  } | null>(null);
  const queued = queueCounts ? queueCounts.strokes + queueCounts.teeShots : null;
  // #2580: «Hvem sitt utslag». Før bundelen har landet, spørres det ikke.
  const minTeeShots = bundle ? teeShotMinimum(bundle.game) : null;
  const teeShots = useTeamTeeShots(gameId, { enabled: minTeeShots != null, pollMs: QUEUE_POLL_MS });
  const reloadTeeShots = teeShots.reload;
  // Boksen over leverknappen; et trykk på den sperrede knappen gir den fokus.
  const teeShotBoxRef = useRef<View>(null);
  const [busy, setBusy] = useState(false);
  const [errorText, setErrorText] = useState<string | null>(null);
  const [noticeText, setNoticeText] = useState<string | null>(null);
  // Valgene hentes før leveringen (`onSubmitPress`). Ingenting er sendt ennå.
  const [checking, setChecking] = useState(false);
  // #2299: «Se over og lever scorekortet» ruller hit, til toppen av scorekortet.
  const scrollRef = useRef<ScrollView>(null);
  // A card on its way to the server: a second tap (or a second «Lever likevel»
  // dialog) does not send it again.
  const submitting = useRef(false);
  const confirming = useRef(false);
  const leaveWhenFocused = useLeaveWhenFocused(navigation);
  const scorecardTop = useRef(0);
  const contentHeight = useRef(0);
  // Hvor rulla står og hvor leverknappen er, til bunnlinja. Bare om linja
  // står, er state, og den settes bare når svaret snur (siste svar i en ref).
  const barGeometry = useRef<{ scrollY: number; viewportHeight: number; submitTop: number | null }>({
    scrollY: 0,
    viewportHeight: 0,
    submitTop: null,
  });
  const barShownRef = useRef(true);
  const [barShown, setBarShown] = useState(true);
  // The bar grows with large text, so the room under the content is measured.
  const bar = useFixedBar();
  // «Se over og lever scorekortet» ruller uten animasjon når telefonen ber om
  // redusert bevegelse. Leses bare ved trykk, så en ref holder.
  const reduceMotion = useRef(false);
  useEffect(() => {
    let alive = true;
    void AccessibilityInfo.isReduceMotionEnabled()
      .then((value) => {
        if (alive) reduceMotion.current = value;
      })
      .catch(() => undefined);
    const sub = AccessibilityInfo.addEventListener('reduceMotionChanged', (value) => {
      reduceMotion.current = value;
    });
    return () => {
      alive = false;
      sub.remove();
    };
  }, []);

  // #2752: leveringen på andre halvdel av en delt cup-dag fryser også første
  // halvdel (#1466), så en retting på hull 1–9 i køen må ut først. Ellers avviser
  // serveren den, og slaget er tapt. Samme regel som nettets lever-side.
  //
  // Hvilke spill som teller, leses i det køen er lest, ikke i tegningen som
  // startet lesingen. Første fokus starter drainen før bundelen er lest, og en
  // telling fra den runden ville åpnet knappen med slaget fortsatt i køen. Uten
  // bundel skrives ingen telling: `queued` står på `null`, og knappen er sperret.
  const bundleKnown = bundle != null;
  const frozenSibling =
    bundle != null && halfForRange(bundle.game.holeRange) === 'back9'
      ? (bundle.segmentSibling?.gameId ?? null)
      : null;
  const blockingGames = useRef<readonly string[] | null>(null);
  useLayoutEffect(() => {
    blockingGames.current = !bundleKnown ? null : frozenSibling ? [gameId, frozenSibling] : [gameId];
  }, [bundleKnown, gameId, frozenSibling]);

  // K11-3 (#3042): kortene leveringen låser, mitt og makkerkortene i `alsoFor`
  // (samme utregning som `sendCard` sender), og hullene laget deler, på raden til
  // en lagkamerat (`spiller:hull`, #3174). Et avslag på et annet kort når
  // aldri serveren ved å vente, og sperrer bare til en tømming er ferdig etter
  // fokus (`drainedSince`): da har det som regel fått ett forsøk til. Låser leveringen et
  // helt lagkort, her eller i første halvdel av en delt cup-dag, teller alt som
  // før (`null`). Regelen er `queueGateCards`, den samme som nettets.
  const frontNine = useSegmentSibling(bundle, userId);
  const myTeam = bundle?.players.find((player) => player.userId === userId)?.teamNumber ?? null;
  const deliveredKey =
    bundle == null
      ? null
      : (queueGateCards({
          userId,
          gameMode: bundle.game.gameMode as GameMode,
          modeConfig: bundle.game.modeConfig,
          holeRange: bundle.game.holeRange,
          teamIds: bundle.players.filter((p) => myTeam != null && p.teamNumber === myTeam).map((p) => p.userId),
          sibling: bundle.segmentSibling ?? null,
          mateIds: flightDeliveryFor(bundle, localScores, userId, frontNine.cards).map((player) => player.userId),
        })?.join(',') ?? null);
  const deliveredIds = useRef<readonly string[] | null>(null);
  useLayoutEffect(() => {
    deliveredIds.current = deliveredKey == null ? null : deliveredKey.split(',');
  }, [deliveredKey]);
  // Når skjermen sist fikk fokus. `null` før første fokus, og da teller alt.
  const focusedAt = useRef<number | null>(null);

  // Slagene som ventet sist køen ble lest. `null` til første lesing.
  const waitingStrokes = useRef<number | null>(null);

  // En feil lar `queued` stå: står den på `null`, er knappen fortsatt sperret,
  // og intervallet prøver igjen.
  // Svarer hvor mange som sperrer, eller `null` når vi ikke vet.
  const refreshQueue = useCallback(async (): Promise<number | null> => {
    try {
      const db = await getDb();
      const [items, teeShotItems] = await Promise.all([listQueue(db), listTeeShotQueue(db)]);
      const blocking = blockingGames.current;
      if (!blocking) return null;
      const delivered = deliveredIds.current;
      const blocks = (item: QueueItemBase) =>
        delivered != null && drainedSince(focusedAt.current)
          ? isBlockingDelivery(item, blocking, delivered)
          : isBlockingItem(item, blocking);
      const strokes = items.filter(blocks).length;
      // #3174: svaret kan ha byttet ut slag. Les dem før «Lever» åpner, ellers
      // spør leveringen ikke om hullene som ble tomme.
      // Feilet lesingen, står tallet, og neste runde prøver igjen.
      const settled = waitingStrokes.current == null || strokes < waitingStrokes.current;
      if (settled && !(await reload())) return null;
      const conflicts = await listConflictsForGame(db, gameId);
      waitingStrokes.current = strokes;
      const teeShots = teeShotItems.filter(blocks).length;
      setQueueCounts({ strokes, teeShots, refused: conflicts.filter((c) => c.gameId === gameId && c.teamDelivered) });
      return strokes + teeShots;
    } catch (err: unknown) {
      console.error('[Scorecard] listQueue', err);
      return null;
    }
  }, [reload, gameId]);

  // #3174: køen byttet ut et slag: noen på laget kan ha levert. Som på hullsiden.
  useEffect(() => onStrokeReplaced(gameId, () => void refresh()), [gameId, refresh]);

  // Svaret på hvilke spill og kort som teller, er nytt: les køen med en gang.
  useEffect(() => {
    void refreshQueue();
  }, [bundleKnown, gameId, frozenSibling, deliveredKey, refreshQueue]);

  // Drain først (port 1), les så køen og den lokale basen. Rekkefølgen er
  // hele poenget: slagene skal ut FØR kortet kan fryses. Kjeden kjører hver
  // gang skjermen får fokus (#2220): «Rediger hullene» legger hullene oppå et
  // scorekort som står montert, og kommer spilleren tilbake etter å ha rettet
  // et hull, skal kortet vise det nye tallet før det leveres.
  //
  // Serververdiene hentes av `useScoreCatchUp` (#2228), ved fokus, i
  // forgrunnen og med nett igjen. At den seeden går samtidig med drainen, er
  // trygt: `mergeServerScores` slipper bare inn rader som er strengt nyere enn
  // den lokale (`data/seedScores.ts`), så en ventende lokal rad blir stående.
  //
  // #2219: køen leses også med én gang, parallelt med drainen. Uten det sto
  // knappen åpen til drainen var ferdig eller intervallet slo inn, og et
  // komplett kort gikk da rett til levering foran slagene i køen.
  useFocusEffect(
    useCallback(() => {
      focusedAt.current = Date.now();
      void refreshQueue();
      void drainQueue('lever')
        .catch(() => undefined)
        .then(() => refreshQueue())
        .then(() => Promise.all([reload(), reloadTeeShots()]));
    }, [refreshQueue, reload, reloadTeeShots]),
  );
  const { scoresState, retry: retryScores } = useScoreCatchUp(gameId, reload, {
    reloadTeeShots: minTeeShots != null ? reloadTeeShots : undefined,
  });

  useEffect(() => {
    const interval = setInterval(() => {
      void refreshQueue();
    }, QUEUE_POLL_MS);
    return () => clearInterval(interval);
  }, [refreshQueue]);

  // #2661: i en simulatorliga velger spilleren en markør fra ligaen før
  // leveringen. Bare et spill med godkjenning spør serveren; den svarer
  // `required: false` utenfor simulatorligaen. Makkerkortene i leveringen
  // sendes med, for de kan ikke være markør. Feiler lesingen, står ingen
  // velger, og serveren svarer 428 om en markør trengs.
  const askMarker = bundle?.game.requirePeerApproval === true && bundle.game.status === 'active';
  const markerMateKey =
    bundle && askMarker
      ? flightDeliveryFor(bundle, localScores, userId)
          .map((player) => player.userId)
          .join(',')
      : '';
  const [markerChoice, setMarkerChoice] = useState<MarkerOptionsResponse | null>(null);
  const [marker, setMarker] = useState<string | null>(null);
  // Telles opp når serveren svarer «velg markør» (428), så valgene hentes på
  // nytt i stedet for at velgeren aldri kommer.
  const [markerReload, setMarkerReload] = useState(0);
  useEffect(() => {
    if (!askMarker) return;
    let cancelled = false;
    void (async () => {
      const result = await fetchMarkerOptions(gameId, markerMateKey ? markerMateKey.split(',') : []);
      if (!cancelled && result.ok) setMarkerChoice(result.options);
    })();
    return () => {
      cancelled = true;
    };
  }, [gameId, askMarker, markerMateKey, markerReload]);

  // #2752: en avledet kamp har ikke noe eget kort, som nettets scorekort-side.
  const derived = bundle != null && isDerivedGame(bundle.game);
  useEffect(() => {
    // A screen opened on top (a push notification) stays in front.
    if (derived) leaveWhenFocused(() => backTo(navigation, 'GameHome', { gameId }));
  }, [derived, navigation, gameId, leaveWhenFocused]);

  if (!bundle) {
    // #1954 A2: en feilet første henting uten cache sier fra, som hull- og
    // tavleskjermen. Uten dette sto «Henter scorekortet …» til skjermen ble
    // åpnet på nytt.
    return loading ? (
      <View style={ui.centered} testID="scorecard-loading">
        <Text style={ui.muted}>Henter scorekortet …</Text>
      </View>
    ) : (
      <View style={ui.centered} testID="scorecard-error">
        <GameLoadFailed notFound={notFound} onRetry={() => void refresh()} />
      </View>
    );
  }

  // #3113: kortets tall er `playerCardFor`, den samme utregningen som kortet
  // til en annen spiller etter runden (`RoundCard.tsx`).
  const card = playerCardFor({ bundle, scores, ownerId: userId });
  if (!card) {
    return (
      <View style={ui.centered} testID="scorecard-missing">
        <Text style={ui.error}>Du er ikke spiller i dette spillet.</Text>
      </View>
    );
  }

  const me = card.owner;
  const mode = bundle.game.gameMode as GameMode;
  const { rows, totals, grid, valueRows, sharedHoles, teamMode, revealActive } = card;
  const myTeamCard = card.teamCard;
  const ownHoles = gameHoleNumbers(bundle.game);
  const ownMissing = ownHoles.length - totals.playedHoles;
  // #3174: leveringen låser også hull 1–9 på en delt cup-dag, så de tomme hullene der teller.
  const frontLeft = frontHolesLeft(bundle, frontNine.filled).length;
  const missing = ownMissing + frontLeft;
  // #2752: første halvdel av en delt cup-dag leverer ikke selv: broen står der
  // «Lever» ellers ville stått (#1466). Hele runden leveres fra andre halvdel.
  const bridge = bridgeHole(bundle, frontNine.known);
  const wholeRound =
    halfForRange(bundle.game.holeRange) === 'back9' &&
    bundle.segmentSibling != null &&
    bundle.segmentSibling.mySubmittedAt == null;
  // #3174: til slagene i det andre spillet er hentet, vet vi ikke hvor mange hull som er tomme der.
  const frontUnknown =
    wholeRound && (frontLeft > 0 || frontNine.filled === null) && frontNine.scoresState !== 'fetched';

  const headerLine = scorecardHeaderLine({
    courseName: bundle.courseName,
    teeBoxName: bundle.teeBoxName,
    // #3105: kortets eier, ikke runden, eier teen i hodet.
    owner: me.player,
    gameMode: bundle.game.gameMode,
    roundCard: bundle.game.isRoundCard,
    handicapPart: card.handicapPart,
  });

  const stamp = resolveScorecardStamp({
    ownerUserId: userId,
    players: toStampPlayers(bundle.players),
    gameMode: mode,
    gameStatus: bundle.game.status,
    requirePeerApproval: bundle.game.requirePeerApproval,
    // Designet (#2385): «Markør: Jonas Berg har godkjent», fullt navn.
    markerName: 'full',
  });

  const canSubmit =
    bundle.game.status === 'active' &&
    me.submitted_at == null &&
    me.withdrawn_at == null &&
    bridge === null &&
    isScoringSupported(bundle.game);

  // #2299: oppsummeringen, eller `null` når kortet ikke kan leveres herfra
  // eller et hull mangler slag.
  const roundDone = buildRoundDoneModel({
    bundle,
    scores,
    localScores,
    userId,
    rows,
    totals: grid.totals,
    revealActive,
    canSubmit: canSubmit && !frontUnknown,
    missing,
    teamMode: sharedHoles,
    frontNine: wholeRound ? frontNine.entered : null,
  });
  const barHeight = bar.height || roundDoneBarHeight(insets.bottom);
  const showBar = roundDone != null && barShown && bar.fixed;
  const restAir = 20 + insets.bottom;
  // Leses i hendelsene, så de ser denne tegningens oppsummering. Uten
  // oppsummering finnes ingen linje å flytte på.
  const updateBar = () => {
    if (roundDone == null) return;
    const next = roundDoneBarVisible({
      hasSummary: true,
      submitInView: submitInView(barGeometry.current),
    });
    if (next === barShownRef.current) return;
    barShownRef.current = next;
    setBarShown(next);
  };
  const onScroll = (event: NativeSyntheticEvent<NativeScrollEvent>) => {
    barGeometry.current.scrollY = event.nativeEvent.contentOffset.y;
    updateBar();
  };
  const onScrollLayout = (event: LayoutChangeEvent) => {
    barGeometry.current.viewportHeight = event.nativeEvent.layout.height;
    updateBar();
  };
  const onSubmitLayout = (event: LayoutChangeEvent) => {
    barGeometry.current.submitTop = event.nativeEvent.layout.y;
    updateBar();
  };
  const openHole = (holeNumber: number, holeGameId = gameId) =>
    openOrReturn(navigation, 'Hole', {
      gameId: holeGameId,
      holeNumber,
      // Det andre spillet på en delt cup-dag har sin egen topp.
      ...(holeGameId === gameId ? bundleHoleHeader(bundle) : {}),
    });

  // «Ført av» (eierens svar 2026-09-29): før levering, og bare når noen andre
  // har ført minst ett av hullene på kortet. Har du ført alt selv, ville raden
  // bare vært dine egne initialer 18 ganger.
  const enteredByOthers = rows.some(
    (row) => row.enteredBy != null && row.enteredBy !== userId,
  );
  const showEnteredBy = canSubmit && enteredByOthers;
  const enteredBy = new Map<number, EnteredByName>();
  if (showEnteredBy) {
    for (const row of rows) {
      if (row.enteredBy == null) continue;
      const who = bundle.players.find((player) => player.userId === row.enteredBy);
      enteredBy.set(row.holeNumber, {
        initials: nameInitials(who?.name ?? null),
        fullName: who?.name ?? 'ukjent',
      });
    }
  }
  // #2580: raden «Utslag», lagets valg per hull, i rekkefølgen Slag, Netto,
  // Utslag, Ført av. I shamble viser hver spillers kort lagets rad. Den som
  // mangler utslag, står i pille.
  const teeShotsReady = minTeeShots != null && teeShots.loaded;
  const myTeeShotTeamNumber = myTeamCard?.teamNumber ?? me.player.teamNumber;
  const myTeeShotTeam =
    teeShotsReady && myTeeShotTeamNumber != null ? teeShotTeam(bundle.players, myTeeShotTeamNumber) : null;
  const teeShotCells = new Map<number, TeeShotName>();
  if (myTeeShotTeam && minTeeShots != null) {
    const { status } = teamTeeShotState(myTeeShotTeam, minTeeShots, teeShots.rows);
    for (const row of teeShots.rows) {
      if (row.teamNumber !== myTeeShotTeam.teamNumber || row.teeShotBy == null) continue;
      const who = bundle.players.find((player) => player.userId === row.teeShotBy);
      teeShotCells.set(row.holeNumber, {
        initials: nameInitials(who?.name ?? null),
        // Står midt i skjermleserens setning («…, utslaget til ukjent spiller»).
        fullName: who?.name ?? UNKNOWN_PLAYER.toLowerCase(),
        short: (status.players.find((p) => p.userId === row.teeShotBy)?.missing ?? 0) > 0,
      });
    }
  }
  const gridRows: ScorecardRowKind[] = [
    'strokes',
    ...valueRows,
    ...(myTeeShotTeam ? (['teeShots'] as const) : []),
    ...(showEnteredBy ? (['enteredBy'] as const) : []),
  ];

  // #2200: makkernes kort jeg kan levere med mitt eget. De rå lokale slagene,
  // ikke de lag-foldede: den delte regelen finner selv eieren av hver rad.
  const flightCards = flightCardsFor(bundle, localScores, userId, frontNine.cards);
  const flightMates = flightCards.map((card) => card.player);
  // Mitt kort er levert, men makkernes står igjen: egen knapp under
  // lesevisningen. Samme porter som lever-knappen, bortsett fra eget kort.
  const canDeliverForFlight =
    flightMates.length > 0 &&
    bundle.game.status === 'active' &&
    me.submitted_at != null &&
    me.withdrawn_at == null &&
    isScoringSupported(bundle.game);

  // #2814: i en simulatorliga overleveres kortene jeg har ført. Jeg blir
  // markør for dem, og eierne sender dem inn selv. Det er simulatorliga når
  // serveren ber om markør, eller når mitt levert kort har en (kolonnen settes
  // bare der).
  const handOver =
    flightMates.length > 0 && (markerChoice?.required === true || me.player.markerUserId != null);
  // #2814: står markøren fast (overlevert, sendt tilbake eller åpnet igjen),
  // sier serveren hvem og hvorfor (`fixedMarker`), og linja står i stedet for
  // velgeren. Markøren kan stå utenfor flighten, så navnet kommer derfra.
  const fixed = markerChoice?.required === false ? markerChoice.marker : undefined;
  const fixedNote = fixed ? (
    <Text style={ui.muted} testID={FIXED_NOTE_TEST_ID[fixed.reason]}>
      {FIXED_NOTE_LINE[fixed.reason](fixed.name)}
    </Text>
  ) : null;

  // #2580: mangler noen på et av lagene som skal leveres utslag, står boksen
  // over knappene og leverknappen er sperret, som serveren (412
  // `tee_shots_short`). «Lever likevel» finnes ikke da.
  const mateIds = flightMates.map((player) => player.userId);
  const teeShotLock =
    teeShotsReady && minTeeShots != null
      ? teeShotDeliveryLock({
          players: bundle.players,
          minimum: minTeeShots,
          rows: teeShots.rows,
          deliveringIds: canSubmit ? [userId, ...mateIds] : canDeliverForFlight ? mateIds : [],
        })
      : null;
  const teeShotBox = teeShotLock ? teeShotBoxFor(teeShotLock, mode) : null;
  // #2661: «Lever» er sperret til en markør er valgt i en simulatorliga.
  const markerOptions = markerChoice?.required ? markerChoice.options : undefined;
  const markerBlocked = markerOptions !== undefined && marker === null;
  const markerPicker = markerOptions ? (
    <MarkerPicker options={markerOptions} value={marker} onChange={setMarker} />
  ) : null;

  // Lesingen har samme tak som spillhentingen (GAME_BUNDLE_TIMEOUT_MS). Den
  // løper mot en timer, som i `useGameBundle`: signalet stopper fetch-en og
  // postgrests nye forsøk, men ikke `getSession()` foran kallet, så det er
  // timeren som binder beslutningen (og `setBusy(false)`) til taket. Feiler
  // lesingen eller når taket, gjelder serverens tall og den forsiktige beskjeden.
  const freshPartialNotice = async (serverCount: number, mates: typeof flightMates): Promise<string | null> => {
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout> | undefined;
    const timedOut = new Promise<null>((resolve) => {
      timer = setTimeout(() => {
        controller.abort();
        resolve(null);
      }, GAME_BUNDLE_TIMEOUT_MS);
    });
    const fresh = await Promise.race([
      refreshGameBundle(gameId, { signal: controller.signal }).catch(() => null),
      timedOut,
    ]).finally(() => clearTimeout(timer));
    if (!fresh) return partialDeliveryNotice(serverCount, mates.length);
    // En makker som har trukket seg, er verken levert eller mangler.
    const stillThere = mates.filter(
      (mate) => fresh.players.find((player) => player.userId === mate.userId)?.withdrawnAt == null,
    );
    const stillOpen = stillThere.filter(
      (mate) => fresh.players.find((player) => player.userId === mate.userId)?.submittedAt == null,
    ).length;
    return partialDeliveryNotice(stillThere.length - stillOpen, stillThere.length, { fresh: true });
  };

  /** `mates`: kortene som går med. Uten: alle jeg kan levere for. */
  const doSubmit = async (mates = flightMates) => {
    // `busy` is drawn one render late; the ref stops a second tap before that.
    if (submitting.current) return;
    submitting.current = true;
    try {
      await sendCard(mates);
    } finally {
      submitting.current = false;
    }
  };

  const sendCard = async (mates: typeof flightMates) => {
    setBusy(true);
    setErrorText(null);
    setNoticeText(null);
    // Solo og lag går samme vei (#2215): ruta leverer, varsler og tømmer
    // web-cachen. Laget kan bare leveres der uansett — RLS lar appen skrive sin
    // egen rad, og halve laget levert er verre enn ingen. #2200: makker-kortene
    // jeg har ført, går med i samme kall (`alsoFor`); ruta spør regelen igjen.
    const result = await submitCard(
      gameId,
      mates.map((player) => player.userId),
      markerOptions ? (marker ?? undefined) : undefined,
      // #3174: kortene spørsmålet om tomme hull gjaldt. Er et annet kort tømt
      // siden, leveres det ikke.
      flightCards
        .filter((card) => card.missingHoles > 0 && mates.some((mate) => mate.userId === card.player.userId))
        .map((card) => card.player.userId),
    );
    if (result.ok) {
      // #2200: leverte serveren færre makkerkort enn knappen lovet, blir
      // spilleren stående med en beskjed, og kortet hentes på nytt så det viser
      // hva som står igjen.
      // #1954 D2: et nytt trykk etter tidsavbrudd kan ha levert makkerne i
      // første forsøk, og da teller serveren 0 nå. Beskjeden avgjøres derfor
      // ut fra fersk tilstand: bare makkere som fortsatt står uten levert kort,
      // er ikke levert. Fikk vi ikke hentet, gjelder serverens tall.
      // Knappen står opptatt til beslutningen er tatt.
      // #2814: overleverte kort leveres ikke, så tallet sier ingenting der.
      const notice =
        !handOver && result.alsoDelivered < mates.length
          ? await freshPartialNotice(result.alsoDelivered, mates)
          : null;
      setBusy(false);
      if (notice) {
        setNoticeText(notice);
        void refresh();
        // Noen kan ha tømt et hull: uten slagene på nytt gir neste trykk samme svar.
        retryScores();
        return;
      }
      // A screen opened on top while the card was on its way stays in front.
      leaveWhenFocused(() => backTo(navigation, 'GameHome', { gameId }, bundle.segmentSibling?.gameId));
      return;
    }
    setBusy(false);
    if (result.reason === 'marker_required') setMarkerReload((n) => n + 1);
    setErrorText(describeSubmitFailure(result.reason, (me.submitted_at == null ? 1 : 0) + (handOver ? 0 : mates.length)));
  };

  const submitLabel = teamMode
    ? 'Lever lagets kort'
    : flightMates.length > 0 && !handOver
      ? flightDeliveryButton(flightMates)
      : 'Lever scorekort';
  const submitTestID = teamMode
    ? 'submit-team-card'
    : flightMates.length > 0 && !handOver
      ? 'submit-flight'
      : 'submit-scorecard';

  // Sperret til køen er lest (`null`) og mens den har slag for spillet. #2580:
  // også til utslagene er lest, som køen (#2219): før det vet vi ikke om noen
  // mangler.
  const queueBlocked = queued === null || queued > 0 || (minTeeShots != null && !teeShots.loaded);
  const syncing = queued !== null && queued > 0;
  // #3174: første gang kortet åpnes på telefonen, ligger slagene bare på
  // serveren. Leveringen teller ikke tomme hull før de er hentet.
  const scoresUnknown = frontUnknown || (ownMissing > 0 && scoresState !== 'fetched');
  const submitBlocked = queueBlocked || scoresUnknown;
  // Slagene i køen går først: da sier knappen det.
  const canRetryScores =
    (scoresState === 'failed' || (frontUnknown && frontNine.scoresState === 'failed')) && !syncing && !busy;
  // #3174: fulle kort og gjester som mangler slag, har hver sin knapp, så de fulle
  // kan leveres alene. Finnes bare det ene slaget, er det én knapp.
  const fullCards = flightCards.filter((card) => card.missingHoles === 0);
  const cardsWithEmptyHoles = flightCards.filter((card) => card.missingHoles > 0);
  const deliveries = [
    { cards: fullCards, testID: 'deliver-for-flight' },
    { cards: cardsWithEmptyHoles, testID: fullCards.length > 0 ? 'deliver-with-empty-holes' : 'deliver-for-flight' },
  ].filter(({ cards }) => cards.length > 0);
  const syncingLabel = queueSyncingLabel(queueCounts);

  const onSubmitPress = () => {
    if (submitBlocked || busy || submitting.current || confirming.current) return;
    if (teeShotLock || markerBlocked) return;
    // Søket i markørvalget kan ha tastaturet oppe, og det ville dekket svaret.
    Keyboard.dismiss();
    if (choiceSourceFor(mode) === null) {
      askOrSubmit(null);
      return;
    }
    // Wolf og Bingo Bango Bongo: valgene ligger på serveren, og hentes nå.
    // Knappen står opptatt så lenge, og svarer ikke nettet i tide, spør vi ikke.
    void (async () => {
      confirming.current = true;
      setBusy(true);
      setChecking(true);
      setNoticeText(null);
      const focus = focusedAt.current;
      let choices: MissingChoices | null;
      let waiting: number | null;
      try {
        choices = await readMissingChoices(bundle, localScores, userId);
        waiting = await refreshQueue();
      } finally {
        confirming.current = false;
        setBusy(false);
        setChecking(false);
      }
      // Har spilleren gått videre, også om hen er tilbake, er trykket gammelt. Et
      // slag rettet imens står i køen, og et levert kort ville avvist det.
      if (!navigation.isFocused() || focusedAt.current !== focus || waiting !== 0) {
        setNoticeText(CHOICES_CHECK_TEXT.stopped);
        return;
      }
      askOrSubmit(choices);
    })();
  };

  const emptyHoleNote =
    emptyHoleCanLeaveMatchOpen({ ...bundle.game, gameMode: mode }) ? `\n\n${EMPTY_HOLE_IN_MATCH}` : '';

  const askOrSubmit = (choices: MissingChoices | null) => {
    if (missing === 0 && choices === null) {
      void doSubmit();
      return;
    }
    // Er laget åpnet igjen, gjelder ikke grunnen lenger. Et avslag som er nyere enn
    // bundelen, vet mer enn den.
    const teamLocked = bundle?.players.some(
      (p) => myTeam != null && p.teamNumber === myTeam && p.submittedAt != null && p.withdrawnAt == null,
    );
    const refused = (queueCounts?.refused ?? []).filter(
      (c) => teamLocked || (bundle != null && Date.parse(c.resolvedAt) > Date.parse(bundle.fetchedAt)),
    );
    const lostHoles = (groupConflicts(refused, gameId)[0]?.holes ?? [])
      .filter((hole) => rows.some((row) => row.holeNumber === hole && row.strokes == null));
    const why = lostHoles.length > 0 ? `${conflictText({ reason: 'team-delivered', holes: lostHoles })}\n\n` : '';
    const they = missing === 1 ? 'Det' : 'De';
    // A second fast tap would open a second dialog.
    confirming.current = true;
    const closed = () => {
      confirming.current = false;
    };
    if (choices !== null) {
      const withoutStrokes = rows.filter((row) => row.strokes == null).map((row) => row.holeNumber);
      const firstHole = firstHoleToFix(choices, userId, withoutStrokes);
      Alert.alert(
        'Levere scorekortet?',
        [
          ...(missing > 0
            ? [`${missing} hull står uten slag. ${they} blir stående som ikke spilt.`]
            : []),
          missingChoicesLine(choices, bundle.players),
          MISSING_CHOICES_TEXT.undo,
        ].join('\n\n'),
        [
          {
            text: goToHoleLabel(firstHole),
            onPress: () => {
              closed();
              openHole(firstHole);
            },
          },
          {
            text: MISSING_CHOICES_TEXT.deliverAnyway,
            onPress: () => {
              closed();
              void doSubmit();
            },
          },
          { text: 'Avbryt', style: 'cancel', onPress: closed },
        ],
        { cancelable: false, onDismiss: closed },
      );
      return;
    }
    // Siste setning er webbens `game.submit.confirmBase` (#2220): bare
    // arrangøren kan åpne et levert kort igjen.
    Alert.alert(
      teamMode ? 'Levere lagets kort?' : 'Levere scorekortet?',
      teamMode
        ? `${why}${missing} hull står uten slag. ${they} blir stående som ikke spilt for hele laget. Dette kan bare angres av arrangøren.${emptyHoleNote}`
        : `${why}${missing} hull står uten slag. ${they} blir stående som ikke spilt. Dette kan bare angres av arrangøren.${emptyHoleNote}`,
      [
        { text: 'Avbryt', style: 'cancel', onPress: closed },
        {
          text: 'Lever likevel',
          onPress: () => {
            closed();
            void doSubmit();
          },
        },
      ],
      // Android: a tap outside does not close it; one of the two buttons answers.
      { cancelable: false, onDismiss: closed },
    );
  };

  const onDeliverForPress = (cards: typeof flightCards) => {
    if (queueBlocked || busy || submitting.current || confirming.current) return;
    if (teeShotLock || markerBlocked) return;
    Keyboard.dismiss();
    const mates = cards.map((card) => card.player);
    const mateLines = emptyHoleLines(cards);
    if (mateLines.length === 0) {
      void doSubmit(mates);
      return;
    }
    const empty = cards.reduce((sum, card) => sum + card.missingHoles, 0);
    confirming.current = true;
    const closed = () => {
      confirming.current = false;
    };
    Alert.alert(
      `Levere for ${namesOf(mates)}?`,
      `${mateLines.join(' ')} ${empty === 1 ? 'Det' : 'De'} blir stående som ikke spilt. Dette kan bare angres av arrangøren.${emptyHoleNote}`,
      [
        { text: 'Avbryt', style: 'cancel', onPress: closed },
        {
          text: 'Lever likevel',
          onPress: () => {
            closed();
            void doSubmit(mates);
          },
        },
      ],
      { cancelable: false, onDismiss: closed },
    );
  };

  // Under et stempel sier «Kortet er levert» seg selv (#2262), og designet
  // har ingen linje til under sjekklista (#2385).
  const readonlyText =
    me.submitted_at == null
      ? 'Kortet kan ikke leveres herfra nå.'
      : stamp != null
        ? null
        : bundle.game.status === 'active'
          ? `Kortet er levert. Dette er lesevisning. ${reopenHint(isGameOrganiser(bundle.game, userId))}`
          : 'Kortet er levert. Dette er lesevisning.';

  const queueGuard =
    syncing && queueCounts ? (
      <Text style={ui.muted} testID="queue-guard">
        {queueGuardText(queueCounts)}
      </Text>
    ) : null;

  // #2814: i en simulatorliga står linja om overleveringen i velgerens
  // hint-stil rett over knappen, som `fixedNote` og nettets linje.
  const handOverNote = handOver ? (
    <Text style={ui.muted} testID="hand-over">
      {handOverLine(namesOf(flightMates), flightMates.length)}
    </Text>
  ) : null;
  const flightBlock = (cards: typeof flightCards) =>
    !handOver && cards.length > 0 ? (
      <View style={ui.card} testID="flight-delivery">
        {flightDeliveryLines(cards.map((card) => card.player)).map((line) => (
          <Text key={line} style={ui.body}>
            {line}
          </Text>
        ))}
        {/* Er slagene ikke hentet, vet vi ikke om hullene er tomme. */}
        {(scoresState === 'fetched' ? emptyHoleLines(cards) : []).map((line) => (
          <Text key={line} style={ui.body} testID="flight-empty-holes">
            {line}
          </Text>
        ))}
      </View>
    ) : null;
  const retryFetching = () => {
    retryScores();
    if (frontUnknown) frontNine.retry();
  };
  const scoresRetry = (
    <>
      <Text style={ui.muted} testID="scores-not-fetched">
        {SEED_FAILED_TEXT}
      </Text>
      <Tap accessibilityRole="button" style={ui.buttonSecondary} onPress={retryFetching} testID="scores-retry">
        <Text style={ui.buttonSecondaryText}>{ERROR_BOUNDARY_TEXT.retry}</Text>
      </Tap>
    </>
  );
  // #3174: hullsiden er åpen for dem i gruppa som ikke har levert. Dette er veien dit.
  const groupHole = groupHoleLeft(bundle, localScores, userId);

  // #3174: startet gruppa på hull 10, er siste hull i det andre spillet.
  const last = roundHole(bundle, roundDone?.lastHole ?? gameLastHole(bundle.game));
  const doneBar = last && (
    <RoundDoneBar
      lastHole={last.holeNumber}
      onReview={() =>
        scrollRef.current?.scrollTo({
          y: reviewScrollTop({
            scorecardTop: scorecardTop.current,
            contentHeight: contentHeight.current,
            viewportHeight: barGeometry.current.viewportHeight,
            barAir: bar.fixed ? barHeight : restAir,
            restAir,
          }),
          animated: !reduceMotion.current,
        })
      }
      onBack={() => openHole(last.holeNumber, last.gameId)}
      onHeight={bar.onBarHeight}
      inPage={!bar.fixed}
    />
  );

  return (
    <View style={[styles.fill, { backgroundColor: colors.bg }]} onLayout={bar.onAreaLayout} testID="scorecard-area">
      <SearchScrollView
        {...KEYBOARD_SCROLL_PROPS}
        ref={scrollRef}
        style={styles.fill}
        // Luft nederst: like høy som linja mens den står, ellers ut av hjem-streken.
        contentContainerStyle={[
          ui.scroll,
          styles.scroll,
          { paddingBottom: showBar ? barHeight : restAir },
        ]}
        // Rullefeltet stopper over linja, ikke bak den.
        scrollIndicatorInsets={{ bottom: showBar ? barHeight : 0 }}
        onScroll={onScroll}
        onContentSizeChange={(_width, height) => {
          contentHeight.current = height;
        }}
        scrollEventThrottle={16}
        onLayout={onScrollLayout}
        testID="scorecard-screen"
      >
        {/* Et avvist slag forsvinner fra kortet. Her står hvorfor (#3174). */}
        <SyncBanner gameId={gameId} />
        <FinalsChangedNotice bundle={bundle} scores={scores} />
        <UnsavedChoiceNotice
          gameId={gameId}
          siblingGameId={bundle.segmentSibling?.gameId}
          onOpenHole={openHole}
        />
        {teamMode ? (
          <HeaderKicker navigation={navigation} kicker={teamScorecardKicker(myTeamCard?.label)} />
        ) : null}
        {roundDone ? (
          <View style={styles.roundDone}>
            <RoundDoneCard model={roundDone} onOpenHole={openHole} />
            {bar.fixed ? null : doneBar}
          </View>
        ) : null}
        <View
          onLayout={(event) => {
            scorecardTop.current = event.nativeEvent.layout.y;
          }}
        >
          <ScorecardHeader title={bundle.game.name} line={headerLine} />
        </View>

        <ScorecardGrid
          grid={grid}
          rows={gridRows}
          enteredBy={enteredBy}
          teeShots={teeShotCells}
          footer={
            <ScorecardTotals
              totals={grid.totals}
              // Designet har BRUTTO · NETTO også i stableford; en blind runde
              // skjuler netto som før (#2219). Regelen deles med ligakortet (#2829).
              showNet={showsNetTotal({ revealActive }) && valueRows.length > 0}
              showPoints={valueRows.includes('points')}
            />
          }
          overlay={stamp ? <ScorecardStampMark stamp={stamp} clearOfPoints={valueRows.includes('points')} /> : null}
        />
        {showEnteredBy ? (
          <Text style={ui.muted} testID="scorecard-entered-by-note">
            Initialene viser hvem som førte hvert hull.
          </Text>
        ) : null}

        {stamp ? <ScorecardStatusList stamp={stamp} ownerFullName={me.player.name} /> : null}

        {canSubmit ? (
          <>
            {teeShotsReady ? <TeeShotBoxSlot box={teeShotBox} boxRef={teeShotBoxRef} /> : null}
            {/* Står også mens kø-vakta holder lever-knappen igjen: det er lov å
                rette mens slagene synker. Avstanden ned til lever-knappen er
                minst 24 pt (#1793), for de to knappene gjør det motsatte. */}
            <Tap
              style={[ui.buttonSecondary, styles.editButton]}
              onPress={() => openHole(ownHoles[0])}
              testID="scorecard-edit"
            >
              <Text style={ui.buttonSecondaryText}>Rediger hullene</Text>
            </Tap>
            {wholeRound && bundle.segmentSibling?.status !== 'finished' ? (
              <Text style={ui.muted} testID="scorecard-whole-round">
                {WHOLE_ROUND_NOTICE}
              </Text>
            ) : null}
            {flightBlock(flightCards)}
            {queueGuard}
            {markerPicker}
            {fixedNote}
            {handOverNote}
            {scoresUnknown && canRetryScores ? (
              scoresRetry
            ) : teeShotBox ? (
              <TeeShotLockedSubmit
                label={submitLabel}
                boxRef={teeShotBoxRef}
                testID={submitTestID}
                onLayout={onSubmitLayout}
              />
            ) : (
            <Tap
              style={[ui.button, (submitBlocked || busy || markerBlocked) && styles.buttonDisabled]}
              onLayout={onSubmitLayout}
              onPress={onSubmitPress}
              disabled={submitBlocked || busy || markerBlocked}
              testID={submitTestID}
            >
              <Text style={ui.buttonText}>
                {busy
                  ? checking ? CHOICES_CHECK_TEXT.checking : 'Leverer …'
                  : syncing
                    ? syncingLabel
                    : scoresUnknown
                      ? 'Henter scorekortet …'
                      : submitLabel}
              </Text>
            </Tap>
            )}
          </>
        ) : (
          <>
            {bridge && me.submitted_at == null ? (
              <Tap
                style={ui.button}
                onPress={() =>
                  // `push`: `navigate` til samme skjermnavn ville byttet ut dette kortet.
                  bridge.deliver
                    ? navigation.push('Scorecard', { gameId: bridge.gameId })
                    : openOrReturn(navigation, 'Hole', {
                        gameId: bridge.gameId,
                        holeNumber: bridge.holeNumber,
                      })
                }
                testID="scorecard-bridge"
              >
                <Text maxFontSizeMultiplier={CTA_TEXT_CAP} style={ui.buttonText}>
                  {bridge.deliver ? TICKET_TEXT.reviewAndSubmit : bridgeLabel(bridge.holeNumber)}
                </Text>
              </Tap>
            ) : readonlyText ? (
              <Text style={ui.muted} testID="scorecard-readonly">
                {readonlyText}
              </Text>
            ) : null}
            {groupHole !== null ? (
              <Tap
                accessibilityRole="button"
                style={[ui.buttonSecondary, styles.editButton]}
                onPress={() => openHole(groupHole)}
                testID="scorecard-edit-group"
              >
                <Text style={ui.buttonSecondaryText}>{GROUP_HOLES_LABEL}</Text>
              </Tap>
            ) : null}
            {canDeliverForFlight ? (
              <>
                {teeShotsReady ? <TeeShotBoxSlot box={teeShotBox} boxRef={teeShotBoxRef} /> : null}
                {deliveries.map(({ cards, testID }, index) => {
                  const mates = cards.map((card) => card.player);
                  const label = handOver ? handOverButton(namesOf(mates), mates.length) : deliverForButton(mates);
                  // Er slagene ikke hentet, vet vi ikke om hullene er tomme.
                  const unknown = cards.some((card) => card.missingHoles > 0) && scoresState !== 'fetched';
                  const blocked = queueBlocked || unknown || busy || markerBlocked;
                  return (
                    <Fragment key={testID}>
                      {flightBlock(cards)}
                      {index === 0 ? (
                        <>
                          {queueGuard}
                          {markerPicker}
                          {handOverNote}
                        </>
                      ) : null}
                      {unknown && canRetryScores ? (
                        scoresRetry
                      ) : teeShotBox ? (
                        <TeeShotLockedSubmit label={label} boxRef={teeShotBoxRef} testID={testID} />
                      ) : (
                        <Tap
                          style={[ui.button, blocked && styles.buttonDisabled]}
                          onPress={() => onDeliverForPress(cards)}
                          disabled={blocked}
                          testID={testID}
                        >
                          <Text style={ui.buttonText}>
                            {busy
                              ? 'Leverer …'
                              : syncing
                                ? syncingLabel
                                : unknown
                                  ? 'Henter scorekortet …'
                                  : label}
                          </Text>
                        </Tap>
                      )}
                    </Fragment>
                  );
                })}
              </>
            ) : null}
          </>
        )}

        {/* Har en annen levert kortet imens, er «ikke levert» ikke sant lenger. */}
        {noticeText && (canSubmit || noticeText !== CHOICES_CHECK_TEXT.stopped) ? (
          <NoticeText style={ui.muted} testID="submit-partial">
            {noticeText}
          </NoticeText>
        ) : null}
        {errorText ? (
          <NoticeText style={ui.error} testID="submit-error">
            {errorText}
          </NoticeText>
        ) : null}
      </SearchScrollView>
      {showBar ? doneBar : null}
    </View>
  );
}

/** «Lagets scorekort · Lag 2» er 139,5 bredt, og toppen har 216 på den smaleste telefonen. */
const TEAM_TOP_TEXT_CAP = 1.5;

/**
 * Lagkortet sier «Lagets scorekort · Lag 2» i toppen (#2385). Ordet er først
 * kjent når bundelen er lest, så skjermen setter det selv; solo-kortet har
 * navigatorens «Mitt scorekort».
 */
function HeaderKicker({
  navigation,
  kicker,
}: {
  navigation: ScreenProps<'Scorecard'>['navigation'];
  kicker: string;
}) {
  useLayoutEffect(() => {
    navigation.setOptions(kickerHeader(kicker, SCORECARD_TEXT.screenTitle, { textCap: TEAM_TOP_TEXT_CAP }));
  }, [navigation, kicker]);
  return null;
}

type TeeShotLock = NonNullable<ReturnType<typeof teeShotDeliveryLock>>;
type TeeShotBox = { title: string; body: string; players: TeeShotShortBoxPlayer[] };

/** Boksens tittel, setning og antall per spiller (#2580, `Utslag-forslag-levering`). */
function teeShotBoxFor(lock: TeeShotLock, mode: GameMode): TeeShotBox {
  const nameOf = teeShotNameOf(lock.team);
  const { title, body } = teeShotBoxText(lock.advice, lock.status, deliveryCoversWholeTeam(mode), nameOf);
  return {
    title,
    body,
    players: lock.status.players.map((p) => ({
      userId: p.userId,
      name: nameOf(p.userId),
      countText: teeShotCountText(p, lock.status.minimum),
      short: p.missing > 0,
    })),
  };
}

/**
 * Plassen til boksen (#2580). Den leses opp bare når den dukker opp etter en
 * endring på kortet (en makker byttet utslag), ikke når kortet åpnes med den.
 */
function TeeShotBoxSlot({ box, boxRef }: { box: TeeShotBox | null; boxRef: RefObject<View | null> }) {
  const shown = box != null;
  const [prevShown, setPrevShown] = useState(shown);
  const [announce, setAnnounce] = useState(false);
  if (shown !== prevShown) {
    setPrevShown(shown);
    setAnnounce(shown);
  }
  if (!box) return null;
  return (
    <View style={styles.teeShotBox}>
      <TeeShotShortBox ref={boxRef} title={box.title} body={box.body} players={box.players} announce={announce} />
    </View>
  );
}

const styles = StyleSheet.create({
  // Designet: tittelen står rett under toppen.
  fill: { flex: 1 },
  scroll: { paddingTop: 4 },
  // #2299: båndet går kant til kant og helt opp, som i designet. Margene
  // opphever rullas padding: 20 på sidene, og 4 over (`scroll` over).
  roundDone: { marginHorizontal: -20, marginTop: -4 },
  buttonDisabled: { opacity: 0.5 },
  // Med skjermens `gap` (8) og lever-knappens `marginTop` (8) blir det 32 pt
  // ned til lever-knappen, over kravet på 24.
  editButton: { marginBottom: 16 },
  // #2580: boksen står 16 pt fra kanten (skjermens padding er 20), 12 under
  // kortet og 12 over «Rediger hullene» (skjermens `gap` er 8, knappens
  // `marginTop` 8).
  teeShotBox: { marginHorizontal: -4, marginTop: 4, marginBottom: -4 },
});
