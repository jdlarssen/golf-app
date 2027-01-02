// native/app/src/screens/EndGame.tsx
// Native N6c (#1856): arrangørens avslutt-flate. Tegnet om etter
// designlerretet i #2578 (rad 69 «Arrangøren avslutter runden»).
//
// **Egen skjerm, ikke en knapp på spill-hjem.** Flippen er praktisk
// irreversibel for arrangøren (gjenåpning er admin-only på nettsiden), og
// husregelen er at noe som ikke kan angres får sin egen bekreftelses-flate.
// Her er den også en arbeidsflate: manglene kvitteres ut og LD/CTP kåres før
// knappen i det hele tatt blir aktiv.
//
// **To steg i samme skjerm (#2578).** Lista viser bare det som stopper
// avslutningen, med handlingen rett under navnet, og knappen nederst sier hva
// den venter på. «Avslutt runden» åpner bekreft-steget: en egen side med det
// som lagres og det som skjer etterpå, før noe låses. Steget er tilstand og
// ikke en ny rute, så haker og vinnere følger med begge veier. Tilbake fra
// bekreft-steget (pila, sveip, Android-tilbake) går til lista
// (`usePreventRemove`).
//
// **Reglene er ikke her.** Hvem som blokkerer, hva knappen krever og hva som
// lagres, regnes ut av `lib/endGamePlan.ts`; tekstene bor i
// `lib/endGameCopy.ts`; selve skrivingene bor i `data/endGame.ts`, som har RLS
// bak seg. Planen og skrivingen leser sperren fra `lib/games/finishGate.ts`, den
// samme som webbens `endGameCore` bruker. Skjermen er montering.
//
// **Manglende godkjenning har ingen vei rundt** — men den har en vei
// GJENNOM (#1891). Arrangøren godkjenner med den samme `approveScorecard` som
// spillerne bruker. Siden #2215 går den via scorekort-ruta, som gir arrangøren
// `organizer`-rollen når hen ikke står i flighten og sender
// `scorecard_approved`-varselet til spilleren, slik webbens overstyring
// (`adminApproveScorecard`) gjør. Det som fortsatt IKKE finnes er en vei rundt:
// kortet må godkjennes, av en medspiller eller av arrangøren.
//
// **Purringen er den ikke-destruktive utveien (#1889).** Manglet noen kort, var
// eneste knapp «marker som trukket» — en destruktiv handling presentert som
// eneste alternativ. Purringen krever Node (`notify()`, Resend, push), så den
// bor på serveren; skjermen spør `/api/games/{id}/remind` via `data/remind.ts`
// og viser svaret. Regelen om HVEM som purres speiles aldri her.
import { useFocusEffect, usePreventRemove } from '@react-navigation/native';
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import {
  ActivityIndicator,
  Alert,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { Tap } from '../components/Tap';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { anyHolesLeft, type HoleCounts } from '../../../../lib/games/finishGaps';
import { matchSides, matchTitle } from '../../../../lib/cup/cupRoster';
import { losesItsPointsAtFinish } from '../../../../lib/cup/cupWithdrawalOutcome';
import type { RoundCardMatch } from '../../../../lib/cup/matchStanding';
import { knockoutBallOf } from '../../../../lib/games/miniCup';
import type { GameMode } from '../../../../lib/scoring/modes/types';
import { WinnerSheet } from '../components/endGame/WinnerSheet';
import { FinishDoorView } from '../components/FinishDoorView';
import { useFixedBar } from '../components/FixedBar';
import { GameLoadFailed } from '../components/GameLoadFailed';
import { ChevronIcon, HakeIcon, LaasIcon } from '../components/icons/Icons';
import { kickerHeader } from '../components/KickerHeader';
import { PageTitle } from '../components/PageTitle';
import { MissingChoicesNotice } from '../components/MissingChoicesNotice';
import { OpenMatchesNotice } from '../components/OpenMatchesNotice';
import { TeeShotOrganizerNoticeLive } from '../components/TeeShotOrganizerNotice';
import { teamNameOf } from '../lib/teamDisplay';
import { useReadAloud } from '../lib/useReadAloud';
import { fetchSideClaimsForFinish, finishCupRound, finishRound, type FinishClaim } from '../data/endGame';
import type { BundlePlayer, GameBundle } from '../data/gameBundle';
import { fetchCupManage } from '../data/cupManage';
import { approveScorecard } from '../data/playerActions';
import {
  fetchReminderPreview,
  sendReminder,
  type UnremindableCounts,
  type ReminderPreview,
} from '../data/remind';
import { withdrawSelf } from '../data/withdrawSelf';
import type { LocalScore } from '../data/db';
import { mixedRoundOpenHoles, mixedRoundWithdrawText, type MixedRoundWithdrawText } from '../lib/mixedRoundWithdraw';
import { useScoreCatchUp } from '../lib/useScoreCatchUp';
import { describeFailure } from '../lib/actionFeedback';
import { backTo } from '../lib/backTo';
import { CUP_TEXT } from '../lib/cupCopy';
import { matchesFinishLines, undecidedText } from '../lib/cupManageCopy';
import { finishDoorOf } from '../lib/finishDoor';
import { isGroupCard } from '../lib/groupCard';
import { displayName, formatClock, formatNameList } from '../lib/display';
import { HOLES_LEFT_NOTE, leagueFinishLines, withHoles } from '../lib/finishGapsCopy';
import {
  allDeliveredLine,
  approveConfirmBody,
  approveOnBehalfLabel,
  countHeading,
  describeEndRoundFailure,
  unapprovedNoteFor,
  describeReminderFailure,
  describeReminderPreviewFailure,
  END_GAME_TEXT,
  endGameKicker,
  ofTotal,
  opensWhenNote,
  ownRowHint,
  progressLine,
  REMIND_BUSY_LABEL,
  REMIND_DONE_NOTE,
  remindLabel,
  reminderNote,
  reopenNote,
  resultLine,
  slotLabel,
  slotRowLabel,
  slotRowTitle,
  titleSubtitle,
  unremindableNotes,
} from '../lib/endGameCopy';
import {
  activeChoices,
  buildFinishPlan,
  canFinish,
  claimFlights,
  confirmSummary,
  deliveryCounts,
  finishBlockers,
  reportsForSlot,
  returnsToList,
  sideSlots,
  toSideWinners,
  winnerCandidates,
  withdrawUserIds,
  NO_WINNER,
  type FinishPlan,
  type FinishSlot,
} from '../lib/endGamePlan';
import {
  canApproveOnBehalf,
  noFlightmateApproves,
  ownCardApproval,
  submittedLabel,
  toRoster,
} from '../lib/roster';
import {
  describeSelfWithdrawFailure,
  WITHDRAW_SELF,
  STALE_NOTE,
} from '../lib/rosterCopy';
import { scoresGameId } from '../lib/segmentRound';
import { teeShotMinimum } from '../lib/teeShotTeams';
import { useBallKnockout } from '../lib/useBallKnockout';
import { useGameBundle, useLocalScores } from '../lib/useGameData';
import { useIsAdmin } from '../lib/useIsAdmin';
import { approvalHelpFor } from '../lib/endGameApproval';
import { useLeaveWhenFocused } from '../lib/useLeaveWhenFocused';
import { queueGuardText, queueSyncingLabel } from '../lib/teeShotsCopy';
import { isQueueBlocked, useQueueGate } from '../lib/useQueueGate';
import { useMarkVisitRead } from '../lib/useMarkVisitRead';
import { useOnResume } from '../lib/useOnResume';
import { useRepeatWhileFocused } from '../lib/useRepeatWhileFocused';
import { useStackedText } from '../lib/useStackedText';
import type { ScreenProps } from '../navigation';
import { useSession } from '../session';
import { CTA_TEXT_CAP, DISC_TEXT_CAP, FONTS, PILL, fraunces, interLine, TAP, useTheme } from '../theme';
import { SearchScrollView } from '../components/KeyboardInset';
import { useWrappingRow } from '../components/LineText';
import { NoticeText } from '../components/NoticeText';

/** Hvor ofte siden henter på nytt mens arrangøren venter på de andre. */
const WAITING_REFRESH_MS = 20_000;

/**
 * Hvor en melding hører hjemme (#2578): rett under godkjenn-knappen til den
 * spilleren, rett under «Trekk meg», over knappen på bekreft-steget, eller over
 * den grå knappen når et avslag sendte skjermen tilbake til lista.
 */
type NoticeAt = `approve:${string}` | 'withdraw-self' | 'confirm' | 'list';

/** Avslaget gjelder bestemte kort. Cup-ruta gir ingen id-er; da er det alle som mangler. */
type RefusedCards = {
  reason: 'not-all-submitted' | 'not-all-approved';
  userIds: readonly string[] | undefined;
  /** Runden på skjermen da avslaget kom. Er den ikke byttet ut, står `text`. */
  from: GameBundle | null;
};

type Notice = { text: string; at: NoticeAt; blocked?: boolean; cards?: RefusedCards };

type RoundStrokes = readonly LocalScore[] | null;

/** Slagene i runden, hentet på nytt når skjermen åpnes (også fra et varsel), og når `lookedAgain` øker. */
function RoundScores({
  gameId,
  lookedAgain,
  onScores,
  children,
}: {
  gameId: string;
  lookedAgain: number;
  /** Det siste svaret: slagene, eller `null` når hentingen feilet. */
  onScores: (answer: { gameId: string; scores: RoundStrokes }) => void;
  /** `null` før de er hentet. */
  children: (scores: RoundStrokes) => ReactNode;
}) {
  const { scores, reload } = useLocalScores(gameId);
  const { scoresState, seedFailed, retry } = useScoreCatchUp(gameId, reload);
  // Ikke ved første tegning: da henter `useScoreCatchUp` selv.
  const seen = useRef(lookedAgain);
  useEffect(() => {
    if (seen.current === lookedAgain) return;
    seen.current = lookedAgain;
    retry();
  }, [lookedAgain, retry]);
  // Før hentingen har lyktes kan telefonen mangle slag de andre har ført. Da sies ingenting om hull.
  const fetched = scoresState === 'fetched' && !seedFailed ? scores : null;
  useEffect(() => {
    if (fetched || seedFailed) onScores({ gameId, scores: fetched });
  }, [gameId, fetched, seedFailed, onScores]);
  return children(fetched);
}

/**
 * #3209: det avslutningen koster i Byttelag. `roundId` er `null` i de andre
 * formatene: der står resultatene. `listed` er slagene lista hentet, så linjene
 * står fra første tegning og blir stående om hentingen her feiler.
 */
function FinishCost({
  roundId,
  lookedAgain,
  listed,
  notesOf,
  withdraws,
  children,
}: {
  roundId: string | null;
  lookedAgain: number;
  listed: RoundStrokes;
  notesOf: (scores: RoundStrokes) => string[];
  /** Noen trekkes, og mister plassen sin. */
  withdraws: boolean;
  children: (notes: string[], resultsStand: boolean) => ReactNode;
}) {
  const [latest, setLatest] = useState({ scores: listed, failed: false });
  const onScores = useCallback(
    ({ scores }: { scores: RoundStrokes }) => setLatest((now) => ({ scores: scores ?? now.scores, failed: scores === null })),
    [],
  );
  if (roundId === null) return children([], true);
  const notes = notesOf(latest.scores);
  // Uten ferske slag vet vi ikke om noe endres.
  const stands = latest.scores !== null && !latest.failed && notes.length === 0 && !withdraws;
  return (
    <RoundScores gameId={roundId} lookedAgain={lookedAgain} onScores={onScores}>
      {() => children(notes, stands)}
    </RoundScores>
  );
}

export function EndGame({ route, navigation }: ScreenProps<'EndGame'>) {
  const { colors, scheme, ui } = useTheme();
  const wrap = useWrappingRow();
  const stacked = useStackedText();
  const { gameId } = route.params;
  // #2203: «Alle har levert» og påminnelsen om et spill som står stille lenker
  // til avslutt-siden; her i appen er det denne skjermen. #2759: de står til spillet
  // er avsluttet, så besøket merker ingenting.
  useMarkVisitRead('gameFinish', gameId);
  const { userId } = useSession();
  const { bundle, loading, answered, refresh, notFound, errorText } = useGameBundle(gameId);
  // Teller hver gang siden henter på nytt, så purretallet følger med (`useReminderPreview`).
  const [lookedAgain, setLookedAgain] = useState(0);
  const lookAgain = useCallback(async () => {
    setLookedAgain((count) => count + 1);
    await refresh();
  }, [refresh]);
  // #3199: leses når siden åpnes, så avslutningen aldri venter på det. `null` før
  // svaret er kommet: da åpnes tavla, som viser vei.
  const inKnockout = bundle !== null && endsInKnockout(bundle, userId);
  const { knockoutId } = useBallKnockout(inKnockout ? bundle.game : null, null);

  const [acknowledged, setAcknowledged] = useState<ReadonlySet<string>>(
    () => new Set<string>(),
  );
  const [choices, setChoices] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<Notice | null>(null);
  const [confirming, setConfirming] = useState(false);
  // #3209: slagene lista hentet sist, til bekreftelsen. Knyttet til runden, så de aldri brukes i en annen.
  const [listed, setListed] = useState<{ gameId: string; scores: RoundStrokes } | null>(null);
  // Førte hull, og leverte kort som mangler hull, fra purrerutas svar. Null = vi vet det ikke.
  const [holes, setHoles] = useState<HoleCounts | null>(null);
  const [expanded, setExpanded] = useState(false);
  const [sheetSlot, setSheetSlot] = useState<FinishSlot | null>(null);
  // #2283: plassen boksen gjelder. Den står igjen når arket lukkes, så boksen
  // glir ned sammen med arket i stedet for å forsvinne midt i animasjonen
  // (`WinnerSheet` holder plassen på samme måte).
  const [reportSlot, setReportSlot] = useState<FinishSlot | null>(null);
  // Til lås-linja på bekreft-steget. Fail-closed: `false` mens profilen lastes
  // og ved feil. Da sier linja «Bare en administrator kan åpne runden igjen.»,
  // som ikke lover noe.
  const isAdmin = useIsAdmin(userId) === true;
  // #2283: det flightene har meldt inn, bare når en plass har hull.
  const finishClaims = useFinishClaims(
    gameId,
    bundle != null && sideSlots(bundle.game).some((slot) => slot.hole !== null),
  );

  const game = bundle?.game ?? null;
  const gameActive = game !== null && game.status === 'active';

  // K11-2a (#3042): avslutningen og «Trekk meg» låser kort. Et slag som står i
  // telefonens kø for runden, avvises etterpå og er tapt, så begge venter til det
  // er sendt. «Trekk meg» venter på hele runden (`isBlockingLock`): trekket tar fra
  // telefonen retten til å føre for makkerne. En match som leser en runde, avsluttes
  // ikke her (`finishDoorOf`), så id-en er alltid spillets egen. Før bundelen er
  // kjent, er alt sperret.
  const { counts: queueCountsFor, confirmClear } = useQueueGate(
    bundle ? [gameId] : null,
  );
  const queueCounts = queueCountsFor();
  const queueBlocked = isQueueBlocked(queueCounts);
  const queueSyncing = queueCounts != null && queueBlocked;

  const freshPlan = bundle && gameActive ? buildFinishPlan(bundle, userId) : null;

  // Haken gjelder kortet som mangler nå. Har spilleren levert, og kortet åpnes igjen,
  // skal arrangøren krysse av på nytt før hen kan bli trukket.
  if (freshPlan && [...acknowledged].some((id) => !isMissing(freshPlan, id))) {
    setAcknowledged(new Set([...acknowledged].filter((id) => isMissing(freshPlan, id))));
  }

  // Kan runden fortsatt avsluttes? Regnet her, før de tidlige returene, så
  // bekreft-steget kan sjekke det på nytt når bundelen hentes på nytt mens
  // siden står åpen (fokus, en app som kommer tilbake). Samme `canFinish` som
  // knappen på lista.
  const confirmable = (() => {
    if (!freshPlan) return false;
    const live = activeChoices(choices, winnerCandidates(freshPlan, acknowledged));
    return canFinish(freshPlan, acknowledged, live);
  })();

  // Bekreft-steget viser det som skal lagres. Har noe endret seg siden
  // arrangøren trykket (en valgt vinner har trukket seg, et kort er ikke
  // levert lenger), går skjermen tilbake til lista, der «Åpner når …» sier
  // hva som mangler. Ikke mens avslutningen pågår: da er det svaret som
  // avgjør hvor skjermen havner. Satt under render (React sitt mønster for
  // tilstand avledet av props), ikke i en effekt.
  if (confirming && !confirmable && !busy) setConfirming(false);

  // Et avslag over knappen gjelder til det som manglet, er på plass. Siden henter på
  // nytt av seg selv, så det kan skje uten et trykk. Gjelder avslaget bestemte kort,
  // lages setningen av den ferske lista, og den går bort når ingen av dem står der.
  // For de andre: var knappen aldri sperret, står setningen.
  const cards = notice?.cards;
  const noticeText =
    cards && freshPlan && bundle && bundle !== cards.from
      ? cardsText(cards, freshPlan, acknowledged, bundle, userId)
      : (notice?.text ?? null);
  // Her, ikke i linja nederst: den tegnes på nytt når arrangøren sendes tilbake til lista.
  useReadAloud(noticeText);
  if (notice?.at === 'list' && !busy) {
    if (noticeText === null) setNotice(null);
    else if (!cards && Boolean(notice.blocked) === confirmable) {
      setNotice(confirmable ? null : { ...notice, blocked: true });
    }
  }

  useRepeatWhileFocused(() => (busy || !gameActive ? undefined : lookAgain()), WAITING_REFRESH_MS);

  // #3174: matchene uten resultat kjenner bare serveren. Knappen venter ikke på
  // svaret, og uten svar står bekreft-steget som før.
  const cupId = game?.tournamentId ?? null;
  const [undecided, setUndecided] = useState<string | null>(null);
  useEffect(() => {
    if (!confirming || cupId === null) return;
    let cancelled = false;
    void fetchCupManage(cupId).then((answer) => {
      if (cancelled) return;
      const row = answer.ok ? answer.view.finish.activeMatches?.find((match) => match.gameId === gameId) : undefined;
      setUndecided(undecidedText(row?.undecided));
    });
    return () => {
      cancelled = true;
      setUndecided(null);
    };
  }, [confirming, cupId, gameId]);

  // Bekreft-steget: pila, sveip tilbake og Android-tilbake går til lista i
  // stedet for å forlate skjermen. `replace` til tavla er også en fjerning, så
  // suksess-stien slipper gjennom her. Sjekken MÅ stå i tilbakekallet: hooken
  // leser `confirming` fra siste render, og ingen ny render skjer mellom
  // `leavingRef.current = true` og `replace`. Core merker handlingen, så den
  // ikke fanges igjen når den sendes på nytt. Mens avslutningen pågår, gjør
  // tilbake ingenting, så svaret (og en feilmelding) lander på bekreft-siden.
  // Er runden ikke i gang lenger, står ingen sperre.
  const leavingRef = useRef(false);
  // Runden på skjermen da avslaget kom: er den byttet ut etterpå, har hentingen svart.
  const shownBundle = useRef(bundle);
  useEffect(() => {
    shownBundle.current = bundle;
  }, [bundle]);
  const finishing = useRef(false);
  const leaveWhenFocused = useLeaveWhenFocused(navigation);
  usePreventRemove(confirming && gameActive, ({ data }) => {
    if (leavingRef.current) navigation.dispatch(data.action);
    else if (!busy) setConfirming(false);
  });

  const kicker = !game
    ? ''
    : game.status !== 'active'
      ? game.name
      : endGameKicker(
          game.name,
          confirming ? (bundle?.courseName ?? null) : END_GAME_TEXT.kickerActive,
        );
  const backLabel = confirming ? END_GAME_TEXT.backToList : END_GAME_TEXT.backToGame;
  useLayoutEffect(() => {
    navigation.setOptions(kickerHeader(kicker, END_GAME_TEXT.heading, { backLabel }));
  }, [navigation, kicker, backLabel]);

  const toggle = useCallback((playerUserId: string) => {
    setNotice(null);
    setAcknowledged((prev) => {
      const next = new Set(prev);
      if (!next.delete(playerUserId)) next.add(playerUserId);
      return next;
    });
  }, []);

  /**
   * Kjør avslutningen.
   *
   * `alreadyFinished: true` er SUKSESS, ikke et avslag: runden ER avsluttet —
   * nettsiden eller en annen enhet rakk flippen først. Samme semantikk som
   * `alreadyRunning` i starten (#502). Begge veier ender på resultatskjermen,
   * og `replace` gjør at «tilbake» ikke lander på en avslutt-flate for en runde
   * som alt er lukket.
   *
   * Avslagene som betyr at lista er utdatert ({@link returnsToList}: for
   * eksempel et avkrysset kort som kom inn, #1896, eller en valgt vinner som
   * trakk seg, #2284) henter bundelen på nytt og sender skjermen tilbake til lista, med
   * setningen over den grå knappen. Uten en refetch ville arrangøren stått
   * fast i samme avslag ved hvert nye trykk — skjermen mister aldri fokus. Et
   * valg som pekte på en som trakk seg, faller bort av seg selv
   * ({@link activeChoices}): sloten står tom og knappen er grå til arrangøren
   * velger på nytt.
   */
  const finish = useCallback(
    async (plan: FinishPlan, players: readonly BundlePlayer[]) => {
      // `busy` is drawn one render late; the ref stops a second tap before that.
      if (finishing.current) return;
      finishing.current = true;
      setBusy(true);
      setNotice(null);
      try {
        // K11-2a: køen én gang til rett før kallet. Et trykk mellom to lesinger
        // skal ikke låse runden over et slag i køen.
        if (!(await confirmClear())) return;
        // #2752: en cup-kamp går via ruta, som tar med de avledede kampene og lar
        // cupen eie varslene. Spørringen står her, ikke i datalaget, fordi cup-ruta
        // verken tar frafall (plan.withdrawalSupported er av) eller kåringer.
        const cupId = bundle?.game.tournamentId ?? null;
        const result =
          cupId !== null
            ? await finishCupRound(cupId, gameId, plan.missing.length > 0)
            : await finishRound(gameId, {
                allowMissing: plan.missing.length > 0,
                withdrawUserIds: withdrawUserIds(plan, acknowledged),
                sideWinners: toSideWinners(
                  plan.slots,
                  activeChoices(choices, winnerCandidates(plan, acknowledged)),
                ),
              });
        if (result.ok) {
          // A screen opened on top (a push notification) stays in front; the
          // board opens when this screen is in front again.
          leaveWhenFocused(() => {
            leavingRef.current = true;
            if (knockoutId) backTo(navigation, 'Knockout', { knockoutId });
            else navigation.replace('Leaderboard', { gameId });
          });
          return;
        }
        const { reason, blockedUserIds } = result;
        const text = describeEndRoundFailure(
          reason,
          namesFor(players, blockedUserIds),
          // K7-18: bare «ikke godkjent» trenger svaret, og bare mot ei liste.
          reason === 'not-all-approved' && userId
            ? approvalHelpFor(
                toRoster(players),
                (bundle?.game.gameMode ?? 'stableford') as GameMode,
                userId,
                blockedUserIds ?? [],
              )
            : 'peer',
        );
        if (returnsToList(reason)) {
          const from = shownBundle.current;
          await refresh();
          setConfirming(false);
          setNotice({
            text,
            at: 'list',
            cards:
              reason === 'not-all-submitted' || reason === 'not-all-approved'
                ? { reason, userIds: blockedUserIds, from }
                : undefined,
          });
          return;
        }
        setNotice({ text, at: 'confirm' });
      } catch {
        setNotice({ text: describeEndRoundFailure('db'), at: 'confirm' });
      } finally {
        finishing.current = false;
        setBusy(false);
      }
    },
    [acknowledged, bundle, choices, confirmClear, gameId, navigation, refresh, leaveWhenFocused, userId, knockoutId],
  );

  /**
   * «Trekk meg» — arrangøren trekker seg selv fra avslutt-flaten (#1917).
   *
   * Fram til nå sto det en lenke til nettsiden her: `withdrawn_at` på egen rad
   * er sperret av `guard_game_players_self_update` vakt (c) (0147/0168), så
   * appen kan ikke skrive frafallet selv. Den spør
   * `/api/games/[id]/withdraw-self`, som kaller samme kjerne som nettsiden.
   *
   * `refresh()` uansett utfall: gikk frafallet gjennom, skal raden forsvinne fra
   * «mangler kort»-lista, og gikk det ikke, er lista på skjermen utdatert.
   * Derfor leses ikke `kept` fra svaret — bundelen er fasiten.
   */
  const withdrawMe = useCallback(async () => {
    setBusy(true);
    setNotice(null);
    try {
      if (!(await confirmClear())) return;
      const result = await withdrawSelf(gameId);
      if (!result.ok) {
        setNotice({ text: describeSelfWithdrawFailure(result.reason), at: 'withdraw-self' });
      }
    } catch {
      setNotice({ text: describeSelfWithdrawFailure('withdraw_failed'), at: 'withdraw-self' });
    } finally {
      setBusy(false);
      await refresh();
    }
  }, [confirmClear, gameId, refresh]);

  /**
   * Godkjenn en medspillers kort på vegne av gruppa (#1891).
   *
   * Ingen egen regel: dette er `approveScorecard` slik spilleren selv bruker
   * den. Siden #2215 går den via scorekort-ruta, og rutas port er fasiten: den
   * slipper arrangøren gjennom på andres rad, og kjernens UPDATE-filter
   * (`submitted_at not null`, `approved_at is null`) sørger for at et ULEVERT
   * kort aldri kan godkjennes herfra. Ruta sender `scorecard_approved` til
   * spilleren, som webbens overstyring gjør.
   *
   * `refresh()` kjøres uansett utfall. Ble kortet godkjent, skal kortet
   * forsvinne; ble det avvist, er lista på skjermen utdatert og en ny henting
   * er nettopp det som gjør avslaget forståelig.
   */
  const approve = useCallback(
    async (player: BundlePlayer) => {
      setBusy(true);
      setNotice(null);
      const at: NoticeAt = `approve:${player.userId}`;
      try {
        // `alreadyDone: true` er suksess, ikke et avslag: kortet ER godkjent —
        // en medspiller rakk det først. Samme semantikk som `alreadyFinished`.
        const result = await approveScorecard(gameId, player.userId);
        const text = describeFailure(result);
        setNotice(text ? { text, at } : null);
      } catch {
        setNotice({ text: describeEndRoundFailure('db'), at });
      } finally {
        setBusy(false);
        await refresh();
      }
    },
    [gameId, refresh],
  );

  // #1954 D3: cup- og ikke-aktiv-grenene under er egne rullevisninger; luften
  // under dem står over systemlinja, som bunnbaren lenger ned.
  const stateInsets = useSafeAreaInsets();

  // #3199: telefonens lagrede runde kan være fra før kortene ble levert. Her velger
  // arrangøren ut fra hvem som har levert, så den vises først når hentingen har svart
  // eller gitt opp.
  const waiting = !answered || (!bundle && loading);
  if (!bundle || !game || waiting) {
    return (
      <View style={ui.centered} testID={waiting ? 'end-game-loading' : 'end-game-error'}>
        {waiting ? (
          <ActivityIndicator color={colors.primary} />
        ) : (
          <GameLoadFailed notFound={notFound} text={END_GAME_TEXT.loadFailed} onRetry={() => void refresh()} />
        )}
      </View>
    );
  }

  if (game.status !== 'active') {
    return (
      <ScrollView
        style={{ backgroundColor: colors.bg }}
        contentContainerStyle={[styles.scroll, { paddingBottom: 20 + stateInsets.bottom }]}
        testID="end-game-screen"
      >
        <TitleBlock title={END_GAME_TEXT.heading} />
        <Card style={styles.stateCard}>
          <Text style={[styles.body14, { color: colors.text }]} testID="end-game-not-active">
            {game.status === 'finished'
              ? END_GAME_TEXT.alreadyFinished
              : END_GAME_TEXT.notActive}
          </Text>
        </Card>
      </ScrollView>
    );
  }

  const door = finishDoorOf(bundle);
  if (door) {
    return (
      <ScrollView
        style={{ backgroundColor: colors.bg }}
        contentContainerStyle={[styles.scroll, { paddingBottom: 20 + stateInsets.bottom }]}
        testID="end-game-screen"
      >
        <TitleBlock title={END_GAME_TEXT.heading} />
        <Card style={styles.stateCard}>
          <FinishDoorView
            door={door}
            onOpen={(to) => {
              if (to.to === 'EndGame') backTo(navigation, 'EndGame', { gameId: to.gameId });
              if (to.to === 'CupFinish') backTo(navigation, 'CupFinish', { cupId: to.cupId });
            }}
          />
        </Card>
      </ScrollView>
    );
  }

  const plan = buildFinishPlan(bundle, userId);
  // #2284: bare valg som peker på en som kan kåres, teller. En vinner som trakk
  // seg etter at hen ble valgt, er borte fra velgeren etter neste henting, og
  // en som er huket av for frafall her, er borte med én gang. Valget skal ikke
  // stå usynlig igjen og sendes ved neste trykk.
  const candidates = winnerCandidates(plan, acknowledged);
  const liveChoices = activeChoices(choices, candidates);
  const blockers = finishBlockers(plan, acknowledged, liveChoices);
  // Sperren er `canFinish`; `blockers` gir bare linja under knappen. Begge
  // leser `finishBlockers`, så de kan ikke bli uenige.
  const ready = canFinish(plan, acknowledged, liveChoices);

  // Byttelag (#3209): det avslutningen koster, med de avhukede trukket. Lista viser linjene
  // på to steder, og bekreftelsen viser dem samlet.
  const ownMissing = plan.missing.some((entry) => entry.player.userId === userId);
  const withdrawing = withdrawUserIds(plan, acknowledged);
  const openHoles = (roundScores: RoundStrokes) => mixedRoundOpenHoles(bundle, roundScores, withdrawing);
  const withdrawNotes = (text: MixedRoundWithdrawText | null) => {
    const own = ownMissing ? text?.ownMissing(userId) : null;
    return [
      ...(own ? [own] : []),
      ...(text?.ending(withdrawing).notes ?? []),
    ];
  };

  if (confirming) {
    const summary = confirmSummary(plan, acknowledged, liveChoices);
    return (
      <FinishCost
        roundId={game.gameMode === 'mixed_round' ? scoresGameId(game) : null}
        lookedAgain={lookedAgain}
        listed={listed?.gameId === scoresGameId(game) ? listed.scores : null}
        notesOf={(roundScores) => [...openHoles(roundScores), ...withdrawNotes(mixedRoundWithdrawText(bundle, roundScores))]}
        withdraws={withdrawing.length > 0}
      >
        {(notes, resultsStand) => (
          <ConfirmStep
            notes={notes}
            resultsStand={resultsStand}
            inCup={game.tournamentId !== null}
            groupCard={isGroupCard(game)}
            matchLines={[...roundMatchLines(bundle), ...(undecided ? [undecided] : [])]}
            nextPage={!inKnockout ? END_GAME_TEXT.nextBoard : knockoutId ? END_GAME_TEXT.nextKnockout : null}
            resultText={resultLine(summary.resultCount, summary.deliveredCount)}
            rows={[
              ...summary.winners.map((row) => ({
                key: row.slot.key,
                label: slotLabel(row.slot),
                value: row.winner ? displayName(row.winner) : END_GAME_TEXT.noQualified,
              })),
              ...(summary.withdrawn.length > 0
                ? [
                    {
                      key: 'withdrawn',
                      label: END_GAME_TEXT.withdrawnLabel,
                      value: formatNameList(summary.withdrawn.map(displayName)),
                    },
                  ]
                : []),
              ...(summary.noCard.length > 0
                ? [
                    {
                      key: 'no-card',
                      label: END_GAME_TEXT.noCardRowLabel,
                      value: formatNameList(summary.noCard.map(displayName)),
                    },
                  ]
                : []),
            ]}
            isAdmin={isAdmin}
            busy={busy}
            queueBlocked={queueBlocked}
            syncingLabel={queueSyncing ? queueSyncingLabel(queueCounts) : null}
            notice={notice?.at === 'confirm' ? notice.text : null}
            // Samme sperre som knappen på lista: et trykk mellom en ny henting og
            // effekten over skal ikke avslutte en runde som ikke er klar.
            onConfirm={() => {
              if (ready) void finish(plan, bundle.players);
              else setConfirming(false);
            }}
            onCancel={() => {
              setNotice(null);
              setConfirming(false);
            }}
          />
        )}
      </FinishCost>
    );
  }

  const counts = deliveryCounts(plan);
  const allIn = plan.missing.length === 0 && plan.unapproved.length === 0;
  const noticeFor = (at: NoticeAt) => {
    if (notice?.at !== at) return null;
    // The bar shows its own message (`useFixedBar`).
    const Line = at === 'list' ? Text : NoticeText;
    return (
      <Line style={[styles.notice, { color: colors.danger }]} testID="end-game-notice">
        {noticeText}
      </Line>
    );
  };

  const deliveries = expanded ? (
    <View style={styles.deliveries} testID="end-game-delivery">
      {plan.active.map((player) => (
        <View
          key={player.userId}
          style={[styles.deliveryRow, stacked && styles.deliveryRowStacked, { borderTopColor: allIn ? colors.onStrong : colors.divider }]}
        >
          <Text style={[styles.deliveryName, { color: allIn ? colors.onStrong : colors.text }]}>
            {displayName(player)}
            {player.userId === userId ? ` ${END_GAME_TEXT.you}` : ''}
          </Text>
          <Text
            style={[styles.deliveryStatus, stacked && styles.deliveryStatusStacked, { color: allIn ? colors.onStrong : colors.muted }]}
            testID={`end-game-status-${player.userId}`}
          >
            {statusFor(player, plan.requirePeerApproval, bundle.players)}
          </Text>
        </View>
      ))}
    </View>
  ) : null;

  // Tegningen har 2 pt ekstra over knappen i fremdriftskortet, ikke i det sterke.
  const toggleDeliveries = (ink: string, border: string) => (
    <Tap
      onPress={() => setExpanded((open) => !open)}
      style={[
        styles.outlinePill,
        styles.deliveriesButton,
        !allIn && styles.deliveriesButtonGap,
        { borderColor: border },
      ]}
      accessibilityRole="button"
      accessibilityState={{ expanded }}
      testID="end-game-deliveries-toggle"
    >
      <Text maxFontSizeMultiplier={CTA_TEXT_CAP} style={[styles.pillText14, styles.beside, { color: ink }]}>
        {expanded ? END_GAME_TEXT.hideDeliveries : END_GAME_TEXT.showDeliveries}
      </Text>
      <ChevronIcon color={ink} size={14} strokeWidth={2} up={expanded} />
    </Tap>
  );

  // #2580: «Per har 2 av 4 utslag», bare med innstillingen på.
  const minTeeShots = teeShotMinimum(bundle.game);
  const anyWithdrawable = plan.missing.some((entry) => entry.withdrawable);
  // I en ligarunde teller bare leverte kort, så «Slagene teller fortsatt» gjelder ikke der.
  const leagueLines = leagueFinishLines(bundle.players, game, holes?.shortCards);
  const ownUnapproved = plan.unapproved.some((player) => player.userId === userId);

  // Byttelag (#3209): hva et hull uten nok score koster når runden avsluttes nå, med
  // de avhukede trukket. Står noen igjen uten kort, kan runden ikke avsluttes ennå.
  const canEndNow =
    plan.unapproved.length === 0 && plan.missing.every((entry) => acknowledged.has(entry.player.userId));
  const openHolesArea = (roundScores: RoundStrokes) => (
    <NoteLines lines={openHoles(roundScores)} testID="end-game-open-holes" />
  );

  // Under lista: hva et trekk betyr, og «Trekk meg». Slagene er bare hentet i
  // Byttelag (#3209), der teksten nevner hullene de avhukede mangler score på.
  const withdrawArea = (roundScores: RoundStrokes) => {
    const text = mixedRoundWithdrawText(bundle, roundScores);
    // Teksten gjelder alle som kan hukes av, og linjene under dem som er det.
    const withdrawable = plan.missing.filter((entry) => entry.withdrawable).map((entry) => entry.player.userId);
    const notes = withdrawNotes(text);
    return (
      <>
        {anyWithdrawable || !leagueLines ? (
          <View style={styles.hintBox}>
            <Text style={[styles.hint12, { color: colors.muted }]}>
              {anyWithdrawable ? (text?.ending(withdrawable).text ?? END_GAME_TEXT.withdrawHint) : END_GAME_TEXT.noCardHint}
            </Text>
            {notes.map((line) => (
              <Text key={line} style={[styles.hint12, { color: colors.muted }]} testID="end-game-missing-scores">
                {line}
              </Text>
            ))}
          </View>
        ) : null}
        {leagueLines ? (
          <View style={styles.noteBox}>
            <Text style={[styles.note13, { color: colors.text }]} testID="end-game-league-note">
              {leagueLines}
            </Text>
          </View>
        ) : null}
        {plan.withdrawalSupported && ownMissing ? (
          // Egen rad står i lista med `ownRowHint`, og knappen finnes BARE i
          // formatene som har frafall (#1934). Knappen står under lista og
          // ikke inni raden: raden er selv en `Pressable` (avkryssingen), og
          // en knapp inni den ville stjålet tappet. #1917: her sto en lenke
          // til nettsiden. Nå gjøres frafallet her.
          <View style={styles.actionBox}>
            <Tap
              style={[styles.outlinePill, { borderColor: colors.primary }, queueBlocked && { opacity: 0.45 }]}
              disabled={busy || queueBlocked}
              accessibilityRole="button"
              accessibilityState={{ disabled: busy || queueBlocked }}
              testID="end-game-withdraw-self"
              onPress={() =>
                Alert.alert(WITHDRAW_SELF.confirmTitle, text?.self(userId) ?? WITHDRAW_SELF.confirmBody, [
                  { text: END_GAME_TEXT.cancel, style: 'cancel' },
                  {
                    text: WITHDRAW_SELF.confirmCta,
                    style: 'destructive',
                    onPress: () => void withdrawMe(),
                  },
                ])
              }
            >
              <Text style={[styles.pillText15, { color: colors.primary }]}>
                {queueSyncing ? queueSyncingLabel(queueCounts) : WITHDRAW_SELF.label}
              </Text>
            </Tap>
            {noticeFor('withdraw-self')}
          </View>
        ) : null}
      </>
    );
  };

  return (
    <View style={[styles.fill, { backgroundColor: colors.bg }]}>
      <BottomBarLayout
        // Avslaget slik det kom: siden skal ikke flytte seg når setningen blir kortere.
        notice={notice?.at === 'list' ? notice.text : null}
        onRefresh={lookAgain}
        bar={
          <>
            {noticeFor('list')}
            <Tap
              style={[
                styles.submit,
                ready && !queueBlocked
                  ? { backgroundColor: colors.primary }
                  : {
                      // Tegningens `--off`: `surface2` i lys, `surface` i natt.
                      backgroundColor: scheme === 'dark' ? colors.surface : colors.surface2,
                      borderWidth: 1,
                      borderColor: colors.border,
                    },
              ]}
              disabled={!ready || busy || queueBlocked}
              accessibilityRole="button"
              accessibilityState={{ disabled: !ready || busy || queueBlocked }}
              testID="end-game-submit"
              onPress={() => {
                setNotice(null);
                setConfirming(true);
              }}
            >
              <Text
                style={[styles.submitText, { color: ready && !queueBlocked ? colors.onPrimary : colors.muted }]}
              >
                {queueSyncing ? queueSyncingLabel(queueCounts) : END_GAME_TEXT.submit}
              </Text>
            </Tap>
            {queueSyncing ? (
              <Text style={[styles.barHint, { color: colors.muted }]} testID="end-game-queue-guard">
                {queueGuardText(queueCounts)}
              </Text>
            ) : (
              <Text style={[styles.barHint, { color: colors.muted }]} testID="end-game-submit-hint">
                {ready
                  ? END_GAME_TEXT.submitHint
                  : opensWhenNote(
                      {
                        unapproved: blockers.unapproved.map(displayName),
                        unacknowledged: blockers.unacknowledged.map(displayName),
                        winnersOpen: blockers.winnersOpen,
                      },
                      plan.slots.length,
                    )}
              </Text>
            )}
          </>
        }
      >
        <TitleBlock
          title={END_GAME_TEXT.heading}
          subtitle={titleSubtitle(bundle.courseName, plan.active.length)}
        />
        {errorText ? (
          <View style={styles.noteBox}>
            <Text style={ui.muted} testID="end-game-stale">
              {STALE_NOTE}
            </Text>
          </View>
        ) : null}

        {minTeeShots != null ? (
          <View style={styles.teeShotNotice}>
            <TeeShotOrganizerNoticeLive
              gameId={gameId}
              players={bundle.players}
              minimum={minTeeShots}
              teamNameOf={teamNameOf(bundle.game)}
            />
          </View>
        ) : null}
        <MissingChoicesNotice bundle={bundle} userId={userId} />
        <OpenMatchesNotice bundle={bundle} isWaiting={queueSyncing} />

        {allIn ? (
          <View
            style={[styles.strong, { backgroundColor: colors.surfaceStrong }]}
            testID="end-game-all-ready"
          >
            <View style={styles.strongKickerRow}>
              <HakeIcon color={colors.live} size={14} strokeWidth={2.5} />
              <Text style={[styles.strongKicker, { color: colors.onStrong }]}>
                {END_GAME_TEXT.allIn}
              </Text>
            </View>
            <Text style={[styles.strongCount, { color: colors.onStrong }]}>
              {allDeliveredLine(counts.total)}
            </Text>
            <Text style={[styles.strongBody, { color: colors.onStrong }]}>
              {END_GAME_TEXT.allReady}
            </Text>
            {game.leagueRoundId !== null ? <CardHoles gameId={gameId} lookedAgain={lookedAgain} onHoles={setHoles} /> : null}
            {leagueLines ? (
              <Text style={[styles.strongBody, { color: colors.onStrong }]} testID="end-game-league-note">
                {leagueLines}
              </Text>
            ) : null}
            {toggleDeliveries(colors.onStrong, colors.onStrong)}
            {deliveries}
          </View>
        ) : (
          <Card style={styles.progress} testID="end-game-progress">
            <View style={[styles.progressHead, wrap.row]}>
              <Text style={[styles.progressLabel, wrap.text, { color: colors.text }]}>
                {END_GAME_TEXT.deliveredHeading}
              </Text>
              <Text style={[styles.progressCount, { color: colors.text }]}>
                {`${counts.delivered} `}
                <Text style={[styles.progressTotal, { color: colors.muted }]}>
                  {ofTotal(counts.total)}
                </Text>
              </Text>
            </View>
            <View style={[styles.track, { backgroundColor: colors.trackBg }]}>
              <View
                style={[
                  styles.track,
                  {
                    backgroundColor: colors.primary,
                    width: `${counts.total > 0 ? (counts.delivered / counts.total) * 100 : 0}%`,
                  },
                ]}
              />
            </View>
            <Text style={[styles.progressLine, { color: colors.muted }]}>
              {progressLine(counts, plan.requirePeerApproval)}
            </Text>
            {toggleDeliveries(colors.primary, colors.primary)}
            {deliveries}
          </Card>
        )}

        {canEndNow && game.gameMode === 'mixed_round' ? (
          <RoundScores gameId={scoresGameId(game)} lookedAgain={lookedAgain} onScores={setListed}>
            {openHolesArea}
          </RoundScores>
        ) : null}

        {plan.unapproved.length > 0 ? (
          <View testID="end-game-unapproved">
            <SectionHeading
              text={countHeading(END_GAME_TEXT.unapprovedHeading, plan.unapproved.length)}
              color={colors.scoreOver1Fg}
              below={8}
            />
            <View style={styles.stack}>
              {plan.unapproved.map((player) => {
                const own = player.userId === userId;
                return (
                  <Card key={player.userId} style={styles.approveCard}>
                    <View style={styles.approveHead}>
                      <View style={[styles.dot, { backgroundColor: colors.scoreOver1Fg }]} />
                      <View style={styles.grow}>
                        <Text style={[styles.name15, { color: colors.text }]}>
                          {displayName(player)}
                        </Text>
                        <Text style={[styles.sub12, { color: colors.muted }]}>
                          {statusFor(player, plan.requirePeerApproval, bundle.players)}
                        </Text>
                      </View>
                    </View>
                    {/* Egen rad får ingen knapp. `guard_game_players_self_update`
                        nekter enhver spiller å sette godkjenning på sitt eget
                        kort, så knappen kunne bare feilet. #2200: leverte eneste
                        makker kortet mitt, kan ingen godkjenne det, og «be en
                        medspiller» ville vært en blindvei. Da står veien ut i
                        stedet, som på nettsidens avslutt-side. */}
                    {own ? (
                      <OwnCardLine
                        state={ownCardApproval(toRoster(bundle.players), game.gameMode as GameMode, userId)}
                        color={colors.muted}
                      />
                    ) : !canApproveOnBehalf(
                        toRoster(bundle.players),
                        game.gameMode as GameMode,
                        userId,
                        player.userId,
                      ) ? null : (
                      <Tap
                        style={[
                          styles.outlinePill,
                          { borderColor: colors.primary, backgroundColor: colors.surface },
                        ]}
                        disabled={busy}
                        accessibilityRole="button"
                        accessibilityLabel={approveOnBehalfLabel(displayName(player))}
                        accessibilityState={{ disabled: busy }}
                        testID={`end-game-approve-${player.userId}`}
                        onPress={() =>
                          Alert.alert(
                            END_GAME_TEXT.approveOnBehalf,
                            approveConfirmBody(displayName(player)),
                            [
                              { text: END_GAME_TEXT.cancel, style: 'cancel' },
                              {
                                text: END_GAME_TEXT.approveConfirmCta,
                                onPress: () => void approve(player),
                              },
                            ],
                          )
                        }
                      >
                        <Text style={[styles.pillText14, { color: colors.primary }]}>
                          {END_GAME_TEXT.approveOnBehalf}
                        </Text>
                      </Tap>
                    )}
                    {noticeFor(`approve:${player.userId}`)}
                  </Card>
                );
              })}
            </View>
            {(ownUnapproved && plan.unapproved.length === 1) ||
            noFlightmateApproves(
              toRoster(bundle.players),
              game.gameMode as GameMode,
              userId,
              plan.unapproved.map((player) => player.userId),
            ) ? null : (
              <View style={styles.noteBox}>
                <Text style={[styles.note13, { color: colors.muted }]} testID="end-game-unapproved-note">
                  {/* K7-18: same rule as the failure line (`approvalHelpFor`). */}
                  {unapprovedNoteFor(
                    approvalHelpFor(
                      toRoster(bundle.players),
                      game.gameMode as GameMode,
                      userId,
                      plan.unapproved.map((player) => player.userId),
                    ),
                  )}
                </Text>
              </View>
            )}
          </View>
        ) : null}

        {plan.missing.length > 0 ? (
          <>
            <SectionHeading
              text={countHeading(END_GAME_TEXT.missingHeading, plan.missing.length)}
              color={colors.muted}
              below={4}
            />
            <View style={styles.introBox}>
              <Text style={[styles.intro13, { color: colors.muted }]}>
                {END_GAME_TEXT.missingIntro}
              </Text>
            </View>
            <View style={styles.stack}>
              {plan.missing.map((entry) => (
                <View key={entry.player.userId}>
                  <CheckRow
                    label={displayName(entry.player)}
                    action={withHoles(
                      entry.withdrawable ? END_GAME_TEXT.withdrawLabel : END_GAME_TEXT.noCardLabel,
                      holes,
                      entry.player.userId,
                    )}
                    checked={acknowledged.has(entry.player.userId)}
                    disabled={busy}
                    testID={`end-game-check-${entry.player.userId}`}
                    onPress={() => toggle(entry.player.userId)}
                  />
                  {entry.player.userId === userId ? (
                    <View style={styles.ownHintBox}>
                      <Text style={[styles.hint12, { color: colors.muted }]}>
                        {ownRowHint(plan.withdrawalSupported)}
                      </Text>
                    </View>
                  ) : null}
                </View>
              ))}
            </View>
            {game.gameMode === 'mixed_round' ? (
              <RoundScores gameId={scoresGameId(game)} lookedAgain={lookedAgain} onScores={setListed}>
                {withdrawArea}
              </RoundScores>
            ) : (
              withdrawArea([])
            )}
            <ReminderPanel gameId={gameId} withdrawalSupported={plan.withdrawalSupported} lookedAgain={lookedAgain} lookAgain={lookAgain} onHoles={setHoles} />
            {anyHolesLeft(holes, plan.missing.map((entry) => entry.player.userId)) ? (
              <View style={styles.noteBox}>
                <Text style={[styles.note13, { color: colors.text }]} testID="end-game-holes-left">
                  {HOLES_LEFT_NOTE}
                </Text>
              </View>
            ) : null}
          </>
        ) : null}

        {plan.slots.length > 0 ? (
          <>
            <SectionHeading
              text={END_GAME_TEXT.awardHeading}
              color={colors.muted}
              below={4}
              above={18}
            />
            <View style={styles.awardIntroBox}>
              <Text style={[styles.note13, { color: colors.muted }]}>
                {END_GAME_TEXT.awardIntro}
              </Text>
            </View>
            <Card style={styles.listCard}>
              {plan.slots.map((slot, index) => {
                const value = liveChoices[slot.key];
                const winner =
                  value === undefined
                    ? null
                    : value === NO_WINNER
                      ? END_GAME_TEXT.noQualified
                      : displayName(
                          candidates.find((player) => player.userId === value) ?? {
                            name: null,
                            nickname: null,
                          },
                        );
                return (
                  <Tap
                    key={slot.key}
                    style={[
                      styles.slotRow,
                      index < plan.slots.length - 1 && {
                        borderBottomWidth: 1,
                        borderBottomColor: colors.divider,
                      },
                    ]}
                    disabled={busy}
                    accessibilityRole="button"
                    accessibilityLabel={slotRowLabel(slot, winner)}
                    testID={`end-game-slot-${slot.key}`}
                    onPress={() => {
                      setNotice(null);
                      setSheetSlot(slot);
                      setReportSlot(slot);
                      // Hent på nytt: en flight kan ha meldt inn siden skjermen åpnet.
                      if (slot.hole !== null) finishClaims.reload();
                    }}
                  >
                    <View style={styles.grow}>
                      <Text style={[styles.slotLabel, { color: colors.muted }]}>
                        {slotRowTitle(slot)}
                      </Text>
                      {winner ? (
                        <Text style={[styles.slotWinner, { color: colors.text }]}>{winner}</Text>
                      ) : null}
                    </View>
                    <Text style={[styles.pillText14, { color: colors.primary }]}>
                      {winner ? END_GAME_TEXT.changeWinner : END_GAME_TEXT.chooseWinner}
                    </Text>
                  </Tap>
                );
              })}
            </Card>
          </>
        ) : null}
      </BottomBarLayout>

      <WinnerSheet
        slot={sheetSlot}
        candidates={candidates}
        choices={liveChoices}
        withdrawalSupported={plan.withdrawalSupported}
        reports={
          reportSlot === null || finishClaims.claims === null
            ? null
            : finishClaims.claims === 'failed'
              ? 'failed'
              : reportsForSlot(
                  reportSlot,
                  finishClaims.claims,
                  claimFlights(bundle.game.gameMode, bundle.players),
                  bundle.players,
                )
        }
        onPick={(value) => {
          if (sheetSlot) setChoices((prev) => ({ ...prev, [sheetSlot.key]: value }));
        }}
        onClose={() => setSheetSlot(null)}
      />
    </View>
  );
}

/**
 * #2283: flightenes innmeldinger til kåringsarket (`side_claims_for_finish`).
 * Henter når skjermen åpnes og igjen når arket åpnes. En feilet henting lar
 * forrige svar stå; har ingen lyktes, sier boksen fra (`'failed'`). `null` =
 * ikke hentet ennå, eller spillet har ingen plass med hull.
 */
function useFinishClaims(
  gameId: string,
  needed: boolean,
): { claims: FinishClaim[] | 'failed' | null; reload: () => void } {
  const [claims, setClaims] = useState<FinishClaim[] | 'failed' | null>(null);
  const alive = useRef(true);
  // Et svar skriver bare når det er nyere enn det som vises: et tregt svar fra
  // da skjermen åpnet skal ikke legge seg over et nyere fra da arket åpnet.
  // `sent` nummererer hentingene, `shown` er nummeret på dataene som vises.
  const sent = useRef(0);
  const shown = useRef(0);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);
  const reload = useCallback(() => {
    if (!needed) return;
    const request = ++sent.current;
    fetchSideClaimsForFinish(gameId)
      .then((rows) => {
        if (!alive.current || request < shown.current) return;
        shown.current = request;
        setClaims(rows);
      })
      .catch(() => {
        // Feilen vises bare når ingenting er hentet ennå; ellers står det siste.
        if (alive.current && shown.current === 0) setClaims((prev) => (prev === null ? 'failed' : prev));
      });
  }, [gameId, needed]);
  useEffect(() => {
    reload();
  }, [reload]);
  return { claims, reload };
}

