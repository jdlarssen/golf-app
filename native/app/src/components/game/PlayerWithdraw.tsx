// «Trekk deg fra spillet» på spillets side (#1954 A1).
//
// Nettsiden har lenka for alle påmeldte: før start for alle utenom cup-kamper,
// under runden når formatet kjenner frafall. Regelen bor i
// `lib/playerWithdraw.ts`; ordene er webbens (`PLAYER_WITHDRAW`). Selve trekket
// går gjennom samme rute som arrangørens «Trekk meg» (`data/withdrawSelf.ts`),
// og feiltekstene er webbens (`describePlayerWithdrawFailure`).
//
// I en cup-kamp før start går lenka til cupens egen skjerm (`kind: 'cup'`, #2752),
// med konsekvensene for alle kampene: et trekk gjelder hele cupen, og raden slettes
// ikke (#1937).
//
// Slettes påmeldingen (`kept: false`, før start), har spilleren ikke noe å gjøre
// på siden etterpå: da går appen til Hjem, som nettsiden gjør. Beholdes raden
// (det myke trekket under runden), blir spilleren stående, og trukket-banneret
// med «Angre trekk» tar over.
import { useFocusEffect } from '@react-navigation/native';
import { useCallback, useState } from 'react';
import { Alert, StyleSheet, Text, View } from 'react-native';
import { Tap } from '../Tap';
import { withdrawSelf } from '../../data/withdrawSelf';
import { CUP_TEXT } from '../../lib/cupCopy';
import { queueGuardText, queueSyncingLabel } from '../../lib/teeShotsCopy';
import { useNotice } from '../../lib/useNotice';
import { isQueueBlocked, useQueueGate } from '../../lib/useQueueGate';
import type { PlayerWithdrawKind } from '../../lib/playerWithdraw';
import {
  describePlayerWithdrawFailure,
  PLAYER_WITHDRAW,
  playerWithdrawConfirmTitle,
} from '../../lib/rosterCopy';
import { useTheme } from '../../theme';
import { NoticeText } from '../NoticeText';

export function PlayerWithdraw({
  gameId,
  scoresGameId,
  gameName,
  kind,
  bodyActive = PLAYER_WITHDRAW.bodyActive,
  onChanged,
  onLeft,
  onCup,
}: {
  gameId: string;
  /** Spillet slagene lagres under: vertsspillet for en avledet cup-kamp. */
  scoresGameId?: string;
  gameName: string;
  /** `null`: nothing to withdraw from here. Only «too late» still stands (#3199). */
  kind: PlayerWithdrawKind | null;
  /** #3209: det dialogen sier under runden, når formatet har sin egen tekst. */
  bodyActive?: string;
  onChanged: () => Promise<void>;
  onLeft: () => void;
  /** `kind: 'cup'`: åpner cupens egen skjerm. */
  onCup?: () => void;
}) {
  const { ui, colors } = useTheme();
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useNotice(kind === null ? 'locked' : 'open');
  // Avslaget er et svar på trykket, ikke noe å møte når spilleren kommer tilbake.
  useFocusEffect(useCallback(() => setNotice(null), [setNotice]));
  // K11-2a (#3042): trekket låser spillerens kort. Et slag i telefonens kø for det
  // kortet avvises etterpå og er tapt, så lenka venter til hele rundens kø er tom (`isBlockingLock`). Cup-lenka åpner bare cupens
  // egen skjerm, som har sin egen sperre.
  const { counts: queueCountsFor, confirmClear } = useQueueGate(
    kind === 'cup' || kind === null ? [] : [...new Set([gameId, scoresGameId ?? gameId])],
  );
  const queue = queueCountsFor();
  const queueBlocked = isQueueBlocked(queue);
  const queueSyncing = queue != null && queueBlocked;

  const withdraw = async () => {
    setBusy(true);
    setNotice(null);
    try {
      // Køen én gang til rett før kallet.
      if (!(await confirmClear())) {
        setBusy(false);
        return;
      }
      const result = await withdrawSelf(gameId);
      if (!result.ok) {
        setNotice(
          describePlayerWithdrawFailure(result.reason),
          result.reason === 'game_locked' ? ['locked'] : undefined,
        );
      } else if (!result.kept) {
        // Påmeldingen er slettet: ingen side å bli på. Svaret avgjør, ikke
        // `kind` fra da lenka ble tegnet: runden kan ha startet imens.
        onLeft();
        return;
      }
    } catch {
      setNotice(describePlayerWithdrawFailure('withdraw_failed'));
    }
    await onChanged();
    setBusy(false);
  };

  const confirm = () => {
    Alert.alert(
      playerWithdrawConfirmTitle(gameName),
      kind === 'pre-start' ? PLAYER_WITHDRAW.bodyPreStart : bodyActive,
      [
        { text: 'Avbryt', style: 'cancel' },
        { text: PLAYER_WITHDRAW.confirmCta, style: 'destructive', onPress: () => void withdraw() },
      ],
    );
  };

  const noticeLine = notice ? (
    <NoticeText style={ui.error} testID="player-withdraw-notice">
      {notice.text}
    </NoticeText>
  ) : null;
  if (kind === null) {
    return notice?.states ? <View style={styles.wrap}>{noticeLine}</View> : null;
  }

  return (
    <View style={styles.wrap}>
      <Tap
        accessibilityRole="button"
        disabled={busy || queueBlocked}
        onPress={kind === 'cup' ? onCup : confirm}
        style={styles.link}
        testID="player-withdraw"
      >
        <Text style={[ui.muted, styles.linkText, { textDecorationColor: colors.muted }]}>
          {kind === 'cup'
            ? CUP_TEXT.withdrawSelfLink
            : queueSyncing
              ? queueSyncingLabel(queue)
              : PLAYER_WITHDRAW.link}
        </Text>
      </Tap>
      {queueSyncing ? (
        <Text style={ui.muted} testID="player-withdraw-queue-guard">
          {queueGuardText(queue)}
        </Text>
      ) : null}
      {noticeLine}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { alignItems: 'center', gap: 4 },
  // Diskret lenke som på nettsiden, men med full trykkflate (≥ 44 pt).
  link: { minHeight: 44, justifyContent: 'center', paddingHorizontal: 12 },
  linkText: { textDecorationLine: 'underline' },
});
