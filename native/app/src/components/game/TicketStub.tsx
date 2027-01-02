// #2255: stubben under perforeringen på startbilletten — det spilleren skal
// gjøre nå.
//
// Hvilken stubb som tegnes, avgjør `ticketStub` (`lib/gameTicket.ts`), med de
// samme grenene og i samme rekkefølge som `PrimarySection` på spillets side
// hadde før billetten. Her er bare drakten og ordlyden ny. testID-ene er de
// samme som før, så skjermtestene beviser de samme grenene.
import { useCallback, useState } from 'react';
import { Alert, Linking, Platform, StyleSheet, Text, View } from 'react-native';
import { Tap } from '../Tap';
import type { GameBundle } from '../../data/gameBundle';
import { undoSelfWithdraw } from '../../data/withdrawSelf';
import { WITHDRAW_TEXT } from '../../lib/cupManageCopy';
import { GATE_LINK_LABEL, gameWebPath, gateMessage } from '../../lib/formatGate';
import type { RoundHole } from '../../lib/segmentRound';
import { addToCalendar } from '../../lib/addToCalendar';
import {
  mapSearchUrl,
  type CalendarEvent,
  type TicketStub as TicketStubModel,
} from '../../lib/gameTicket';
import { bundleHoleHeader } from '../../lib/holeHeader';
import { HOME_TEXT, continueOnHole } from '../../lib/homeCopy';
import { MINI_CUP_TEXT } from '../../lib/miniCupCopy';
import { mixedRoundWithdrawText } from '../../lib/mixedRoundWithdraw';
import { WITHDRAW_SELF, describeSelfWithdrawFailure } from '../../lib/rosterCopy';
import { startStateOf, type StartState } from '../../lib/startState';
import { useStackedText } from '../../lib/useStackedText';
import {
  TICKET_TEXT,
  bridgeLabel,
  derivedBody,
  derivedLink,
  ownTeeOffLine,
  playedLine,
} from '../../lib/ticketCopy';
import type { ScreenProps } from '../../navigation';
import { holesPlayedLine } from '../../lib/roundMatchesCopy';
import { CTA_TEXT_CAP, FONTS, fraunces, interLine, useTheme } from '../../theme';
import { WebLinkButton } from '../WebLinkButton';
import { WaitingRoom } from './WaitingRoom';
import { showsStartHoleNote } from '../../../../../lib/games/startHoleNote';
import { START_HOLE_NOTE } from '../../lib/formatSetupCopy';
import { isGroupCard } from '../../lib/groupCard';
import { END_GAME_TEXT } from '../../lib/endGameCopy';
import { NoticeText } from '../NoticeText';

type Navigate = ScreenProps<'GameHome'>['navigation']['navigate'];

/** Matchen blir ikke spilt (#3174). */
const NOT_PLAYED = new Set<StartState | null>(['decided_by_withdrawal', 'cup_finished']);

