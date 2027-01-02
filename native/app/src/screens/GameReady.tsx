// native/app/src/screens/GameReady.tsx
// #3097 PR 6: kvitteringen etter «Publiser», nettets
// `app/[locale]/games/[id]/klar/page.tsx` (#2458) i appen, i samme rekkefølge og
// med de samme ordene: «✓ {navn} er klar», hvem som fikk invitasjonen, det lille
// kortet fra «Klar?» bare til lesing, «Del i gruppechatten», «Kopier lenke» og
// «Gå til spillet». «Legg i kalenderen» er ikke med (kontrakten, «ut av scope»).
//
// Reglene er nettets: hvem som står på linja og hvilken linje det blir
// (`lib/games/publishReceipt.ts`), om runden har en lenke å dele
// (`isPubliclyViewable`), og selve lenka (`signupShareUrl`). Delingsknappene
// står bare når runden er offentlig synlig, så «Bare de jeg inviterer» viser
// ingen lenke.
//
// Én forskjell fra nettet: nettet sender en runde som ikke er planlagt videre
// til spillet. I appen starter «Nå» runden rett etter publiseringen (PR 4),
// så kvitteringen står også for en runde i gang. Den har da ingen lenke å
// dele, for påmeldingen er stengt.
//
// Tilbake (`docs/user-flows.md` §Tilbake): publiseringen bytter veiviseren ut
// med denne skjermen (regel 3), og «Gå til spillet» bytter den ut med spillet
// (`backTo`, orkestratorens valg 19.12). Tilbake fra spillet går da til Hjem, så
// «… er klar» aldri kommer igjen; nettet gir kvitteringen her. Tilbake herfra er Hjem.
import { useFocusEffect } from '@react-navigation/native';
import * as Clipboard from 'expo-clipboard';
import { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, ScrollView, Share, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  receiptGuests,
  receiptInvitees,
  receiptLineKind,
} from '../../../../lib/games/publishReceipt';
import { isPubliclyViewable, signupShareUrl } from '../../../../lib/games/publicSignupVisibility';
import { isRosterLocked } from '../../../../lib/games/status';
import { GameLoadFailed } from '../components/GameLoadFailed';
import { InvitationCard } from '../components/create/ReadyParts';
import { Tap } from '../components/Tap';
import { fetchGameReceipt, type GameReceipt } from '../data/gameReceipt';
import { backTo } from '../lib/backTo';
import { cardWhenText, invitationWhen, teeName } from '../lib/readyCopy';
import {
  RECEIPT_TEXT,
  emailInviteLines,
  inviteesWithDistinctNames,
  receiptLine,
  receiptShareText,
  receiptTitle,
} from '../lib/receiptCopy';
import { modeLabel } from '../lib/resultHero';
import { useLatestLoad } from '../lib/useLatestLoad';
import type { ScreenProps } from '../navigation';
import { useSession } from '../session';
import { DISC_TEXT_CAP, FONTS, PILL, fraunces, interLine, TAP, useTheme, TITLE_TEXT_CAP } from '../theme';

/** Hvor lenge «Kopiert» står på knappen, som nettets `ReceiptActions`. */
const COPIED_MS = 2000;

type Load =
  | { kind: 'loading' }
  | { kind: 'failed'; notFound: boolean }
  | { kind: 'ready'; receipt: GameReceipt };

