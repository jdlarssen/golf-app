// #2638 Del 2: «Start runden» i en ligarunde (tegning 5 og 5b).
//
// I en simulatorliga står sjekklista øverst (#2675): bane, tee og alle åtte
// Trackman-innstillingene, så spilleren kan stille inn simulatoren før første
// slag. Under den velger spilleren medspillere blant deltakerne. Den som har
// levert eller spiller runden nå, er låst og står nederst, som på nettsiden.
// Med mer enn seks medspillere vises seks rader, et søkefelt og «Vis alle»
// (`pickerRows`, det samme som nettet og markørvalget).
//
// Over knappen står en avkrysning, «Jeg har satt bane, tee og innstillingene i
// Trackman.», og «Start runden» er sperret til den er krysset av. Avkrysningen
// ligger bare i skjermen: den lagres ikke og serveren sjekker den ikke, som på
// nettet. Knappen er ellers aktiv når valget holder for markørregelen
// (`minFlightPlayers`, `lib/league/flightRules.ts`): i en simulatorliga kan du
// starte alene, i en vanlig liga trengs minst én medspiller.
//
// Starten går via `POST /api/liga/rounds/[roundId]/start`, og alle reglene
// sjekkes der (`startLeagueRoundFlightCore`). Et avslag vises med nettsidens
// ord (`describeLeagueStartRefusal`) i den gule boksen over knappen. Er det
// alt kjent at runden ikke kan startes (vinduet er stengt, du har levert, du
// er i gang, banen mangler), står boksen rett under tittelen, som på
// tegning 5b. Etter start erstatter spillet denne skjermen, så «tilbake» fra
// spillet går til ligaen.
import { useFocusEffect } from '@react-navigation/native';
import { useCallback, useRef, useState } from 'react';
import { useLeaveWhenFocused } from '../lib/useLeaveWhenFocused';
import { Keyboard, Platform, RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';
import { Tap } from '../components/Tap';
import { useWrappingRow } from '../components/LineText';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import type { AppLeagueParticipant, AppLeagueRound, AppLeagueView } from '../../../../lib/league/appLeagueView';
import { MAX_CO_PLAYERS, minFlightPlayers } from '../../../../lib/league/flightRules';
import type { LeagueStartRefusal } from '../../../../lib/league/leagueStartRefusal';
import { PICKER_VISIBLE_ROWS, pickerRows } from '../../../../lib/league/pickerRows';
import { nameInitials } from '../../../../lib/names/initials';
import { LeagueLoadFailed, LeagueLoading, LeagueNotice } from '../components/league/LeagueStates';
import { useFixedBar } from '../components/FixedBar';
import { KEYBOARD_SCROLL_PROPS, SearchScrollView } from '../components/KeyboardInset';
import { RoundSetupChecklist } from '../components/league/RoundSetupChecklist';
import { LigaHakeIcon } from '../components/icons/Icons';
import { PickerMore, PickerNoMatch, PickerSearchField } from '../components/PickerSearch';
import {
  fetchLeague,
  startLeagueRound,
  type LeagueLoadFailure,
  type LeagueStartFailure,
} from '../data/league';
import {
  ROUND_START_TEXT,
  START_REFUSAL_TEXT,
  describeLeagueStartRefusal,
  participantLabel,
  roundWindow,
  showAllLine,
} from '../lib/leagueCopy';
import { useReadAloud } from '../lib/useReadAloud';
import { useStackedText } from '../lib/useStackedText';
import { formatHcpNb } from '../lib/profileCopy';
import type { ScreenProps } from '../navigation';
import { DISC_TEXT_CAP, FONTS, PILL, TAP, fraunces, interLine, useTheme, TITLE_TEXT_CAP } from '../theme';

type Lock = 'delivered' | 'in_progress' | null;

/**
 * Det som alt er kjent fra ligasiden: grunnen til at runden ikke kan startes,
 * i kjernens egne koder og i kjernens rekkefølge (vinduet, banen, så levert og
 * i gang), eller `null`. Serveren avgjør fortsatt når knappen trykkes; dette
 * bestemmer bare hva skjermen viser først.
 */
export function knownRefusal(
  round: AppLeagueRound,
  meId: string,
  now: Date,
): Extract<LeagueStartRefusal, 'outside_window' | 'already_played' | 'flight_in_progress' | 'round_not_ready'> | null {
  if (roundWindow(round, now) !== 'open') return 'outside_window';
  if (!round.ready) return 'round_not_ready';
  if (round.delivered.includes(meId)) return 'already_played';
  if (round.inProgress.includes(meId)) return 'flight_in_progress';
  return null;
}

export function LeagueRoundStart({ navigation, route }: ScreenProps<'LeagueRoundStart'>) {
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const { leagueId, roundId } = route.params;
  const [view, setView] = useState<AppLeagueView | null>(null);
  const [failure, setFailure] = useState<LeagueLoadFailure | null>(null);
  const [loading, setLoading] = useState(false);
  const [now, setNow] = useState(() => new Date());
  const [selected, setSelected] = useState<ReadonlySet<string>>(new Set());
  // #2675: bare skjermtilstand, nullstilles ikke ved dra-ned.
  const [setupConfirmed, setSetupConfirmed] = useState(false);
  const [query, setQuery] = useState('');
  const [showAll, setShowAll] = useState(false);
  const [pending, setPending] = useState(false);
  const [refusal, setRefusal] = useState<LeagueStartFailure | null>(null);
  // Bare dra-ned viser hjulet; en henting ved fokus går stille.
  const [pulling, setPulling] = useState(false);
  // `pending` is drawn one render late; the ref stops a second tap before that.
  const starting = useRef(false);
  // iOS places the list while the bottom bar is still away for the keyboard. When the bar comes
  // back the list is shorter, and the chosen row ended behind it. So a choice that closes the
  // keyboard remembers where the list stood, and the list goes back there at its new height.
  const list = useRef<ScrollView>(null);
  const bar = useFixedBar(list, refusal);
  useReadAloud(refusal ? describeLeagueStartRefusal(refusal) : null);
  const listY = useRef(0);
  const backToY = useRef<number | null>(null);
  const leaveWhenFocused = useLeaveWhenFocused(navigation);

  const load = useCallback(async () => {
    setLoading(true);
    const result = await fetchLeague(leagueId);
    setNow(new Date());
    if (result.ok) {
      setView(result.view);
      setFailure(null);
    } else {
      setFailure(result.reason);
    }
    setLoading(false);
    setPulling(false);
  }, [leagueId]);

  useFocusEffect(
    useCallback(() => {
      void load();
    }, [load]),
  );

  // Dra ned henter runden på nytt (#2638): et avslag som `co_player_locked`
  // ber spilleren laste på nytt, og da skal de låste medspillerne vises.
  const onPull = useCallback(() => {
    setPulling(true);
    setRefusal(null);
    void load();
  }, [load]);

  if (view === null && failure === null) return <LeagueLoading />;
  if (view === null || failure === 'not_found') {
    return <LeagueLoadFailed reason={failure ?? 'load_failed'} retrying={loading} onRetry={() => void load()} />;
  }

  const round = view.rounds.find((r) => r.id === roundId);
  if (!round) {
    return (
      <View style={[styles.missing, { backgroundColor: colors.bg }]} testID="round-start-missing">
        <Text style={[styles.missingText, { color: colors.text }]}>{START_REFUSAL_TEXT.round_not_found}</Text>
      </View>
    );
  }

  const meId = view.me.userId;
  const minCoPlayers = minFlightPlayers(view.league.isSimulator) - 1;
  const known = knownRefusal(round, meId, now);
  const coPlayers = view.participants
    .filter((p) => p.userId !== meId)
    .map((p) => ({
      userId: p.userId,
      participant: p,
      lock: (round.delivered.includes(p.userId)
        ? 'delivered'
        : round.inProgress.includes(p.userId)
          ? 'in_progress'
          : null) as Lock,
    }));
  const chosen = coPlayers.filter((c) => c.lock === null && selected.has(c.participant.userId));
  const full = chosen.length >= MAX_CO_PLAYERS;
  const needsConfirm = view.league.isSimulator && !setupConfirmed;
  // Avkrysningen sperrer bare den vanlige startsiden. Et kjent avslag (tegning
  // 5b) har ingen avkrysning, og serveren avgjør fortsatt når knappen trykkes.
  const startable = !pending && chosen.length >= minCoPlayers;
  const canStart = startable && !needsConfirm;
  // Ledige først, så de som har levert eller spiller nå (som nettet, #2666).
  // `sort` er stabil, så rekkefølgen innen hver gruppe er deltakerlistas.
  const ordered = [...coPlayers].sort((a, b) => Number(a.lock !== null) - Number(b.lock !== null));
  const picker = pickerRows(ordered, {
    query,
    showAll,
    nameOf: (c) => participantLabel(c.participant, view.participants),
    keepIds: selected,
  });

  const toggle = (userId: string) => {
    setRefusal(null);
    setSelected((prev) => {
      const nextSet = new Set(prev);
      if (nextSet.has(userId)) nextSet.delete(userId);
      else nextSet.add(userId);
      return nextSet;
    });
  };

  const start = async () => {
    if (starting.current) return;
    // The room under a held search goes with the keyboard: go to the end of the page without it.
    if (!bar.fixed) Keyboard.dismiss();
    starting.current = true;
    setPending(true);
    setRefusal(null);
    const result = await startLeagueRound(
      round.id,
      chosen.map((c) => c.participant.userId),
    );
    starting.current = false;
    if (result.ok) {
      const gameId = result.gameId;
      leaveWhenFocused(() => navigation.replace('GameHome', { gameId }));
      return;
    }
    setRefusal(result.reason);
    setPending(false);
  };

  const button = (enabled: boolean) => (
    <Tap
      onPress={() => void start()}
      disabled={!enabled}
      accessibilityRole="button"
      accessibilityState={{ disabled: !enabled, busy: pending }}
      style={[styles.cta, { backgroundColor: colors.primary }, enabled ? null : styles.ctaOff]}
      testID="round-start-submit"
    >
      <Text style={[styles.ctaText, { color: colors.onPrimary }]}>
        {pending ? ROUND_START_TEXT.startPending : ROUND_START_TEXT.startButton}
      </Text>
    </Tap>
  );

  const title = (
    <View style={styles.titleBlock}>
      <Text maxFontSizeMultiplier={TITLE_TEXT_CAP} style={[styles.title, { color: colors.text }]} accessibilityRole="header">
        {round.label}
      </Text>
      <Text style={[styles.subtitle, { color: colors.muted }]}>{view.league.name}</Text>
    </View>
  );

  // Tegning 5b: kjent avslag, rett under tittelen.
  if (known) {
    return (
      <ScrollView
        {...KEYBOARD_SCROLL_PROPS}
        contentContainerStyle={[styles.scroll, { backgroundColor: colors.bg, paddingBottom: insets.bottom + 20 }]}
        refreshControl={<RefreshControl refreshing={pulling} onRefresh={onPull} tintColor={colors.primary} />}
        testID="round-start-screen"
      >
        {title}
        <View style={styles.inline}>
          <LeagueNotice
            text={describeLeagueStartRefusal(refusal ?? known)}
            testID="round-start-refusal"
          />
          {button(startable)}
        </View>
      </ScrollView>
    );
  }

  const foot = (
    <View
      style={[
        styles.foot,
        { backgroundColor: colors.surface, borderTopColor: colors.border, paddingBottom: 22 + insets.bottom },
      ]}
      onLayout={bar.onBarLayout}
      testID="round-start-foot"
    >
      {refusal ? <LeagueNotice text={describeLeagueStartRefusal(refusal)} testID="round-start-refusal" /> : null}
      {view.league.isSimulator ? (
        <ConfirmRow checked={setupConfirmed} onToggle={() => setSetupConfirmed((value) => !value)} />
      ) : null}
      {button(canStart)}
    </View>
  );

  return (
    <View style={[styles.screen, { backgroundColor: colors.bg }]} testID="round-start-screen" onLayout={bar.onAreaLayout}>
      <SearchScrollView
        {...KEYBOARD_SCROLL_PROPS}
        ref={list}
        scrollEventThrottle={16}
        onScroll={(event) => {
          listY.current = event.nativeEvent.contentOffset.y;
        }}
        onScrollBeginDrag={() => {
          backToY.current = null;
        }}
        onLayout={() => {
          if (backToY.current !== null) list.current?.scrollTo({ y: backToY.current, animated: false });
          backToY.current = null;
        }}
        contentContainerStyle={styles.scrollBody}
        refreshControl={<RefreshControl refreshing={pulling} onRefresh={onPull} tintColor={colors.primary} />}
        testID="round-start-scroll"
      >
        {title}
        {view.league.isSimulator ? (
          <View style={styles.checklist} testID="round-start-settings">
            <RoundSetupChecklist round={round} />
          </View>
        ) : null}
        <SectionHead title={ROUND_START_TEXT.coPlayersLegend} />
        <Text style={[styles.note, { color: colors.muted }]} testID="round-start-rule">
          {view.league.isSimulator ? ROUND_START_TEXT.simulatorRule : ROUND_START_TEXT.markerRule}
        </Text>
        {coPlayers.length === 0 ? (
          minCoPlayers > 0 ? (
            <View style={styles.inline}>
              <LeagueNotice text={ROUND_START_TEXT.noCoPlayers} testID="round-start-no-co-players" />
            </View>
          ) : null
        ) : (
          <>
            {coPlayers.length > PICKER_VISIBLE_ROWS ? (
              <View style={styles.search}>
                <PickerSearchField
                  value={query}
                  onChange={setQuery}
                  label={ROUND_START_TEXT.searchLabel}
                  placeholder={ROUND_START_TEXT.searchPlaceholder}
                  testID="round-start-search"
                />
              </View>
            ) : null}
            {picker.rows.length > 0 ? (
              <View
                style={[styles.pick, { backgroundColor: colors.surface, borderColor: colors.border }]}
                testID="round-start-players"
              >
                {picker.rows.map(({ participant, lock }, index) => (
                  <PlayerRow
                    key={participant.userId}
                    participant={participant}
                    all={view.participants}
                    lock={lock}
                    checked={lock === null && selected.has(participant.userId)}
                    blocked={lock === null && !selected.has(participant.userId) && full}
                    first={index === 0}
                    onToggle={() => {
                      backToY.current = Platform.OS === 'ios' && Keyboard.isVisible() ? listY.current : null;
                      // «Start runden» står under lista, bak tastaturet fra søket.
                      Keyboard.dismiss();
                      toggle(participant.userId);
                    }}
                  />
                ))}
              </View>
            ) : null}
            {picker.searching && picker.total === 0 ? (
              <View style={styles.pickNote}>
                <PickerNoMatch text={ROUND_START_TEXT.noMatch} testID="round-start-no-match" />
              </View>
            ) : null}
            {picker.canExpand ? (
              <View style={styles.pickNote}>
                <PickerMore
                  label={showAll ? ROUND_START_TEXT.showFewer : showAllLine(picker.total)}
                  expanded={showAll}
                  onPress={() => setShowAll((value) => !value)}
                  testID="round-start-show-all"
                />
              </View>
            ) : null}
          </>
        )}
        {bar.fixed ? null : foot}
      </SearchScrollView>
      {bar.fixed ? foot : null}
    </View>
  );
}

function PlayerRow({
  participant,
  all,
  lock,
  checked,
  blocked,
  first,
  onToggle,
}: {
  participant: AppLeagueParticipant;
  all: readonly AppLeagueParticipant[];
  lock: Lock;
  checked: boolean;
  /** Flighten er full: en ledig rad kan ikke velges før en annen tas bort. */
  blocked: boolean;
  first: boolean;
  onToggle: () => void;
}) {
  const { colors, scheme } = useTheme();
  const wrap = useWrappingRow();
  const disabled = lock !== null || blocked;
  const name = participantLabel(participant, all);
  const hcp = participant.hcpIndex !== null ? `HCP ${formatHcpNb(participant.hcpIndex)}` : null;
  const lockText =
    lock === 'delivered' ? ROUND_START_TEXT.lockDelivered : lock === 'in_progress' ? ROUND_START_TEXT.lockInProgress : null;
  return (
    <Tap
      onPress={onToggle}
      disabled={disabled}
      accessibilityRole="checkbox"
      accessibilityState={{ checked, disabled }}
      // Komma, ikke «·»: VoiceOver leser midtpunktet høyt.
      accessibilityLabel={[name, hcp, lockText].filter(Boolean).join(', ')}
      style={[styles.row, lock ? wrap.row : null, first ? null : { borderTopWidth: 1, borderTopColor: colors.divider }]}
      testID={`round-start-player-${participant.userId}`}
    >
      <View
        style={[
          styles.avatar,
          // Tegningenes `--av-other-bg`: salvien i lys, skogflaten i natt.
          { backgroundColor: scheme === 'dark' ? colors.surfaceStrong : colors.primarySoft },
          disabled ? styles.dim : null,
        ]}
      >
        <Text maxFontSizeMultiplier={DISC_TEXT_CAP} style={[styles.avatarText, { color: colors.primary }]}>
          {nameInitials(participant.fullName ?? participant.name)}
        </Text>
      </View>
      <View style={[styles.rowText, lock ? wrap.text : null, disabled ? styles.dim : null]}>
        <Text style={[styles.name, { color: colors.text }]}>{name}</Text>
        {hcp ? <Text style={[styles.hcp, { color: colors.muted }]}>{hcp}</Text> : null}
      </View>
      {lock ? (
        <Text style={[styles.lock, { color: colors.muted }]} testID={`round-start-lock-${participant.userId}`}>
          {lockText}
        </Text>
      ) : (
        <View
          style={[
            styles.ring,
            checked
              ? { backgroundColor: colors.primary, borderColor: colors.primary }
              : { borderColor: colors.scoreUnsetFg },
            blocked ? styles.dim : null,
          ]}
        >
          {checked ? <LigaHakeIcon color={colors.onPrimary} size={14} /> : null}
        </View>
      )}
    </Tap>
  );
}

/**
 * #2675: «Jeg har satt bane, tee og innstillingene i Trackman.» Samme form som
 * medspillerradene (tegning 9a/9b): en kant, en rute som fylles med haken, og
 * `primarySoft` bak når den er krysset av. Minst 44 pt høy.
 */
function ConfirmRow({ checked, onToggle }: { checked: boolean; onToggle: () => void }) {
  const { colors } = useTheme();
  const stacked = useStackedText();
  return (
    <Tap
      onPress={onToggle}
      accessibilityRole="checkbox"
      accessibilityState={{ checked }}
      style={[
        styles.confirm,
        stacked && styles.confirmStacked,
        {
          borderColor: checked ? colors.primary : colors.border,
          backgroundColor: checked ? colors.primarySoft : colors.surface,
        },
      ]}
      testID="round-start-confirm"
    >
      <View
        style={[
          styles.box,
          checked
            ? { backgroundColor: colors.primary, borderColor: colors.primary }
            : { backgroundColor: colors.bg, borderColor: colors.border },
        ]}
      >
        {checked ? <LigaHakeIcon color={colors.onPrimary} size={14} /> : null}
      </View>
      <Text style={[styles.confirmText, stacked ? null : styles.confirmTextBeside, { color: colors.text }]}>{ROUND_START_TEXT.confirmSetup}</Text>
    </Tap>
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
  screen: { flex: 1 },
  scroll: { flexGrow: 1 },
  scrollBody: { paddingBottom: 20 },
  // `.ptitle`: 6 under toppen, 20 fra kanten.
  titleBlock: { paddingTop: 6, paddingHorizontal: 20 },
  title: { ...fraunces(500, 30, 37, { multiline: true }) },
  subtitle: { ...interLine(13, 16), fontFamily: FONTS.sans, marginTop: 2 + interLine(13, 16).marginTop },
  sectionHead: {
    ...interLine(12, 15),
    fontFamily: FONTS.sansSemiBold,
    paddingTop: 22,
    paddingBottom: 8,
    paddingHorizontal: 20,
  },
  // `.note`: 13/18, 20 fra kanten, 10 over lista.
  note: { ...interLine(13, 18, { multiline: true }), fontFamily: FONTS.sans, paddingHorizontal: 20, paddingBottom: 10 },
  // Tegning 5b: boksen og knappen 16 fra kanten, 14 under tittelen.
  inline: { marginHorizontal: 16, marginTop: 14 },
  pick: { marginHorizontal: 16, borderRadius: 16, borderWidth: 1, overflow: 'hidden' },
  // Sjekklista er et eget kort rett under tittelen, 16 fra kanten (kortet har marginen selv).
  checklist: { marginTop: 14 },
  // Søkefeltet står mellom regelteksten og lista, 16 fra kanten; «Vis alle» under.
  search: { marginHorizontal: 16, marginBottom: 8 },
  pickNote: { marginHorizontal: 20, marginTop: 4 },
  // `.pl-row.confirm`: minst 44 høy, 14 og 16 inn, rute på 20 med 12 til teksten.
  confirm: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 12,
    minHeight: TAP,
    paddingVertical: 14,
    paddingHorizontal: 16,
    borderWidth: 1,
    borderRadius: 12,
    marginBottom: 12,
  },
  box: { width: 20, height: 20, marginTop: 1, borderRadius: 4, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
  // Med stor skrift står boksen over: da får «innstillingene» plass på én linje.
  confirmStacked: { flexDirection: 'column' },
  // Bare ved siden av boksen: i en kolonne gir `flex: 1` teksten høyde 0.
  confirmTextBeside: { flex: 1 },
  confirmText: { ...interLine(14, 21, { multiline: true }), fontFamily: FONTS.sans },
  // `.prow`: minst 52 høy, 8 og 14 inn, 12 mellom.
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 8, paddingHorizontal: 14, minHeight: 52 },
  avatar: { width: 36, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center' },
  avatarText: { ...interLine(12, 15), fontFamily: FONTS.sansSemiBold },
  rowText: { flex: 1, minWidth: 0 },
  name: { ...interLine(15, 20), fontFamily: FONTS.sansSemiBold },
  hcp: { ...interLine(12, 16), fontFamily: FONTS.sans },
  lock: { ...interLine(12, 16), fontFamily: FONTS.sansSemiBold },
  ring: {
    width: 24,
    height: 24,
    borderRadius: 12,
    borderWidth: 1.5,
    alignItems: 'center',
    justifyContent: 'center',
  },
  dim: { opacity: 0.5 },
  // `.foot`: flaten med strek over, 12 og 16 inn, 22 under.
  foot: { borderTopWidth: 1, paddingTop: 12, paddingHorizontal: 16 },
  cta: { minHeight: 52, paddingVertical: 8, paddingHorizontal: 16, borderRadius: PILL, alignItems: 'center', justifyContent: 'center' },
  ctaOff: { opacity: 0.45 },
  ctaText: { ...interLine(16, 19), fontFamily: FONTS.sansSemiBold, textAlign: 'center' },
  missing: { flex: 1, alignItems: 'center', paddingTop: 26, paddingHorizontal: 24 },
  missingText: { ...interLine(16, 23, { multiline: true }), fontFamily: FONTS.sans, textAlign: 'center' },
});