/**
 * Innholdet ruller, og bunnlinja ligger fast nederst over den nederste
 * sikker-sonen, med strek øverst. Innholdet får like mye luft under seg som
 * linja er høy, så det siste kan rulles fram. Er linja for høy, ligger den sist i
 * siden (`useFixedBar`).
 */
function BottomBarLayout({
  bar,
  notice,
  gap = 6,
  onRefresh,
  children,
}: {
  bar: ReactNode;
  /** Det linja sier når et trykk gikk galt. */
  notice: string | null;
  gap?: number;
  /** Dra ned for å hente på nytt. */
  onRefresh?: () => Promise<void>;
  children: ReactNode;
}) {
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const [pulling, setPulling] = useState(false);
  const scroll = useRef<ScrollView>(null);
  const place = useFixedBar(scroll, notice);
  const bottom = (
    <View
      style={[
        styles.bar,
        place.fixed ? null : styles.barInPage,
        { gap, paddingBottom: 20 + insets.bottom, backgroundColor: colors.bg, borderTopColor: colors.border },
      ]}
      onLayout={place.onBarLayout}
      testID="end-game-bar"
    >
      {bar}
    </View>
  );
  return (
    <View style={styles.fill} onLayout={place.onAreaLayout} testID="end-game-area">
      <SearchScrollView
        ref={scroll}
        style={{ backgroundColor: colors.bg }}
        contentContainerStyle={[styles.scroll, { paddingBottom: place.fixed ? place.height + 16 : 0 }]}
        refreshControl={
          onRefresh ? (
            <RefreshControl
              refreshing={pulling}
              onRefresh={() => {
                setPulling(true);
                void onRefresh().finally(() => setPulling(false));
              }}
              tintColor={colors.primary}
            />
          ) : undefined
        }
        testID="end-game-screen"
      >
        {children}
        {place.fixed ? null : bottom}
      </SearchScrollView>
      {place.fixed ? bottom : null}
    </View>
  );
}