export function TicketStub({
  stub,
  gameId,
  deliverInGameId,
  deliverUnder,
  courseName,
  teeOffAt,
  calendarEvent,
  runningTotal = null,
  flightCta,
  onChanged,
  onNavigate,
  onOpenGame,
  onFinish,
  bundle,
  roundCard,
  noPeerApproves = false,
}: {
  stub: TicketStubModel;
  gameId: string;
  /** #3174: hull 10–18 av en delt cup-dag er ført, så broen går til leveringen i det spillet. */
  deliverInGameId?: string;
  /** #3174: broen går til hull 1, og spillet kan også leveres nå: leveringen står under. */
  deliverUnder?: boolean;
  /** Til «Vis på kart». Uten bane står ikke knappen. */
  courseName: string | null;
  teeOffAt: string | null;
  /** Til «Legg til i kalender». `null` uten tee-off, og da står ikke knappen. */
  calendarEvent: CalendarEvent | null;
  /**
   * Tallet til høyre for fremdriften, som «15 p» (eierens svar a). Tavlas
   * total for meg, i samme enhet som helten på Hjem. `null` = ikke noe tall.
   */
  runningTotal?: string | null;
  /**
   * #2200: knappen til scorekortet når mitt kort er levert og makkerkort jeg
   * har ført, står igjen. `null` = ingen knapp.
   */
  flightCta: string | null;
  /** Hent bundelen på nytt: etter «Angre trekk», og fra venterommet (#2219). */
  onChanged: () => void | Promise<void>;
  onNavigate: Navigate;
  /** #2752: åpne et annet spill: kampen slagene føres i, fra en avledet kamp. */
  onOpenGame?: (gameId: string) => void;
  /** #3174: åpne «Avslutt runden». Sendes bare når runden er klar (`readyToFinish`). */
  onFinish?: () => void;
  /**
   * #3174: et rundekort i gang. `strokes` er slagene mine så langt. `false` på
   * `progress` = fremdriften står alt over stubben, så bare knappen tegnes.
   */
  roundCard?: { strokes: number; progress: boolean };
  /** #2204: venterommet sier hvorfor runden står fast etter tee-off. */
  bundle?: GameBundle;
  /** #3174: ingen i gruppa kan godkjenne kortet mitt, for eksempel fordi de andre er gjester. */
  noPeerApproves?: boolean;
}) {
  const { colors, ui } = useTheme();
  // #3174: på billetten, så spilleren ser den uten å rulle.
  const asksForHoleOne =
    bundle &&
    showsStartHoleNote({
      mode: bundle.game.gameMode,
      startType: bundle.game.startType,
      status: bundle.game.status,
    });
  const startHoleNote = asksForHoleOne ? (
    <Text style={[styles.text, { color: colors.muted }]} testID="start-hole-note">
      {START_HOLE_NOTE}
    </Text>
  ) : null;

  switch (stub.kind) {
    case 'gated':
      return (
        <View style={styles.block} testID="format-gate">
          <Text style={[styles.text, { color: colors.muted }]}>{gateMessage()}</Text>
          {/* #1891: uten knappen er setningen en blindvei. */}
          <WebLinkButton label={GATE_LINK_LABEL} path={gameWebPath(gameId)} testID="format-gate-link" />
        </View>
      );
    case 'derived':
      return (
        <View style={styles.block} testID="derived-notice">
          <Text style={[styles.registered, { color: colors.text }]}>{TICKET_TEXT.derivedHeading}</Text>
          <Text style={[styles.text, { color: colors.muted }]}>{derivedBody(stub.hostName)}</Text>
          <Tap
            accessibilityRole="button"
            style={[ui.buttonSecondary, styles.cta]}
            onPress={() => onOpenGame?.(stub.hostGameId)}
            testID="derived-open-host"
          >
            <Text style={ui.buttonSecondaryText}>{derivedLink(stub.hostName)}</Text>
          </Tap>
        </View>
      );
    case 'notPlayer':
      return (
        <View style={styles.block} testID="not-a-player">
          <Text style={[styles.text, { color: colors.muted }]}>{TICKET_TEXT.notPlayer}</Text>
        </View>
      );
    case 'withdrawn':
      return (
        <WithdrawnStub
          gameId={gameId}
          bySelf={stub.bySelf}
          canUndo={stub.canUndo}
          undoBody={(bundle && mixedRoundWithdrawText(bundle, null)?.undo(null)) ?? WITHDRAW_SELF.undoBody}
          onChanged={onChanged}
        />
      );
    case 'cupWithdrawn':
      return (
        <View style={styles.block} testID="cup-withdrawn-banner">
          <Text style={[styles.text, { color: colors.muted }]}>
            {stub.bySelf ? WITHDRAW_TEXT.alreadyWithdrawnSelf : WITHDRAW_SELF.withdrawnByOrganiser}
          </Text>
        </View>
      );
    case 'draft':
      return (
        <View style={styles.block} testID="ticket-draft">
          <Text style={[styles.text, { color: colors.muted }]}>{TICKET_TEXT.draft}</Text>
          {startHoleNote}
        </View>
      );
    case 'scheduled':
      return (
        <View style={styles.block}>
          <Text style={[styles.registered, { color: colors.text }]} testID="ticket-registered">
            {TICKET_TEXT.registered}
          </Text>
          <WaitingRoom
            gameId={gameId}
            teeOffAt={teeOffAt}
            onChanged={onChanged}
            bundle={bundle}
            ownTeeOff={stub.ownTeeOff ? ownTeeOffLine(stub.ownTeeOff) : null}
          />
          {startHoleNote}
          {/* #3174: står det over at matchen ikke blir spilt, skal den ikke i kalenderen. */}
          <ScheduledActions
            calendarEvent={bundle && NOT_PLAYED.has(startStateOf(bundle)) ? null : calendarEvent}
            courseName={courseName}
          />
        </View>
      );
    case 'finished':
      return (
        <View style={styles.block} testID="finished-banner">
          {stub.result ? (
            // Gull er medalje: bare egen seier (DESIGN.md), og da ett merke,
            // medaljen i teksten. `accentText` er gullets lesbare tone.
            <Text
              style={[styles.result, { color: stub.result.isWin ? colors.accentText : colors.text }]}
              testID="ticket-result"
            >
              {stub.result.text}
            </Text>
          ) : (
            <Text style={[styles.text, { color: colors.muted }]}>{TICKET_TEXT.finishedNoResult}</Text>
          )}
          {/* #3174: rundekortet har ingen tavle. Matchene og «Se cupen» står under. */}
          {bundle && isGroupCard(bundle.game) ? null : (
            <Tap
              accessibilityRole="button"
              style={[ui.button, styles.cta]}
              onPress={() => onNavigate('Leaderboard', { gameId })}
              testID="ticket-board"
            >
              <Text style={ui.buttonText}>{HOME_TEXT.board}</Text>
            </Tap>
          )}
        </View>
      );
    case 'active':
      return (
        <ActiveStub
          stub={stub}
          gameId={gameId}
          deliverInGameId={deliverInGameId}
          deliverUnder={deliverUnder}
          runningTotal={runningTotal}
          flightCta={flightCta}
          onNavigate={onNavigate}
          onFinish={onFinish}
          holeHeader={bundle ? bundleHoleHeader(bundle) : undefined}
          pendingText={
            bundle?.game.leagueRoundId != null
              ? TICKET_TEXT.submittedPendingMarker
              : noPeerApproves
                ? TICKET_TEXT.submittedPendingNoPeer
                : TICKET_TEXT.submittedPending
          }
          roundCard={roundCard}
        />
      );
    case 'unknownSetup':
      return (
        <View style={styles.block} testID="unknown-setup">
          <Text style={[styles.text, { color: colors.muted }]}>{`${MINI_CUP_TEXT.unknownSetup}. ${MINI_CUP_TEXT.unknownSetupUpdate}`}</Text>
        </View>
      );
    case 'none':
      return null;
  }
}

