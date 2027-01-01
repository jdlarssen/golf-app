// native/app/src/screens/BlockedUsers.tsx
// #3019: lista «Blokkerte» (designlerretet, `Konto-12-blokkerte` og
// `Konto-13-opphev`). Åpnes fra «Personvern og konto».
//
// «Opphev» står på hver rad, så du slipper å åpne personen først. Telefonen
// spør før blokkeringen oppheves, og sier at dere ikke blir venner igjen av seg
// selv. Lista kommer fra `GET /api/blocks` (navnene), opphevingen går rett mot
// `user_blocks` (`data/blocks.ts`).
//
// **Uten nett eller ved feil står lista igjen.** En oppheving som ikke ble
// lagret, fjerner aldri raden; linja under lista sier hva som skjedde. Fantes
// blokkeringen ikke lenger (opphevet fra en annen telefon), hentes lista på nytt.
import { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Alert, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { nameInitials } from '../../../../lib/names/initials';
import { SearchScrollView } from '../components/KeyboardInset';
import { NoticeText } from '../components/NoticeText';
import { Tap } from '../components/Tap';
import { fetchBlocks, unblockUser, type BlockedPerson } from '../data/blocks';
import type { WebApiFailure } from '../data/webApi';
import { formatDayMonth } from '../lib/display';
import {
  MODERATION_TEXT,
  blockedOnLine,
  describeBlockFailure,
  describeBlocksLoadFailure,
  personName,
  unblockConfirmMessage,
} from '../lib/moderationCopy';
import type { ScreenProps } from '../navigation';
import { useSession } from '../session';
import { DISC_TEXT_CAP, FONTS, PILL, fraunces, interLine, useTheme, TITLE_TEXT_CAP } from '../theme';

type Load =
  | { state: 'loading' }
  | { state: 'ready'; blocks: BlockedPerson[] }
  | { state: 'failed'; reason: WebApiFailure | 'load_failed' };

export function BlockedUsers(_props: ScreenProps<'BlockedUsers'>) {
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const { userId } = useSession();
  const [load, setLoad] = useState<Load>({ state: 'loading' });
  const [attempt, setAttempt] = useState(0);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [line, setLine] = useState<string | null>(null);
  const inFlight = useRef(false);

  useEffect(() => {
    let cancelled = false;
    void fetchBlocks().then((result) => {
      if (cancelled) return;
      setLoad(result.ok ? { state: 'ready', blocks: result.blocks } : { state: 'failed', reason: result.reason });
    });
    return () => {
      cancelled = true;
    };
  }, [attempt]);

  const reload = useCallback(() => {
    setLoad({ state: 'loading' });
    setAttempt((n) => n + 1);
  }, []);

  const unblock = useCallback(
    async (person: BlockedPerson) => {
      if (inFlight.current) return;
      inFlight.current = true;
      setBusyId(person.userId);
      setLine(null);
      const result = await unblockUser(userId, person.userId);
      inFlight.current = false;
      setBusyId(null);
      if (result.ok) {
        setLoad((prev) =>
          prev.state === 'ready'
            ? { state: 'ready', blocks: prev.blocks.filter((b) => b.userId !== person.userId) }
            : prev,
        );
      } else if (result.reason === 'not_found') {
        reload();
      } else {
        setLine(describeBlockFailure(result.reason, 'unblock'));
      }
    },
    [reload, userId],
  );

  const onUnblock = useCallback(
    (person: BlockedPerson) => {
      // To knapper, og spørsmålet kan ikke avvises: svaret kommer fra en av dem.
      Alert.alert(
        MODERATION_TEXT.unblockTitle,
        unblockConfirmMessage(person.name),
        [
          { text: MODERATION_TEXT.cancel, style: 'cancel' },
          { text: MODERATION_TEXT.unblock, style: 'destructive', onPress: () => void unblock(person) },
        ],
        { cancelable: false },
      );
    },
    [unblock],
  );

  return (
    <SearchScrollView
      style={{ backgroundColor: colors.bg }}
      contentContainerStyle={[styles.scroll, { paddingBottom: insets.bottom + 24 }]}
      testID="blocked-users-screen"
    >
      <View style={styles.head}>
        <Text maxFontSizeMultiplier={TITLE_TEXT_CAP} style={[styles.title, { color: colors.text }]} accessibilityRole="header">
          {MODERATION_TEXT.blockedTitle}
        </Text>
        <Text style={[styles.lede, { color: colors.muted }]}>{MODERATION_TEXT.blockedLede}</Text>
      </View>

      {load.state === 'loading' ? (
        <ActivityIndicator style={styles.loading} color={colors.primary} testID="blocked-users-loading" />
      ) : load.state === 'failed' ? (
        <View style={styles.failed}>
          <Text style={[styles.error, { color: colors.danger }]} testID="blocked-users-load-error">
            {describeBlocksLoadFailure(load.reason)}
          </Text>
          <Tap
            style={[styles.retry, { borderColor: colors.primary }]}
            onPress={reload}
            accessibilityRole="button"
            testID="blocked-users-retry"
          >
            <Text style={[styles.retryText, { color: colors.primary }]}>{MODERATION_TEXT.retry}</Text>
          </Tap>
        </View>
      ) : load.blocks.length === 0 ? (
        <Text style={[styles.empty, { color: colors.muted }]} testID="blocked-users-empty">
          {MODERATION_TEXT.blockedEmpty}
        </Text>
      ) : (
        <View
          style={[styles.card, { backgroundColor: colors.surface, borderColor: colors.border }]}
          testID="blocked-users-list"
        >
          {load.blocks.map((person, index) => {
            const busy = busyId === person.userId;
            const since = blockedOnLine(formatDayMonth(person.blockedAt));
            return (
              <View
                key={person.userId}
                style={[
                  styles.row,
                  index < load.blocks.length - 1 && { borderBottomWidth: 1, borderBottomColor: colors.divider },
                ]}
                testID={`blocked-row-${person.userId}`}
              >
                <View style={[styles.avatar, { backgroundColor: colors.surfaceStrong }]} accessibilityElementsHidden>
                  <Text maxFontSizeMultiplier={DISC_TEXT_CAP} style={[styles.avatarText, { color: colors.onStrong }]}>{nameInitials(person.name)}</Text>
                </View>
                <View style={styles.texts}>
                  <Text style={[styles.name, { color: colors.text }]}>{personName(person.name)}</Text>
                  {since ? <Text style={[styles.since, { color: colors.muted }]}>{since}</Text> : null}
                </View>
                <Tap
                  style={[styles.unblock, { borderColor: colors.primary }]}
                  onPress={() => onUnblock(person)}
                  disabled={busyId !== null}
                  hitSlop={UNBLOCK_HIT_SLOP}
                  accessibilityRole="button"
                  accessibilityLabel={`${MODERATION_TEXT.unblock} ${personName(person.name)}`}
                  accessibilityState={{ disabled: busyId !== null }}
                  testID={`blocked-unblock-${person.userId}`}
                >
                  <Text style={[styles.unblockText, { color: colors.primary }]}>
                    {busy ? MODERATION_TEXT.unblocking : MODERATION_TEXT.unblock}
                  </Text>
                </Tap>
              </View>
            );
          })}
        </View>
      )}

      {line ? (
        <NoticeText style={[styles.error, styles.line, { color: colors.danger }]} testID="blocked-users-error">
          {line}
        </NoticeText>
      ) : null}

      {load.state === 'ready' && load.blocks.length > 0 ? (
        <Text style={[styles.footnote, { color: colors.muted }]}>{MODERATION_TEXT.blockedFootnote}</Text>
      ) : null}
    </SearchScrollView>
  );
}

// Knappen er 36 høy som på tegningen; trykkflaten når 44.
const UNBLOCK_HIT_SLOP = { top: 4, bottom: 4, left: 4, right: 4 };

const LEDE = interLine(13, 18, { multiline: true });
const SINCE = interLine(12, 16);
const FOOTNOTE = interLine(12, 16, { multiline: true });
const EMPTY = interLine(15, 20);

const styles = StyleSheet.create({
  scroll: { flexGrow: 1 },
  // Tegning 12: 14 pt under toppen, 16 + 4 pt fra kanten.
  head: { marginTop: 14, marginHorizontal: 16, paddingHorizontal: 4 },
  title: fraunces(500, 28, 34, { multiline: true }),
  lede: { ...LEDE, fontFamily: FONTS.sans, marginTop: LEDE.marginTop + 4 },
  loading: { marginTop: 32 },
  failed: { marginTop: 18, marginHorizontal: 20, gap: 12, alignItems: 'flex-start' },
  error: { ...interLine(14, 19, { multiline: true }), fontFamily: FONTS.sans },
  line: { marginTop: 12, marginHorizontal: 20 },
  retry: { minHeight: 44, borderWidth: 1, borderRadius: PILL, paddingHorizontal: 20, justifyContent: 'center' },
  retryText: { fontSize: 15, fontFamily: FONTS.sansSemiBold, textAlign: 'center' },
  empty: { ...EMPTY, fontFamily: FONTS.sans, marginTop: EMPTY.marginTop + 18, marginHorizontal: 20 },
  card: { marginTop: 18, marginHorizontal: 16, borderWidth: 1, borderRadius: 16, overflow: 'hidden' },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 64, paddingVertical: 10, paddingHorizontal: 14 },
  avatar: { width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center' },
  avatarText: { fontSize: 14, lineHeight: 17, fontFamily: FONTS.sansSemiBold },
  texts: { flex: 1, minWidth: 0 },
  name: { ...interLine(15, 20), fontFamily: FONTS.sansSemiBold },
  since: { ...SINCE, fontFamily: FONTS.sans, marginTop: SINCE.marginTop + 2 },
  unblock: { minHeight: 36, paddingHorizontal: 14, borderRadius: PILL, borderWidth: 1, justifyContent: 'center' },
  unblockText: { fontSize: 14, fontFamily: FONTS.sansSemiBold, textAlign: 'center' },
  footnote: { ...FOOTNOTE, fontFamily: FONTS.sans, marginTop: FOOTNOTE.marginTop + 12, marginHorizontal: 20 },
});