/** «Avslutt runden» og undertittelen, i flukt med tekstkolonnen (20 pt). */
function TitleBlock({
  title,
  subtitle,
  confirm = false,
}: {
  title: string;
  subtitle?: string;
  confirm?: boolean;
}) {
  return (
    <View style={confirm ? styles.titleConfirm : styles.title}>
      <PageTitle title={title} subtitle={subtitle} size={confirm ? 'endConfirm' : 'endList'} />
    </View>
  );
}

/** Kortet: hvit flate, strek og 16 i hjørnene, 16 inn fra kanten. */
function Card({
  style,
  testID,
  children,
}: {
  style?: object;
  testID?: string;
  children: ReactNode;
}) {
  const { colors } = useTheme();
  return (
    <View
      style={[styles.card, { backgroundColor: colors.surface, borderColor: colors.border }, style]}
      testID={testID}
    >
      {children}
    </View>
  );
}

/** #3209: det avslutningen koster i Byttelag, én linje per ting. Tom liste tegner ingenting. */
function NoteLines({ lines, testID }: { lines: string[]; testID: string }) {
  const { colors } = useTheme();
  if (lines.length === 0) return null;
  return (
    <View style={styles.noteBox} testID={testID}>
      {lines.map((line) => (
        <Text key={line} style={[styles.note13, { color: colors.text }]}>
          {line}
        </Text>
      ))}
    </View>
  );
}