function ActiveStub({
  stub,
  gameId,
  deliverInGameId,
  deliverUnder,
  runningTotal,
  flightCta,
  onNavigate,
  onFinish,
  holeHeader,
  pendingText,
  roundCard,
}: {
  stub: Extract<TicketStubModel, { kind: 'active' }>;
  gameId: string;
  deliverInGameId?: string;
  deliverUnder?: boolean;
  runningTotal: string | null;
  flightCta: string | null;
  onNavigate: Navigate;
  onFinish?: () => void;
  /** Toppen på hullsiden (#2228), sendt med så den står også om siden kaster. */
  holeHeader?: { gameName: string; topLine: string };
  /** Hvem det leverte kortet mitt venter på: en makker, markøren (#2688) eller bare godkjenningen (#3174). */
  pendingText: string;
  roundCard?: { strokes: number; progress: boolean };
}) {
  const { colors, ui } = useTheme();
  const flightButton = flightCta ? (
    <Tap
      accessibilityRole="button"
      style={[ui.button, styles.cta]}
      onPress={() => onNavigate('Scorecard', { gameId })}
      testID="deliver-flight-cta"
    >
      <Text maxFontSizeMultiplier={CTA_TEXT_CAP} style={ui.buttonText}>{flightCta}</Text>
    </Tap>
  ) : null;
  const openBridge = (bridge: RoundHole) =>
    deliverInGameId
      ? onNavigate('Scorecard', { gameId: deliverInGameId })
      : onNavigate('Hole', { gameId: bridge.gameId, holeNumber: bridge.holeNumber });
  const bridgeText = (bridge: RoundHole) =>
    deliverInGameId ? TICKET_TEXT.reviewAndSubmit : bridgeLabel(bridge.holeNumber);

  if (stub.state === 'submitted_pending_approval' || stub.state === 'submitted_approved') {
    return (
      <View style={styles.block}>
        {flightButton}
        {/* Første halvdel levert for hånd på nettet: runden er ikke ferdig ennå. */}
        {stub.bridge ? (
          <Tap
            accessibilityRole="button"
            style={[ui.buttonSecondary, styles.cta]}
            onPress={() => openBridge(stub.bridge as RoundHole)}
            testID="ticket-bridge"
          >
            <Text maxFontSizeMultiplier={CTA_TEXT_CAP} style={ui.buttonSecondaryText}>{bridgeText(stub.bridge)}</Text>
          </Tap>
        ) : null}
        <View testID="submitted-banner">
          <Text style={[styles.text, { color: colors.muted }]}>
            {stub.state === 'submitted_pending_approval'
              ? pendingText
              : onFinish
                ? TICKET_TEXT.allDelivered
                : TICKET_TEXT.submittedApproved}
          </Text>
        </View>
        {onFinish ? (
          <Tap accessibilityRole="button" style={[ui.button, styles.cta]} onPress={onFinish} testID="ticket-finish">
            <Text style={ui.buttonText}>{END_GAME_TEXT.submit}</Text>
          </Tap>
        ) : null}
      </View>
    );
  }

  const { bridge } = stub;
  const [label, onPress] =
    stub.state === 'ready_to_submit' && bridge
      ? [bridgeText(bridge), () => openBridge(bridge)]
      : stub.state === 'ready_to_submit'
      ? [TICKET_TEXT.reviewAndSubmit, () => onNavigate('Scorecard', { gameId })]
      : [
          stub.state === 'not_started' ? TICKET_TEXT.startRound : continueOnHole(stub.nextHole),
          () =>
            onNavigate('Hole', {
              gameId,
              holeNumber: stub.nextHole,
              ...holeHeader,
            }),
        ];
  if (roundCard) {
    return (
      <View style={styles.block}>
        {roundCard.progress ? (
          <View style={styles.roundRow}>
            <Text style={[styles.roundPlayed, { color: colors.muted }]} testID="ticket-played">
              {holesPlayedLine(stub.played, stub.total)}
            </Text>
            <Text style={[styles.roundStrokes, { color: colors.text }]} testID="ticket-total">
              {`${roundCard.strokes} slag`}
            </Text>
          </View>
        ) : null}
        <Tap
          accessibilityRole="button"
          style={[ui.button, styles.roundCta]}
          onPress={onPress}
          testID="primary-cta"
        >
          <Text maxFontSizeMultiplier={CTA_TEXT_CAP} style={ui.buttonText}>{label}</Text>
        </Tap>
      </View>
    );
  }
  const share = stub.total > 0 ? Math.min(1, stub.played / stub.total) : 0;

  return (
    <View style={[styles.block, styles.progress]}>
      <View style={styles.playedRow}>
        {/* Vanlige tall, som i designet: tabellsiffer er for talloner (DESIGN.md). */}
        <Text style={[styles.played, { color: colors.muted }]} testID="ticket-played">
          {playedLine(stub.played, stub.total)}
        </Text>
        {runningTotal ? (
          <Text style={[styles.total, { color: colors.text }]} testID="ticket-total">
            {runningTotal}
          </Text>
        ) : null}
      </View>
      {/* Linja sier det samme som teksten over, så skjermleseren hopper over den. */}
      <View
        style={[styles.track, { backgroundColor: colors.trackBg }]}
        accessibilityElementsHidden
        importantForAccessibility="no-hide-descendants"
        testID="ticket-progress"
      >
        <View style={[styles.fill, { width: `${share * 100}%`, backgroundColor: colors.primary }]} />
      </View>
      <Tap
        accessibilityRole="button"
        style={[ui.button, styles.cta, styles.progressCta]}
        onPress={onPress}
        testID="primary-cta"
      >
        <Text maxFontSizeMultiplier={CTA_TEXT_CAP} style={ui.buttonText}>{label}</Text>
      </Tap>
      {deliverUnder && stub.state === 'ready_to_submit' ? (
        <Tap
          accessibilityRole="button"
          style={[ui.buttonSecondary, styles.cta]}
          onPress={() => onNavigate('Scorecard', { gameId })}
          testID="deliver-cta"
        >
          <Text maxFontSizeMultiplier={CTA_TEXT_CAP} style={ui.buttonSecondaryText}>{TICKET_TEXT.reviewAndSubmit}</Text>
        </Tap>
      ) : null}
    </View>
  );
}

