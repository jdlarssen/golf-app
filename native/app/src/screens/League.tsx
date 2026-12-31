// #2638 Del 2: ligasiden i appen (tegningene 2, 2b, 3, 4 og 6).
//
// Fra toppen: navnet, status og sesong, formatlinja («Stableford netto ·
// beste 5 av 7»), rundeinnstillingene i en simulatorliga (foldet, se
// `SimSettingsCard`), den åpne runden med «hvem har spilt» og «Spill runden»,
// sesongtabellen, rundelista (tallet ditt per runde åpner kortet ditt, #2980)
// og «Del lenka» (#2748) for en deltaker når lenka
// står på. Et klubbmedlem får «Bli med i ligaen» før ligaen starter, og en
// deltaker «Meld deg av ligaen» (egen bekreftelsesskjerm) til hen har spilt
// (#2839). Hvilke av dem som vises, avgjør serveren (`me.canJoin` / `me.canLeave`).
//
// Alt kommer fra `GET /api/liga/[id]` (`data/league.ts`): tabellen, de
// effektive innstillingene og hvem som har levert regnes på serveren, og
// skjermen regner dem aldri selv. Den henter ved hvert fokus og når du drar
// ned. Ingen lagring på disk i v1 (kontrakten): uten nett står det skjermen
// alt har hentet, med merknaden fra tegning 6 og «Spill runden» dempet; uten
// noe hentet står feilen med «Prøv igjen».
import { useCallback, useEffect, useRef, useState } from 'react';
import { RefreshControl, ScrollView, Share, StyleSheet, Text, View } from 'react-native';
import { Tap } from '../components/Tap';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import type { AppLeagueRound, AppLeagueView } from '../../../../lib/league/appLeagueView';
import { OpenRoundCard, type RoundAction } from '../components/league/OpenRoundCard';
import { RoundList } from '../components/league/RoundList';
import { SimSettingsCard } from '../components/league/SimSettingsCard';
import { StandingsTable } from '../components/league/StandingsTable';
import { LeagueLoadFailed, LeagueLoading } from '../components/league/LeagueStates';
import { MarkerQueueCard } from '../components/league/MarkerQueueCard';
import { StatusPill } from '../components/league/LeaguePills';
import { SurveyCard } from '../components/league/SurveyCard';
import { fetchLeague, joinClubLeague, type LeagueLoadFailure } from '../data/league';
import { useLatestLoad } from '../lib/useLatestLoad';
import { useMarkVisitRead } from '../lib/useMarkVisitRead';
import { useOnReturn } from '../lib/useOnReturn';
import { openOrReturn } from '../lib/backTo';
import { MARKER_TEXT, awaitingMarkerLine, waitsForLine } from '../lib/markerCopy';
import { markerQueues, type QueuedCard } from '../../../../lib/league/markerQueues';
import {
  LEAGUE_SELF_TEXT,
  LEAGUE_TEXT,
  describeClubLeagueJoinFailure,
  formatLine,
  leagueStatusLabel,
  nextRoundOf,
  nextRoundOpens,
  openRoundOf,
  participantLabel,
  seasonLine,
  settingsHeading,
} from '../lib/leagueCopy';
import type { ScreenProps } from '../navigation';
import { nameInitials } from '../../../../lib/names/initials';
import { FONTS, PILL, fraunces, interLine, TAP, useTheme, TITLE_TEXT_CAP } from '../theme';

export function League(props: ScreenProps<'League'>) {
  // Et varsel om en annen liga bytter bare parameteren på den åpne skjermen. Nøkkelen
  // gir en ny side, så én liga aldri står under en annens id (#2752).
  return <LeagueRoom key={props.route.params.leagueId} {...props} />;
}