/** Seksjonsoverskrift: liten etikett, 20 pt inn. */
function SectionHeading({
  text,
  color,
  below,
  above = 12,
}: {
  text: string;
  color: string;
  below: number;
  above?: number;
}) {
  return (
    <View style={[styles.sectionBox, { paddingTop: above, paddingBottom: below }]}>
      <Text style={[styles.section, { color }]} accessibilityRole="header">
        {text}
      </Text>
    </View>
  );
}

/** En match uten `label` kommer fra en eldre server: da nevnes den ikke. */
function roundMatchLines({ roundMatches, players }: GameBundle): string[] {
  const matches = roundMatches?.matches ?? [];
  const sides = (match: RoundCardMatch) =>
    matchSides(
      match.players.map((p) => ({ user_id: p.userId, team_number: p.team, users: players.find((row) => row.userId === p.userId) ?? null })),
    );
  return matchesFinishLines({
    playing: matches.filter((match) => match.status === 'active').length,
    neverStarted: matches.flatMap((match) =>
      losesItsPointsAtFinish(match) && match.label !== undefined ? [matchTitle(match.label, sides(match), CUP_TEXT.mot)] : [],
    ),
  });
}

/** #3199: arrangøren avslutter en ball hen ikke spiller i. Da er sluttspillet siden som viser matchene. */
const endsInKnockout = ({ game, players }: GameBundle, userId: string | null) =>
  knockoutBallOf(game.modeConfig) !== null && !players.some((player) => player.userId === userId);