export function GameReady({ navigation, route }: ScreenProps<'GameReady'>) {
  const { colors, ui } = useTheme();
  const insets = useSafeAreaInsets();
  const { userId } = useSession();
  const { gameId, emailInvites } = route.params;
  const [load, setLoad] = useState<Load>({ kind: 'loading' });
  const latest = useLatestLoad();

  const refresh = useCallback(async () => {
    const token = latest.begin();
    const result = await fetchGameReceipt(gameId);
    if (!latest.isCurrent(token)) return;
    // En feil etter en vellykket henting lar kvitteringen stå.
    if (result.ok) setLoad({ kind: 'ready', receipt: result.receipt });
    else setLoad((prev) => (prev.kind === 'ready' ? prev : { kind: 'failed', notFound: result.reason === 'not_found' }));
  }, [gameId, latest]);

  // Hentes på nytt når skjermen får fokus igjen, for eksempel etter delingsarket.
  useFocusEffect(
    useCallback(() => {
      void refresh();
    }, [refresh]),
  );

  if (load.kind === 'loading') {
    return (
      <View style={ui.centered} testID="game-ready-loading">
        <ActivityIndicator color={colors.primary} />
      </View>
    );
  }
  if (load.kind === 'failed') {
    return (
      <View style={ui.centered}>
        {load.notFound ? <GameLoadFailed notFound /> : <GameLoadFailed onRetry={() => void refresh()} />}
      </View>
    );
  }

  const { receipt } = load;
  const shareUrl = isPubliclyViewable({
    status: receipt.status,
    registration_mode: receipt.registrationMode,
    signups_closed_at: receipt.signupsClosedAt,
    signup_deadline: receipt.signupDeadline,
  })
    ? signupShareUrl(receipt.shortId)
    : null;
  const invitees = inviteesWithDistinctNames(
    receiptInvitees({ players: receipt.players, createdBy: receipt.createdBy, publisherId: userId }),
    receipt.players,
  );
  const guests = inviteesWithDistinctNames(receiptGuests(receipt.players), receipt.players);
  // #3199: the stored rows can have an invitation nobody knows went out, so after a problem only the sure ones count.
  const emailCount = emailInvites?.sent ?? receipt.emailInvites;
  const kind = receiptLineKind({
    invitees: invitees.length,
    guests: guests.length,
    emailInvites: emailCount,
    hasShareLink: shareUrl != null,
  });
  // «Ingen er invitert ennå» is not known to be true while an invitation is without an answer.
  const saysNobody = kind === 'none' || kind === 'none_with_link';
  const showsLine = !(saysNobody && (emailInvites?.unknown.length ?? 0) > 0);
  const when = invitationWhen(receipt.scheduledTeeOffAt);
  // Som nettets kort: uten tee går teen ut, uten bane går begge ut.
  const details = [
    ...(receipt.courseName ? [receipt.courseName, ...(receipt.teeName ? [teeName(receipt.teeName)] : [])] : []),
    modeLabel(receipt.gameMode, receipt.modeConfig),
  ].join(' · ');

  return (
    <ScrollView
      contentContainerStyle={[styles.scroll, { backgroundColor: colors.bg, paddingBottom: insets.bottom + 24 }]}
      testID="game-ready-screen"
    >
      <View style={styles.head}>
        <View
          accessible
          accessibilityRole="image"
          accessibilityLabel={RECEIPT_TEXT.checkLabel}
          style={[styles.check, { backgroundColor: colors.primary }]}
        >
          <Text maxFontSizeMultiplier={DISC_TEXT_CAP} style={[styles.checkMark, { color: colors.onPrimary }]}>✓</Text>
        </View>
        <Text maxFontSizeMultiplier={TITLE_TEXT_CAP} style={[styles.title, { color: colors.text }]} accessibilityRole="header" testID="game-ready-title">
          {receiptTitle(receipt.name)}
        </Text>
        {showsLine ? (
          <Text style={[styles.line, { color: colors.muted }]} testID="game-ready-line">
            {receiptLine(kind, invitees.length > 0 ? invitees : guests, emailCount)}
          </Text>
        ) : null}
        {/* #3199: the round's status now, not what was tapped: a start that failed leaves the round planned. */}
        {emailInviteLines(emailInvites, isRosterLocked(receipt.status)).map((line) => (
          <Text
            key={line}
            style={[styles.line, { color: colors.danger }]}
            accessibilityRole="alert"
            testID="game-ready-email-invites"
          >
            {line}
          </Text>
        ))}
      </View>

      <InvitationCard name={receipt.name} when={when ? cardWhenText(when) : null} details={details} />

      <ReceiptActions
        shareUrl={shareUrl}
        // Eierens valg 19.12 (C): når ingen er invitert ennå, er delingen det første å gjøre.
        // Er gjester med, er gjengen alt på plass, og «Gå til spillet» er hovedknappen (#3199).
        shareFirst={kind === 'none_with_link'}
        shareText={receiptShareText(receipt.name, when)}
        onGoToGame={() => backTo(navigation, 'GameHome', { gameId })}
      />
    </ScrollView>
  );
}

/** Hovedknappen: fylt, samme mål som «Neste» og «Publiser» i veiviseren. */
function PrimaryButton({ testID, label, onPress }: { testID: string; label: string; onPress: () => void }) {
  const { colors } = useTheme();
  return (
    <Tap
      accessibilityRole="button"
      style={[styles.primary, { backgroundColor: colors.primary }]}
      onPress={onPress}
      testID={testID}
    >
      <Text style={[styles.primaryText, { color: colors.onPrimary }]}>{label}</Text>
    </Tap>
  );
}

/** En rolig knapp: to like brede på én rad, samme mål. */
function QuietButton({ testID, label, onPress }: { testID: string; label: string; onPress: () => void }) {
  const { colors } = useTheme();
  return (
    <Tap
      accessibilityRole="button"
      style={[styles.secondary, { borderColor: colors.border, backgroundColor: colors.surface }]}
      onPress={onPress}
      testID={testID}
    >
      <Text style={[styles.secondaryText, { color: colors.text }]}>{label}</Text>
    </Tap>
  );
}

/**
 * Knappene (#3097 tillegg 5, punkt 9): én hovedknapp og to like rolige knapper.
 * - Vanlig: «Gå til spillet» er hovedknappen, og «Del i gruppechatten» og
 *   «Kopier lenke» står på én rad over den.
 * - Ingen er invitert ennå og runden har en lenke (`shareFirst`, eierens valg
 *   19.12): «Del i gruppechatten» er hovedknappen, og «Kopier lenke» og «Gå til
 *   spillet» er de to rolige på én rad under.
 * Uten lenke står bare «Gå til spillet».
 */