function LeagueRoom({ navigation, route }: ScreenProps<'League'>) {
  const { colors, ui } = useTheme();
  const insets = useSafeAreaInsets();
  const { leagueId } = route.params;
  // #2748: kvitteringen etter «Bli med». Avledet av parameteren, og nullstilt
  // når siden mister fokus, ellers sto den der igjen neste gang (som på Profil).
  const joined = route.params.joined === true;
  useEffect(
    () =>
      navigation.addListener('blur', () => {
        navigation.setParams({ joined: false });
      }),
    [navigation],
  );
  // #2638: varslene om at en runde er åpen eller stenger snart, lenker hit. #2759:
  // de står til runden er spilt eller stengt, så besøket merker ingenting.
  useMarkVisitRead('league', leagueId);
  const [view, setView] = useState<AppLeagueView | null>(null);
  const [failure, setFailure] = useState<LeagueLoadFailure | null>(null);
  const [loading, setLoading] = useState(false);
  // Bare dra-ned viser hjulet; en henting ved fokus går stille.
  const [pulling, setPulling] = useState(false);
  const [now, setNow] = useState(() => new Date());
  // #2839: «Bli med i ligaen». Knappen er deaktivert først når `joining` er tegnet;
  // refen stopper trykk nummer to før det.
  const [joining, setJoining] = useState(false);
  const [selfError, setSelfError] = useState<string | null>(null);
  const joinInFlight = useRef(false);

  const latest = useLatestLoad();
  const load = useCallback(async () => {
    const token = latest.begin();
    setLoading(true);
    const result = await fetchLeague(leagueId);
    if (!latest.isCurrent(token)) return;
    setNow(new Date());
    if (result.ok) {
      setView(result.view);
      setFailure(null);
    } else {
      // Borte for deg: det skjermen hadde, skal ikke komme tilbake uten nett (#2752).
      if (result.reason === 'not_found') setView(null);
      setFailure(result.reason);
    }
    setLoading(false);
    setPulling(false);
  }, [leagueId, latest]);

  useOnReturn(load);

  const onPull = useCallback(() => {
    setPulling(true);
    void load();
  }, [load]);

  const onJoin = useCallback(async () => {
    if (joinInFlight.current) return;
    joinInFlight.current = true;
    setJoining(true);
    setSelfError(null);
    const result = await joinClubLeague(leagueId);
    joinInFlight.current = false;
    setJoining(false);
    if (result.ok) {
      // Kvitteringen er den fra ligalenka (#2748); ligaen hentes på nytt, så kortet blir lenka.
      navigation.setParams({ joined: true });
    } else {
      setSelfError(describeClubLeagueJoinFailure(result.reason));
    }
    // Også ved avslag: reglene kan ha endret seg siden siden ble tegnet.
    void load();
  }, [leagueId, load, navigation]);

  if (view === null && failure === null) return <LeagueLoading />;
  if (view === null) {
    return <LeagueLoadFailed reason={failure ?? 'load_failed'} retrying={loading} onRetry={() => void load()} />;
  }

  const stale = failure !== null;
  const { league, me } = view;
  const open = openRoundOf(view.rounds, now);
  const next = nextRoundOf(view.rounds, now);
  const settingsRound = open ?? next;
  // #2661: kortene som venter på et svar; regelen er den delte `markerQueues`.
  const nameOf = (userId: string) =>
    view.participants.find((p) => p.userId === userId)?.name ?? MARKER_TEXT.unknownPlayer;
  const queues = markerQueues(view.rounds, me.userId, me.isOrganizer);
  const markerRows = queues.forMarker;
  const organizerRows = queues.forOrganizer;
  // #2381: et navn i tabellen åpner vennesiden, med navnet og handicapet ligaen har.
  const self = view.participants.find((p) => p.userId === me.userId);
  const openPerson = (userId: string) => {
    const person = view.participants.find((p) => p.userId === userId);
    if (!person) return;
    // `push`, ikke `openOrReturn`: siden gjelder én person, og `userId` er
    // ikke blant nøklene `backTo` kjenner en skjerm igjen på.
    navigation.push('FriendPage', {
      userId,
      name: person.fullName ?? participantLabel(person, view.participants),
      hcp: person.hcpIndex,
      from: 'league',
      selfInitials: self ? nameInitials(self.fullName ?? self.name) : null,
    });
  };
  const openMarker = (a: QueuedCard) =>
    openOrReturn(navigation, 'MarkerApprove', { leagueId, gameId: a.gameId, userId: a.userId });

  return (
    <ScrollView
      contentContainerStyle={[styles.scroll, { backgroundColor: colors.bg, paddingBottom: insets.bottom + 20 }]}
      refreshControl={<RefreshControl refreshing={pulling} onRefresh={onPull} tintColor={colors.primary} />}
      testID="league-screen"
    >
      <View style={styles.head}>
        <Text maxFontSizeMultiplier={TITLE_TEXT_CAP} style={[styles.title, { color: colors.text }]} accessibilityRole="header" testID="league-name">
          {league.name}
        </Text>
        <View style={styles.meta}>
          <StatusPill label={leagueStatusLabel(league.status)} live={league.status === 'active'} />
          <Text style={[styles.season, { color: colors.muted }]}>{seasonLine(league.seasonStart, league.seasonEnd)}</Text>
        </View>
        <Text style={[styles.format, { color: colors.muted }]} testID="league-format">
          {formatLine(view)}
        </Text>
      </View>

      {joined ? (
        <View style={[ui.banner, styles.joined]}>
          <Text style={ui.body} testID="league-joined-banner">
            {LEAGUE_TEXT.joinedBanner}
          </Text>
        </View>
      ) : null}

      {stale ? (
        <Text style={[styles.stale, { color: colors.muted }]} testID="league-stale">
          {LEAGUE_TEXT.stale}
        </Text>
      ) : null}

      {selfError ? (
        <Text style={[styles.selfError, { color: colors.danger }]} testID="league-self-error">
          {selfError}
        </Text>
      ) : null}

      {/* #3044: skjemaet er åpent, og du har ikke svart. Serveren sier det. */}
      {me.survey?.state === 'open' ? (
        <SurveyCard
          closesAt={me.survey.closesAt}
          onOpen={() => openOrReturn(navigation, 'LeagueSurvey', { leagueId })}
        />
      ) : null}

      {me.canJoin ? (
        <View style={[styles.signup, { backgroundColor: colors.surfaceStrong }]} testID="league-signup">
          <Text style={[styles.signupTitle, { color: colors.onStrongWarm }]} accessibilityRole="header">
            {LEAGUE_SELF_TEXT.joinHeading}
          </Text>
          <Text style={[styles.signupBody, { color: colors.onStrongWarm }]}>{LEAGUE_SELF_TEXT.joinSubtitle}</Text>
          <Tap
            accessibilityRole="button"
            accessibilityState={{ disabled: joining, busy: joining }}
            disabled={joining}
            onPress={() => void onJoin()}
            style={[styles.signupButton, { backgroundColor: colors.onStrongWarm }, joining ? styles.dimmed : null]}
            testID="league-signup-button"
          >
            <Text style={[styles.signupButtonText, { color: colors.surfaceStrong }]}>
              {joining ? LEAGUE_SELF_TEXT.joinPending : LEAGUE_SELF_TEXT.joinButton}
            </Text>
          </Tap>
        </View>
      ) : null}

      <MarkerQueue
        title={MARKER_TEXT.queueHeading}
        rows={markerRows.map((a) => ({ ...a, name: nameOf(a.userId), sub: a.roundLabel }))}
        onOpen={openMarker}
        testID="league-marker-queue"
      />
      <MarkerQueue
        title={MARKER_TEXT.organizerQueueHeading}
        rows={organizerRows.map((a) => ({
          ...a,
          name: nameOf(a.userId),
          sub: `${a.roundLabel} · ${waitsForLine(nameOf(a.markerUserId))}`,
        }))}
        onOpen={openMarker}
        testID="league-organizer-marker-queue"
      />

      {league.isSimulator && settingsRound ? (
        <View testID="league-settings">
          <SectionHead title={settingsHeading(settingsRound.label)} />
          <SimSettingsCard round={settingsRound} defaultOpen={false} />
        </View>
      ) : null}

      {open ? (
        <OpenRoundCard
          view={view}
          round={open}
          action={roundAction(view, open, next, stale, () =>
            openOrReturn(navigation, 'LeagueRoundStart', { leagueId, roundId: open.id }),
          )}
        />
      ) : null}

      <SectionHead title={LEAGUE_TEXT.seasonTable} />
      <StandingsTable
        view={view}
        now={now}
        onOpenCard={(card) => openOrReturn(navigation, 'LeagueCard', { leagueId, ...card })}
        onOpenPerson={openPerson}
      />

      <SectionHead title={LEAGUE_TEXT.rounds} />
      <RoundList
        view={view}
        now={now}
        onOpenCard={(card) => openOrReturn(navigation, 'LeagueCard', { leagueId, ...card })}
      />

      {/* #2748: adressen og regelen er serverens (`participantShareUrl`). */}
      {league.shareUrl ? (
        <View testID="league-share">
          <SectionHead title={LEAGUE_TEXT.shareHeading} />
          <Tap
            accessibilityRole="button"
            onPress={() => shareLink(league.shareUrl)}
            style={[ui.buttonSecondary, styles.share]}
            testID="league-share-link"
          >
            <Text style={ui.buttonSecondaryText}>{LEAGUE_TEXT.shareButton}</Text>
          </Tap>
        </View>
      ) : null}

      {/* #2839: avmeldingen er en destruktiv handling, så den har sin egen skjerm. */}
      {me.canLeave ? (
        <Tap
          accessibilityRole="link"
          onPress={() => openOrReturn(navigation, 'LeagueLeave', { leagueId })}
          style={styles.leaveLink}
          testID="league-leave-link"
        >
          <Text style={[styles.leaveLinkText, { color: colors.muted }]}>{LEAGUE_SELF_TEXT.leaveLink}</Text>
        </Tap>
      ) : null}
    </ScrollView>
  );

  function roundAction(
    v: AppLeagueView,
    round: AppLeagueRound,
    nextRound: AppLeagueRound | null,
    offline: boolean,
    onPlay: () => void,
  ): RoundAction {
    if (!me.isParticipant) return { kind: 'none' };
    // #2661: levert, og markøren har ikke svart ennå.
    const myWait = round.awaitingMarker.find((a) => a.userId === me.userId);
    if (myWait) {
      const marker = v.participants.find((p) => p.userId === myWait.markerUserId)?.name;
      return { kind: 'note', text: awaitingMarkerLine(marker ?? MARKER_TEXT.unknownPlayer) };
    }
    if (round.notCounting?.includes(me.userId)) {
      const opens = nextRound ? nextRoundOpens(nextRound.opensAt) : null;
      return { kind: 'note', text: [LEAGUE_TEXT.notCountingYou, opens].filter(Boolean).join(' ') };
    }
    if (round.delivered.includes(me.userId)) {
      return { kind: 'delivered', nextOpens: nextRound ? nextRoundOpens(nextRound.opensAt) : null };
    }
    if (round.inProgress.includes(me.userId) || v.league.status !== 'active') return { kind: 'none' };
    if (!round.ready) return { kind: 'note', text: LEAGUE_TEXT.missingSetup };
    return offline ? { kind: 'play-offline' } : { kind: 'play', onPress: onPlay };
  }
}