/**
 * «Legg til i kalender» og «Vis på kart», side om side, og under hverandre
 * med stor skrift (#3199). Hver knapp står bare
 * når den har noe å gjøre: kalenderen trenger en tee-off, kartet en bane.
 * Feiler en av dem, står en rolig setning under raden i stedet for en dialog.
 */
function ScheduledActions({
  calendarEvent,
  courseName,
}: {
  calendarEvent: CalendarEvent | null;
  courseName: string | null;
}) {
  const { ui } = useTheme();
  const stacked = useStackedText();
  const [notice, setNotice] = useState<string | null>(null);

  const openCalendar = useCallback(async (event: CalendarEvent) => {
    const result = await addToCalendar(event);
    setNotice(
      result.ok
        ? null
        : result.reason === 'denied'
          ? TICKET_TEXT.calendarDenied
          : TICKET_TEXT.calendarFailed,
    );
  }, []);

  const openMap = useCallback(async (name: string) => {
    try {
      await Linking.openURL(mapSearchUrl(name, Platform.OS));
      setNotice(null);
    } catch {
      setNotice(TICKET_TEXT.mapFailed);
    }
  }, []);

  if (!calendarEvent && !courseName) return null;
  return (
    <View style={styles.actions}>
      <View style={[styles.actionRow, stacked && styles.actionColumn]} testID="scheduled-actions">
        {calendarEvent ? (
          <Tap
            accessibilityRole="button"
            // Lengst tekst, så litt mer plass: «Legg til i kalender» står da
            // på én linje på en 390 pt-telefon.
            style={[ui.buttonSecondary, styles.action, styles.actionWide, stacked && styles.actionStacked]}
            onPress={() => void openCalendar(calendarEvent)}
            testID="add-to-calendar"
          >
            <Text maxFontSizeMultiplier={CTA_TEXT_CAP} style={[ui.buttonSecondaryText, styles.actionText]}>{TICKET_TEXT.addToCalendar}</Text>
          </Tap>
        ) : null}
        {courseName ? (
          <Tap
            accessibilityRole="button"
            style={[ui.buttonSecondary, styles.action, stacked && styles.actionStacked]}
            onPress={() => void openMap(courseName)}
            testID="view-on-map"
          >
            <Text maxFontSizeMultiplier={CTA_TEXT_CAP} style={[ui.buttonSecondaryText, styles.actionText]}>{TICKET_TEXT.viewOnMap}</Text>
          </Tap>
        ) : null}
      </View>
      {notice ? (
        <NoticeText style={ui.error} testID="scheduled-action-notice">
          {notice}
        </NoticeText>
      ) : null}
    </View>
  );
}

