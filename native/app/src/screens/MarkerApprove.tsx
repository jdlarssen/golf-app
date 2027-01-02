// #2661: markørens skjerm i en simulatorliga — webbens /liga/[id]/godkjenn/….
//
// Markøren står som regel ikke i flighten, så kortet kan ikke leses fra
// Supabase som på godkjenningsskjermen (`Approve.tsx`, RLS viser spillet bare
// til spillerne). Det kommer fra serveren (`data/marker.ts`), bak den samme
// porten som svaret går gjennom (`markerReviewAccess`). Svaret (godkjenn, send
// tilbake) går gjennom scorekort-ruta, slik godkjenningen alltid har gjort.
//
// Kortet er det klassiske scorekortet, UT og INN med PAR og SLAG og BRUTTO
// under, som på godkjenningsskjermen. «Send tilbake» åpner det samme arket med
// valgfri grunn. Markøren endrer aldri et slag; spilleren retter selv.
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { ActivityIndicator, StyleSheet, Text, View } from 'react-native';
import { Tap } from '../components/Tap';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { buildScorecardGrid } from '../../../../lib/scorecard/scorecardGrid';
import type { MarkerCardResponse } from '../../../../lib/league/appLeagueView';
import { RejectSheet } from '../components/approve/RejectSheet';
import { kickerHeader } from '../components/KickerHeader';
import { ScorecardGrid } from '../components/scorecard/ScorecardGrid';
import { ScorecardTotals } from '../components/scorecard/ScorecardTotals';
import { fetchMarkerCard } from '../data/marker';
import { approveScorecard, rejectScorecard } from '../data/playerActions';
import { describeFailure } from '../lib/actionFeedback';
import { APPROVE_TEXT } from '../lib/approveCopy';
import { OFFLINE_NOTE } from '../lib/rosterCopy';
import {
  MARKER_TEXT,
  markerCardHeading,
  markerCardSubtitle,
  organizerNote,
} from '../lib/markerCopy';
import { useLatestLoad } from '../lib/useLatestLoad';
import { useMarkVisitRead } from '../lib/useMarkVisitRead';
import { useOnReturn } from '../lib/useOnReturn';
import { useReadAloud } from '../lib/useReadAloud';
import { useStackedText } from '../lib/useStackedText';
import type { ScreenProps } from '../navigation';
import { CTA_TEXT_CAP, FONTS, fraunces, interLine, useTheme, TITLE_TEXT_CAP } from '../theme';
import { SearchScrollView } from '../components/KeyboardInset';
import { NoticeText } from '../components/NoticeText';

type Load = { status: 'loading' } | { status: 'failed' } | { status: 'ready'; card: MarkerCardResponse };

/** Hva som står under kortet når det ikke venter på svar. */
const STATE_TEXT: Record<Exclude<MarkerCardResponse['state'], 'pending'>, string> = {
  approved: MARKER_TEXT.approved,
  not_delivered: MARKER_TEXT.notDelivered,
  withdrawn: MARKER_TEXT.withdrawn,
  closed: MARKER_TEXT.closed,
};

/** Det markøren godkjenner: slagene og hvor kortet står. */
const reviewKey = (card: MarkerCardResponse) => JSON.stringify([card.state, card.holes.map((h) => [h.number, h.strokes])]);

/** Ett kort per spiller: et varsel om en annen i samme runde skal ikke vise det forrige kortet. */
export function MarkerApprove(props: ScreenProps<'MarkerApprove'>) {
  const { gameId, userId } = props.route.params;
  return <MarkerCard key={`${gameId}-${userId}`} {...props} />;
}