/** Telefonens delingsark med lenka. Å lukke arket er ikke en feil. */
function shareLink(url: string | null) {
  if (!url) return;
  Share.share({ message: url }).catch((err: unknown) => {
    console.error('[League] deling feilet', err);
  });
}

/**
 * #2661: kortene som venter på et svar, øverst på ligasiden, som nettets
 * `MarkerQueueCard`: én rad per kort, et trykk åpner markørens skjerm.
 */
function MarkerQueue<T extends { gameId: string; userId: string; name: string; sub: string }>({
  title,
  rows,
  onOpen,
  testID,
}: {
  title: string;
  rows: T[];
  onOpen: (row: T) => void;
  testID: string;
}) {
  if (rows.length === 0) return null;
  return (
    <View testID={testID}>
      <SectionHead title={title} />
      <MarkerQueueCard rows={rows} onOpen={onOpen} />
    </View>
  );
}

/** Tegningenes `.sechead`: liten etikett (12 pt), 22 over og 8 under. */
function SectionHead({ title }: { title: string }) {
  const { colors } = useTheme();
  return (
    <Text accessibilityRole="header" style={[styles.sectionHead, { color: colors.muted }]}>
      {title}
    </Text>
  );
}

const styles = StyleSheet.create({
  scroll: { flexGrow: 1 },
  // `.lh`: 6 under toppen, 20 fra kanten.
  head: { paddingTop: 6, paddingHorizontal: 20 },
  title: { ...fraunces(500, 28, 34, { multiline: true }) },
  meta: { flexDirection: 'row', alignItems: 'center', gap: 10, marginTop: 6 },
  season: { ...interLine(12, 16), fontFamily: FONTS.sans },
  format: { ...interLine(13, 16), fontFamily: FONTS.sans, marginTop: 6 + interLine(13, 16).marginTop },
  // Kortene på siden står 16 fra kanten.
  joined: { marginHorizontal: 16, marginTop: 12 },
  share: { marginHorizontal: 16, marginTop: 0 },
  // Kortet fra «Bli med» (`LeagueJoin`): skogkort, kremknapp 52 pt.
  signup: { borderRadius: 18, padding: 16, gap: 10, marginTop: 16, marginHorizontal: 16 },
  signupTitle: { ...fraunces(500, 20, 26, { multiline: true }) },
  signupBody: { ...interLine(15, 21.75, { multiline: true }), fontFamily: FONTS.sans },
  signupButton: { minHeight: 52, paddingVertical: 8, paddingHorizontal: 16, borderRadius: PILL, alignItems: 'center', justifyContent: 'center', marginTop: 4 },
  signupButtonText: { fontSize: 15, fontFamily: FONTS.sansSemiBold, textAlign: 'center' },
  dimmed: { opacity: 0.5 },
  selfError: { ...interLine(14, 20, { multiline: true }), fontFamily: FONTS.sans, paddingTop: 10, paddingHorizontal: 20 },
  leaveLink: { minHeight: TAP, justifyContent: 'center', alignItems: 'center', marginTop: 12 },
  leaveLinkText: { ...interLine(14, 20), fontFamily: FONTS.sans, textDecorationLine: 'underline' },
  stale: { ...interLine(14, 20, { multiline: true }), fontFamily: FONTS.sans, paddingTop: 6, paddingHorizontal: 20 },
  sectionHead: {
    ...interLine(12, 15),
    fontFamily: FONTS.sansSemiBold,
    paddingTop: 22,
    paddingBottom: 8,
    paddingHorizontal: 20,
  },
});