function ReceiptActions({
  shareUrl,
  shareFirst,
  shareText,
  onGoToGame,
}: {
  shareUrl: string | null;
  shareFirst: boolean;
  shareText: string;
  onGoToGame: () => void;
}) {
  const { colors } = useTheme();
  // Hvilken knapp som sa «Kopiert» sist.
  const [copied, setCopied] = useState<'share' | 'copy' | null>(null);
  const [copyFailed, setCopyFailed] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => {
    if (timer.current) clearTimeout(timer.current);
  }, []);

  async function copy(url: string, source: 'share' | 'copy') {
    try {
      const ok = await Clipboard.setStringAsync(url);
      if (ok === false) throw new Error('setStringAsync svarte false');
      setCopyFailed(false);
      setCopied(source);
      if (timer.current) clearTimeout(timer.current);
      timer.current = setTimeout(() => setCopied(null), COPIED_MS);
    } catch (err) {
      console.error('[GameReady] copy failed', err);
      setCopied(null);
      setCopyFailed(true);
    }
  }

  // Telefonens delingsark. Lukkes arket, er det ingen feil. Feiler arket,
  // kopieres lenka, som nettet gjør uten delingsark.
  async function share(url: string) {
    try {
      await Share.share({ message: `${shareText}\n${url}` });
    } catch (err) {
      console.error('[GameReady] share failed', err);
      await copy(url, 'share');
    }
  }

  const shareLabel = copied === 'share' ? RECEIPT_TEXT.copied : RECEIPT_TEXT.share;
  const copyLabel = copied === 'copy' ? RECEIPT_TEXT.copied : RECEIPT_TEXT.copy;
  const failed = copyFailed ? (
    <Text style={[styles.copyFailed, { color: colors.danger }]} accessibilityRole="alert" testID="game-ready-copy-failed">
      {RECEIPT_TEXT.copyFailed}
    </Text>
  ) : null;

  if (shareUrl && shareFirst) {
    return (
      <View style={styles.actions}>
        <PrimaryButton testID="game-ready-share" label={shareLabel} onPress={() => void share(shareUrl)} />
        {failed}
        <View style={styles.secondaryRow}>
          <QuietButton testID="game-ready-copy" label={copyLabel} onPress={() => void copy(shareUrl, 'copy')} />
          <QuietButton testID="game-ready-go-to-game" label={RECEIPT_TEXT.goToGame} onPress={onGoToGame} />
        </View>
      </View>
    );
  }

  return (
    <View style={styles.actions}>
      {shareUrl ? (
        <View style={styles.secondaryRow}>
          <QuietButton testID="game-ready-share" label={shareLabel} onPress={() => void share(shareUrl)} />
          <QuietButton testID="game-ready-copy" label={copyLabel} onPress={() => void copy(shareUrl, 'copy')} />
        </View>
      ) : null}
      {failed}
      <PrimaryButton testID="game-ready-go-to-game" label={RECEIPT_TEXT.goToGame} onPress={onGoToGame} />
    </View>
  );
}

const styles = StyleSheet.create({
  scroll: { flexGrow: 1, paddingHorizontal: 16 },
  head: { alignItems: 'center', gap: 8, paddingTop: 24, paddingHorizontal: 4 },
  check: { width: 56, height: 56, borderRadius: 999, alignItems: 'center', justifyContent: 'center' },
  checkMark: { ...interLine(26, 32), fontFamily: FONTS.sans },
  title: { ...fraunces(500, 28, 34, { multiline: true }), textAlign: 'center' },
  line: { ...interLine(14, 18, { multiline: true }), fontFamily: FONTS.sans, textAlign: 'center' },
  actions: { gap: 12, paddingTop: 22 },
  // Én hovedknapp, samme mål som «Neste» og «Publiser» i veiviseren.
  primary: { minHeight: 52, paddingVertical: 8, paddingHorizontal: 16, borderRadius: PILL, alignItems: 'center', justifyContent: 'center' },
  primaryText: { ...interLine(16, 20), fontFamily: FONTS.sansSemiBold, textAlign: 'center' },
  // «Del» og «Kopier lenke»: to like brede, rolige knapper med samme mål.
  secondaryRow: { flexDirection: 'row', gap: 8 },
  secondary: {
    flex: 1,
    minHeight: TAP,
    borderRadius: PILL,
    borderWidth: 1,
    paddingHorizontal: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  secondaryText: { ...interLine(15, 18), fontFamily: FONTS.sansSemiBold, textAlign: 'center' },
  copyFailed: { ...interLine(12, 15, { multiline: true }), fontFamily: FONTS.sans, textAlign: 'center' },
});
