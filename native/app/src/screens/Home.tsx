// Native N3 (#1825): hjem — spillerens spill.
//
// Cachen tegnes med én gang og refetchen skjer i bakgrunnen (samme mønster som
// spill-bundelen). Derfor ser skjermen aldri tom ut mens nettet henter, og en
// feilet refetch lar den forrige lista stå: feilteksten dukker bare opp når vi
// ikke har noe å vise i det hele tatt.
//
// #1906 tok footeren bort. E-posten, «Konto», «Sync-lab» og «Logg ut» lå der
// som fire lenker under spillene dine — alt sammen ting som handler om deg og
// ikke om runden. De bor i profil-rommet nå. Hjem handler igjen bare om spill.
//
// #2385: Hjem har ingen navigasjonslinje (designlerretet). Veiene til
// profil-rommet er «Profil» i menyen nederst (#3101) og HCP-pillen her (Hjem v2,
// eierens svar 30.09: «Trykk på HCP-pillen», og 18.12: «hcp kan være som i dag»). Uten handicap viser pillen bare
// fornavnet, og er profilen aldri hentet, står lenka «Profil» der pillen skulle
// stått, så profilen aldri blir uten dør.
//
// #2759: konvolutten ved siden av pillen åpner innboksen (eierens svar 02.11: «Ja,
// knapp på Hjem»). Den står så lenge Innboks ikke er en fane i bunnmenyen (#3101,
// eierens svar 18.12: «innboks kan være som i dag»). Tallet kommer fra serveren ved fokus og
// når appen kommer i forgrunnen, uten realtime: det samme kallet merker sakene som
// er gjort, så tallet faller uten at innboksen åpnes. Feiler kallet, står det forrige.
//
// #2254 gjorde Hjem til startboden. Fra toppen: datoen som tittel, med
// profil-pillen («Sigrid · HCP 12,4») til høyre, heltekortet for runden du er
// midt i (med godkjenningsraden under), «Flere runder i gang», billetten for
// neste start, «Mine spill» og «Forrige runde». «Opprett spill» står nederst
// når en runde pågår, og øverst ellers, som før (eierens svar på #2254).
//
// #2385 la toppen og margene på designlerretet (`Hjem-forslag`): tittelen står
// 16 pt under statuslinja, HCP-pillen står til høyre for den,
// seksjonsoverskriftene er små etiketter (12 pt) uten ikon, kortene står 16 pt
// fra kanten og tekstene 20 pt inn.
//
// Heltekortet og billetten leser spill-bundelen og slagene som ligger på
// enheten (`data/homeHero.ts`). Hvert fokus leser dem på nytt med én gang, så
// et hull tastet i flymodus flytter ringen også uten nett, og henter dem så fra
// serveren når lista har svart.
//
// #2638 Del 2: «Ligaene dine» står rett etter «Neste start» (tegning 1a/1b),
// fra `GET /api/liga`. Seksjonen er best-effort: en tom liste eller et kall som
// feiler gir ingen seksjon og ingen feilboks, så Hjem aldri blir verre av
// ligaen.
//
// Hjem v2 (#2385): «Forrige runde» leser det samme for runden som ble avsluttet
// sist, så raden kan vise poengene dine («34 poeng», designet) i formatene der
// tavla viser poeng. Samme hentinger som spillets side og tavla gjør (bundelen,
// `seedGameScores`, og valgene i wolf og bingo bango bongo), bare for den ene
// runden, og bundelen og slagene bare én gang etter at den er avsluttet.
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import {
  ActivityIndicator,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { Tap } from '../components/Tap';
import { useFocusEffect } from '@react-navigation/native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { firstName } from '../../../../lib/firstName';
import { isHandicapStale } from '../../../../lib/handicap/staleness';
import { STATUS_LABELS, type GameStatus } from '../../../../lib/games/status';
import type { AppCupSummary } from '../../../../lib/cup/appCupView';
import type { AppLeagueSummary } from '../../../../lib/league/appLeagueView';
import { KavalkadeHomeBanner } from '../components/kavalkade/KavalkadeDoors';
import { RareShotBanner } from '../components/home/RareShotBanner';
import { LeagueHomeRow } from '../components/league/LeagueHomeRow';
import { MarkerQueueCard } from '../components/league/MarkerQueueCard';
import { CupHomeRow } from '../components/cup/CupHomeRow';
import { HomeHeroCard } from '../components/home/HomeHeroCard';
import { CUP_APP_TEXT } from '../lib/cupCopy';
import { LastRoundCard } from '../components/home/LastRoundCard';
import { NextStartTicket } from '../components/home/NextStartTicket';
import type { GameBundle } from '../data/gameBundle';
import {
  fetchCardExtras,
  loadCardBundle,
  loadFinishedRound,
  refreshCardBundle,
  refreshFinishedRound,
  type CardBundle,
} from '../data/homeHero';
import { onStrokeReplaced } from '../data/strokeReplaced';
import { keepHomeLast, loadHomeLast, type HomeProfile } from '../data/homeLast';
import {
  loadHomeCards,
  refreshHomeCards,
  splitHomeCards,
  type HomeCard,
  type HomeList,
} from '../data/homeList';
import { fetchMyCups } from '../data/cup';
import { fetchMyKnockouts } from '../data/knockout';
import type { MyKnockout } from '../../../../lib/knockout/wire';
import { KnockoutHomeRow } from '../components/home/KnockoutHomeRow';
import { KNOCKOUT_TEXT } from '../lib/knockoutCopy';
import { fetchTerminliste } from '../data/terminliste';
import { TerminDayCard, TerminDayHeading, TerminLeagueRow, TerminRow } from '../components/terminliste/TerminRow';
import { TERMIN_TEXT, dayHeading, dayLabelText } from '../lib/terminlisteCopy';
import { clubRoundsForHome, clubSectionGroups } from '../lib/clubRounds';
import { openOrReturn } from '../lib/backTo';
import type { AppTerminEntry } from '../../../../lib/games/appTerminView';
import { fetchInboxUnreadCount } from '../data/inbox';
import { fetchMyLeagues } from '../data/league';
import { claimSurveyOpening } from '../data/leagueSurvey';
import { fetchOwnProfile } from '../data/profile';
import { startSyncTriggers } from '../data/syncTriggers';
import { KonvoluttIcon, PinFlagHero } from '../components/icons/Icons';
import { ACTIVE_CARD_LABELS, formatTeeOff } from '../lib/display';
import { roundStartIso } from '../lib/roundStart';
import { holeHeaderParams } from '../lib/holeHeader';
import { HOME_TEXT, hcpA11yLabel, profileA11yLabel } from '../lib/homeCopy';
import { inboxButtonLabel } from '../lib/inboxCopy';
import { ENABLED_TABS, visibleTabs } from '../lib/tabBar';
import { LEAGUE_TEXT } from '../lib/leagueCopy';
import { MARKER_TEXT, markerCardSubtitle } from '../lib/markerCopy';
import { formatWeekdayDayMonth } from '../lib/homeDates';
import { useKavalkadeStatus } from '../lib/useKavalkadeStatus';
import { useOnResume } from '../lib/useOnResume';
import { useNewVersion } from '../lib/useNewVersion';
import { NEW_VERSION_TEXT } from '../lib/newVersionCopy';
import { buildHeroModel, pickHeroCard } from '../lib/homeHero';
import { countsPoints, lastRoundPoints } from '../lib/lastRound';
import type { ScoringExtras } from '../lib/scoringContext';
import { PROFILE_TEXT, formatHcpNb } from '../lib/profileCopy';
import { useStackedText } from '../lib/useStackedText';
import { DELETE_TEXT } from '../lib/cupDeleteCopy';
import { formatMessage } from '../lib/kavalkadeCopy';
import type { ScreenProps } from '../navigation';
import { useSession } from '../session';
import { FONTS, PILL, fraunces, interLine, useTheme, TITLE_TEXT_CAP } from '../theme';
import { PushPromptCard } from '../components/PushPromptCard';
import { StatusBarBand } from '../components/StatusBarBand';
// Egen linje (main tok TAP ut av theme-linja over): grenen står rent alene og som sammenslått med main.
import { TAP } from '../theme';

export function Home({ navigation, route }: ScreenProps<'Home'>) {
  const { colors, ui } = useTheme();
  const { userId } = useSession();
  // Uten navigasjonslinje står innholdet rett under statuslinja.
  const insets = useSafeAreaInsets();
  const kavalkade = useKavalkadeStatus();
  const [list, setList] = useState<HomeList | null>(null);
  const [errorText, setErrorText] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [profile, setProfile] = useState<HomeProfile | null>(null);
  // «Ligaene dine» (#2638): tom = ingen seksjon, også når kallet feilet.
  const [leagues, setLeagues] = useState<AppLeagueSummary[]>([]);
  const [cups, setCups] = useState<AppCupSummary[]>([]);
  // `null` til serveren eller telefonen har svart.
  const [knownKnockouts, setKnockouts] = useState<MyKnockout[] | null>(null);
  const knockouts = knownKnockouts ?? [];
  // #2753 D4: klubbturneringene du kan melde deg på, fra terminlista.
  const [clubRounds, setClubRounds] = useState<AppTerminEntry[]>([]);
  // #2839: klubbligaene du kan melde deg på, i samme seksjon som klubbrundene.
  const [joinableLeagues, setJoinableLeagues] = useState<AppLeagueSummary[]>([]);
  const [heroData, setHeroData] = useState<CardBundle | null>(null);
  const [heroPair, setHeroPair] = useState<CardBundle | null>(null);
  const [ticketBundle, setTicketBundle] = useState<GameBundle | null>(null);
  const [lastData, setLastData] = useState<CardBundle | null>(null);
  // Wolf- og BBB-valgene for forrige runde; bare nettet har dem.
  const [lastExtras, setLastExtras] = useState<{ gameId: string; extras: ScoringExtras } | null>(
    null,
  );
  // Økes når enheten skal leses på nytt: ved hvert fokus og etter en henting.
  const [deviceTick, setDeviceTick] = useState(0);

  // Drain-triggerne (nett tilbake, app i forgrunnen, intervall) skal gå så
  // lenge appen er innlogget, ikke bare mens en hull-side står åpen. Hjem er
  // rota i stacken, så her lever de like lenge som sesjonen.
  useEffect(() => startSyncTriggers(), []);

  // Kvitteringen etter en slettet cup (#2752), borte når du går videre.
  const deletedCup = route.params?.deletedCup;
  useEffect(() => navigation.addListener('blur', () => navigation.setParams({ deletedCup: undefined })), [navigation]);
  // Hjem står montert der du forlot den, ofte langt nede ved «Cupene dine». Kvitteringen er øverst.
  const homeScroll = useRef<ScrollView>(null);
  const receiptShows = useRef(false);
  useEffect(() => {
    receiptShows.current = deletedCup !== undefined;
    if (deletedCup) homeScroll.current?.scrollTo({ y: 0, animated: false });
  }, [deletedCup]);

  // Spørreskjemaet om en ferdig liga åpner seg selv én gang (#3044), bare når
  // Hjem står fremst. Står kvitteringen der, venter det til neste besøk. Serveren
  // sier ja én gang, så et ja som kom etter at du gikk videre, blir husket her.
  const waitingSurvey = useRef<string | null>(null);
  const showWaitingSurvey = useCallback(() => {
    const leagueId = waitingSurvey.current;
    if (!leagueId || receiptShows.current || !navigation.isFocused()) return;
    waitingSurvey.current = null;
    openOrReturn(navigation, 'LeagueSurvey', { leagueId, selfOpened: true });
  }, [navigation]);
  useEffect(() => navigation.addListener('focus', showWaitingSurvey), [navigation, showWaitingSurvey]);
  const openSurvey = useCallback(
    async (leagueId: string) => {
      if (receiptShows.current || !navigation.isFocused()) return;
      if (await claimSurveyOpening(leagueId)) waitingSurvey.current = leagueId;
      showWaitingSurvey();
    },
    [navigation, showWaitingSurvey],
  );

  const [unread, setUnread] = useState(0);
  const latestUnread = useRef(0);
  // #3101: er Innboks en fane, har menyen prikken, og konvolutten er borte herfra.
  const envelope = !visibleTabs(ENABLED_TABS).includes('inbox');

  const refresh = useCallback(async () => {
    setRefreshing(true);
    setDeviceTick((n) => n + 1);
    // Hilsenen og HCP-pillen. Feiler den, står det telefonen sist visste, og uten det
    // bare datoen.
    void fetchOwnProfile(userId)
      .then((fresh) => {
        setProfile(fresh);
        return keepHomeLast('profile', userId, fresh);
      })
      .catch(() => undefined);
    // Tallet på konvolutten. Bare det siste svaret teller.
    if (envelope) {
      const unreadCall = ++latestUnread.current;
      void fetchInboxUnreadCount().then((count) => {
        if (count !== null && unreadCall === latestUnread.current) setUnread(count);
      });
    }
    // Ligaene: best-effort, og en feil skjuler seksjonen.
    void fetchMyLeagues().then(
      (result) => {
        setLeagues(result.ok ? result.leagues : []);
        setJoinableLeagues(result.ok ? result.joinable : []);
        if (result.ok && result.surveyToOpen) void openSurvey(result.surveyToOpen);
      },
      () => {
        setLeagues([]);
        setJoinableLeagues([]);
      },
    );
    // Cupene: best-effort, og en feil skjuler seksjonen.
    void fetchMyCups().then(
      (result) => setCups(result.ok ? result.cups : []),
      () => setCups([]),
    );
    // #3199: sluttspillene. Feiler den, står det telefonen sist visste.
    void fetchMyKnockouts()
      .then((result) => {
        if (!result.ok) return;
        setKnockouts(result.knockouts);
        return keepHomeLast('knockouts', userId, result.knockouts);
      })
      .catch(() => undefined);
    // Klubbturneringene: best-effort, og en feil skjuler seksjonen. Hentes på
    // nytt ved hvert fokus, så en runde du meldte deg av, står her igjen.
    void fetchTerminliste().then(
      (result) => setClubRounds(result.ok ? clubRoundsForHome(result.view.entries, new Date()) : []),
      () => setClubRounds([]),
    );
    try {
      const fresh = await refreshHomeCards(userId);
      setList(fresh);
      setErrorText(null);
      const { active, scheduled, finished } = splitHomeCards(fresh.cards);
      const hero = pickHeroCard(active).hero;
      const ticket = scheduled[0];
      // Forrige runde bare når formatet teller poeng: ellers står brutto, som
      // `refreshHomeCards` alt har hentet.
      const last = finished[0] && countsPoints(finished[0].gameMode) ? finished[0] : null;
      await Promise.allSettled([
        hero ? refreshCardBundle(hero.gameId, { withScores: true }) : null,
        hero?.pairedGameId ? refreshCardBundle(hero.pairedGameId, { withScores: true }) : null,
        ticket ? refreshCardBundle(ticket.gameId) : null,
        last ? refreshFinishedRound(last.gameId) : null,
        last
          ? fetchCardExtras(last.gameId, last.gameMode).then((extras) => {
              // En feilet henting (`null`) lar forrige svar stå.
              if (extras) setLastExtras({ gameId: last.gameId, extras });
            })
          : null,
      ]);
      setDeviceTick((n) => n + 1);
    } catch (err: unknown) {
      // Har vi noe fra før, blir det stående — en dårlig forbindelse skal ikke
      // tømme skjermen.
      setErrorText(err instanceof Error ? err.message : String(err));
    } finally {
      setRefreshing(false);
    }
  }, [userId, envelope, openSurvey]);

  // Cachen først, så nettet. To effekter fordi cachen bare skal leses én gang.
  useEffect(() => {
    let cancelled = false;
    void loadHomeCards()
      .then((cached) => {
        if (!cancelled && cached) setList((current) => current ?? cached);
      })
      .catch(() => {
        // Ingen brukbar cache er ikke en feil — refetchen svarer uansett.
      });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    let cancelled = false;
    void loadHomeLast('profile', userId)
      .then((last) => {
        if (!cancelled && last) setProfile((current) => current ?? last);
      })
      .catch(() => undefined);
    void loadHomeLast('knockouts', userId)
      .then((last) => {
        if (!cancelled && last) setKnockouts((current) => current ?? last);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [userId]);

  useFocusEffect(
    useCallback(() => {
      void refresh();
    }, [refresh]),
  );
  // #2228: også når appen kommer i forgrunnen og når nettet er tilbake.
  useOnResume(refresh);

  const split = list ? splitHomeCards(list.cards) : null;
  const { hero, rest } = pickHeroCard(split?.active ?? []);
  const ticket = split?.scheduled[0] ?? null;
  const heroId = hero?.gameId ?? null;
  const heroPairId = hero?.pairedGameId ?? null;
  const ticketId = ticket?.gameId ?? null;
  const lastCard = split?.finished[0] ?? null;
  const lastId = lastCard && countsPoints(lastCard.gameMode) ? lastCard.gameId : null;

  // Bundelen og slagene fra enheten for helten, billetten og forrige runde.
  useEffect(() => {
    let cancelled = false;
    void Promise.all([
      heroId ? loadCardBundle(heroId) : Promise.resolve(null),
      ticketId ? loadCardBundle(ticketId) : Promise.resolve(null),
      lastId ? loadFinishedRound(lastId) : Promise.resolve(null),
      heroPairId ? loadCardBundle(heroPairId) : Promise.resolve(null),
    ]).then(([heroCard, ticketCard, lastCard, heroPairCard]) => {
      if (cancelled) return;
      setHeroData(heroCard);
      setHeroPair(heroPairCard);
      setTicketBundle(ticketCard?.bundle ?? null);
      setLastData(lastCard);
    });
    return () => {
      cancelled = true;
    };
  }, [heroId, heroPairId, ticketId, lastId, deviceTick]);
  // #3174: køen byttet ut et slag i runden eller i den andre halvdelen.
  useEffect(() => {
    const stops = [heroId, heroPairId]
      .filter((id) => id !== null)
      .map((id) => onStrokeReplaced(id, () => setDeviceTick((tick) => tick + 1)));
    return () => stops.forEach((stop) => stop());
  }, [heroId, heroPairId]);

  if (list === null && errorText === null) {
    return (
      <View style={ui.centered} testID="home-loading">
        <ActivityIndicator color={colors.primary} />
        <Text style={ui.muted}>Henter spillene dine …</Text>
      </View>
    );
  }

  if (list === null || split === null) {
    return (
      <>
        <ScrollView
          contentContainerStyle={[
            ui.scroll,
            { paddingTop: insets.top + 20, paddingBottom: insets.bottom + 20 },
          ]}
          testID="home-screen"
        >
          <Text style={ui.error} testID="home-error">
            Fikk ikke tak i spillene dine. Sjekk nettet og prøv igjen.
          </Text>
          <Tap style={ui.button} onPress={() => void refresh()} testID="home-retry">
            <Text style={ui.buttonText}>{refreshing ? 'Prøver …' : 'Prøv igjen'}</Text>
          </Tap>
        </ScrollView>
        {/* #1954 D3: fast stripe over statuslinja når innholdet ruller under den. */}
        <StatusBarBand color={colors.bg} />
      </>
    );
  }

  const { scheduled, finished } = split;
  const empty = list.cards.length === 0;
  const model =
    hero && heroData && heroData.bundle.game.id === hero.gameId
      ? buildHeroModel({
          bundle: heroData.bundle,
          scores: heroData.scores,
          userId,
          // #2752: en delt cup-dag er ett kort. Mangler andre halvdel på telefonen,
          // svarer kortet for første halvdel, og knappen ender på broen.
          sibling:
            heroPair && heroPair.bundle.game.id === heroPairId
              ? { bundle: heroPair.bundle, scores: heroPair.scores }
              : null,
        })
      : null;
  const lastRound = finished[0] ?? null;
  const lastPoints =
    lastRound && lastData && lastData.bundle.game.id === lastRound.gameId
      ? lastRoundPoints(
          lastData.bundle,
          lastData.scores,
          userId,
          lastExtras?.gameId === lastRound.gameId ? lastExtras.extras : {},
        )
      : null;
  const openGame = (gameId: string) => navigation.navigate('GameHome', { gameId });

  // #2688: kort i ligaene dine som venter på deg som markør, med vei rett til
  // godkjenningen. Før dette sto bare «Ingen spill på deg ennå» på Hjem.
  const markerRows = leagues.flatMap((league) =>
    league.markerCards.map((card) => ({
      ...card,
      leagueId: league.id,
      name: card.playerName ?? MARKER_TEXT.unknownPlayer,
      sub: markerCardSubtitle(card.roundLabel, league.name),
    })),
  );
  // #2688: en ligaspiller uten runde i gang får ligaen øverst; tomtilstanden
  // under er for den som ikke har noe annet enn å opprette et spill. Er en
  // runde i gang, står den først som før.
  const leaguesFirst = leagues.length > 0 && hero === null;
  const leaguesSection =
    leagues.length > 0 ? (
      <View testID="home-leagues">
        <SectionHead title={LEAGUE_TEXT.homeSection} />
        {leagues.map((league) => (
          <LeagueHomeRow
            key={league.id}
            league={league}
            onPress={() => navigation.navigate('League', { leagueId: league.id })}
          />
        ))}
      </View>
    ) : null;

  const cupsSection =
    cups.length > 0 ? (
      <View testID="home-cups">
        <SectionHead title={CUP_APP_TEXT.homeSection} />
        {cups.map((cup) => (
          <CupHomeRow key={cup.id} cup={cup} onPress={() => navigation.navigate('Cup', { cupId: cup.id })} />
        ))}
      </View>
    ) : null;

  // #2753 D4: under ligaene og cupene, bare når det finnes rader (eierens svar
  // 12.11). Radene er terminlistas, delt i dager under terminlistas egne
  // overskrifter («Lørdag 14. november · om 2 dager»), med klubben foran banen.
  const clubNow = new Date();
  // #2839: en klubbliga du kan melde deg på står som en rad i samme kort som
  // rundene, under dagen sesongen starter. Er startdagen gått, står den i en
  // egen blokk nederst, med overskrift som dagene. Den flytter til «Ligaene
  // dine» når du har meldt deg på (Hjem leser på nytt ved fokus).
  const clubGroups = clubSectionGroups(clubRounds, joinableLeagues, clubNow);
  const clubRoundsSection =
    clubGroups.length > 0 ? (
      <View testID="home-club-rounds">
        <SectionHead title={HOME_TEXT.clubRounds} />
        {clubGroups.map((group) => {
          const rows: ReactNode[] = [];
          if (group.kind !== 'leagues') {
            for (const entry of group.rounds) {
              rows.push(
                <TerminRow
                  key={entry.id}
                  entry={entry}
                  showClub
                  onPress={() => openOrReturn(navigation, 'RoundInvite', { shortId: entry.short_id, src: null })}
                />,
              );
            }
          }
          if (group.kind !== 'undated') {
            for (const league of group.leagues) {
              rows.push(
                <TerminLeagueRow
                  key={league.id}
                  league={league}
                  showStartNote={group.kind === 'day'}
                  onPress={() => navigation.navigate('League', { leagueId: league.id })}
                />,
              );
            }
          }
          return (
            <View key={group.key} style={styles.clubDay} testID={`home-club-day-${group.key}`}>
              <TerminDayHeading
                title={
                  group.kind === 'day'
                    ? dayHeading(group.teeOff, clubNow)
                    : group.kind === 'leagues'
                      ? HOME_TEXT.clubLeagues
                      : TERMIN_TEXT.undated
                }
                label={group.kind === 'day' ? dayLabelText(group.label) : null}
              />
              <TerminDayCard>
                {rows.map((row, index) => (
                  <View
                    key={(row as { key: string }).key}
                    style={index > 0 ? { borderTopWidth: 1, borderTopColor: colors.divider } : undefined}
                  >
                    {row}
                  </View>
                ))}
              </TerminDayCard>
            </View>
          );
        })}
      </View>
    ) : null;

  const createGame = (
    <Tap
      style={ui.button}
      onPress={() => navigation.navigate('CreateGame')}
      testID="home-create-game"
    >
      <Text style={ui.buttonText}>{HOME_TEXT.createGame}</Text>
    </Tap>
  );

  return (
    <>
      <ScrollView
        ref={homeScroll}
        contentContainerStyle={[
          ui.scroll,
          styles.scroll,
          // Bunnluften er skjermens 20; systemlinja kommer i tillegg (#2560), så
          // «Opprett spill» og siste kort ender over hjemindikatoren og navigasjonslinja.
          { paddingTop: insets.top + 16, paddingBottom: insets.bottom + 20 },
        ]}
        testID="home-screen"
      >
        <Top
          profile={profile}
          onProfile={() => navigation.navigate('Profile')}
          unread={unread}
          onInbox={envelope ? () => navigation.navigate('Inbox') : null}
        />

        {/* #2758: spørsmålet om varsler, aldri midt i en runde. */}
        <PushPromptCard roundInProgress={(split?.active.length ?? 0) > 0} />

        {deletedCup ? (
          <View style={[styles.notice, { backgroundColor: colors.surface, borderColor: colors.border }]} testID="home-notice">
            <Text style={[styles.noticeText, { color: colors.text }]}>
              {formatMessage(DELETE_TEXT.deleted, { name: deletedCup })}
            </Text>
          </View>
        ) : null}

        {/* #2265 PR 2: Kavalkaden i desember og januar, for spillere med en
            ferdig runde i året. Serveren avgjør vinduet. */}
        {kavalkade?.slot && kavalkade.hasRound ? (
          <View style={styles.kavalkade}>
            <KavalkadeHomeBanner
              slot={kavalkade.slot}
              year={kavalkade.year}
              onOpen={() => navigation.navigate('Kavalkade')}
            />
          </View>
        ) : null}

        {/* #2894 PR 2: det nyeste delte hole-in-one eller albatross, i 7 dager etter
            runden. Under Kavalkaden når begge står; hvert banner lukkes for seg. */}
        <RareShotBanner onOpen={() => openOrReturn(navigation, 'Aeresliste', { from: 'home' })} />

        {markerRows.length > 0 ? (
          <View testID="home-marker-queue">
            <SectionHead title={MARKER_TEXT.queueHeading} />
            <MarkerQueueCard
              inset={false}
              rows={markerRows}
              onOpen={(row) =>
                navigation.navigate('MarkerApprove', {
                  leagueId: row.leagueId,
                  gameId: row.gameId,
                  userId: row.userId,
                })
              }
            />
          </View>
        ) : null}

        {leaguesFirst ? leaguesSection : null}

        {empty && leagues.length === 0 && markerRows.length === 0 && knockouts.length === 0 ? (
          // Samme hero-flagg som webbens tomme hjem (#1879). Stanga i `text`:
          // webben skriver `text-primary dark:text-text`, og i lys drakt er de
          // to samme farge.
          <View style={styles.empty}>
            <PinFlagHero
              color={colors.text}
              accent={colors.accent}
              size={72}
              testID="home-empty-flag"
            />
            <Text style={[ui.body, styles.emptyText]} testID="home-empty">
              Ingen spill på deg ennå. Fyr opp et selv, eller vent til noen tar deg
              med.
            </Text>
          </View>
        ) : null}

        {hero ? null : createGame}

        {hero ? (
          <HomeHeroCard
            card={hero}
            model={model}
            onOpenGame={() => openGame(hero.gameId)}
            onHole={(holeNumber, gameId) =>
              navigation.navigate(
                'Hole',
                gameId
                  ? { gameId, holeNumber }
                  : { gameId: hero.gameId, holeNumber, ...holeHeaderParams(hero, hero.courseName) },
              )
            }
            onSubmit={(gameId) => navigation.navigate('Scorecard', { gameId: gameId ?? hero.gameId })}
            onApprove={() => navigation.navigate('Approve', { gameId: hero.gameId })}
          />
        ) : null}

        {knockouts.length > 0 ? (
          <View testID="home-knockouts">
            <SectionHead title={KNOCKOUT_TEXT.kicker} />
            {knockouts.map((knockout) => (
              <KnockoutHomeRow
                key={knockout.id}
                knockout={knockout}
                onPress={() => navigation.navigate('Knockout', { knockoutId: knockout.id })}
              />
            ))}
          </View>
        ) : null}

        <Section
          title={HOME_TEXT.moreInProgress}
          cards={rest}
          onOpen={openGame}
          testID="home-active"
        />

        {ticket ? (
          <View testID="home-next-start">
            <SectionHead title={HOME_TEXT.nextStart} />
            <NextStartTicket
              card={ticket}
              bundle={ticketBundle && ticketBundle.game.id === ticket.gameId ? ticketBundle : null}
              userId={userId}
              now={new Date()}
              onPress={() => openGame(ticket.gameId)}
            />
          </View>
        ) : null}

        {leaguesFirst ? null : leaguesSection}
        {cupsSection}
        {clubRoundsSection}

        <Section
          title={HOME_TEXT.myGames}
          cards={scheduled.slice(1)}
          onOpen={openGame}
          testID="home-scheduled"
        />

        {lastRound ? (
          <View testID="home-last-round">
            <SectionHead title={HOME_TEXT.lastRound} />
            <LastRoundCard
              card={lastRound}
              score={list.lastRound}
              points={lastPoints}
              onPress={() => openGame(lastRound.gameId)}
            />
            {/* #2265: alle rundene står i Rundedagboka (eierens svar 2 på
                #2254), også når det bare er én: formkortet og statistikken
                står der. */}
            <Tap
              style={[ui.link, styles.allRounds]}
              accessibilityRole="button"
              onPress={() => navigation.navigate('RoundDiary', { from: 'home' })}
              testID="home-all-rounds"
            >
              <Text style={ui.linkText}>{HOME_TEXT.allRounds}</Text>
            </Tap>
          </View>
        ) : null}

        {hero ? createGame : null}

        {errorText ? (
          <Text style={ui.muted} testID="home-stale">
            Viser lagrede spill — fikk ikke kontakt med serveren.
          </Text>
        ) : null}
      </ScrollView>
      {/* #1954 D3: fast stripe over statuslinja når innholdet ruller under den. */}
      <StatusBarBand color={colors.bg} />
    </>
  );
}

/**
 * Tittelen er datoen («Lørdag 31. oktober»); fornavnet bor i pillen til høyre:
 * «Sigrid · HCP 12,4». Fornavnet er webbens `firstName`; handicapet vises bare
 * når både handicap og dato finnes (webbens regel), og kanten blir gull når
 * handicapet er gammelt (`isHandicapStale`). Uten handicap viser pillen bare
 * navnet. Pillen åpner profil-rommet, der handicapet oppdateres. Er profilen
 * ikke hentet, står lenka «Profil» på samme sted.
 *
 * #2975: etter «Senere» i arket «Versjon … er klar» står en gull prikk på
 * pillen (eller lenka) til appen er oppdatert. Raden «Oppdater appen» står
 * øverst på Profil så lenge.
 */
function Top({
  profile,
  onProfile,
  unread,
  onInbox,
}: {
  profile: HomeProfile | null;
  onProfile: () => void;
  unread: number;
  /** `null` når Innboks er en fane i bunnmenyen: da står ingen konvolutt (#3101). */
  onInbox: (() => void) | null;
}) {
  const { colors } = useTheme();
  const name = profile ? (firstName(profile.name) ?? HOME_TEXT.playerFallback) : null;
  const hcp =
    profile?.hcpIndex != null && profile.handicapUpdatedAt
      ? formatHcpNb(profile.hcpIndex)
      : null;
  const stale = hcp !== null && isHandicapStale(profile?.handicapUpdatedAt ?? null);
  const updateDot = useNewVersion().mode === 'reminder';
  const withDot = (label: string) => (updateDot ? `${label}. ${NEW_VERSION_TEXT.dotA11y}` : label);
  const dot = updateDot ? (
    <View
      // #2928: prikken ligger over pillens hjørne; trykket går gjennom til pillen.
      pointerEvents="none"
      style={[styles.updateDot, { backgroundColor: colors.accent, borderColor: colors.bg }]}
      testID="profile-update-dot"
    />
  ) : null;
  const stacked = useStackedText();
  const now = new Date();
  return (
    <View style={styles.top}>
      <Text
        maxFontSizeMultiplier={TITLE_TEXT_CAP}
        accessibilityRole="header"
        style={[styles.title, { color: colors.text }]}
        testID="home-date"
      >
        {formatWeekdayDayMonth(now)}
      </Text>
      <View style={styles.topRow}>
        {name !== null ? (
          // #2928: prikken står ved siden av pillen, ikke i den. Android klipper
          // en rund knapp til hjørnene sine, og da ville prikken forsvunnet.
          <View style={stacked ? styles.pillShrinks : null}>
            <Tap
              onPress={onProfile}
              accessibilityRole="link"
              accessibilityLabel={withDot(hcp !== null ? hcpA11yLabel(hcp) : profileA11yLabel(name))}
              style={[
                styles.hcpPill,
                { backgroundColor: colors.surface, borderColor: stale ? colors.accent : colors.border },
              ]}
              testID="open-profile"
            >
              <Text numberOfLines={1} maxFontSizeMultiplier={TITLE_TEXT_CAP} style={[styles.hcpName, { color: colors.text }]}>
                {name}
              </Text>
              {hcp !== null ? (
                <>
                  <Text maxFontSizeMultiplier={TITLE_TEXT_CAP} style={[styles.hcpDot, { color: colors.muted }]}>·</Text>
                  <Text maxFontSizeMultiplier={TITLE_TEXT_CAP} style={[styles.hcpLabel, { color: colors.muted }]}>{HOME_TEXT.hcp}</Text>
                  <Text maxFontSizeMultiplier={TITLE_TEXT_CAP} style={[styles.hcpValue, { color: colors.text }]}>{hcp}</Text>
                </>
              ) : null}
            </Tap>
            {dot}
          </View>
        ) : (
          <Tap
            onPress={onProfile}
            accessibilityRole="link"
            // Lenka er én liten tekstlinje; slakken gir den 44 pt å treffe på.
            hitSlop={PROFILE_SLOP}
            accessibilityLabel={updateDot ? withDot(PROFILE_TEXT.heading) : undefined}
            testID="open-profile"
          >
            <Text style={[styles.profileLink, { color: colors.primary }]}>
              {PROFILE_TEXT.heading}
            </Text>
            {dot}
          </Tap>
        )}
        {onInbox ? (
          <Tap
            onPress={onInbox}
            accessibilityRole="button"
            accessibilityLabel={inboxButtonLabel(unread)}
            style={[styles.inbox, { backgroundColor: colors.surface, borderColor: colors.border }]}
            testID="open-inbox"
          >
            <KonvoluttIcon size={20} color={colors.primary} />
            {unread > 0 ? (
              <Text maxFontSizeMultiplier={TITLE_TEXT_CAP} style={[styles.inboxCount, { color: colors.text }]} testID="inbox-unread-count">
                {unread}
              </Text>
            ) : null}
          </Tap>
        ) : null}
      </View>
    </View>
  );
}

/** Seksjonsoverskriften: liten etikett (12 pt), uten ikon. */
function SectionHead({ title }: { title: string }) {
  const { ui } = useTheme();
  return (
    <Text accessibilityRole="header" style={ui.sectionHead}>
      {title}
    </Text>
  );
}

function Section({
  title,
  cards,
  onOpen,
  testID,
}: {
  title: string;
  cards: HomeCard[];
  onOpen: (gameId: string) => void;
  testID: string;
}) {
  const { colors, ui } = useTheme();
  if (cards.length === 0) return null;
  return (
    <View testID={testID}>
      <SectionHead title={title} />
      {cards.map((card) => (
        <Tap
          key={card.gameId}
          style={[
            styles.gameCard,
            { backgroundColor: colors.surface, borderColor: colors.border },
          ]}
          onPress={() => onOpen(card.gameId)}
          testID={`game-card-${card.gameId}`}
        >
          <Text style={[styles.gameName, { color: colors.text }]}>{card.name}</Text>
          <Text style={ui.muted}>
            {/* K7-5 (#3042): et startet spill står med tida det ble startet. */}
            {[card.courseName, formatTeeOff(roundStartIso(card), card.timezone)]
              .filter((part): part is string => part != null)
              .join(' · ')}
          </Text>
          <View style={ui.badge}>
            <Text style={ui.badgeText} testID={`game-badge-${card.gameId}`}>
              {card.state
                ? ACTIVE_CARD_LABELS[card.state]
                : (STATUS_LABELS[card.status as GameStatus] ?? card.status)}
            </Text>
          </View>
        </Tap>
      ))}
    </View>
  );
}

/** Tekstene står 20 pt inn, kortene 16 (designet): 4 pt ekstra på tekstene. */
const TEXT_INSET = 4;

/** «Profil» er rundt 15 pt høy og 35 bred; slakken gir minst 44 pt å treffe på. */
const PROFILE_SLOP = { top: 15, bottom: 15, left: 12, right: 12 };

// En lang dato («Onsdag 30. september») kan brekke tittelen.
const TITLE = fraunces(500, 28, undefined, { multiline: true });

const styles = StyleSheet.create({
  clubDay: { marginBottom: 12 },
  notice: { borderWidth: 1, borderRadius: 12, paddingVertical: 10, paddingHorizontal: 12, marginBottom: 12 },
  noticeText: { ...interLine(13, 18, { multiline: true }), fontFamily: FONTS.sans },
  scroll: { paddingHorizontal: 16, paddingTop: 16 },
  // Webbens banner har `mb-4`; skjermens `gap` gir de første 8.
  kavalkade: { marginBottom: 8 },
  // Datoen er tittelen (#2728), og «Lørdag 31. oktober» + «Sigrid · HCP 12,4»
  // får ikke plass på én rad, så pillen står under tittelen, som på webben.
  top: {
    flexDirection: 'column',
    alignItems: 'flex-start',
    gap: 12,
    marginHorizontal: TEXT_INSET,
  },
  // Pillen og konvolutten side om side.
  topRow: { flexDirection: 'row', alignItems: 'center', gap: 8, alignSelf: 'stretch' },
  profileLink: { fontSize: 12, fontFamily: FONTS.sansSemiBold },
  // Like høy som HCP-pillen. Flaten er selv 44 pt: Android måler flaten, ikke
  // `hitSlop` (#3097 tillegg 5, punkt 11).
  inbox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    minHeight: TAP,
    minWidth: TAP,
    borderRadius: PILL,
    borderWidth: 1,
    paddingHorizontal: 12,
  },
  inboxCount: { ...interLine(13, 16), fontFamily: FONTS.sansSemiBold },
  // Tittelen krymper og brekker heller enn å dytte pillen ut av skjermen.
  title: { ...TITLE, flexShrink: 1 },
  // Med stor skrift avkortes navnet litt før, så innboksen står på skjermen.
  pillShrinks: { flexShrink: 1 },
  hcpPill: {
    flexDirection: 'row',
    alignItems: 'baseline',
    gap: 6,
    borderRadius: PILL,
    borderWidth: 1,
    paddingHorizontal: 12,
    // 9 + 23 (HCP-tallet) + 9 + kantene = 43; minHeight løfter flaten til 44 (#3097 tillegg 5, punkt 11).
    paddingVertical: 9,
    minHeight: TAP,
  },
  // Navnet er pillens første ord og skal ikke dytte handicapet ut: det avkortes.
  hcpName: { ...interLine(13, 16), fontFamily: FONTS.sansMedium, flexShrink: 1, maxWidth: 112 },
  hcpDot: { ...interLine(13, 16), fontFamily: FONTS.sans },
  hcpLabel: {
    fontSize: 12,
    fontFamily: FONTS.sansSemiBold,
  },
  // #2975: prikken i hjørnet, med en ring i sidens farge så den skiller seg fra kanten.
  updateDot: {
    position: 'absolute',
    top: -3,
    right: -3,
    width: 12,
    height: 12,
    borderRadius: 6,
    borderWidth: 2,
  },
  // Nettleserens linjeboks for Fraunces 18 er 23 pt; da blir pillen 41 høy.
  hcpValue: { ...fraunces(600, 18, 23) },
  empty: { alignItems: 'center', gap: 16, marginVertical: 8 },
  emptyText: { textAlign: 'center' },
  // #2700: hjørnene og navnet som «Neste start»-kortet over (16, Fraunces
  // 500/18), så lista ikke blir tyngre enn kortene designet tegner.
  gameCard: {
    borderRadius: 16,
    borderWidth: 1,
    padding: 16,
    marginTop: 8,
    gap: 6,
  },
  gameName: { ...fraunces(500, 18, 23, { multiline: true }) },
  allRounds: { alignSelf: 'flex-start' },
});