function MarkerCard({ route, navigation }: ScreenProps<'MarkerApprove'>) {
  const { colors, ui } = useTheme();
  const stacked = useStackedText();
  const action = stacked ? styles.actionStacked : styles.action;
  const insets = useSafeAreaInsets();
  const { leagueId, gameId, userId: playerUserId } = route.params;
  // #2201: flaten for markørens varsel. #2759: det står til kortet er godkjent eller
  // sendt tilbake, så besøket merker ingenting.
  useMarkVisitRead('leagueMarker', gameId);

  const [load, setLoad] = useState<Load>({ status: 'loading' });
  const [busy, setBusy] = useState<'approve' | 'reject' | null>(null);
  const [error, setError] = useState<string | null>(null);
  /** Beskjeden kom da appen våknet, og ikke etter et trykk. */
  const [byItself, setByItself] = useState(false);
  useReadAloud(error);
  const [sent, setSent] = useState<'approved' | 'rejected' | null>(null);
  const [rejecting, setRejecting] = useState(false);
  const [reasonDraft, setReasonDraft] = useState('');
  // `busy` is drawn one render late; the ref stops a second tap before that.
  const answering = useRef(false);

  // Kortet markøren ser og kan godkjenne nå. Er svaret sendt, er det ingenting å sammenligne med.
  const reviewing = useRef<string | null>(null);
  useEffect(() => {
    const waits = load.status === 'ready' && load.card.state === 'pending' && sent === null;
    reviewing.current = waits ? reviewKey(load.card) : null;
  });

  const latest = useLatestLoad();
  /** Reads the card. A failed read keeps the card that stands, instead of a load error. */
  const reload = useCallback(async () => {
    const token = latest.begin();
    const result = await fetchMarkerCard(leagueId, gameId, playerUserId);
    if (!latest.isCurrent(token)) return;
    // Delivered again after «Send tilbake»: the line about the old answer is over.
    if (result.ok && result.card.state === 'pending') {
      setSent(null);
      if (reviewing.current !== null && reviewing.current !== reviewKey(result.card)) {
        setByItself(true);
        setError(MARKER_TEXT.changed);
      } else {
        // Kortet kunne leses. Da er linja om at det ikke gikk, over. Andre beskjeder står.
        setError((was) => (was === OFFLINE_NOTE || was === MARKER_TEXT.loadFailed ? null : was));
      }
    }
    // Venter ikke kortet lenger, sier tilstanden det, og linja om å godkjenne igjen er over.
    else if (result.ok) setError(null);
    setLoad((was) =>
      result.ok ? { status: 'ready', card: result.card } : was.status === 'ready' ? was : { status: 'failed' },
    );
  }, [latest, leagueId, gameId, playerUserId]);
  // Not while an answer is sent: it reads the card itself afterwards.
  useOnReturn(useCallback(() => (answering.current ? undefined : reload()), [reload]));

  /** «Prøv igjen»: the spinner shows while it asks again. */
  const retry = () => {
    setLoad({ status: 'loading' });
    void reload();
  };

  const card = load.status === 'ready' ? load.card : null;
  useLayoutEffect(() => {
    if (card) navigation.setOptions(kickerHeader(card.leagueName, MARKER_TEXT.screenTitle));
  }, [navigation, card]);

  const answer = async (decision: 'approve' | 'reject', reason?: string) => {
    if (answering.current) return;
    answering.current = true;
    try {
      await sendAnswer(decision, reason);
    } finally {
      answering.current = false;
    }
  };

  const sendAnswer = async (decision: 'approve' | 'reject', reason?: string) => {
    setBusy(decision);
    setByItself(false);
    setError(null);
    // En lesing fra før trykket skal ikke svare for det.
    latest.begin();
    if (decision === 'approve') {
      // Spilleren kan ha rettet kortet mens det sto åpent her. Da vises det nye først.
      const now = await fetchMarkerCard(leagueId, gameId, playerUserId);
      const changed = now.ok && card !== null && reviewKey(now.card) !== reviewKey(card);
      if (now.ok && changed) {
        setLoad({ status: 'ready', card: now.card });
        if (now.card.state === 'pending') setError(MARKER_TEXT.changed);
      }
      if (!now.ok) setError(now.reason === 'offline' || now.reason === 'network' ? OFFLINE_NOTE : MARKER_TEXT.loadFailed);
      if (!now.ok || changed) {
        setBusy(null);
        return;
      }
    }
    const result =
      decision === 'approve'
        ? await approveScorecard(gameId, playerUserId)
        : await rejectScorecard(gameId, playerUserId, reason);
    if (decision === 'reject') setRejecting(false);
    if (!result.ok) {
      setBusy(null);
      setError(describeFailure(result));
      return;
    }
    setSent(decision === 'approve' ? 'approved' : 'rejected');
    if (decision === 'reject') setReasonDraft('');
    // Hent kortet på nytt: det er serveren som sier hvor kortet står nå.
    try {
      await reload();
    } finally {
      setBusy(null);
    }
  };

  if (!card) {
    return (
      <View style={ui.centered} testID={load.status === 'loading' ? 'marker-loading' : 'marker-error'}>
        {load.status === 'loading' ? (
          // Den vanlige ventemarkeringen, som de andre skjermene (#2716).
          <>
            <ActivityIndicator color={colors.primary} />
            <Text style={ui.muted}>{MARKER_TEXT.loading}</Text>
          </>
        ) : (
          <>
            <Text style={ui.body}>{MARKER_TEXT.loadFailed}</Text>
            <Tap style={ui.buttonSecondary} onPress={retry} accessibilityRole="button" testID="marker-retry">
              <Text style={ui.buttonSecondaryText}>{MARKER_TEXT.retry}</Text>
            </Tap>
          </>
        )}
      </View>
    );
  }

  const grid = buildScorecardGrid({
    rows: card.holes.map((hole) => ({
      holeNumber: hole.number,
      par: hole.par,
      strokes: hole.strokes,
      extra: null,
    })),
    pointsFn: null,
  });
  const name = card.player.name ?? MARKER_TEXT.unknownPlayer;
  // Er svaret sendt, venter ikke kortet lenger, også når det ikke kunne leses på nytt.
  const pending = card.state === 'pending' && sent === null;
  const locked = busy != null;

  return (
    <>
      <SearchScrollView
        style={{ backgroundColor: colors.bg }}
        contentContainerStyle={[styles.scroll, { paddingBottom: 32 + insets.bottom }]}
        testID="marker-screen"
      >
        <View style={styles.headingBlock}>
          <Text maxFontSizeMultiplier={TITLE_TEXT_CAP} style={[styles.heading, { color: colors.text }]} accessibilityRole="header">
            {markerCardHeading(card.player.name)}
          </Text>
          <Text style={[styles.intro, { color: colors.muted }]}>
            {markerCardSubtitle(card.roundLabel, card.leagueName)}
          </Text>
          {pending ? (
            <Text style={[styles.intro, { color: colors.muted }]}>{MARKER_TEXT.intro}</Text>
          ) : null}
          {pending && card.role === 'organizer' ? (
            <Text style={[styles.intro, { color: colors.text }]} testID="marker-organizer-note">
              {organizerNote(card.markerName)}
            </Text>
          ) : null}
        </View>

        <View style={styles.cardWrap} testID="marker-card">
          {grid.totals.played === 0 ? (
            <Text style={ui.muted}>{APPROVE_TEXT.noScores}</Text>
          ) : (
            <ScorecardGrid
              grid={grid}
              rows={['strokes']}
              footer={<ScorecardTotals totals={grid.totals} showNet={false} showPoints={false} />}
            />
          )}
        </View>

        {pending ? (
          <View style={[styles.actions, stacked ? styles.actionsStacked : null]} testID="marker-actions">
            <Tap
              style={[ui.button, action]}
              onPress={() => void answer('approve')}
              disabled={locked}
              accessibilityRole="button"
              testID="marker-approve"
            >
              <Text maxFontSizeMultiplier={CTA_TEXT_CAP} style={ui.buttonText}>{busy === 'approve' ? APPROVE_TEXT.working : APPROVE_TEXT.approve}</Text>
            </Tap>
            <Tap
              style={[ui.buttonSecondary, action]}
              onPress={() => setRejecting(true)}
              disabled={locked}
              accessibilityRole="button"
              testID="marker-reject"
            >
              <Text maxFontSizeMultiplier={CTA_TEXT_CAP} style={ui.buttonSecondaryText}>{APPROVE_TEXT.sendBack}</Text>
            </Tap>
          </View>
        ) : (
          <Text style={[ui.body, styles.state]} testID={`marker-state-${card.state}`}>
            {sent !== null && (card.state === 'pending' || (sent === 'rejected' && card.state === 'not_delivered'))
              ? MARKER_TEXT[sent]
              : STATE_TEXT[card.state as Exclude<MarkerCardResponse['state'], 'pending'>]}
          </Text>
        )}

        {error ? (
          <NoticeText still={byItself} style={[ui.error, styles.state]} testID="marker-action-error">
            {error}
          </NoticeText>
        ) : null}
      </SearchScrollView>

      {rejecting ? (
        <RejectSheet
          name={name}
          teamCard={false}
          guest={false}
          busy={busy === 'reject'}
          initialReason={reasonDraft}
          onReasonChange={setReasonDraft}
          onSubmit={(reason) => void answer('reject', reason)}
          onCancel={() => setRejecting(false)}
        />
      ) : null}
    </>
  );
}

const INTRO_LINE = interLine(14, 20.3, { multiline: true });

const styles = StyleSheet.create({
  scroll: { flexGrow: 1, paddingBottom: 32 },
  headingBlock: { paddingTop: 4, paddingHorizontal: 20, paddingBottom: 14, gap: 4 },
  heading: { ...fraunces(500, 26, 31.2, { multiline: true }) },
  intro: { ...INTRO_LINE, fontFamily: FONTS.sans, marginTop: INTRO_LINE.marginTop + 4 },
  cardWrap: { paddingHorizontal: 20 },
  actions: { flexDirection: 'row', gap: 12, paddingHorizontal: 20, marginTop: 16 },
  action: { flex: 1, minHeight: 48, paddingVertical: 8, marginTop: 0 },
  // Som på «Godkjenn»: med stor skrift har hver knapp hele bredden.
  actionsStacked: { flexDirection: 'column' },
  actionStacked: { minHeight: 48, paddingVertical: 8, marginTop: 0 },
  state: { paddingHorizontal: 20, marginTop: 16 },
});
