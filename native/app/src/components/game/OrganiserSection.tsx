// native/app/src/components/game/OrganiserSection.tsx
// Native N6b (#1855): arrangørens del av spill-hjem — rosteret før start, og
// frafall etter.
//
// #2220: og gjenåpning av leverte kort. «Åpne for redigering» står på hvert
// levert kort i en aktiv runde, også arrangørens eget, som på nettsidens
// `/spillere`. Det er eneste angrevei etter levering når runden ikke krever
// godkjenning.
//
// **Arrangør = `games.created_by`.** Ingen admin-flagg noe sted i appen.
// Sekretariatets overstyringer bor på nettsiden; appen er arrangør-flaten.
//
// **Reglene er delte, monteringen er lokal.** Om formatet har lag i det hele
// tatt svarer `modeRequiresTeamNumber`, og om noen MANGLER lag svarer
// `needsTeamAssignment`; flight-tvillingene er `eligibleForFlightAssignment`
// (bare solo-formater, ikke wolf, #2290) og `needsFlightAssignment`; om
// formatet kjenner frafall svarer
// `supportsWithdrawal`. Ingen av spørsmålene besvares på nytt her, og selve
// skrivingene ligger i `data/rosterActions.ts`: RLS er porten for de direkte
// skrivingene, og ruta på serveren for «legg til» og «åpne kortet igjen» (#2215).
//
// #1875: at «har» og «mangler» er to spørsmål er hele poenget med Juster-
// modusen — se gatingen nede i komponenten.
//
// **Tema-bevisst via `useTheme()` (#1833).** Layout ligger i det statiske arket
// nederst, fargene hentes fra paletten — appens ene mønster. (Seksjonen sto en
// stund på den statiske lys-paletten mens spill-stacken var lys; den ventingen
// er over.)
//
// ⚠️ **Arrangørens EGEN rad kan appen ikke SKRIVE frafall på (#1868/#1917).**
// `guard_game_players_self_update` vakt (c) (0147, uendret i 0168) slipper bare
// service-role og `is_admin()` forbi på `withdrawn_at` på egen rad, og appen
// skriver alltid under RLS. Lag og flight åpnet 0168, og fram til #1917 sto det
// en note der trekk-knappen skulle vært. Nå står knappen, og den går via
// `/api/games/[id]/withdraw-self` — én rute, samme kjerne som nettsiden, og
// vakta står urørt.
import { useCallback, useEffect, useRef, useState } from 'react';
import { useFocusEffect } from '@react-navigation/native';
import {
  ActivityIndicator,
  Alert,
  Keyboard,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { useSearchToTop } from '../KeyboardInset';
import { Tap } from '../Tap';
import {
  eligibleForFlightAssignment,
  needsFlightAssignment,
} from '../../../../../lib/games/flightScope';
import { guestOnlyGroups } from '../../../../../lib/games/guestOnlyRoster';
import { offeredFlightNumbers } from '../../../../../lib/games/startlist';
import { startsWithoutRound } from '../../../../../lib/games/startsWithoutRound';
import {
  expectedTeamSize,
  modeRequiresTeamNumber,
  needsTeamAssignment,
  offeredTeamNumbers,
  type TeamPlayer,
} from '../../../../../lib/games/teamScope';
import {
  cardModeOf,
  sharesBallOnSomeHole,
  supportsWithdrawal,
  type GameMode,
} from '../../../../../lib/scoring/modes/types';
import { ChevronIcon, PlussIcon } from '../icons/Icons';
import { FinishDoorView } from '../FinishDoorView';
import { WebLinkButton } from '../WebLinkButton';
import { useEarlierGuests } from '../create/EarlierGuests';
import { GuestForm } from '../create/GuestForm';
import { useTypedGuest } from '../create/useTypedGuest';
import { teeAvailabilityOf, teeChoiceFromDb } from '../../../../../lib/games/teeChoice';
import { clampGenderToTee } from '../../../../../lib/games/clampGenderToTee';
import { PlayerTeeSigns, playerTeeOf } from '../create/TeeSign';
import { TeeDot } from '../create/TeeDot';
import { teeDotColor } from '../../../../../lib/courses/teeColors';
import { finishDoorOf, type FinishDoor } from '../../lib/finishDoor';
import { startStateOf } from '../../lib/startState';
import { NO_START_TEXT, OPEN_ROUND_LABEL } from '../../lib/waitingRoom';
import { teamNameOf } from '../../lib/teamDisplay';
import { cardModeFor } from '../../lib/teamPlay';
import { CATEGORY_TEXT, TEAMS_TEXT } from '../../lib/teamsCopy';
import { teeAvailability } from '../../lib/teeChoice';
import { PaymentOverview } from './PaymentOverview';
import { useUnsentInviteEmail } from './useUnsentInviteEmail';
import { fetchCourseTees, fetchRosterCandidates, type RosterCandidate, type TeeOption } from '../../data/createGame';
import { inviteToGame } from '../../data/inviteToGame';
import { addGuestRows, type CreatedGuest } from '../../data/guests';
import { toTeeBoxRatings } from '../../data/startBlock';
import { effectiveTee } from '../../lib/effectiveTee';
import type { BundlePlayer, GameBundle } from '../../data/gameBundle';
import {
  addPlayerToGame,
  removePlayerFromGame,
  reopenScorecard,
  setPlayerFlight,
  setPlayerTeam,
  setPlayerTee,
  setPlayerTeeGender,
  undoWithdrawPlayer,
  withdrawPlayer,
  type RosterActionResult,
} from '../../data/rosterActions';
import { startRoundNow } from '../../data/startGame';
import { withdrawSelf } from '../../data/withdrawSelf';
import type { LocalScore } from '../../data/db';
import { mixedRoundWithdrawText } from '../../lib/mixedRoundWithdraw';
import { undoWithdrawOpen } from '../../../../../lib/games/softWithdrawRule';
import { displayName } from '../../lib/display';
import { describeAddGuestRowsFailure, GUEST_FORM, guestGroupsNote } from '../../lib/guestCopy';
import { queueGuardText, queueSyncingLabel } from '../../lib/teeShotsCopy';
import { useNotice } from '../../lib/useNotice';
import { isQueueBlocked, useQueueGate } from '../../lib/useQueueGate';
import { scoresGameId } from '../../lib/segmentRound';
import {
  describeInviteFailure,
  describeInviteSuccess,
  describeRosterFailure,
  describeSelfWithdrawFailure,
  describeStartRefusal,
  ADD_PLAYER,
  INVITE_BY_EMAIL,
  REOPEN_SCORECARD,
  reopenConfirmBody,
  reopenedText,
  ROSTER_FAILURE_STATUS,
  START_ALONE_TEXT,
  START_MATCH_CONFIRM,
  START_ROUND_CONFIRM,
  startedText,
  WITHDRAW_SELF,
} from '../../lib/rosterCopy';
import { FONTS, PILL, TAP, useTheme } from '../../theme';
import { NoticeText } from '../NoticeText';

/** `game_players`-formen de delte lag-/flight-reglene leser. */
function toTeamPlayers(players: readonly BundlePlayer[]): TeamPlayer[] {
  return players.map((p) => ({
    user_id: p.userId,
    team_number: p.teamNumber,
    flight_number: p.flightNumber,
    withdrawn_at: p.withdrawnAt,
  }));
}

/**
 * Spillerne i en fast rekkefølge: navn, så id.
 *
 * #3097 punkt 7: spørringen i `fetchGameBundle` har ingen `ORDER BY`, så
 * Postgres svarer i den fysiske rekkefølgen, og en oppdatert rad får en ny
 * plass i den. Uten dette flyttet spilleren seg i lista etter «Endre tee», og
 * linja arrangøren hadde åpen, havnet et annet sted.
 */
function inStableOrder(players: readonly BundlePlayer[]): BundlePlayer[] {
  return [...players].sort(
    (a, b) =>
      displayName(a).localeCompare(displayName(b), 'nb') || a.userId.localeCompare(b.userId),
  );
}

/** Bekreft før en skriving som er vanskelig å angre. */
function confirmThen(
  title: string,
  message: string,
  confirmLabel: string,
  onConfirm: () => void,
): void {
  Alert.alert(title, message, [
    { text: 'Avbryt', style: 'cancel' },
    { text: confirmLabel, style: 'destructive', onPress: onConfirm },
  ]);
}

/** Runden er startet eller ferdig: her kan ingen legges til. */
const STARTED = ['active', 'finished'];

export function OrganiserSection({
  bundle,
  scores = null,
  userId,
  onChanged,
  onFinish,
  finishOnTicket = false,
  onOpenPayments,
  onOpenRound,
}: {
  bundle: GameBundle;
  /** Slagene på telefonen, til trekk-dialogene i Byttelag (#3209). */
  scores?: readonly LocalScore[] | null;
  userId: string;
  /** Hent bundelen på nytt. Kalles etter HVER skriving, også de som feilet. */
  onChanged: () => void | Promise<void>;
  /**
   * Åpne avslutt-flaten (N6c, #1856).
   *
   * Sendes inn i stedet for at seksjonen navigerer selv: den kjenner ingen
   * ruter i dag, og avslutningen skal ikke være grunnen til at den begynner.
   * #3174: en match som leser en runde, avsluttes der `finishDoorOf` sier.
   */
  onFinish: (door: FinishDoor) => void;
  /** #3174: knappen står på billetten. Da står den ikke her også. */
  finishOnTicket?: boolean;
  /** #2749: åpne «Hvem har betalt?». Sendes inn av samme grunn som `onFinish`. */
  onOpenPayments: () => void;
  /** #3174: åpne runden matchen leser. */
  onOpenRound?: (roundId: string) => void;
}) {
  const { ref: searchBox, onFocus: searchFocus, onBlur: searchBlur } = useSearchToTop();
  const { colors, ui } = useTheme();
  const [notice, setNotice] = useNotice(bundle.game.status);
  // Linja er et svar på trykket. Matchene kan være startet når arrangøren kommer tilbake (#3174).
  useFocusEffect(useCallback(() => () => setNotice(null), [setNotice]));
  // #3174: `null` når startknappen kan virke.
  const startState = startStateOf(bundle);
  const canStart = bundle.game.status === 'scheduled' && !startState;
  const alone = startsWithoutRound({ canStart, sourceGameId: bundle.game.sourceGameId, roundStatus: bundle.sourceRound?.status });
  const isMatch = alone !== null;
  const startConfirm = isMatch ? START_MATCH_CONFIRM : START_ROUND_CONFIRM;
  const [busy, setBusy] = useState(false);
  // `busy` er først låst når den er tegnet. Til da stopper dette det samme trykket en
  // gang til, og bare det: en annen handling skal aldri utebli uten beskjed.
  const sending = useRef(new Set<string>());
  // K11-2a (#3042): et trekk låser kort. Et slag i telefonens kø for et slikt kort
  // avvises etterpå og er tapt, så knappene venter til det er sendt. «Trekk meg»
  // venter på hele runden (`isBlockingLock`). «Trekk» på en annen spiller venter bare på den spillerens slag.
  // En avledet cup-kamp lagrer slagene under vertsspillet (`scoresGameId`).
  // Uten en slik knapp leses ikke køen (#3199).
  const canWithdraw =
    bundle.game.status === 'active' &&
    supportsWithdrawal(cardModeOf(bundle.game.gameMode as GameMode, bundle.game.modeConfig));
  const { counts: queueCountsFor, confirmClear } = useQueueGate(
    canWithdraw ? [...new Set([bundle.game.id, scoresGameId(bundle.game)])] : [],
  );
  // #3209: i Byttelag står poengene som er vunnet.
  const withdrawText = mixedRoundWithdrawText(bundle, scores);
  const [picking, setPicking] = useState(false);
  const [candidates, setCandidates] = useState<RosterCandidate[] | null>(null);
  const [candidatesFailed, setCandidatesFailed] = useState(false);
  const [search, setSearch] = useState('');
  const {
    value: inviteEmail,
    change: setInviteEmail,
    inputRef: inviteRef,
    boxRef: inviteBox,
    isStopped: inviteNotSent,
    settle: settleInvite,
  } = useUnsentInviteEmail();
  // #3097: «Legg til gjest» under lista, åpnet fra sin egen rad.
  const [guestOpen, setGuestOpen] = useState(false);
  const typedGuest = useTypedGuest();
  const earlierGuests = useEarlierGuests(guestOpen, picking);
  /**
   * Forsvinn-vaksinen (#1875).
   *
   * Settes av «Juster» — OG av hvert eneste chip-trykk. Det siste er hele
   * poenget: fyller arrangøren den siste tomme plassen, slutter de delte
   * reglene å si «mangler», og uten dette flagget ville radene forsvunnet i
   * samme bevegelse som de ble ferdig brukt. Nå står de til arrangøren selv
   * lukker dem.
   *
   * Flagget overlever `onChanged`-refetchen fordi seksjonen ikke remountes:
   * `useGameBundle.refresh` bytter ut bundle-objektet, og spill-hjem har ingen
   * `key` på seksjonen. Setter noen en key her senere, ryker vaksinen.
   */
  const [adjusting, setAdjusting] = useState(false);
  // #3097 del 1: hvilken spillerlinje som er åpen. Nøkkelen er `userId`, aldri en
  // indeks: bundelen hentes på nytt etter hver skriving, og en indeks ville pekt
  // på en annen spiller når rekkefølgen flytter seg. Seksjonen holder tilstanden
  // (som `adjusting`), så den overlever `onChanged`-refetchen.
  const [openId, setOpenId] = useState<string | null>(null);

  const { game } = bundle;

  // #3105: banens tee-er til tee-tegnet, bare før start. Best-effort: feiler
  // lesingen (uten nett), står bare kategoritegnet, som før.
  const [courseTees, setCourseTees] = useState<{ courseId: string; tees: TeeOption[] } | null>(null);
  const teesFor = game.status === 'scheduled' ? game.courseId : null;
  useEffect(() => {
    if (!teesFor) return;
    let cancelled = false;
    void fetchCourseTees(teesFor)
      .then((tees) => {
        if (!cancelled) setCourseTees({ courseId: teesFor, tees });
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [teesFor]);
  const tees = courseTees && courseTees.courseId === teesFor ? courseTees.tees : [];
  const roundTee = tees.find((t) => t.id === game.teeBoxId) ?? null;

  /**
   * Kjør én roster-skriving.
   *
   * Tastaturet lukkes først, her og i de tre under: meldingen står nederst, der
   * tastaturet ville dekket den.
   *
   * Bundelen hentes på nytt uansett utfall: et avslag betyr som regel at
   * virkeligheten har flyttet seg siden forrige henting (noen andre startet
   * runden, la til en spiller, fylte laget). Å bare vise feilen og la den
   * gamle lista stå ville latt arrangøren trykke videre på noe som ikke finnes.
   *
   * `successNotice` er kvitteringen for skrivinger som ellers ikke synes
   * (#2220): gjenåpningsknappen forsvinner når bundelen er hentet på nytt, og
   * uten en setning ville arrangøren ikke visst at noe skjedde.
   *
   * `key` er handlingen og hvem den gjelder, se `sending`.
   */
  const run = useCallback(
    async (key: string, write: () => Promise<RosterActionResult>, successNotice?: string) => {
      Keyboard.dismiss();
      if (sending.current.has(key)) return;
      sending.current.add(key);
      setBusy(true);
      setNotice(null);
      try {
        const result = await write();
        if (result.ok) setNotice(successNotice ?? null);
        else setNotice(describeRosterFailure(result.reason), ROSTER_FAILURE_STATUS[result.reason]);
      } catch {
        setNotice(describeRosterFailure('db'));
      } finally {
        await onChanged();
        sending.current.delete(key);
        setBusy(false);
      }
    },
    [onChanged, setNotice],
  );

  /**
   * «Start runden nå».
   *
   * ⚠️ `{ ok: true }` med `alreadyRunning: true` er SUKSESS (#502): cron-sweepen
   * på tee-off, nettsidens knapp eller E1-fallbacken rakk status-flippen først.
   * Runden er i gang — som er nøyaktig det arrangøren trykket for. Her finnes
   * det derfor ingen gren som viser en feilmelding for det utfallet.
   */
  const start = useCallback(async () => {
    Keyboard.dismiss();
    if (sending.current.has('start')) return;
    sending.current.add('start');
    setBusy(true);
    setNotice(null);
    try {
      const result = await startRoundNow(game.id);
      setNotice(result.ok ? startedText(isMatch, result.notStarted) : describeStartRefusal(result));
    } catch {
      setNotice(describeStartRefusal({ ok: false, reason: 'db_game' }));
    } finally {
      await onChanged();
      sending.current.delete('start');
      setBusy(false);
    }
  }, [game.id, isMatch, onChanged, setNotice]);

  /**
   * «Trekk meg» — arrangøren trekker seg selv (#1917).
   *
   * Egen `useCallback` og ikke {@link run}: den er typet til
   * `RosterActionResult`, og dette utfallet er en annen union
   * (`SelfWithdrawFailure`). Formen er `start` sin — `setBusy`/`setNotice`, og
   * `onChanged()` i `finally`, fordi bundelen er fasiten for hva skjermen skal
   * vise etterpå. Derfor leses ikke `kept` fra svaret.
   *
   * Handlingen går via en autentisert rute, ikke en skriving:
   * `guard_game_players_self_update` vakt (c) (0147/0168) nekter appen å røre
   * `withdrawn_at` på egen rad, og vakta skal stå.
   */
  const withdrawMe = useCallback(async () => {
    Keyboard.dismiss();
    setBusy(true);
    setNotice(null);
    try {
      if (!(await confirmClear())) return;
      const result = await withdrawSelf(game.id);
      if (!result.ok) {
        const locked = result.reason === 'game_locked';
        setNotice(
          describeSelfWithdrawFailure(result.reason),
          locked ? ROSTER_FAILURE_STATUS['not-active'] : undefined,
        );
      }
    } catch {
      setNotice(describeSelfWithdrawFailure('withdraw_failed'));
    } finally {
      await onChanged();
      setBusy(false);
    }
  }, [confirmClear, game.id, onChanged, setNotice]);

  /** K11-2a: arrangøren trekker en spiller, men aldri over et slag i køen for kortet. */
  const withdrawOther = useCallback(
    async (playerUserId: string) => {
      if (!(await confirmClear({ playerId: playerUserId }))) return;
      await run(`withdraw:${playerUserId}`, () => withdrawPlayer(game.id, playerUserId));
    },
    [confirmClear, game.id, run],
  );

  /**
   * «Send invitasjon» — inviter en e-postadresse inn i runden (#1919).
   *
   * Egen `useCallback` og ikke {@link run}: den er typet til
   * `RosterActionResult`, oversetter med `describeRosterFailure` og setter
   * `notice` til `null` ved suksess — altså ingen kvittering. Her ER
   * kvitteringen poenget: en invitasjon som gikk ut gir ingen synlig endring i
   * lista, så uten den ville arrangøren ikke visst om noe skjedde.
   *
   * Skjelettet er `start` sitt: `setBusy`/`setNotice`, og `onChanged()` i
   * `finally`, fordi `added`-grenen faktisk endrer rosteret.
   */
  const sendInvite = useCallback(async () => {
    Keyboard.dismiss();
    const key = `invite:${inviteEmail.trim()}`;
    if (sending.current.has(key)) return;
    sending.current.add(key);
    setBusy(true);
    setNotice(null);
    try {
      const result = await inviteToGame(game.id, inviteEmail);
      if (result.ok) {
        setNotice(describeInviteSuccess(result.kind, inviteEmail.trim()));
        setInviteEmail('');
      } else {
        setNotice(describeInviteFailure(result.reason), result.reason === 'game_locked' ? STARTED : undefined);
      }
    } catch {
      setNotice(describeInviteFailure('invite_failed'));
    } finally {
      await onChanged();
      sending.current.delete(key);
      setBusy(false);
    }
  }, [game.id, inviteEmail, onChanged, setInviteEmail, setNotice]);

  /**
   * «+ Gjest» (#3097): `GuestForm` har laget gjesten, og her skrives raden i
   * runden, uten lag og flight, som nettets `addGuestToGame`. Ruta gjør det med
   * service-role bak sine egne sjekker. Feiler den, står setningen i skjemaet,
   * og gjesten kan legges til på nytt. Bundelen hentes på nytt uansett, som
   * etter de andre skrivingene.
   */
  const addGuest = useCallback(
    async (guest: CreatedGuest, more: boolean): Promise<string | null> => {
      setBusy(true);
      setNotice(null);
      try {
        const result = await addGuestRows(game.id, [
          { userId: guest.id, teamNumber: null, flightNumber: null, tee: guest.tee },
        ]);
        if (!result.ok) {
          const text = describeAddGuestRowsFailure(result.reason, guest.name);
          // Skjemaet går bort når runden er startet, og setningen med det (#3199).
          if (result.reason === 'game_locked') setNotice(text, STARTED);
          return text;
        }
        if (!more) setGuestOpen(false);
        return null;
      } catch {
        return describeAddGuestRowsFailure('db_players');
      } finally {
        await onChanged();
        setBusy(false);
      }
    },
    [game.id, onChanged, setNotice],
  );

  const openPicker = useCallback(() => {
    setPicking(true);
    setCandidatesFailed(false);
    // Runden sendes med (#1919 del B): den er det eneste som gir klubb-grenen i
    // `roster_candidates`, og den slås kun opp når runden er din egen.
    void fetchRosterCandidates(game.id)
      .then(setCandidates)
      .catch(() => setCandidatesFailed(true));
  }, [game.id]);

  const scheduled = game.status === 'scheduled';
  const active = game.status === 'active';
  // Utkast har ingen roster å drifte, og et ferdig spill er lesevisning —
  // avslutningen er alt gjort, og gjenåpning er admin-only på nettsiden.
  // Ingen seksjon der.
  // Et avslag som sier hvorfor, står likevel (#3199).
  const noticeLine = notice ? (
    <NoticeText style={[ui.muted, styles.below]} testID="organiser-notice">
      {notice.text}
    </NoticeText>
  ) : null;
  if (!scheduled && !active) return notice?.states ? noticeLine : null;
  const selfQueue = queueCountsFor();
  const selfQueueSyncing = selfQueue != null && isQueueBlocked(selfQueue);

  const mode = game.gameMode as GameMode;
  const teamSize = expectedTeamSize(
    game.modeConfig as { team_size?: number } | null,
  );
  const teamPlayers = toTeamPlayers(bundle.players);
  const guestsInRound = bundle.players.filter((p) => p.isGuest).map(({ userId, name }) => ({ id: userId, name }));
  const activeTeamPlayers = teamPlayers.filter((p) => p.withdrawn_at == null);
  const activeCount = activeTeamPlayers.length;
  // #1875: hvilke rader formatet HAR, og hvilke det mangler noe i, er to
  // forskjellige spørsmål. Før var de ett — kontrollene var gatet på «mangler
  // noen?», så de forsvant i samme bevegelse som arrangøren fylte siste tomme
  // plass. Å rebalansere fra appen var dermed umulig, og eieren traff kanten to
  // ganger på fem minutter i tapptest.
  //
  // Nå: mangler noen, står radene framme (påkrevd arbeid — starten er blokkert).
  // Er alle fordelt, ligger de bak «Juster», og arrangøren bestemmer selv når
  // lista lukkes igjen.
  // #3174: på en cuprunde settes sidene og flightene i cupen. Bundelen sier ikke
  // om matcher leser en best ball-runde, så der gjelder det hele cupen.
  const setInCup = game.isRoundCard || game.sourceGameId != null || (mode === 'best_ball' && game.tournamentId != null);
  const teamRowsApply = scheduled && modeRequiresTeamNumber(mode, teamSize);
  const hasTeamRows = teamRowsApply && !setInCup;
  // #2290: in the team formats the flight is the team. A player there moves
  // to another team, never to another flight alone.
  const flightRowsApply =
    scheduled && eligibleForFlightAssignment(mode, teamSize, teamPlayers);
  const hasFlightRows = flightRowsApply && !setInCup;
  // #3174: samme regel og setning som på «Klar?» og på nettets Startlista.
  const guestFlights = hasFlightRows
    ? guestOnlyGroups({
        gameMode: mode,
        players: activeTeamPlayers,
        guestIds: new Set(guestsInRound.map(({ id }) => id)),
        unit: 'flight',
      })
    : null;
  const teamsMissing = hasTeamRows && needsTeamAssignment(mode, teamSize, teamPlayers);
  const flightsMissing = hasFlightRows && needsFlightAssignment(mode, teamPlayers);
  const showTeams = hasTeamRows && (teamsMissing || adjusting);
  const showFlights = hasFlightRows && (flightsMissing || adjusting);
  // Knappen finnes bare når det ikke er noe påkrevd igjen: så lenge noen mangler
  // lag eller flight, er radene der uansett, og en «Juster»-knapp ved siden av
  // ville vært en knapp uten jobb.
  const canAdjust =
    (hasTeamRows || hasFlightRows) && !teamsMissing && !flightsMissing;
  // The same numbers the web offers (one empty team or flight more, and any
  // number set on the web above that), so a choice made there shows here.
  const teamOptions = offeredTeamNumbers(
    activeCount,
    teamSize,
    activeTeamPlayers.flatMap((p) => (p.team_number == null ? [] : [p.team_number])),
  );
  const flightOptions = offeredFlightNumbers(
    activeCount,
    activeTeamPlayers.flatMap((p) => (p.flight_number == null ? [] : [p.flight_number])),
  );
  // Cup-runder avsluttes fra nettsiden: cup-flyten eier de avledede kampene og
  // demper per-spill-varslene. `finishRound` avviser dem uansett — men en knapp
  // som garantert svarer «nei» er verre enn en setning som sier hvor det gjøres.
  const isCupGame = game.tournamentId !== null;
  const finishDoor = finishDoorOf(bundle);
  const waitsForRoundId = startState === 'waits_for_round' ? game.sourceGameId : null;
  // En match som leser en runde, er i en bunt også etter at cupen er slettet
  // (`inBundle` på serveren): ingen legges til eller fjernes på den alene.
  const rosterOpen = scheduled && !isCupGame && game.sourceGameId == null;
  // #1917: her sto en note om at trekk-knappen manglet på egen rad. Nå står
  // knappen. Vakt (c) i 0147/0168 nekter fortsatt appen å SKRIVE frafallet selv
  // — den går via `/api/games/[id]/withdraw-self`, som skriver med service-role
  // bak den delte token-sjekken.
  //
  // Er arrangøren alt trukket (av Sekretariatet på nettsiden), finnes det ikke
  // noe å trekke: samme todeling som for de andre radene over. Veien tilbake er
  // «Angre trekk» på trukket-banneret i spill-hjem.
  const showOwnRowWithdraw =
    canWithdraw &&
    bundle.players.some((p) => p.userId === userId && p.withdrawnAt == null);

  // #3097 tillegg 2: «Endre tee» per spiller, bare før start. Kategoriene rundens
  // tee rater, og tallene til arket.
  const teeRatings = toTeeBoxRatings(bundle.teeRatings);
  const teeAvail = teeAvailabilityOf(teeRatings);
  const chosen = new Set(bundle.players.map((p) => p.userId));
  const query = search.trim().toLowerCase();
  const pickable = (candidates ?? [])
    .filter((c) => !chosen.has(c.id))
    .filter((c) => (query ? displayName(c).toLowerCase().includes(query) : true));

  return (
    <View testID="organiser-section">
      <Text accessibilityRole="header" style={[ui.sectionHead, styles.heading]}>
        Arrangør
      </Text>

      {/* #2749: Betaling-kortet, bare når spillet har en kontingent. */}
      {(bundle.game.entryFeeKr ?? 0) > 0 ? (
        <PaymentOverview
          gameId={bundle.game.id}
          entryFeeKr={bundle.game.entryFeeKr ?? 0}
          refreshKey={bundle.fetchedAt}
          onOpen={onOpenPayments}
        />
      ) : null}

      {/* Tekst, ikke ikon: «Juster» er en domenehandling, og de får aldri
          ikon alene (#1879-føringen). Står over lista, så lista vokser
          nedover når den åpnes og knappen blir stående. */}
      {canAdjust ? (
        <Tap
          style={[ui.buttonSecondary, styles.rowButton]}
          disabled={busy}
          testID="organiser-adjust-toggle"
          onPress={() => setAdjusting((on) => !on)}
        >
          <Text style={ui.buttonSecondaryText}>
            {adjusting ? 'Ferdig' : 'Juster'}
          </Text>
        </Tap>
      ) : null}

      {setInCup && (teamRowsApply || flightRowsApply) && (!startState || startState === 'waits_for_round') ? (
        <Text style={[ui.muted, styles.above]} testID="organiser-cup-roster">
          {describeRosterFailure('cup-roster-locked')}
        </Text>
      ) : null}

      {guestFlights ? (
        <Text style={[ui.muted, styles.above, canAdjust && styles.below, { color: colors.warningText }]} testID="organiser-guest-flights">
          {guestGroupsNote(guestFlights)}
        </Text>
      ) : null}

      <View style={[ui.card, styles.list]}>
        {inStableOrder(bundle.players).map((player, index) => {
          const isMe = player.userId === userId;
          const canPull = canWithdraw && !isMe && player.withdrawnAt == null;
          const canUndo =
            !isMe &&
            player.withdrawnAt != null &&
            undoWithdrawOpen({
              status: game.status,
              mode: cardModeOf(game.gameMode as GameMode, game.modeConfig),
              seat: player.teamNumber,
            });
          const canReopen = active && player.submittedAt != null;
          // Et lagkort åpnes for hele laget, og på et rundekort kan en som har levert, fortsatt føre.
          const guestCard = player.isGuest
            ? { matesLocked: !game.isRoundCard && !sharesBallOnSomeHole(cardModeFor(game)) }
            : null;
          const rowQueue = queueCountsFor({ playerId: player.userId });
          const rowQueueBlocked = isQueueBlocked(rowQueue);
          const rowQueueSyncing = rowQueue != null && rowQueueBlocked;
          // #3105: teen spilleren spiller fra; kategorien sjekkes mot den.
          const playerRatings = player.teeBoxId ? toTeeBoxRatings(effectiveTee(bundle, player).ratings) : teeRatings;
          const playerAvail = player.teeBoxId ? teeAvailabilityOf(playerRatings) : teeAvail;
          // En egen tee som ikke står i lista (arkivert): ingen tee-tegn på raden,
          // bare kategorien mot bundelens tall, så tegnet aldri viser feil tee.
          const rowTees = player.teeBoxId && !tees.some((t) => t.id === player.teeBoxId) ? [] : tees;
          const rowTee = rowTees.length > 0 ? playerTeeOf(rowTees, roundTee, player.teeBoxId) : null;
          const rowAvail = rowTee ? teeAvailability(rowTee) : playerAvail;

          // #3097 del 1: linja er lukket som standard, og undertittelen sier det
          // arrangøren trenger å se uten å åpne den.
          const open = openId === player.userId;
          const rowName = `${displayName(player)}${isMe ? ' (deg)' : ''}`;
          // #3105: en spiller fra en annen tee enn rundens, som nettets «Rød tee».
          const ownTeeName = player.teeBoxId && player.teeBoxName ? player.teeBoxName : null;
          const teeName = ownTeeName ?? rowTee?.name ?? bundle.teeBoxName ?? null;
          const subtitle: SubtitlePart[] = [];
          if (scheduled) {
            if (teeName) {
              subtitle.push({
                key: 'tee',
                // Samme form på alle linjene: «<tee> · <kategori> · <bekreftelse>».
                text: teeName,
                testID: ownTeeName ? `organiser-own-tee-${player.userId}` : undefined,
              });
            }
            subtitle.push({ key: 'category', text: CATEGORY_TEXT.labels[teeChoiceFromDb(player.teeGender)] });
            // Starten er blokkert til alle har lag og flight, så den som mangler
            // det, må synes uten at linja åpnes. Trukne spillere regnes ikke med.
            if (hasTeamRows && player.teamNumber == null && player.withdrawnAt == null) {
              subtitle.push({ key: 'no-team', text: TEAMS_TEXT.unassignedHeading, warn: true });
            }
            if (hasFlightRows && player.flightNumber == null && player.withdrawnAt == null) {
              subtitle.push({ key: 'no-flight', text: NO_FLIGHT_TEXT, warn: true });
            }
          } else {
            if (ownTeeName) {
              subtitle.push({
                key: 'tee',
                text: `${ownTeeName} tee`,
                testID: `organiser-own-tee-${player.userId}`,
              });
            }
            if (player.teamNumber != null && modeRequiresTeamNumber(mode, teamSize)) {
              subtitle.push({ key: 'team', text: teamNameOf(game)(player.teamNumber) });
            }
            // I en cup er tallet 1 for alle gruppene (#3199).
            if (player.flightNumber != null && !isCupGame) {
              subtitle.push({ key: 'flight', text: TEAMS_TEXT.flightLabel(player.flightNumber) });
            }
            if (player.withdrawnAt != null) subtitle.push({ key: 'withdrawn', text: 'Trukket' });
          }
          subtitle.push({
            key: 'accepted',
            text: player.acceptedAt ? 'Bekreftet' : 'Ikke bekreftet',
            testID: `organiser-accepted-${player.userId}`,
            warn: !player.acceptedAt,
          });
          const showDot = scheduled && teeName != null;
          return (
            <View
              key={player.userId}
              style={[
                styles.playerBlock,
                index > 0 && { borderTopWidth: 1, borderTopColor: colors.divider },
              ]}
              testID={`organiser-row-${player.userId}`}
            >
              <Tap
                style={styles.line}
                testID={`organiser-line-${player.userId}`}
                accessibilityRole="button"
                accessibilityLabel={`${rowName}, ${subtitle.map((part) => part.text).join(', ')}`}
                accessibilityState={{ expanded: open }}
                onPress={() => setOpenId((current) => (current === player.userId ? null : player.userId))}
              >
                <View style={styles.nameColumn}>
                  <Text style={ui.body}>{rowName}</Text>
                  <View style={styles.subtitleRow}>
                    {showDot && teeName ? (
                      <TeeDot color={teeDotColor({ color: rowTee?.color ?? null, name: teeName })} />
                    ) : null}
                    <Text style={[ui.muted, styles.subtitleText]}>
                      {subtitle.map((part, i) => (
                        <Text key={part.key}>
                          {i > 0 ? ' · ' : ''}
                          <Text
                            testID={part.testID}
                            style={part.warn ? { color: colors.warningText } : undefined}
                          >
                            {part.text}
                          </Text>
                        </Text>
                      ))}
                    </Text>
                  </View>
                </View>
                <View
                  testID={`organiser-arrow-${player.userId}`}
                  style={{ transform: [{ rotate: open ? '180deg' : '0deg' }] }}
                >
                  <ChevronIcon color={colors.muted} size={20} />
                </View>
              </Tap>

              {open ? (
                <View style={styles.detail} testID={`organiser-detail-${player.userId}`}>
                  {/* #3174: en match på en cuprunde får teen fra runden. */}
                  {scheduled && !game.sourceGameId ? (
                    <View style={styles.teeRow}>
                      <PlayerTeeSigns
                        teeTestID={`organiser-tee-chip-${player.userId}`}
                        categoryTestID={`organiser-tee-${player.userId}`}
                        playerName={displayName(player)}
                        tees={rowTees}
                        roundTee={rowTees.length > 0 ? roundTee : null}
                        teeBoxId={player.teeBoxId}
                        category={teeChoiceFromDb(player.teeGender)}
                        // Bundelen har ikke indeksen, så arket viser ikke banehandicapet her.
                        hcpIndex={null}
                        fallbackAvailability={playerAvail}
                        fallbackRatings={playerRatings}
                        disabled={busy}
                        onTeeBox={(teeId) =>
                          void run(`tee:${player.userId}:${teeId}`, async () => {
                            const moved = await setPlayerTee(game.id, player.userId, teeId);
                            if (!moved.ok) return moved;
                            // Kategorien klemmes mot den nye teen, som nettets
                            // `setPlayerTeeBox`: et sett teen ikke rater, stopper starten.
                            const current = teeChoiceFromDb(player.teeGender);
                            const newAvail = teeAvailability(rowTees.find((t) => t.id === teeId) ?? null);
                            // Samme kjønn (null) som `setPlayerTeeGender` klemmer med.
                            return clampGenderToTee(current, newAvail, null) === current
                              ? moved
                              : setPlayerTeeGender(game.id, player.userId, current, newAvail);
                          })
                        }
                        onCategory={(g) =>
                          void run(`category:${player.userId}:${g}`, () =>
                            setPlayerTeeGender(game.id, player.userId, g, rowAvail),
                          )
                        }
                      />
                    </View>
                  ) : null}

                  {showTeams ? (
                    <ChipRow
                      label="Lag"
                      values={teamOptions}
                      selected={player.teamNumber}
                      disabled={busy}
                      testIDPrefix={`organiser-team-${player.userId}`}
                      onPick={(n) => {
                        setAdjusting(true);
                        void run(`team:${player.userId}:${n}`, () => setPlayerTeam(game.id, player.userId, n));
                      }}
                    />
                  ) : null}

                  {showFlights ? (
                    <ChipRow
                      label="Flight"
                      values={flightOptions}
                      selected={player.flightNumber}
                      disabled={busy}
                      testIDPrefix={`organiser-flight-${player.userId}`}
                      onPick={(n) => {
                        setAdjusting(true);
                        void run(`flight:${player.userId}:${n}`, () => setPlayerFlight(game.id, player.userId, n));
                      }}
                    />
                  ) : null}

                  {rosterOpen || canPull || canUndo || canReopen ? (
                    <View style={styles.actions}>
                      {rosterOpen ? (
                        // Ingen vakt mot å fjerne seg selv — hverken webbens action
                        // eller RLS har en, og to flater med hver sin regel er verre
                        // enn regelen selv. Cupkamper har ingen knapp: RLS (0178)
                        // nekter slettingen, og spilleren byttes på cupsiden (#1937).
                        <Tap
                          style={styles.rowAction}
                          hitSlop={ROW_ACTION_SLOP}
                          disabled={busy}
                          testID={`organiser-remove-${player.userId}`}
                          onPress={() =>
                            confirmThen(
                              'Fjern spilleren?',
                              `Du tar ${displayName(player)} ut av runden.`,
                              'Fjern',
                              () =>
                                void run(`remove:${player.userId}`, () =>
                                  removePlayerFromGame(game.id, player.userId),
                                ),
                            )
                          }
                        >
                          <Text style={[ui.buttonSecondaryText, styles.rowActionText, { color: colors.danger }]}>
                            Fjern
                          </Text>
                        </Tap>
                      ) : null}

                      {canPull ? (
                        <Tap
                          style={[styles.rowAction, rowQueueBlocked && styles.queueBlocked]}
                          hitSlop={ROW_ACTION_SLOP}
                          disabled={busy || rowQueueBlocked}
                          testID={`organiser-withdraw-${player.userId}`}
                          onPress={() =>
                            confirmThen(
                              'Trekk spilleren?',
                              withdrawText?.organiser(player.userId) ??
                                `${displayName(player)} teller ikke med i resultatene. Slagene blir liggende.`,
                              'Trekk',
                              () => void withdrawOther(player.userId),
                            )
                          }
                        >
                          <Text style={[ui.buttonSecondaryText, styles.rowActionText, { color: colors.danger }]}>
                            {rowQueueSyncing ? queueSyncingLabel(rowQueue) : 'Trekk'}
                          </Text>
                        </Tap>
                      ) : null}

                      {canUndo ? (
                        <Tap
                          style={styles.rowAction}
                          hitSlop={ROW_ACTION_SLOP}
                          disabled={busy}
                          testID={`organiser-undo-withdraw-${player.userId}`}
                          onPress={() =>
                            confirmThen(
                              'Angre frafallet?',
                              withdrawText?.undo(player.userId) ??
                                `${displayName(player)} teller med i resultatene igjen.`,
                              'Angre',
                              () =>
                                void run(`undo-withdraw:${player.userId}`, () =>
                                  undoWithdrawPlayer(game.id, player.userId),
                                ),
                            )
                          }
                        >
                          <Text style={[ui.buttonSecondaryText, styles.rowActionText]}>Angre trekk</Text>
                        </Tap>
                      ) : null}

                      {/* #2220: alle leverte kort i en aktiv runde, også mitt eget og
                          trukne spilleres, som på nettsiden. Porten er scorekort-rutas
                          (#2215), som også varsler spilleren. I lagformatene med felles
                          kort åpnes hele laget. */}
                      {canReopen ? (
                        <Tap
                          style={styles.rowAction}
                          hitSlop={ROW_ACTION_SLOP}
                          disabled={busy}
                          testID={`organiser-reopen-${player.userId}`}
                          onPress={() =>
                            confirmThen(
                              REOPEN_SCORECARD.confirmTitle,
                              reopenConfirmBody(displayName(player), guestCard),
                              REOPEN_SCORECARD.confirmCta,
                              () =>
                                void run(
                                  `reopen:${player.userId}`,
                                  () => reopenScorecard(game.id, player.userId),
                                  reopenedText(guestCard),
                                ),
                            )
                          }
                        >
                          <Text style={[ui.buttonSecondaryText, styles.rowActionText]}>
                            {REOPEN_SCORECARD.label}
                          </Text>
                        </Tap>
                      ) : null}
                    </View>
                  ) : null}
                  {canPull && rowQueueSyncing ? (
                    <Text style={ui.muted} testID={`organiser-withdraw-${player.userId}-queue-guard`}>
                      {queueGuardText(rowQueue)}
                    </Text>
                  ) : null}
                </View>
              ) : null}
            </View>
          );
        })}
      </View>

      {showOwnRowWithdraw ? (
        <Tap
          style={[ui.buttonSecondary, styles.rowButton, isQueueBlocked(selfQueue) && styles.queueBlocked]}
          disabled={busy || isQueueBlocked(selfQueue)}
          testID="organiser-withdraw-self"
          onPress={() =>
            confirmThen(
              WITHDRAW_SELF.confirmTitle,
              withdrawText?.self(userId) ?? WITHDRAW_SELF.confirmBody,
              WITHDRAW_SELF.confirmCta,
              () => void withdrawMe(),
            )
          }
        >
          <Text style={ui.buttonSecondaryText}>
            {selfQueueSyncing ? queueSyncingLabel(selfQueue) : WITHDRAW_SELF.label}
          </Text>
        </Tap>
      ) : null}

      {rosterOpen ? (
        <Tap
          style={ui.buttonSecondary}
          disabled={busy}
          testID="organiser-add-toggle"
          onPress={() => {
            if (!picking) return openPicker();
            typedGuest.clear();
            setPicking(false);
          }}
        >
          {/* Ikon + den samme teksten (#1879): pluss for å åpne, chevron
              opp for å lukke. */}
          <View style={styles.iconLabel}>
            {picking ? (
              <ChevronIcon up color={colors.primary} size={18} />
            ) : (
              <PlussIcon color={colors.primary} size={18} />
            )}
            <Text style={[ui.buttonSecondaryText, styles.iconLabelText]}>
              {picking ? ADD_PLAYER.close : ADD_PLAYER.open}
            </Text>
          </View>
        </Tap>
      ) : null}

      {scheduled && picking ? (
        <View style={ui.card} testID="organiser-candidates">
          <View ref={searchBox}>
            <TextInput
              style={ui.input}
              value={search}
              onChangeText={setSearch}
              onFocus={searchFocus}
              onBlur={searchBlur}
              placeholder="Søk etter navn"
              placeholderTextColor={colors.muted}
              autoCorrect={false}
              testID="organiser-candidate-search"
            />
          </View>
          {candidatesFailed && candidates === null ? (
            <Text style={ui.muted}>
              Fikk ikke hentet spillerlisten. Sjekk nettet og prøv igjen.
            </Text>
          ) : candidates === null ? (
            <ActivityIndicator color={colors.primary} />
          ) : pickable.length === 0 ? (
            <Text style={ui.muted}>{INVITE_BY_EMAIL.emptyList}</Text>
          ) : (
            pickable.map((candidate) => (
              <Tap
                key={candidate.id}
                style={[ui.buttonSecondary, styles.rowButton]}
                disabled={busy}
                testID={`organiser-candidate-${candidate.id}`}
                onPress={() => void run(`add:${candidate.id}`, () => addPlayerToGame(game.id, candidate))}
              >
                <Text style={ui.buttonSecondaryText}>{displayName(candidate)}</Text>
              </Tap>
            ))
          )}

          {/* #1919: feltet står ALLTID når lista er åpen, ikke bare når den er
              tom — en arrangør med to medspillere må også kunne invitere en
              tredje. Lå det bak tom-lista, ville appen arvet blindveien i et
              nytt hjørne. Bygget som søkefeltet over, med tastaturet stilt inn
              på e-post. */}
          {/* #3097: gjesten trenger ingen konto. Raden over åpner skjemaet. */}
          <Tap
            style={[ui.buttonSecondary, styles.rowButton]}
            disabled={busy}
            testID="organiser-guest-toggle"
            accessibilityRole="button"
            accessibilityState={{ expanded: guestOpen }}
            onPress={() => {
              // Lukker arrangøren skjemaet selv, er det som står der, forkastet.
              if (guestOpen) typedGuest.clear();
              setGuestOpen(!guestOpen);
            }}
          >
            <View style={styles.iconLabel}>
              {guestOpen ? (
                <ChevronIcon up color={colors.primary} size={18} />
              ) : (
                <PlussIcon color={colors.primary} size={18} />
              )}
              <Text style={[ui.buttonSecondaryText, styles.iconLabelText]}>{GUEST_FORM.sectionHeading}</Text>
            </View>
          </Tap>
          {guestOpen ? (
            <GuestForm
              typed={typedGuest}
              testID="organiser-guest-form"
              teeAvailability={teeAvailabilityOf(toTeeBoxRatings(bundle.teeRatings))}
              disabled={busy}
              earlierGuests={earlierGuests}
              inRound={guestsInRound}
              people={bundle.players.map(({ userId, name }) => ({ id: userId, name }))}
              onAdded={addGuest}
            />
          ) : null}

          <View ref={inviteBox} collapsable={false} style={styles.inviteField}>
            {/* Over feltet: under det ville tastaturet dekket setningen. */}
            {inviteNotSent ? (
              <Text style={[ui.muted, { color: colors.danger }]} testID="organiser-invite-not-sent">
                {INVITE_BY_EMAIL.notSent}
              </Text>
            ) : null}
            <TextInput
              ref={inviteRef}
              style={ui.input}
              value={inviteEmail}
              onChangeText={setInviteEmail}
              placeholder={INVITE_BY_EMAIL.placeholder}
              placeholderTextColor={colors.muted}
              autoCorrect={false}
              autoCapitalize="none"
              inputMode="email"
              testID="organiser-invite-email"
            />
          </View>
          <Tap
            style={[ui.buttonSecondary, styles.rowButton]}
            disabled={busy}
            testID="organiser-invite-submit"
            onPress={() => void sendInvite()}
          >
            <Text style={ui.buttonSecondaryText}>{INVITE_BY_EMAIL.submit}</Text>
          </Tap>

          {/* Blir stående (#1891): pending-oversyn, «Send på nytt» og avlysning
              av en invitasjon bor på nettsiden. */}
          <WebLinkButton
            label={INVITE_BY_EMAIL.onWeb}
            path={`/games/${encodeURIComponent(game.id)}/spillere`}
            testID="organiser-invite-link"
          />
        </View>
      ) : null}

      {startState ? (
        <Text style={[ui.muted, styles.below]} testID="organiser-no-start">
          {NO_START_TEXT[startState]}
        </Text>
      ) : null}

      {/* Start, tid og spillere ligger på runden. */}
      {waitsForRoundId ? (
        <Tap
          style={ui.button}
          accessibilityRole="button"
          testID="organiser-open-round"
          onPress={() => onOpenRound?.(waitsForRoundId)}
        >
          <Text style={ui.buttonText}>{OPEN_ROUND_LABEL}</Text>
        </Tap>
      ) : null}

      {alone?.why ? (
        <Text style={[ui.muted, styles.below]} testID="organiser-start-alone">
          {START_ALONE_TEXT[alone.why]}
        </Text>
      ) : null}

      {canStart ? (
        <Tap
          style={ui.button}
          disabled={busy}
          testID="organiser-start"
          onPress={() => {
            // #3174: skjemaet går bort når runden starter, og gjesten som er skrevet, med det.
            if (!typedGuest.settle()) return;
            if (!settleInvite()) {
              if (!picking) openPicker();
              return;
            }
            // #1980: enveis-flipp — spør først, som webben.
            confirmThen(
              startConfirm.title,
              startConfirm.message,
              startConfirm.confirm,
              () => void start(),
            );
          }}
        >
          <Text style={ui.buttonText}>{startConfirm.title}</Text>
        </Tap>
      ) : null}

      {active && finishDoor ? (
        <View style={styles.below} testID="organiser-finish-door">
          <FinishDoorView door={finishDoor} onOpen={onFinish} />
        </View>
      ) : null}

      {active && !finishDoor && !finishOnTicket ? (
        <Tap
          style={ui.button}
          disabled={busy}
          testID="organiser-finish"
          onPress={() => onFinish({ to: 'EndGame', gameId: game.id })}
        >
          <Text style={ui.buttonText}>Avslutt runden</Text>
        </Tap>
      ) : null}

      {noticeLine}
      {/* #3174: en cuprunde har ingen «Fjern» her, så veien ut er nettsiden. */}
      {notice?.text === describeStartRefusal({ ok: false, reason: 'player_outside_matches' }) ? (
        <WebLinkButton
          label="Åpne spillerlista på nettsiden"
          path={`/games/${encodeURIComponent(game.id)}/spillere`}
          testID="organiser-outside-link"
        />
      ) : null}
    </View>
  );
}

/** Nettets `flight.unassignedHeading` (messages/no.json); appen har ingen egen konstant for den. */
const NO_FLIGHT_TEXT = 'Uten flight';

/** Ett ledd i undertittelen under spillerens navn. */
type SubtitlePart = { key: string; text: string; testID?: string; warn?: boolean };

/** Én rad med tall-valg — lag eller flight. */
function ChipRow({
  label,
  values,
  selected,
  disabled,
  testIDPrefix,
  onPick,
}: {
  label: string;
  values: readonly number[];
  selected: number | null;
  disabled: boolean;
  testIDPrefix: string;
  onPick: (value: number) => void;
}) {
  const { colors, ui } = useTheme();
  return (
    <View style={styles.chipRow}>
      <Text style={ui.muted}>{label}</Text>
      {values.map((value) => {
        const on = selected === value;
        return (
          <Tap
            key={value}
            style={[
              styles.chip,
              {
                borderColor: on ? colors.primary : colors.border,
                backgroundColor: on ? colors.primary : 'transparent',
              },
            ]}
            disabled={disabled}
            testID={`${testIDPrefix}-${value}`}
            onPress={() => onPick(value)}
          >
            <Text style={[ui.body, ui.num, on ? { color: colors.onPrimary } : null]}>
              {value}
            </Text>
          </Tap>
        );
      })}
    </View>
  );
}

/** Trykkflaten til de små radknappene: 36 + 4 + 4 = 44 (DESIGN.md: minst 44). */
const ROW_ACTION_SLOP = { top: 4, bottom: 4 };

const styles = StyleSheet.create({
  teeRow: { flexDirection: 'row', marginTop: 8 },
  inviteField: { gap: 8 },
  // K11-2a: en knapp køsperren holder igjen, ser sperret ut.
  queueBlocked: { opacity: 0.45 },
  // #2700: én rad per spiller, skilt med en varm hårlinje (designets
  // `--row-divider-warm`), i stedet for løse knapper mellom navnene.
  list: { borderRadius: 16, gap: 0, paddingVertical: 4 },
  playerBlock: { paddingVertical: 0 },
  // #3097 del 1: hele linja er trykkflaten, minst 44 høy.
  line: {
    minHeight: TAP,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
    paddingVertical: 10,
  },
  subtitleRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  subtitleText: { flexShrink: 1 },
  detail: { gap: 8, paddingBottom: 12 },
  heading: { marginBottom: 8 },
  // Samme luft som `ui.button` har over seg.
  below: { marginTop: 8 },
  above: { marginBottom: 8 },
  // Små tekstknapper på én rad: 36 synlig, og 44 å treffe med `ROW_ACTION_SLOP`.
  actions: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 4, marginLeft: -12 },
  rowAction: { minHeight: 36, paddingHorizontal: 12, alignItems: 'center', justifyContent: 'center' },
  rowActionText: { fontSize: 14, fontFamily: FONTS.sansSemiBold },
  nameColumn: { flexShrink: 1, gap: 2 },
  rowButton: { alignSelf: 'flex-start', paddingHorizontal: 20 },
  iconLabel: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  iconLabelText: { flexShrink: 1, textAlign: 'auto' },
  chipRow: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 8 },
  chip: {
    minWidth: TAP,
    minHeight: TAP,
    borderRadius: PILL,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
