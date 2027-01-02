// native/app/src/components/game/GuestResultSection.tsx
// #3138: «Send resultatet til gjesten» på en ferdig runde, som seksjonen på
// nettets `/games/[id]/spillere` (#1009).
//
// **Hvem som ser den, avgjør serveren.** Ruta svarer med gjestene den
// innloggede kan sende for: alle for arrangøren og admin, de egne for verten
// (den som tok med gjesten, eller kapteinen for gjestene på laget). Tom liste
// eller feilet lesing gir ingen seksjon og ingen feil.
//
// **Bare runder med gjest spør.** Pakken vet hvem som er gjest
// (`BundlePlayer.isGuest`), så de fleste runder gir ikke noe kall. Ingen
// tegning finnes for seksjonen; den følger kortstilen til seksjonene rundt.
import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Keyboard, StyleSheet, Text, TextInput, View } from 'react-native';
import { Tap } from '../Tap';
import { MiniChip } from '../create/primitives';
import type { LocalScore } from '../../data/db';
import type { GameBundle } from '../../data/gameBundle';
import {
  fetchGuestResultTargets,
  sendGuestResult,
  type GuestResultTarget,
} from '../../data/guestResult';
import { displayName } from '../../lib/display';
import { GUEST_BADGE } from '../../lib/guestCopy';
import { linesForSameName } from '../../lib/guestResultNames';
import {
  describeSendGuestResultFailure,
  GUEST_RESULT,
  guestResultMailFailed,
  guestResultReceipt,
  guestResultSentTo,
} from '../../lib/guestResultCopy';
import { useTheme } from '../../theme';
import { NoticeText } from '../NoticeText';

type Notice = { tone: 'ok' | 'error'; text: string };

/** «Banehandicap» er 94,3 bredt i 14 pt, og kortet har 254 inni på den smaleste telefonen (320). Større deles ordet. */
const WHO_TEXT_CAP = 2.6;

export function GuestResultSection({ bundle, scores }: { bundle: GameBundle; scores: readonly LocalScore[] }) {
  const { ui } = useTheme();
  const gameId = bundle.game.id;
  const finished = bundle.game.status === 'finished';
  const hasGuest = bundle.players.some((p) => p.isGuest);
  const [targets, setTargets] = useState<GuestResultTarget[] | null>(null);

  useEffect(() => {
    if (!finished || !hasGuest) return;
    let cancelled = false;
    void fetchGuestResultTargets(gameId)
      .catch(() => null)
      .then((list) => {
        if (!cancelled) setTargets(list);
      });
    return () => {
      cancelled = true;
    };
  }, [finished, hasGuest, gameId]);

  if (!finished || !hasGuest || !targets || targets.length === 0) return null;

  const nameOf = (target: GuestResultTarget) => {
    const player = bundle.players.find((p) => p.userId === target.userId);
    return player ? displayName(player) : (target.name ?? displayName({ name: null, nickname: null }));
  };

  const who = linesForSameName(bundle, scores, targets.map((target) => ({ userId: target.userId, name: nameOf(target) })));

  return (
    <View testID="guest-result-section">
      <Text accessibilityRole="header" style={[ui.sectionHead, styles.heading]}>
        {GUEST_RESULT.section}
      </Text>
      <Text style={[ui.muted, styles.hint]}>{GUEST_RESULT.hint}</Text>
      <View style={styles.list}>
        {targets.map((target) => (
          <GuestResultRow
            key={target.userId}
            gameId={gameId}
            target={target}
            name={nameOf(target)}
            who={who.get(target.userId) ?? null}
            onSent={(sentTo) =>
              setTargets((list) =>
                (list ?? []).map((t) => (t.userId === target.userId ? { ...t, sentTo } : t)),
              )
            }
          />
        ))}
      </View>
    </View>
  );
}

function GuestResultRow({
  gameId,
  target,
  name,
  who,
  onSent,
}: {
  gameId: string;
  target: GuestResultTarget;
  name: string;
  /** Laget og handicapet, når en annen på lista har samme navn. */
  who: string | null;
  onSent: (sentTo: string) => void;
}) {
  const { ui, colors } = useTheme();
  const [email, setEmail] = useState(target.sentTo ?? '');
  const [busy, setBusy] = useState(false);
  // `busy` er først låst når den er tegnet; refen stopper trykk nummer to før det.
  const sending = useRef(false);
  const [notice, setNotice] = useState<Notice | null>(null);
  const testID = `guest-result-${target.userId}`;

  const send = async () => {
    // Kvitteringen og feilen står under knappen, der tastaturet ville dekket dem.
    Keyboard.dismiss();
    if (sending.current) return;
    sending.current = true;
    setBusy(true);
    setNotice(null);
    try {
      const result = await sendGuestResult(gameId, target.userId, email);
      if (result.ok) {
        onSent(result.sentTo);
        setEmail(result.sentTo);
        setNotice(
          result.mail === 'failed'
            ? { tone: 'error', text: guestResultMailFailed(result.sentTo) }
            : { tone: 'ok', text: guestResultReceipt(result.sentTo) },
        );
      } else {
        setNotice({ tone: 'error', text: describeSendGuestResultFailure(result.reason, name) });
      }
    } catch {
      setNotice({ tone: 'error', text: describeSendGuestResultFailure('guest_claim_failed', name) });
    }
    sending.current = false;
    setBusy(false);
  };

  return (
    <View style={[ui.card, styles.row]} testID={testID}>
      <View style={styles.nameLine}>
        <Text style={[ui.body, styles.name]} numberOfLines={1}>
          {name}
        </Text>
        <MiniChip testID={`${testID}-guest`}>{GUEST_BADGE}</MiniChip>
      </View>
      {who ? (
        <Text maxFontSizeMultiplier={WHO_TEXT_CAP} style={ui.muted} testID={`${testID}-who`}>
          {who}
        </Text>
      ) : null}
      {target.sentTo ? (
        <Text style={ui.muted} testID={`${testID}-sent-to`}>
          {guestResultSentTo(target.sentTo)}
        </Text>
      ) : null}
      <TextInput
        style={ui.input}
        value={email}
        onChangeText={setEmail}
        placeholder={GUEST_RESULT.emailPlaceholder}
        placeholderTextColor={colors.muted}
        accessibilityLabel={GUEST_RESULT.emailAriaLabel}
        autoCorrect={false}
        autoCapitalize="none"
        autoComplete="off"
        keyboardType="email-address"
        editable={!busy}
        testID={`${testID}-email`}
      />
      <Tap
        style={ui.buttonSecondary}
        disabled={busy}
        accessibilityRole="button"
        testID={`${testID}-send`}
        onPress={() => void send()}
      >
        {busy ? (
          <View style={styles.pending}>
            <ActivityIndicator color={colors.primary} />
            <Text style={[ui.buttonSecondaryText, styles.pendingText]}>{GUEST_RESULT.sendPending}</Text>
          </View>
        ) : (
          <Text style={ui.buttonSecondaryText}>
            {target.sentTo ? GUEST_RESULT.resendButton : GUEST_RESULT.sendButton}
          </Text>
        )}
      </Tap>
      {notice ? (
        <NoticeText style={notice.tone === 'ok' ? ui.muted : ui.error} testID={`${testID}-notice`}>
          {notice.text}
        </NoticeText>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  heading: { marginBottom: 4 },
  hint: { marginBottom: 8 },
  list: { gap: 8 },
  row: { gap: 8 },
  nameLine: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  name: { flexShrink: 1 },
  pending: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  pendingText: { textAlign: 'auto' },
});