/**
 * Trukket (#1917, #2358): bare den som trakk seg selv kan angre. Går via
 * `DELETE /api/games/[id]/withdraw-self`, aldri en skriving (vakt (c) i
 * `guard_game_players_self_update` nekter appen å røre `withdrawn_at`).
 * `onChanged()` uansett utfall: bundelen er fasiten for hva skjermen viser
 * etterpå.
 */
function WithdrawnStub({
  gameId,
  bySelf,
  canUndo,
  undoBody,
  onChanged,
}: {
  gameId: string;
  bySelf: boolean;
  canUndo: boolean;
  undoBody: string;
  onChanged: () => void | Promise<void>;
}) {
  const { colors, ui } = useTheme();
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  const undoWithdraw = useCallback(async () => {
    setBusy(true);
    setNotice(null);
    try {
      const result = await undoSelfWithdraw(gameId);
      setNotice(result.ok ? null : describeSelfWithdrawFailure(result.reason, 'undo'));
    } catch {
      setNotice(describeSelfWithdrawFailure('withdraw_failed', 'undo'));
    } finally {
      await onChanged();
      setBusy(false);
    }
  }, [gameId, onChanged]);

  return (
    <View style={styles.block} testID="withdrawn-banner">
      <Text style={[styles.text, { color: colors.muted }]}>
        {bySelf ? WITHDRAW_SELF.withdrawnBySelf : WITHDRAW_SELF.withdrawnByOrganiser}
      </Text>
      {canUndo ? (
        <Tap
          style={ui.buttonSecondary}
          disabled={busy}
          accessibilityRole="button"
          accessibilityState={{ disabled: busy }}
          testID="withdrawn-undo"
          onPress={() =>
            Alert.alert(WITHDRAW_SELF.undoTitle, undoBody, [
              { text: 'Avbryt', style: 'cancel' },
              { text: WITHDRAW_SELF.undoCta, onPress: () => void undoWithdraw() },
            ])
          }
        >
          <Text style={ui.buttonSecondaryText}>{WITHDRAW_SELF.undoLabel}</Text>
        </Tap>
      ) : null}
      {notice ? (
        <NoticeText style={ui.error} testID="withdrawn-undo-notice">
          {notice}
        </NoticeText>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  block: { gap: 8 },
  /**
   * Fremdriften mens runden pågår, som i designet: 12 pt mellom teksten,
   * linja og knappen, og 4 pt ekstra over knappen (16 pt fra linja).
   */
  progress: { gap: 12 },
  progressCta: { marginTop: 4 },
  /** Brødtekst i stubben: 13 pt i muted, som i designet. */
  text: { fontSize: 13, lineHeight: 18, fontFamily: FONTS.sans },
  registered: { fontSize: 15, fontFamily: FONTS.sansSemiBold },
  result: { ...fraunces(600, 22), fontVariant: ['tabular-nums'] },
  /** Hovedknappen i billetten er høyere enn appens 44 pt, som i designet. */
  cta: { minHeight: 52 },
  // Teksten og poengene midtstilt mot hverandre, som i designet (`align-items: center`).
  playedRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12 },
  played: { flexShrink: 1, fontSize: 13, fontFamily: FONTS.sans },
  total: { ...fraunces(600, 16), fontVariant: ['tabular-nums'] },
  // #3174 (tegning 6): 22 pt slagtall på samme grunnlinje som teksten.
  roundRow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'baseline', justifyContent: 'space-between', columnGap: 12 },
  roundPlayed: { ...interLine(14, 20, { multiline: true }), fontFamily: FONTS.sans },
  roundStrokes: { ...fraunces(600, 22, 28), fontVariant: ['tabular-nums'] },
  roundCta: { minHeight: 48, marginTop: 4 },
  actions: { gap: 6 },
  actionRow: { flexDirection: 'row', gap: 10 },
  action: { flex: 1, paddingHorizontal: 8, paddingVertical: 8 },
  actionWide: { flex: 1.4 },
  actionColumn: { flexDirection: 'column' },
  actionStacked: { flex: 0 },
  actionText: { textAlign: 'center' },
  track: { height: 8, borderRadius: 999, overflow: 'hidden' },
  fill: { height: 8, borderRadius: 999 },
});