/**
 * Bekreft-steget (#2578): det som lagres, det som skjer etterpå, og hvem som
 * kan åpne runden igjen. Ingenting skrives før «Ja, avslutt runden».
 */
function ConfirmStep({
  notes,
  resultsStand,
  inCup,
  groupCard,
  matchLines,
  nextPage,
  resultText,
  rows,
  isAdmin,
  busy,
  queueBlocked,
  syncingLabel,
  notice,
  onConfirm,
  onCancel,
}: {
  /** #3209: det avslutningen koster i Byttelag. */
  notes: string[];
  /** Resultatene er de samme etterpå. */
  resultsStand: boolean;
  inCup: boolean;
  /** #3174: rundekortet til en cupgruppe. Resultatet er cupens. */
  groupCard: boolean;
  /** #3174: hva som skjer med matchene på rundekortet. */
  matchLines: string[];
  /** Siden arrangøren kommer til. `null`: vi vet det ikke ennå, og sier det ikke. */
  nextPage: string | null;
  resultText: string;
  rows: { key: string; label: string; value: string }[];
  isAdmin: boolean;
  busy: boolean;
  /** K11-2a: et slag i køen for runden holder bekreftelsen igjen. */
  queueBlocked: boolean;
  /** «Synker slag …» mens noe venter; `null` ellers. */
  syncingLabel: string | null;
  notice: string | null;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  const { colors } = useTheme();
  const wrap = useWrappingRow();
  const saved = [
    { key: 'result', label: END_GAME_TEXT.resultLabel, value: resultText },
    ...rows,
  ];
  const next = [
    resultsStand ? END_GAME_TEXT.nextLocked : END_GAME_TEXT.nextLockedOnly,
    ...matchLines,
    // En ball i et sluttspill er aldri et rundekort.
    ...(groupCard || !nextPage ? [] : [nextPage]),
    ...(groupCard && inCup ? [END_GAME_TEXT.nextCup] : []),
    // Uten cup har rundekortet verken tavle eller resultatvarsel.
    ...(inCup ? [END_GAME_TEXT.nextNotifiedCup] : groupCard ? [] : [END_GAME_TEXT.nextNotified]),
  ];
  return (
    <View style={[styles.fill, { backgroundColor: colors.bg }]} testID="end-game-confirm">
      <BottomBarLayout
        notice={notice}
        gap={4}
        bar={
          <>
            {notice ? (
              <Text style={[styles.notice, { color: colors.danger }]} testID="end-game-notice">
                {notice}
              </Text>
            ) : null}
            <Tap
              style={[styles.submit, { backgroundColor: colors.primary }, queueBlocked && { opacity: 0.45 }]}
              disabled={busy || queueBlocked}
              accessibilityRole="button"
              accessibilityState={{ disabled: busy || queueBlocked }}
              testID="end-game-confirm-submit"
              onPress={onConfirm}
            >
              <Text style={[styles.submitText, { color: colors.onPrimary }]}>
                {busy ? END_GAME_TEXT.submitBusy : (syncingLabel ?? END_GAME_TEXT.confirmCta)}
              </Text>
            </Tap>
            <Tap
              style={styles.cancel}
              disabled={busy}
              accessibilityRole="button"
              accessibilityState={{ disabled: busy }}
              testID="end-game-confirm-cancel"
              onPress={onCancel}
            >
              <Text style={[styles.pillText15, { color: colors.primary }]}>
                {END_GAME_TEXT.cancel}
              </Text>
            </Tap>
          </>
        }
      >
        <TitleBlock title={END_GAME_TEXT.confirmTitle} subtitle={END_GAME_TEXT.confirmLead} confirm />
        <NoteLines lines={notes} testID="end-game-confirm-notes" />

        <SectionHeading text={END_GAME_TEXT.savedHeading} color={colors.muted} above={18} below={8} />
        <Card style={styles.listCard}>
          {saved.map((row, index) => (
            <View
              key={row.key}
              style={[
                styles.savedRow,
                wrap.row,
                wrap.row && styles.savedRowWrapped,
                // Tegningens rad er 50 pluss streken under (content-box).
                index < saved.length - 1 && {
                  minHeight: 51,
                  borderBottomWidth: 1,
                  borderBottomColor: colors.divider,
                },
              ]}
              testID={`end-game-saved-${row.key}`}
            >
              <Text style={[styles.savedLabel, wrap.text, { color: colors.muted }]}>{row.label}</Text>
              <Text style={[styles.savedValue, wrap.row && styles.savedValueWrapped, { color: colors.text }]}>{row.value}</Text>
            </View>
          ))}
        </Card>

        <SectionHeading text={END_GAME_TEXT.nextHeading} color={colors.muted} above={18} below={8} />
        <Card style={styles.listCard}>
          {next.map((line, index) => (
            <View
              key={line}
              style={[
                styles.stepRow,
                index < next.length - 1 && {
                  borderBottomWidth: 1,
                  borderBottomColor: colors.divider,
                },
              ]}
            >
              <View
                style={[styles.stepNumber, { borderColor: colors.primary }]}
                accessibilityElementsHidden
                importantForAccessibility="no-hide-descendants"
              >
                <Text maxFontSizeMultiplier={DISC_TEXT_CAP} style={[styles.stepDigit, { color: colors.primary }]}>{index + 1}</Text>
              </View>
              <Text style={[styles.stepText, { color: colors.text }]}>{line}</Text>
            </View>
          ))}
        </Card>

        <View style={[styles.lock, { backgroundColor: colors.scoreOver1Bg }]}>
          <LaasIcon color={colors.scoreOver1Fg} size={18} strokeWidth={2} />
          <Text style={[styles.lockText, { color: colors.text }]} testID="end-game-reopen">
            {reopenNote(isAdmin)}
          </Text>
        </View>
      </BottomBarLayout>
    </View>
  );
}

/**
 * Spør purreruta. Svaret går til `onAnswer`, og `ask` spør en gang til. `lookedAgain`
 * øker når siden henter runden på nytt; da spørres det også her. Feiler det, står det
 * forrige svaret: ingen har trykket, og neste forsøk kommer av seg selv.
 */
function useReminderPreview(
  gameId: string,
  lookedAgain: number,
  onAnswer: (result: ReminderPreview) => void,
): () => Promise<void> {
  // Bare det siste svaret gjelder: en henting kan starte mens en annen er ute.
  const asked = useRef(0);

  // `.catch` fanger det datalaget ikke forutså: en skjerm som bare ble stående
  // tom ville vært den stille feilen guardrailen finnes for.
  const fetchAnswer = useCallback(async (keepOnFailure: boolean) => {
    const mine = ++asked.current;
    const result = await fetchReminderPreview(gameId).catch(
      (): ReminderPreview => ({ ok: false, reason: 'remind_failed' }),
    );
    if (mine === asked.current && (result.ok || !keepOnFailure)) onAnswer(result);
  }, [onAnswer, gameId]);
  const ask = useCallback(() => fetchAnswer(false), [fetchAnswer]);

  // Det første svaret hentes ved fokus, også når feltet kommer til midt i ventingen.
  const seen = useRef(lookedAgain);
  useEffect(() => {
    if (seen.current === lookedAgain) return;
    seen.current = lookedAgain;
    void fetchAnswer(true);
  }, [lookedAgain, fetchAnswer]);

  // Ved hvert fokus, og når appen eller nettet kommer tilbake: arrangøren ber
  // noen åpne Tørny, og da skal tallet følge med. Ved blur forkastes svaret.
  useFocusEffect(
    useCallback(() => {
      void ask();
      return () => {
        asked.current += 1;
      };
    }, [ask]),
  );
  useOnResume(ask);
  return ask;
}

/** Hulltallene når alle har levert, og purrefeltet ikke står. Feiler lesingen, sies ingenting nytt. */
function CardHoles({
  gameId,
  lookedAgain,
  onHoles,
}: {
  gameId: string;
  lookedAgain: number;
  onHoles: (holes: HoleCounts | null) => void;
}) {
  useReminderPreview(
    gameId,
    lookedAgain,
    useCallback((result) => result.ok && onHoles(result.holes ?? null), [onHoles]),
  );
  return null;
}

/**
 * Purreknappen og alt som hører til den (#1889).
 *
 * **Egen komponent, ikke en gren i skjermen.** Den eier en effekt og tre
 * tilstander, og monteres bare når det faktisk mangler kort — som en gren
 * ville betydd at GET-en gikk av gårde også for runder der alle har levert,
 * eller at hooks-rekkefølgen i skjermen ble avhengig av bundelen.
 *
 * **Tallene kommer fra serveren, aldri fra lista på skjermen.** Lista er
 * «mangler kort», mens `targets` er «ferdig UTEN å ha levert» — bare den
 * siste kan purres (`selectDeliveryReminderTargets`). Hvorfor resten ikke kan
 * purres, teller serveren også, per grunn (#1933). Skjermen regnet før
 * differansen selv og kalte alle «ikke ferdig», også en gjest som var det.
 */
function ReminderPanel({
  gameId,
  lookedAgain,
  lookAgain,
  onHoles,
  withdrawalSupported,
}: {
  gameId: string;
  withdrawalSupported: boolean;
  lookedAgain: number;
  /** Henter runden og purretallet på nytt. */
  lookAgain: () => Promise<void>;
  /** Hulltallene fra samme svar, til radene over. Kalles ikke når spørringen feiler, så de siste står. */
  onHoles: (holes: HoleCounts | null) => void;
}) {
  const { colors } = useTheme();
  const [preview, setPreview] = useState<{
    targets: number;
    unremindable: UnremindableCounts | null;
    lastRemindedAt: string | null;
  } | null>(null);
  const [busy, setBusy] = useState(false);
  const reminding = useRef(false);
  const [notice, setNotice] = useState<string | null>(null);
  // Hver sin: en ny henting skal ikke viske ut at purringen feilet.
  const [askProblem, setAskProblem] = useState<string | null>(null);
  const [sendProblem, setSendProblem] = useState<string | null>(null);
  const problem = sendProblem ?? askProblem;

  /**
   * Ta imot et GET-svar.
   *
   * Uten et tall vet vi ikke hvem knappen ville truffet, så den vises ikke —
   * setningen står i stedet. En tom plass ville sett ut som «ingen å purre»,
   * som er et helt annet svar enn «vi fikk ikke spurt».
   */
  const applyPreview = useCallback((result: ReminderPreview) => {
    if (result.ok) {
      onHoles(result.holes ?? null);
      setPreview({
        targets: result.targets,
        // Står hulltallene på radene, sier de det «har ikke ført alle hullene» sa.
        unremindable:
          result.holes && result.unremindable
            ? { ...result.unremindable, unfinished: 0 }
            : result.unremindable,
        lastRemindedAt: result.lastRemindedAt,
      });
      setAskProblem(null);
      return;
    }
    setPreview(null);
    setAskProblem(describeReminderPreviewFailure(result.reason));
  }, [onHoles]);

  const ask = useReminderPreview(gameId, lookedAgain, applyPreview);

  /**
   * Purr, og hent antallet på nytt etterpå.
   *
   * Den andre GET-en er ikke pynt: «Sist purret kl. …» ER guardrailen mot en
   * dobbeltpurring (eieren valgte bort en sperre), og en linje som ikke
   * oppdaterte seg etter trykket ville vært verre enn ingen linje.
   */
  const remind = useCallback(async () => {
    // A double tap sends one reminder, not two mails to each player.
    if (reminding.current) return;
    reminding.current = true;
    setBusy(true);
    setNotice(null);
    setSendProblem(null);
    try {
      const result = await sendReminder(gameId);
      if (result.ok && result.reminded === 0) {
        // Ingen fikk varsel: de som sto der, har levert siden siden ble hentet.
        await lookAgain();
        return;
      }
      if (result.ok) {
        setNotice(REMIND_DONE_NOTE);
        await ask();
        return;
      }
      setSendProblem(describeReminderFailure(result.reason));
    } catch {
      setSendProblem(describeReminderFailure('network'));
    } finally {
      reminding.current = false;
      setBusy(false);
    }
  }, [ask, gameId, lookAgain]);

  // Uten grunn-tallene (`null`) står ingen setning: å gjette en grunn var
  // nettopp feilen (#1933).
  const sentences = preview
    ? reminderNote(
        preview.unremindable ? unremindableNotes(preview.unremindable, withdrawalSupported) : [],
        formatClock(preview.lastRemindedAt),
      )
    : [];
  const clockLast = preview?.lastRemindedAt ? sentences.length - 1 : -1;

  return (
    <View style={styles.reminder} testID="end-game-reminder">
      {preview !== null && preview.targets > 0 ? (
        <Tap
          style={[styles.outlinePill, { borderColor: colors.primary }, busy && styles.buttonOff]}
          disabled={busy}
          accessibilityRole="button"
          accessibilityState={{ disabled: busy }}
          testID="end-game-remind"
          onPress={() => void remind()}
        >
          <Text style={[styles.pillText15, { color: colors.primary }]}>
            {busy ? REMIND_BUSY_LABEL : remindLabel(preview.targets)}
          </Text>
        </Tap>
      ) : null}

      {sentences.length > 0 ? (
        <View style={styles.reminderNoteBox}>
          <Text style={[styles.hint12, { color: colors.muted }]} testID="end-game-reminder-note">
            {sentences.map((sentence, index) => (
              // Klokka med `tabular-nums`, som i tegningen.
              <Text key={sentence} style={index === clockLast ? styles.num : undefined}>
                {index > 0 ? ' ' : ''}
                {sentence}
              </Text>
            ))}
          </Text>
        </View>
      ) : null}

      {notice ? (
        <View style={styles.reminderNoteBox}>
          <Text style={[styles.hint12, { color: colors.muted }]} testID="end-game-reminder-done">
            {notice}
          </Text>
        </View>
      ) : null}

      {problem ? (
        <View style={styles.reminderNoteBox}>
          <NoticeText
            // Tallet hentes når siden åpner og når appen våkner. Bare purringen er et trykk.
            still={sendProblem === null}
            style={[styles.notice, { color: colors.danger }]}
            testID="end-game-reminder-error"
          >
            {problem}
          </NoticeText>
        </View>
      ) : null}
    </View>
  );
}

/**
 * «Levert · godkjent», «Levert av Ola», «Ikke levert», … — én linje per
 * spiller. #2200: «Levert av …» når en annen leverte kortet (`submittedLabel`).
 */
function statusFor(
  player: BundlePlayer,
  requirePeerApproval: boolean,
  players: readonly BundlePlayer[],
): string {
  if (player.submittedAt === null) return END_GAME_TEXT.notSubmitted;
  const submitted = submittedLabel(player, players);
  if (!requirePeerApproval) return submitted;
  return player.approvedAt === null
    ? `${submitted} · ${END_GAME_TEXT.awaitingApproval}`
    : `${submitted} · ${END_GAME_TEXT.approved}`;
}

function isMissing(plan: FinishPlan, userId: string): boolean {
  return plan.missing.some((entry) => entry.player.userId === userId);
}

/**
 * Setningen for et avslag som gjelder bestemte kort, regnet av lista slik den er nå.
 * `null` når ingen av kortene står der lenger.
 */
function cardsText(
  { reason, userIds }: RefusedCards,
  plan: FinishPlan,
  acknowledged: ReadonlySet<string>,
  bundle: GameBundle,
  userId: string | null,
): string | null {
  const open =
    reason === 'not-all-submitted'
      ? plan.missing.map((entry) => entry.player.userId).filter((id) => !acknowledged.has(id))
      : plan.unapproved.map((player) => player.userId);
  const left = userIds?.length ? open.filter((id) => userIds.includes(id)) : open;
  if (left.length === 0) return null;
  return describeEndRoundFailure(
    reason,
    namesFor(bundle.players, left),
    reason === 'not-all-approved' && userId
      ? approvalHelpFor(toRoster(bundle.players), bundle.game.gameMode as GameMode, userId, left)
      : 'peer',
  );
}

/**
 * Navnene bak `blockedUserIds` — datalaget kjenner bare id-er. En id uten rad
 * får `displayName` sin plassholder.
 */
function namesFor(
  players: readonly BundlePlayer[],
  userIds: readonly string[] | undefined,
): string[] {
  if (!userIds) return [];
  return userIds.map((id) =>
    displayName(
      players.find((candidate) => candidate.userId === id) ?? { name: null, nickname: null },
    ),
  );
}

/**
 * Avkryssing, som i tegningen: firkant med grønn hake, gullkant på 2 når den er
 * huket av. Hele raden er tap-flaten (56 høy). Hva avkryssingen gjør, står
 * under navnet, og hinten står én gang under lista.
 */
function CheckRow({
  label,
  action,
  checked,
  disabled,
  testID,
  onPress,
}: {
  label: string;
  action: string;
  checked: boolean;
  disabled: boolean;
  testID: string;
  onPress: () => void;
}) {
  const { colors } = useTheme();
  return (
    <Tap
      testID={testID}
      accessibilityRole="checkbox"
      accessibilityState={{ checked, disabled }}
      disabled={disabled}
      onPress={onPress}
      style={[
        styles.checkRow,
        checked
          ? { borderWidth: 2, borderColor: colors.accent, paddingVertical: 7, paddingHorizontal: 13 }
          : { borderWidth: 1, borderColor: colors.border },
        { backgroundColor: colors.surface },
      ]}
    >
      <View
        style={[
          styles.box,
          checked
            ? { backgroundColor: colors.primary }
            : { borderWidth: 1.5, borderColor: colors.primary },
        ]}
      >
        {checked ? <HakeIcon color={colors.onPrimary} size={14} strokeWidth={3} /> : null}
      </View>
      <View style={styles.grow}>
        <Text style={[styles.name15, { color: colors.text }]}>{label}</Text>
        <Text style={[styles.sub12, { color: colors.muted }]}>{action}</Text>
      </View>
    </Tap>
  );
}

// Linjeboksene er nettleserens (`interLine`/`fraunces`): `normal` for Inter er
// 12 på 10 pt, 15 på 12, 16 på 13, 17 på 14, 19 på 15 og 20 på 16. Tekst med
// `line-height` i tegningen har den ganget ut (1,4 og 1,45).
const NAME_15 = interLine(15, 19);
const SUB_12 = interLine(12, 15);
const SLOT_WINNER = fraunces(600, 19);

/**
 * Linja på arrangørens egen rad i ventelista: hvorfor det ikke står en knapp
 * (#1891, #2200), eller at markøren godkjenner kortet (#2661).
 */
function OwnCardLine({
  state,
  color,
}: {
  state: ReturnType<typeof ownCardApproval>;
  color: string;
}) {
  const [testID, text] =
    state === 'own_card_no_peer'
      ? ['end-game-own-card-no-peer', END_GAME_TEXT.ownCardNoPeer]
      : state === 'card_awaits_marker'
        ? ['end-game-own-card-awaits-marker', END_GAME_TEXT.ownCardAwaitsMarker]
        : ['end-game-own-card-needs-peer', END_GAME_TEXT.ownCardNeedsPeer];
  return (
    <Text style={[styles.sub13, { color }]} testID={testID}>
      {text}
    </Text>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  grow: { flexGrow: 1, flexShrink: 1 },
  num: { fontVariant: ['tabular-nums'] },
  scroll: { flexGrow: 1 },
  title: { paddingTop: 2, paddingHorizontal: 20 },
  titleConfirm: { paddingTop: 6, paddingHorizontal: 20 },
  card: { marginHorizontal: 16, borderWidth: 1, borderRadius: 16 },
  stateCard: { marginTop: 12, padding: 14, gap: 8 },
  body14: { ...interLine(14, 19.6, { multiline: true }), fontFamily: FONTS.sans },
  sectionBox: { paddingHorizontal: 20 },
  section: {
    ...interLine(12, 15),
    fontFamily: FONTS.sansSemiBold,
  },
  stack: { marginHorizontal: 16, gap: 8 },

  // Fremdriftskortet.
  progress: { marginTop: 12, paddingVertical: 12, paddingHorizontal: 14, gap: 6 },
  // #2580: arrangørens utslagslinjer står som kortene, 16 pt fra kanten og 12 over.
  teeShotNotice: { marginTop: 12, marginHorizontal: 16 },
  // Tallet står på samme grunnlinje som etiketten: Fraunces 22 har grunnlinja
  // 22 ned i sin 28-boks, Inter 13 har den 13 ned, altså 9 lavere.
  progressHead: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start' },
  progressLabel: {
    ...interLine(13, 16),
    fontFamily: FONTS.sansMedium,
    marginTop: 9 + interLine(13, 16).marginTop,
  },
  progressCount: { ...fraunces(600, 22), fontVariant: ['tabular-nums'] },
  progressTotal: {
    fontFamily: fraunces(500, 14).fontFamily,
    fontSize: 14,
  },
  track: { height: 8, borderRadius: 999 },
  progressLine: { ...interLine(12, 15), fontFamily: FONTS.sans, fontVariant: ['tabular-nums'] },
  outlinePill: {
    minHeight: TAP,
    borderRadius: PILL,
    borderWidth: 1,
    paddingHorizontal: 16,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
  },
  deliveriesButton: { alignSelf: 'flex-start' },
  deliveriesButtonGap: { marginTop: 2 },
  pillText14: { ...interLine(14, 17), fontFamily: FONTS.sansSemiBold },
  // Ved siden av et ikon: teksten går over to linjer før raden blir bredere enn knappen.
  beside: { flexShrink: 1 },
  pillText15: { ...interLine(15, 19), fontFamily: FONTS.sansSemiBold, textAlign: 'center' },
  deliveries: { marginTop: 4 },
  deliveryRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: 12,
    minHeight: TAP,
    borderTopWidth: 1,
  },
  // Med stor skrift står «Levert …» under navnet, så ingen av dem deles midt i et ord.
  deliveryRowStacked: { flexDirection: 'column', alignItems: 'flex-start', gap: 2, paddingVertical: 8 },
  deliveryStatusStacked: { textAlign: 'left' },
  deliveryName: { ...interLine(14, 17), fontFamily: FONTS.sans, flexShrink: 1 },
  deliveryStatus: { ...interLine(12, 15), fontFamily: FONTS.sans, textAlign: 'right', flexShrink: 1 },

  // Det sterke kortet.
  strong: {
    marginTop: 14,
    marginHorizontal: 16,
    borderRadius: 18,
    padding: 16,
    gap: 8,
  },
  strongKickerRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  strongKicker: {
    flexShrink: 1,
    ...interLine(12, 15),
    fontFamily: FONTS.sansSemiBold,
  },
  strongCount: { ...fraunces(500, 26, 31.2, { multiline: true }), fontVariant: ['tabular-nums'] },
  strongBody: { ...interLine(14, 20.3, { multiline: true }), fontFamily: FONTS.sans },

  // Godkjenningskortene.
  // `stack` står alt 16 inn fra kanten; kortet skal ikke legge til sine egne 16.
  approveCard: {
    marginHorizontal: 0,
    paddingTop: 10,
    paddingRight: 12,
    paddingBottom: 12,
    paddingLeft: 14,
    gap: 8,
  },
  approveHead: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  dot: { width: 10, height: 10, borderRadius: 999, flexShrink: 0 },
  name15: { ...NAME_15, fontFamily: FONTS.sansSemiBold },
  sub12: { ...SUB_12, fontFamily: FONTS.sans, marginTop: 2 + SUB_12.marginTop },
  sub13: { ...interLine(13, 18.2, { multiline: true }), fontFamily: FONTS.sans },
  noteBox: { paddingTop: 8, paddingHorizontal: 20 },
  note13: { ...interLine(13, 18.2, { multiline: true }), fontFamily: FONTS.sans },

  // Mangler kort.
  introBox: { paddingHorizontal: 20, paddingBottom: 8 },
  intro13: { ...interLine(13, 16, { multiline: true }), fontFamily: FONTS.sans },
  checkRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    minHeight: 56,
    paddingVertical: 8,
    paddingHorizontal: 14,
    borderRadius: 12,
  },
  box: {
    width: 24,
    height: 24,
    borderRadius: 6,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  ownHintBox: { paddingTop: 6, paddingHorizontal: 4 },
  hintBox: { paddingTop: 6, paddingHorizontal: 20 },
  hint12: { ...interLine(12, 16.8, { multiline: true }), fontFamily: FONTS.sans },
  actionBox: { marginTop: 8, marginHorizontal: 16, gap: 4 },
  reminder: { marginTop: 8, marginHorizontal: 16, gap: 4 },
  reminderNoteBox: { paddingHorizontal: 4 },
  buttonOff: { opacity: 0.4 },
  notice: { ...interLine(14, 19.6, { multiline: true }), fontFamily: FONTS.sans },

  // Kår vinnerne.
  awardIntroBox: { paddingHorizontal: 20, paddingBottom: 10 },
  listCard: { overflow: 'hidden' },
  slotRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    minHeight: 64,
    paddingVertical: 10,
    paddingHorizontal: 14,
  },
  slotLabel: { ...SUB_12, fontFamily: FONTS.sansMedium },
  slotWinner: { ...SLOT_WINNER, marginTop: 2 + SLOT_WINNER.marginTop },

  // Bunnlinja.
  bar: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    borderTopWidth: 1,
    paddingTop: 12,
    paddingHorizontal: 16,
  },
  barInPage: { position: 'relative', marginTop: 16 },
  submit: {
    minHeight: 52,
    paddingVertical: 8,
    paddingHorizontal: 16,
    borderRadius: PILL,
    alignItems: 'center',
    justifyContent: 'center',
  },
  submitText: { ...interLine(16, 20), fontFamily: FONTS.sansSemiBold, textAlign: 'center' },
  barHint: {
    ...interLine(12, 16.8, { multiline: true }),
    fontFamily: FONTS.sans,
    textAlign: 'center',
  },
  cancel: { minHeight: TAP, paddingVertical: 8, borderRadius: PILL, alignItems: 'center', justifyContent: 'center' },

  // Bekreft-steget.
  savedRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: 12,
    minHeight: 50,
    paddingHorizontal: 14,
  },
  // Stor skrift: navnet står under ordet, med luft til streken.
  savedRowWrapped: { rowGap: 2, paddingVertical: 10 },
  savedValueWrapped: { textAlign: 'left' },
  savedLabel: { ...interLine(14, 17), fontFamily: FONTS.sans },
  savedValue: {
    ...interLine(15, 19, { multiline: true }),
    fontFamily: FONTS.sansSemiBold,
    textAlign: 'right',
    flexShrink: 1,
  },
  stepRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 12,
    paddingVertical: 12,
    paddingHorizontal: 14,
  },
  stepNumber: {
    width: 26,
    height: 26,
    borderRadius: 999,
    borderWidth: 1.5,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  stepDigit: { ...fraunces(600, 14) },
  stepText: {
    ...interLine(14, 20.3, { multiline: true }),
    fontFamily: FONTS.sans,
    flexShrink: 1,
    marginTop: 3 + interLine(14, 20.3, { multiline: true }).marginTop,
  },
  lock: {
    marginTop: 12,
    marginHorizontal: 16,
    paddingVertical: 12,
    paddingHorizontal: 14,
    borderRadius: 14,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  lockText: { ...interLine(14, 19.6, { multiline: true }), fontFamily: FONTS.sans, flexShrink: 1 },
});
