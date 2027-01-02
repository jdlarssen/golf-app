// Native N3 (#1825): spill-hjem — det ene stedet som avgjør hva spilleren skal
// gjøre nå.
//
// CTA-en kommer fra `computePrimaryCtaState`, delt med webbens PrimaryCta, og
// telles på LOKALE slag: står det tre hull i SQLite som ikke har rukket opp til
// serveren ennå, teller de likevel. Alt annet på skjermen er bundelen.
//
// N4 (#1828): i lag-formatene som deler én ball er «mine hull» LAGETS hull —
// kapteinens rader — og «levert» er lagets stempel, ikke bare mitt. Begge
// spørsmålene stilles til delte hjelpere; CTA-regelen selv er uendret.
//
// N6b (#1855): arrangørens roster-drift henger under skjermen, og ALLE
// deltakere bekrefter plassen sin stille når de åpner den — webbens
// «besøk = bekreftelse» (#463), uten eget UI.
//
// N6c (#1856): arrangøren avslutter runden herfra — men på en egen flate
// (`EndGame`), ikke med en knapp her. Flippen er praktisk irreversibel, og
// husregelen er at slikt får sin egen bekreftelses-side.
//
// #2255: siden er én startbillett. Rekkefølgen er:
//  1. synk-banneret og banneret for avvist kort,
//  2. billetten (hode, felt, avatarrad) med stubben,
//  3. flisene Tavla, Scorekort og Regler når runden pågår eller er avsluttet,
//     og «Godkjenn (n)»,
//  4. spillerlista, bare når runden er planlagt eller et utkast,
//  5. forklaringen av spillformen («Regler»),
//  6. arrangørdelen.
// Reglene bak billetten bor i `lib/gameTicket.ts`; stubben velger de samme
// grenene, i samme rekkefølge, som `PrimarySection` gjorde før.
//
// #2297: før runden står «Sjekk handicapet ditt» over billetten når handicapet
// er fire uker gammelt. «Oppdater» åpner arket med linjalen, og etter lagring
// står kvitteringen der kortet sto.
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ComponentRef } from 'react';
import {
  AccessibilityInfo,
  ActivityIndicator,
  Alert,
  Keyboard,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { Tap } from '../components/Tap';
import { useWrappingRow } from '../components/LineText';
import { noPeerApproves } from '../../../../lib/games/flightScope';
import { NO_REJECTION_REASON } from '../../../../lib/games/rejectionReason';
import { STATUS_LABELS, type GameStatus } from '../../../../lib/games/status';
import { scoreOwnerForHole } from '../../../../lib/games/scoreOwner';
import { deliveryCoversWholeTeam } from '../../../../lib/games/teamDelivery';
import type { GameMode } from '../../../../lib/scoring/modes/types';
import {
  wolfRotationRule,
  type WolfRotationRule,
} from '../../../../lib/scoring/modes/wolfTurn';
import { CupGameLink } from '../components/cup/CupGameLink';
import { KNOCKOUT_TEXT } from '../lib/knockoutCopy';
import { useBallKnockout } from '../lib/useBallKnockout';
import { FlightPicker } from '../components/game/FlightPicker';
import { GameTicket, type TicketField } from '../components/game/GameTicket';
import { GameTiles } from '../components/game/GameTiles';
import { GuestResultSection } from '../components/game/GuestResultSection';
import { HandicapCard, HandicapReceipt } from '../components/game/HandicapCard';
import { HandicapSheet } from '../components/game/HandicapSheet';
import { OwnMatches } from '../components/game/OwnMatches';
import { RoundCardSummary } from '../components/game/RoundCardSummary';
import { OrganiserSection } from '../components/game/OrganiserSection';
import { PaymentCard } from '../components/game/PaymentCard';
import { PrizeTable } from '../components/game/PrizeTable';
import { PlayerWithdraw } from '../components/game/PlayerWithdraw';
import { RulesSection } from '../components/game/RulesSection';
import { ModerationLink } from '../components/moderation/ModerationLink';
import {
  ReportOrBlockSheet,
  type ModerationPerson,
  type ReportOrBlockStart,
} from '../components/moderation/ReportOrBlockSheet';
import { OwnTeamCard } from '../components/signup/OwnTeamCard';
import { TeamLink } from '../components/signup/TeamLink';
import { TicketStub } from '../components/game/TicketStub';
import { fetchCupIsRunning } from '../data/cupManage';
import { backTo, openOrReturn } from '../lib/backTo';
import { isGameOrganiser } from '../lib/gameOrganiser';
import { DelIcon, HakeIcon } from '../components/icons/Icons';
import { SyncBanner } from '../components/sync/SyncBanner';
import { UnsavedChoiceNotice } from '../components/UnsavedChoiceNotice';
import type { BundlePlayer } from '../data/gameBundle';
import type { TeamNames } from '../../../../lib/games/teamNames';
import { fetchOwnProfile, readBeforeSave, saveHandicap, type OwnProfile } from '../data/profile';
import { confirmParticipation } from '../data/rosterActions';
import { displayName } from '../lib/display';
import { MODERATION_TEXT } from '../lib/moderationCopy';
import { describeHandicapSaveFailure, handicapNowLine, HANDICAP_TEXT } from '../lib/handicapCopy';
import { isHandicapAgeStale } from '../lib/profileCopy';
import { flightPickerVisible } from '../lib/flightPicker';
import { paymentView } from '../lib/paymentView';
import { roundStartIso } from '../lib/roundStart';
import { STALE_NOTE } from '../lib/rosterCopy';
import { readyToFinish } from '../lib/endGamePlan';
import { gateReason } from '../lib/formatGate';
import { mixedRoundWithdrawText } from '../lib/mixedRoundWithdraw';
import { playerWithdrawKind } from '../lib/playerWithdraw';
import { GameLoadFailed } from '../components/GameLoadFailed';
import {
  calendarEvent,
  slotField,
  startField,
  ticketHeaderLine,
  ticketSlot,
  ticketStrokes,
  ownTeeOff,
  ticketStub,
} from '../lib/gameTicket';
import { GroupStrokesSheet } from '../components/game/GroupStrokesSheet';
import { groupStrokes, hasGroupToShow } from '../lib/groupStrokes';
import { bundleHoleHeader } from '../lib/holeHeader';
import { holeByHoleKind } from '../lib/holeByHole';
import { isGroupCard } from '../lib/groupCard';
import { roundCardAwaitsAdmin, roundCardFromTile } from '../lib/roundCardChoices';
import { bridgeHole, frontStart, gameHoleNumbers, isDerivedGame, scoresGameId } from '../lib/segmentRound';
import { useSegmentSibling } from '../lib/useSegmentSibling';
import { buildHeroModel } from '../lib/homeHero';
import { nameLookup } from '../lib/leaderboardModel';
import { matchOverview } from '../lib/roundMatches';
import { kickerHeader } from '../components/KickerHeader';
import {
  findInRoster,
  flightCtaLabel,
  flightDeliveryFor,
  pendingApprovals,
  rosterPlacementMarks,
  rosterStatus,
  rosterStatusKind,
  shouldConfirmParticipation,
  toRoster,
} from '../lib/roster';
import { computeGameLeaderboard } from '../lib/scoringContext';
import {
  buildTeamCards,
  cardModeFor,
  filledHolesForOwner,
  findMyTeamCard,
  lockedHolesFor,
  myTeamCaptainId,
  teamHandicapFor,
} from '../lib/teamPlay';
import { teamNameOf } from '../lib/teamDisplay';
import { canShareLiveFollow, shareLiveFollow } from '../lib/shareLive';
import { TICKET_TEXT, approveButton, fieldA11y, stubTotal } from '../lib/ticketCopy';
import { useGameBundle, useLocalScores, useTeamScores } from '../lib/useGameData';
import { CoursePositionAsk } from '../components/round/CoursePositionAsk';
import { useScoreCatchUp } from '../lib/useScoreCatchUp';
import { KEYBOARD_SCROLL_PROPS, SearchScrollView, useBottomInsetUnlessKeyboard } from '../components/KeyboardInset';
import type { ScreenProps } from '../navigation';
import { useSession } from '../session';
import { FONTS, useTheme } from '../theme';
import { useMarkVisitRead } from '../lib/useMarkVisitRead';
import { useIsAdmin } from '../lib/useIsAdmin';
import { useLatestLoad } from '../lib/useLatestLoad';
import { useOnReturn } from '../lib/useOnReturn';
import { useReadAloud } from '../lib/useReadAloud';

/** Et ark som åpnes mens tastaturet er oppe, løftes ikke over det. Feltene står under «Legg til spiller». */
function openSheet(open: () => void) {
  Keyboard.dismiss();
  open();
}

export function GameHome({ route, navigation }: ScreenProps<'GameHome'>) {
  const { colors, ui } = useTheme();
  const wrap = useWrappingRow();
  const bottomInset = useBottomInsetUnlessKeyboard();
  const { gameId } = route.params;
  const { userId } = useSession();
  // #2201: det du åpner, er lest.
  useMarkVisitRead('gameHome', gameId);
  const { bundle, errorText, notFound, loading, refresh } = useGameBundle(gameId);
  const { knockoutId } = useBallKnockout(bundle?.game ?? null, null);
  // #2752: en avledet kamp har ingen slag selv, og leser dem fra verten.
  const scoresId = bundle ? scoresGameId(bundle.game) : gameId;
  const { scores: localScores, reload } = useLocalScores(scoresId);
  // #2752: den andre halvdelen av en delt cup-dag ligger klar før runden starter.
  const { known: siblingHoles, cards: siblingCards } = useSegmentSibling(bundle, userId);
  // #3042 K16-4: en admin som ikke spiller, ser kortene etter runden. Svaret
  // hentes bare når det avgjør porten.
  const viewerIsAdmin = useIsAdmin(userId, bundle != null && roundCardAwaitsAdmin(bundle, userId));
  // #2067: hullene en trukket kaptein førte, teller for laget. Foldes inn før
  // noe annet leser slagene.
  const scores = useTeamScores(localScores, bundle);
  const scrollRef = useRef<ComponentRef<typeof ScrollView>>(null);
  const rulesHeadingRef = useRef<ComponentRef<typeof Text>>(null);
  const rulesY = useRef<number | null>(null);
  const [profile, setProfile] = useState<OwnProfile | null>(null);
  // #2297: arket, «Ja, stemmer» som lagrer, og kvitteringen. Arket holder
  // profilen fra da det ble åpnet: etter lagringen er kortet borte, men arket
  // skal fortsatt gli ut. Ny `opening` monterer det på nytt, så det starter på
  // det lagrede tallet.
  const [sheet, setSheet] = useState<{ open: boolean; opening: number; profile: OwnProfile | null }>({
    open: false,
    opening: 0,
    profile: null,
  });
  const [confirming, setConfirming] = useState(false);
  // `confirming` is drawn one render late; the ref stops a second tap before that.
  const confirmingHcp = useRef(false);
  // Linja der handicapkortet sto: du lagret det, eller det er alt endret et annet sted.
  const [receipt, setReceipt] = useState<'saved' | 'elsewhere' | null>(null);
  // #3019: arket «Rapporter eller blokker» fra startbilletten (tegning 9 og 10).
  const [moderationOpen, setModerationOpen] = useState(false);
  // #3042 K17: arket «Slag i gruppa» fra «Se alle» på billetten.
  const [strokesOpen, setStrokesOpen] = useState(false);
  const updateRef = useRef<ComponentRef<typeof View>>(null);
  const receiptRef = useRef<ComponentRef<typeof View>>(null);
  const focusAfterSheet = useRef<'update' | 'receipt' | null>(null);
  // #2752: en planlagt cup-kamp spør om cupen er i gang, før den tilbyr et trekk fra den.
  const [cupRunning, setCupRunning] = useState(false);
  const plannedCupId = bundle?.game.status === 'scheduled' ? bundle.game.tournamentId : null;
  useEffect(() => {
    if (!plannedCupId) return undefined;
    let cancelled = false;
    void fetchCupIsRunning(plannedCupId).then((running) => {
      if (!cancelled) setCupRunning(running);
    });
    return () => {
      cancelled = true;
    };
  }, [plannedCupId]);

  // Hent ned det serveren har hver gang skjermen åpnes, når appen kommer i
  // forgrunnen og når nettet er tilbake, og les lokalt etterpå (#2228). Feiler
  // seeden (offline), står de lokale radene som de var.
  const { scoresState, seedFailed } = useScoreCatchUp(scoresId, reload);
  // #3209: trekkdialogene nevner hull uten score, og bare når alles slag er hentet.
  const freshScores = scoresState === 'fetched' && !seedFailed ? localScores : null;

  // Bekreft plassen min ved å ÅPNE spillet (#463) — samme modell som webben,
  // og bevisst uten UI: arrangøren ser bare at merket dukker opp i rosteret.
  //
  // Oppslaget gjøres her, foran de tidlige returene, fordi hooks ikke kan stå
  // etter dem. `refresh` etterpå henter bundelen med `accepted_at` satt, og
  // flagget slår om til false — effekten kan derfor ikke gå i ring.
  // Skrivingen er best-effort: uten nett skjer ingenting, og neste åpning
  // prøver igjen.
  const myRow = bundle?.players.find((player) => player.userId === userId);
  const confirmNeeded = shouldConfirmParticipation(myRow, bundle?.game.status ?? 'draft');
  useEffect(() => {
    if (!confirmNeeded) return;
    void confirmParticipation(gameId).then(() => refresh());
  }, [confirmNeeded, gameId, refresh]);

  // #2255: DINE SLAG før start. Banehandicapen fryses først ved tee-off, så
  // til da regnes den fra hcp-indeksen i profilen (samme vei som webben).
  // Uten nett står «—», og tallet kommer neste gang skjermen åpnes.
  // #2297: før runden trengs profilen også til handicapkortet.
  const needsProfile =
    myRow != null && (myRow.courseHandicap == null || bundle?.game.status === 'scheduled');
  const latestProfile = useLatestLoad();
  const takeProfile = useCallback((fresh: OwnProfile) => {
    setProfile(fresh);
    setSheet((current) => (current.open ? { ...current, profile: fresh } : current));
  }, []);
  const loadProfile = useCallback(async () => {
    if (!needsProfile) return;
    const token = latestProfile.begin();
    const fresh = await fetchOwnProfile(userId).catch(() => null);
    if (fresh && latestProfile.isCurrent(token)) takeProfile(fresh);
  }, [needsProfile, userId, latestProfile, takeProfile]);
  useOnReturn(loadProfile);

  const nowElsewhere = receipt === 'elsewhere' && profile?.hcpIndex != null ? handicapNowLine(profile.hcpIndex) : null;
  // Linja har live region, som Android leser. iOS har ingen.
  useReadAloud(Platform.OS === 'ios' ? nowElsewhere : null);

  // #2297: fokus etter arket. Lukket uten lagring står det på «Oppdater»,
  // etter lagring på kvitteringen. iOS flytter det når arket har glidd ut
  // (`onDismiss`); Android har ingen slik hendelse, og arket er borte når
  // effekten kjører.
  const moveFocusAfterSheet = useCallback(() => {
    const target = focusAfterSheet.current === 'receipt' ? receiptRef.current : updateRef.current;
    if (focusAfterSheet.current === null || !target) return;
    focusAfterSheet.current = null;
    AccessibilityInfo.sendAccessibilityEvent(target, 'focus');
  }, []);
  useEffect(() => {
    if (!sheet.open && Platform.OS !== 'ios') moveFocusAfterSheet();
  }, [sheet.open, moveFocusAfterSheet]);

  // «Regler»-flisa hopper ned til forklaringen og gir den fokus for
  // skjermleseren. Uten animasjon: det er et hopp, ikke en reise.
  const scrollToRules = useCallback(() => {
    if (rulesY.current === null) return;
    scrollRef.current?.scrollTo({ y: rulesY.current, animated: false });
    if (rulesHeadingRef.current) {
      AccessibilityInfo.sendAccessibilityEvent(rulesHeadingRef.current, 'focus');
    }
  }, []);

  // #3174 (tegning 6, mange matcher): cupens navn står i toppen, for der er
  // billetten et enkelt kort uten hode.
  const own = useMemo(
    () => (bundle?.game.isRoundCard ? matchOverview(bundle, localScores, userId) : null),
    [bundle, localScores, userId],
  );
  const cupTitle = own?.many && bundle?.game.status === 'active' ? bundle.roundMatches?.cupName : null;
  // Settes hver gang: navigatoren husker toppen til skjermen setter en ny, så
  // cupens navn ville ellers stått igjen når runden er ferdig eller spillet byttes.
  const topTitle = cupTitle ?? TICKET_TEXT.topTitle;
  useLayoutEffect(() => {
    navigation.setOptions(kickerHeader(topTitle, topTitle));
  }, [navigation, topTitle]);

  // Del-knappen øverst til høyre (eierens svar b): bare når arrangøren har
  // slått på live-følging, og da deler den webbens «følg live»-lenke. Den
  // felles toppen (#2403) setter den i høyre-plassen sin, 8 pt fra kanten og
  // uten boble, som i designet.
  const liveToken = bundle?.game.spectateToken ?? null;
  const shareToken = canShareLiveFollow(liveToken) ? liveToken : null;
  useLayoutEffect(() => {
    navigation.setOptions({
      headerRight: shareToken ? () => <ShareLiveButton token={shareToken} /> : undefined,
    });
  }, [navigation, shareToken]);

  // #1954 Del B: serveren svarte, men spillet finnes ikke for deg. Da er det
  // ikke nettet som er problemet (nettsiden svarer 404 her), og en eldre lagret
  // kopi skal ikke tegnes.
  if (notFound) {
    return (
      <View style={ui.centered}>
        <GameLoadFailed notFound />
      </View>
    );
  }

  if (!bundle) {
    if (loading) {
      return (
        <View style={ui.centered} testID="game-loading">
          <ActivityIndicator color={colors.primary} />
        </View>
      );
    }
    // Hentingen feilet eller ga opp (GAME_BUNDLE_TIMEOUT_MS), og ingenting er
    // lagret. Fokus og forgrunn henter på nytt; knappen lar spilleren gjøre det nå.
    return (
      <View style={ui.centered}>
        <GameLoadFailed onRetry={() => void refresh()} />
      </View>
    );
  }

  const { game } = bundle;
  const roster = toRoster(bundle.players);
  const me = findInRoster(roster, userId);
  const mode = game.gameMode as GameMode;
  const gated = gateReason(game);
  const supported = gated === null;
  // Lag-formatene: mine hull er kapteinens rader, og «levert» er lagets
  // stempel («noen på laget» — samme regel webbens lagkort bruker). I Patsome
  // deler laget hull 7–18, men hver spiller leverer selv (#2751).
  const myCaptainId = myTeamCaptainId(roster, userId);
  const teamMode = myCaptainId != null && deliveryCoversWholeTeam(mode);
  const myTeamCard = teamMode
    ? findMyTeamCard(buildTeamCards(roster, nameLookup(bundle.players), undefined, teamNameOf(bundle.game)), userId)
    : null;
  // #2752: hullene spillet eier, og mine slag på dem. En avledet kamp har ingen.
  const holes = gameHoleNumbers(game);
  const derived = isDerivedGame(game);
  const filled = filledHolesForOwner(scores, cardModeFor(game), userId, myCaptainId).filter((hole) =>
    holes.includes(hole),
  );
  // Godkjenn-lista er per SPILLER også i lag-formater: hvert medlem har sin
  // egen `game_players`-rad, og den delte regelen er alt mode-bevisst. Spillet
  // sendes med for gaten (#2220): bare når runden krever godkjenning og pågår.
  const approvals = me ? pendingApprovals(roster, bundle.game, userId) : [];

  // DINE SLAG i et lagkort er lagets handicap fra motoren, som på scorekortet.
  // Motoren spørres bare når det faktisk er et lagkort, og først når
  // banehandicapene er frosset ved start (før det viser billetten «—»).
  const teamNumber = myTeamCard?.teamNumber ?? me?.player.teamNumber ?? null;
  const teamHandicap =
    teamMode && teamNumber != null && me?.player.courseHandicap != null
      ? teamHandicapFor(computeGameLeaderboard(bundle, scores), teamNumber)
      : null;
  // K7-5: en startet runde viser når den ble startet, ikke planen.
  const start = startField(
    roundStartIso({ startedAt: game.startedAt, scheduledTeeOffAt: game.scheduledTeeOffAt }),
    new Date(),
    game.timezone,
  );
  const slot = slotField(ticketSlot(bundle, userId));
  // #3042 K17: fra start er DINE SLAG summen av slagene på hullene, som i arket
  // og på hullsiden. Ellers (før start, blind runde, ingen sum for formatet)
  // står tallet fra `ticketStrokes`.
  const group = me ? groupStrokes(bundle, scores, userId) : undefined;
  const strokes = ticketStrokes({
    group,
    bundle,
    me: me?.player,
    profileHcpIndex: profile?.hcpIndex ?? null,
    teamMode,
    teamHandicap,
  });
  const fields: TicketField[] = [
    { label: TICKET_TEXT.start, value: start.value, sub: start.sub, a11y: start.a11y, testID: 'ticket-start' },
    { ...slot, a11y: fieldA11y(slot.label, slot.value), testID: 'ticket-slot' },
    {
      label: TICKET_TEXT.strokes,
      value: strokes,
      a11y: fieldA11y(
        TICKET_TEXT.strokes,
        strokes === TICKET_TEXT.noValue ? TICKET_TEXT.noValueSpoken : strokes,
      ),
      testID: 'ticket-strokes',
      action: hasGroupToShow(group)
        ? { label: TICKET_TEXT.seeAll, onPress: () => openSheet(() => setStrokesOpen(true)) }
        : undefined,
    },
  ];
  // «15 p» til høyre for fremdriften (eierens svar a): tavlas tall for meg,
  // fra den samme modellen helten på Hjem bruker. Regnes bare når runden pågår;
  // modellen svarer uten plass for lagformater, reveal og andre formater.
  const hero = game.status === 'active' ? buildHeroModel({ bundle, scores: localScores, userId }) : null;
  const runningTotal =
    hero?.standing?.total != null && hero.unit ? stubTotal(hero.standing.total, hero.unit) : null;
  const bridge = bridgeHole(bundle, siblingHoles);
  // #3174: hull 10–18 er fulle, og jeg har ikke begynt på 1–9 i det andre spillet.
  const toFrontNine = me?.player.submittedAt == null ? frontStart(bundle, siblingHoles) : null;
  const stub = ticketStub({
    // #2451: spillerens egen starttid, til venterommet i stubben.
    ownTeeOff: game.status === 'scheduled' ? ownTeeOff(bundle, userId) : null,
    cupGame: game.tournamentId != null,
    gameMode: game.gameMode,
    modeConfig: game.modeConfig,
    status: game.status,
    gate: gated,
    me: me?.player,
    filled,
    holes,
    locked: lockedHolesFor(roster, userId, cardModeFor(game), holes),
    startType: game.startType,
    bridge: bridge ?? toFrontNine,
    host: game.sourceGameId
      ? { gameId: game.sourceGameId, name: bundle.sourceGameName ?? null }
      : null,
    submittedAt: myTeamCard ? myTeamCard.submittedAt : (me?.player.submittedAt ?? null),
    approvedAt: myTeamCard ? myTeamCard.approvedAt : (me?.player.approvedAt ?? null),
    requirePeerApproval: game.requirePeerApproval,
    leagueFlight: game.leagueRoundId != null,
  });
  const groupCard = isGroupCard(game);
  const inPlay = game.status === 'active' || game.status === 'finished';
  // Eierens svar på #2255: lista står bare før runden. Når den pågår eller er
  // avsluttet, er avatarraden i billetten eneste spillerliste.
  const showRoster = game.status === 'scheduled' || game.status === 'draft';
  // #1954 A1: «Trekk deg fra spillet» med webbens regler (lib/playerWithdraw.ts).
  // Arrangør = `created_by`, men ikke i en ligaflight (#2688): der har ingen
  // arrangørseksjon, og den som startet flighten trekker seg som alle andre.
  const isOrganiser = isGameOrganiser(game, userId);
  // #3019: hvem du kan si fra om fra startbilletten. Gjester har ingen konto å
  // blokkere, og deg selv kan du ikke rapportere; runden dekker gjestenavnene.
  const moderationPeople: ModerationPerson[] = bundle.players
    .filter((player) => !player.isGuest && player.userId !== userId)
    .map((player) => ({ userId: player.userId, name: displayName(player) }));
  // #3030: en arrangør som ikke spiller, står ikke på spillerlista, og navnet
  // kan ikke leses (`users`-RLS krever en felles rad i `game_players`). Hen kan
  // likevel blokkeres på id-en, som «arrangøren». Ligaflighter har ingen arrangør.
  if (
    game.createdBy &&
    game.createdBy !== userId &&
    game.leagueRoundId == null &&
    !bundle.players.some((player) => player.userId === game.createdBy)
  ) {
    moderationPeople.push({ userId: game.createdBy, name: null, organiser: true });
  }
  const moderationRound = { target: { kind: 'game' as const, gameId }, name: game.name };
  const moderationStart: ReportOrBlockStart =
    moderationPeople.length > 0
      ? { kind: 'game', round: moderationRound, players: moderationPeople }
      : { kind: 'round', round: moderationRound };
  const anyWithdrawKind = playerWithdrawKind({ ...game, cupRunning }, me?.player, isOrganiser);
  // En avledet kamp har ingen egne slag å trekke seg fra, men et trekk fra cupen
  // gjelder den også (#2752).
  const withdrawKind = derived && anyWithdrawKind !== 'cup' ? null : anyWithdrawKind;
  // #2840 del 3: før start har en lagrunde en rad til laget ditt, under billetten
  // (tegningen v3.1, «Veien inn fra runden»). Bare da spør raden etter laget. Del 4:
  // arrangøren også, for med lagpåmelding står hen ikke på lista, og med godkjenning
  // heller ikke etter at laget er sendt.
  const teamShortId =
    game.status === 'scheduled' && game.registrationType === 'team' && (me || isOrganiser)
      ? (game.shortId ?? null)
      : null;
  // #2840 del 4 (eierens svar 2): arrangøren av en lagrunde med påmelding står ikke på
  // lista fra start (`organiserStartsOnRoster`), og får «Meld på laget ditt» med seg selv
  // som kaptein. Kortet ser selv etter om du alt har et lag; da står raden under i stedet.
  const ownTeamShortId =
    teamShortId !== null && isOrganiser && !me && game.registrationMode != null && game.registrationMode !== 'invite_only'
      ? teamShortId
      : null;

  // #2297: kortet før runden, når handicapet er fire uker gammelt eller mer.
  // Kolonnene er NOT NULL, men et kort uten tall eller dato har ingenting å
  // spørre om.
  const hcpCard =
    game.status === 'scheduled' &&
    me != null &&
    !receipt &&
    profile?.hcpIndex != null &&
    profile.handicapUpdatedAt != null &&
    isHandicapAgeStale(profile.handicapUpdatedAt)
      ? { profile, hcp: profile.hcpIndex, updatedAt: profile.handicapUpdatedAt }
      : null;

  const confirmHandicap = async () => {
    if (!hcpCard || confirmingHcp.current) return;
    confirmingHcp.current = true;
    setConfirming(true);
    let result: Awaited<ReturnType<typeof saveHandicap>>;
    try {
      // Ruta skriver hele raden, så den leses rett før.
      latestProfile.begin();
      const read = await readBeforeSave(userId);
      if (read.ok && read.profile.hcpIndex !== hcpCard.hcp) {
        // Endret et annet sted. Vis tallet, og la spilleren svare på det.
        setProfile(read.profile);
        // Er datoen også ny, har kortet ingenting å spørre om. Da sier linja hvilket tall som gjelder.
        if (!isHandicapAgeStale(read.profile.handicapUpdatedAt)) setReceipt('elsewhere');
        return;
      }
      result = read.ok ? await saveHandicap(read.profile, hcpCard.hcp) : read;
    } catch {
      result = { ok: false, reason: 'network' };
    } finally {
      confirmingHcp.current = false;
      setConfirming(false);
    }
    if (!result.ok) {
      Alert.alert(describeHandicapSaveFailure(result.reason));
      return;
    }
    // Ruta har stemplet tidspunktet. Kortet går bort med én gang, og profilen
    // hentes på nytt bak det.
    setProfile({ ...hcpCard.profile, handicapUpdatedAt: new Date().toISOString() });
    void loadProfile();
  };

  const receiptText = receipt === 'saved' ? HANDICAP_TEXT.receipt : nowElsewhere;

  const sheetProfile = sheet.profile;
  const closeSheet = (after: 'update' | 'receipt') => {
    focusAfterSheet.current = after;
    setSheet((current) => ({ ...current, open: false }));
  };

  /** Arket endrer bare tallet. Resten av raden sendes slik den står nå. */
  const saveSheet = async (signed: number) => {
    try {
      latestProfile.begin();
      const read = await readBeforeSave(userId);
      if (!read.ok) return read;
      // Urørt her og endret et annet sted: vis tallet, som «Ja, stemmer».
      if (signed === sheetProfile?.hcpIndex && signed !== read.profile.hcpIndex) {
        takeProfile(read.profile);
        return null;
      }
      return await saveHandicap(read.profile, signed);
    } catch {
      return { ok: false as const, reason: 'network' as const };
    }
  };

  const onHandicapSaved = (signed: number) => {
    if (profile) setProfile({ ...profile, hcpIndex: signed, handicapUpdatedAt: new Date().toISOString() });
    setReceipt('saved');
    void loadProfile();
    closeSheet('receipt');
  };

  const openScorecard = () =>
    roundCardFromTile(bundle, userId, { isAdmin: viewerIsAdmin })
      ? openOrReturn(navigation, 'RoundCard', { gameId })
      : navigation.navigate('Scorecard', { gameId });
  // #3174: et rundekort i gang viser slagene mine og matchene mine. Alt annet på
  // billetten (felt, avatarrad, plass på tavla) hører til en vanlig runde.
  const roundCardActive = own !== null && stub.kind === 'active';
  // Lagets slag står på kapteinens rad på et lagball-hull, så eieren spørres per hull.
  const cardMode = cardModeFor(game);
  const strokesSoFar = scores.reduce(
    (sum, row) =>
      row.userId === scoreOwnerForHole(cardMode, row.holeNumber, userId, myCaptainId) && holes.includes(row.holeNumber)
        ? sum + (row.strokes ?? 0)
        : sum,
    0,
  );
  // #3174: etter leveringen står veien videre på første skjerm, der «Kortet er levert og godkjent.» sto.
  const finishOnTicket =
    stub.kind === 'active' &&
    stub.state === 'submitted_approved' &&
    // Går veien videre til den andre halvdelen, er det den billetten viser.
    !stub.bridge &&
    readyToFinish(bundle, userId);
  const ticketStubView = (
    <TicketStub
      stub={stub}
      gameId={gameId}
      deliverInGameId={bridge?.deliver ? bridge.gameId : undefined}
      deliverUnder={toFrontNine !== null}
      courseName={bundle.courseName}
      teeOffAt={game.scheduledTeeOffAt}
      calendarEvent={calendarEvent(bundle, me?.player)}
      runningTotal={runningTotal}
      flightCta={flightCtaLabel(flightDeliveryFor(bundle, localScores, userId, siblingCards).length)}
      onChanged={refresh}
      onNavigate={navigation.navigate}
      // `push`, ikke `navigate`: samme skjermnavn ville byttet ut denne, og
      // tilbake fra verten ville gått forbi kampen du kom fra (#2746, regel 1).
      onOpenGame={(id) => navigation.push('GameHome', { gameId: id })}
      onFinish={finishOnTicket ? () => navigation.navigate('EndGame', { gameId }) : undefined}
      bundle={bundle}
      noPeerApproves={noPeerApproves(roster, mode, [userId])}
      roundCard={roundCardActive ? { strokes: strokesSoFar, progress: !own?.many } : undefined}
    />
  );

  return (
    <SearchScrollView
      ref={scrollRef}
      {...KEYBOARD_SCROLL_PROPS}
      // #1954 D3: luften under innholdet står over systemlinja, og ikke mens tastaturet er oppe (useBottomInsetUnlessKeyboard).
      contentContainerStyle={[ui.scroll, styles.scroll, { paddingBottom: 20 + bottomInset }]}
      testID="game-home-screen"
    >
      {/* #1980: slag som strandet i køen, synlig også i butikkbygget. */}
      <SyncBanner gameId={gameId} />
      <UnsavedChoiceNotice
        gameId={gameId}
        siblingGameId={bundle.segmentSibling?.gameId}
        onOpenHole={(holeNumber, holeGameId) =>
          openOrReturn(navigation, 'Hole', { gameId: holeGameId, holeNumber, ...bundleHoleHeader(bundle) })
        }
      />

      {/* #2464 del 3: «Står du på <bane>?», bare mens runden pågår. */}
      <CoursePositionAsk
        courseId={game.courseId}
        courseName={bundle.courseName}
        active={game.status === 'active'}
        teeOffAt={game.scheduledTeeOffAt}
        leagueRound={game.leagueRoundId != null}
      />

      {me?.player.rejectionReason ? (
        <View style={ui.banner} testID="rejected-banner">
          <Text style={ui.body}>Kortet ditt ble sendt tilbake.</Text>
          {me.player.rejectionReason !== NO_REJECTION_REASON ? (
            <Text style={ui.muted}>{me.player.rejectionReason}</Text>
          ) : null}
          {/* #2220: webbens ordlyd (`game.home.rejectionBannerSuffix`). Veien
              dit er «Rediger hullene» på scorekortet. */}
          <Text style={ui.body}>Rediger hullene og lever på nytt.</Text>
        </View>
      ) : null}

      {/* #2840: «Meld på laget ditt» over billetten (tegningen ownTeam). */}
      {ownTeamShortId ? (
        <OwnTeamCard
          shortId={ownTeamShortId}
          onOpen={() => openOrReturn(navigation, 'RoundInvite', { shortId: ownTeamShortId, src: null })}
        />
      ) : null}

      {hcpCard ? (
        <HandicapCard
          hcp={hcpCard.hcp}
          updatedAt={hcpCard.updatedAt}
          busy={confirming}
          onConfirm={() => void confirmHandicap()}
          onUpdate={() =>
            openSheet(() =>
              setSheet((current) => ({ open: true, opening: current.opening + 1, profile: hcpCard.profile })),
            )
          }
          updateRef={updateRef}
        />
      ) : null}
      {receiptText !== null && game.status === 'scheduled' ? (
        <HandicapReceipt text={receiptText} receiptRef={receiptRef} />
      ) : null}
      {sheetProfile?.hcpIndex != null && sheetProfile.handicapUpdatedAt != null ? (
        <HandicapSheet
          key={sheet.opening}
          open={sheet.open}
          stored={sheetProfile.hcpIndex}
          updatedAt={sheetProfile.handicapUpdatedAt}
          onSave={saveSheet}
          onSaved={onHandicapSaved}
          onCancel={() => closeSheet('update')}
          onDismissed={moveFocusAfterSheet}
        />
      ) : null}

      {roundCardActive && own?.many ? (
        <RoundCardSummary
          title={bundle.courseName ?? game.name}
          played={filled.length}
          total={holes.length}
          strokes={strokesSoFar}
        >
          {ticketStubView}
        </RoundCardSummary>
      ) : (
        <GameTicket
          kicker={bundle.courseName ? (bundle.roundMatches?.cupName || game.name) : null}
          title={bundle.courseName ?? game.name}
          headerLine={ticketHeaderLine(bundle, me?.player)}
          statusLabel={STATUS_LABELS[game.status as GameStatus] ?? game.status}
          fields={roundCardActive ? [] : own ? fields.filter((field) => field.testID !== 'ticket-strokes') : fields}
          roster={me && !roundCardActive ? { players: bundle.players, userId, flightNumber: me.player.flightNumber } : null}
        >
          {ticketStubView}
        </GameTicket>
      )}

      {strokesOpen && hasGroupToShow(group) ? (
        <GroupStrokesSheet group={group} onClose={() => setStrokesOpen(false)} />
      ) : null}

      {teamShortId ? (
        <TeamLink
          shortId={teamShortId}
          onOpen={() => openOrReturn(navigation, 'TeamPage', { shortId: teamShortId })}
          style={styles.teamLink}
        />
      ) : null}

      {/* #2749: hva runden koster og hva det spilles om, rett under billetten
          før runden (`Venterom-forslag-lenke-foldet`). Kortet er spillerens, så
          bare med en rad i spillet; premiebordet ser alle. */}
      {game.status === 'scheduled' ? (
        <>
          {me ? (
            <PaymentCard
              view={paymentView({
                entryFeeKr: game.entryFeeKr,
                paymentLink: game.paymentLink,
                paidAt: bundle.myPaidAt,
              })}
            />
          ) : null}
          <PrizeTable prizes={game.prizes} />
        </>
      ) : null}

      {/* #2750: velg eller bytt flight selv, rett under billetten. */}
      {flightPickerVisible(bundle, userId, stub.kind) ? (
        <FlightPicker bundle={bundle} userId={userId} onChanged={refresh} />
      ) : null}

      {own && me ? (
        <OwnMatches overview={own} onOpen={(id) => openOrReturn(navigation, 'Leaderboard', { gameId: id })} />
      ) : null}

      {inPlay && !groupCard ? (
        <GameTiles
          supported={supported}
          scorecard={!derived}
          holeByHole={game.status === 'finished' && holeByHoleKind(game) !== null}
          onBoard={() => navigation.navigate('Leaderboard', { gameId })}
          onHoleByHole={() => navigation.navigate('HoleByHole', { gameId, gameName: game.name })}
          // #3113: etter runden åpner «Scorekort» kortene til alle i runden, med
          // ditt eget valgt først. Under runden er det eget kort, som før.
          onScorecard={openScorecard}
          onRules={scrollToRules}
        />
      ) : null}

      {/* #2749: under runden står bare premiebordet, under flisene
          (`Venterom-forslag-runden-foldet`). Kontingenten er borte. */}
      {game.status === 'active' ? <PrizeTable prizes={game.prizes} /> : null}

      {/* #2752: cup-rommet, som `CupStandingsLink` på nettet. */}
      {game.tournamentId ? (
        <View style={own ? styles.afterMatches : null}>
          <CupGameLink onPress={() => openOrReturn(navigation, 'Cup', { cupId: game.tournamentId as string })} />
        </View>
      ) : null}

      {/* #3199: hele sluttspillet, fra en av ballene. */}
      {knockoutId ? (
        <CupGameLink
          label={KNOCKOUT_TEXT.seeAll}
          onPress={() => openOrReturn(navigation, 'Knockout', { knockoutId })}
          testID="open-knockout"
        />
      ) : null}

      {/* #3174: på et rundekort står matchene og «Se cupen» først, som på tegningen. */}
      {inPlay && groupCard ? (
        <CupGameLink label={TICKET_TEXT.tileScorecard} onPress={openScorecard} testID="open-scorecard" />
      ) : null}

      {approvals.length > 0 ? (
        <Tap
          accessibilityRole="button"
          style={ui.buttonSecondary}
          onPress={() => navigation.navigate('Approve', { gameId })}
          testID="open-approve"
        >
          <Text style={ui.buttonSecondaryText}>{approveButton(approvals.length)}</Text>
        </Tap>
      ) : null}

      {showRoster ? (
        <>
          <Text accessibilityRole="header" style={ui.sectionHead}>
            {TICKET_TEXT.roster}
          </Text>
          <View style={[ui.card, styles.card, wrap.row && styles.rosterWraps]} testID="roster">
            {bundle.players.map((player) => (
              <RosterRow
                key={player.userId}
                // I en cup er flighten 1 for alle gruppene, så den vises ikke (#3199).
                player={game.tournamentId != null ? { ...player, flightNumber: null } : player}
                isMe={player.userId === userId}
                gameMode={mode}
                players={bundle.players}
                wolfRule={wolfRotationRule(game.modeConfig)}
                teamNames={game.cupTeamNames ?? game.teamNames}
              />
            ))}
          </View>
        </>
      ) : null}

      {/* #3174: rundekortet er lagret som slagspill, men reglene er matchenes. */}
      {groupCard ? null : (
        <RulesSection
          gameMode={game.gameMode}
          modeConfig={game.modeConfig}
          headingRef={rulesHeadingRef}
          onLayout={(event) => {
            rulesY.current = event.nativeEvent.layout.y;
          }}
        />
      )}

      {/* #3019 (tegning 9): under reglene. Uten medspillere med konto (bare
          gjester, som ikke kan blokkeres) går lenka rett til rapporten om runden. */}
      <ModerationLink
        label={moderationPeople.length > 0 ? MODERATION_TEXT.entry : MODERATION_TEXT.reportRound}
        onPress={() => openSheet(() => setModerationOpen(true))}
        style={styles.moderationLink}
        testID="game-home-moderation"
      />
      {moderationOpen ? (
        <ReportOrBlockSheet
          start={moderationStart}
          blockerId={userId}
          onClose={() => setModerationOpen(false)}
        />
      ) : null}

      <PlayerWithdraw
        gameId={gameId}
        scoresGameId={scoresId}
        gameName={game.name}
        kind={withdrawKind}
        bodyActive={mixedRoundWithdrawText(bundle, freshScores)?.self(userId)}
        onChanged={refresh}
        onLeft={() => backTo(navigation, 'Home')}
        onCup={() =>
          game.tournamentId
            ? openOrReturn(navigation, 'CupWithdraw', { cupId: game.tournamentId })
            : undefined
        }
      />

      {/* Arrangør-seksjonen henger på `created_by`, ikke på et admin-flagg:
          appen er arrangørens flate, Sekretariatet bor på nettsiden. I en
          ligaflight er ingen spiller arrangør (#2688): den som startet
          flighten er bare `created_by`, og ligaen styrer runden. */}
      {isOrganiser ? (
        <OrganiserSection
          bundle={bundle}
          scores={freshScores}
          userId={userId}
          onChanged={refresh}
          finishOnTicket={finishOnTicket}
          onFinish={(door) => {
            if (door.to === 'EndGame') navigation.navigate('EndGame', { gameId: door.gameId });
            if (door.to === 'CupFinish') openOrReturn(navigation, 'CupFinish', { cupId: door.cupId });
          }}
          onOpenPayments={() => openOrReturn(navigation, 'PaymentStatus', { gameId })}
          // `push`, som `onOpenGame` over: tilbake skal gå til matchen.
          onOpenRound={(id) => navigation.push('GameHome', { gameId: id })}
        />
      ) : null}

      {/* #3138: på en ferdig runde med gjest. Ruta svarer hvem som kan sende
          (arrangøren, admin, og verten for sine egne gjester), så seksjonen
          står utenfor arrangør-sjekken over. */}
      <GuestResultSection bundle={bundle} scores={localScores} />

      {errorText ? (
        <Text style={ui.muted} testID="game-stale">
          {STALE_NOTE}
        </Text>
      ) : null}
    </SearchScrollView>
  );
}

/**
 * Del-ikonet i toppen. Knappen bærer etiketten; ikonet i den er dekor. Feiler
 * delingsarket, sier en melding det. Toppen har ingen plass til en linje, og
 * feilen er forbigående, så den står ikke fast som på lenkeknappene.
 */
function ShareLiveButton({ token }: { token: string }) {
  const { colors } = useTheme();
  const share = useCallback(async () => {
    const result = await shareLiveFollow(token);
    if (!result.ok) Alert.alert(TICKET_TEXT.shareFailed);
  }, [token]);
  return (
    <Tap
      accessibilityRole="button"
      accessibilityLabel={TICKET_TEXT.share}
      hitSlop={8}
      onPress={() => void share()}
      style={styles.headerButton}
      testID="share-live"
    >
      <DelIcon color={colors.text} size={20} strokeWidth={1.8} />
    </Tap>
  );
}

/**
 * Én rad i spillerlista. Eksportert for render-testen (samme grep som
 * `LeaderboardBody`) — hva raden SIER er delt logikk i `rosterMarks`, men at
 * den lange wolf-merkelappen faktisk får plass er det bare en render som
 * svarer på.
 *
 * Statusen står for seg (#1879): «Levert» og «Godkjent» får en hake foran
 * ordet — glyfen leses raskere i en tett liste. Aldri haken alene: den er lik
 * for begge, så det er ordet som skiller dem. «Trukket» har ingen glyf som
 * leses riktig uten ord, og står derfor som tekst. Haken følger tilstanden
 * (`rosterStatusKind`), ikke ordet: «Levert av Ola» (#2200) er også levert.
 */
export function RosterRow({
  player,
  isMe,
  gameMode,
  players,
  wolfRule = 'trailing',
  teamNames,
}: {
  player: BundlePlayer;
  isMe: boolean;
  gameMode: GameMode;
  /** Hele rosteret — `rosterMarks` teller selv n-en wolf-rotasjonen går over. */
  players: readonly BundlePlayer[];
  /** Spillets wolf-regel: hvor den faste rundgangen slutter (#2314). */
  wolfRule?: WolfRotationRule;
  /** #2479: the teams' names (`game.teamNames`). */
  teamNames?: TeamNames;
}) {
  const { colors, ui } = useTheme();
  const wrap = useWrappingRow();
  const marks = rosterPlacementMarks(player, gameMode, players, wolfRule, teamNames);
  const kind = rosterStatusKind(player);
  const status = rosterStatus(player, players);
  const checked = kind === 'submitted' || kind === 'approved';

  return (
    <View style={[styles.rosterRow, wrap.row, wrap.row && styles.rosterRowWraps]} testID={`roster-row-${player.userId}`}>
      <Text style={[ui.body, styles.rosterName, wrap.text, isMe && styles.meName]} testID={`roster-name-${player.userId}`}>
        {displayName(player)}
        {isMe ? ' (deg)' : ''}
      </Text>
      {marks.length > 0 || status ? (
        <View style={styles.rosterRight}>
          {marks.length > 0 ? (
            // `flexShrink` på begge sider: «Wolf på hull 3, 6, 9, 12, 15 og 18» er
            // den lengste merkelappen som finnes, og uten dette renner den ut av
            // raden på en smal telefon i stedet for å brekke (#1842-lærdommen —
            // tekst som klippes er tekst som lyver).
            <Text
              style={[ui.muted, styles.rosterMarks]}
              testID={`roster-marks-${player.userId}`}
            >
              {marks.join(' · ')}
            </Text>
          ) : null}
          {status ? (
            <View style={styles.rosterStatus} testID={`roster-status-${player.userId}`}>
              {checked ? (
                <HakeIcon
                  color={kind === 'approved' ? colors.primary : colors.muted}
                  size={16}
                  testID={`roster-status-check-${player.userId}`}
                />
              ) : null}
              <Text style={ui.muted}>{status}</Text>
            </View>
          ) : null}
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  // Tegning 9: 12 pt under reglene.
  moderationLink: { marginTop: 12 },
  headerButton: { minWidth: 44, minHeight: 44, alignItems: 'center', justifyContent: 'center' },
  /**
   * Designets marger: 16 pt fra kantene, og billetten 8 pt under toppen. Den
   * felles toppen (#2403) er designets rad (8 + 44 pt).
   */
  scroll: { paddingHorizontal: 16, paddingTop: 8 },
  // #3174 (tegning 6): luft mellom matchene og «Se cupen».
  afterMatches: { marginTop: 10 },
  // Skjermen har alt kanten og 8 pt mellom delene: raden får de 4 som mangler til 12.
  teamLink: { marginHorizontal: 0, marginTop: 4 },
  // #2700: designets kortradius (16) under billetten. `ui.card` har fortsatt 12
  // på skjermene som ikke er gått gjennom ennå.
  card: { borderRadius: 16 },
  rosterRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: 12,
  },
  // Statusen på egen linje står nærmere sitt eget navn enn det neste.
  rosterWraps: { gap: 16 },
  rosterRowWraps: { rowGap: 2 },
  rosterName: { flexShrink: 1 },
  rosterRight: {
    flexShrink: 1,
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'flex-end',
    alignItems: 'center',
    columnGap: 8,
  },
  rosterMarks: { flexShrink: 1, textAlign: 'right' },
  rosterStatus: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  // Egen familie, ikke `fontWeight` — expo-font velger snitt på familienavn.
  // Halvfet som resten av appen; fet er sollysets (#2700).
  meName: { fontFamily: FONTS.sansSemiBold },
});
