// #3174: «Føringslenker» (`10-arrangorens-lenker`). Én lenke per gruppe: del den, slå den
// av eller lag en ny. Under hver gruppe står dørene til å føre for den og til scorekortet
// der slagene fra lenken er merket.
//
// Lenken holder nøkkelen. Den går rett fra svaret til telefonens delingsark, og hverken
// lagres eller logges her. Alt krever nett.
import { useFocusEffect } from '@react-navigation/native';
import { useCallback, useLayoutEffect, useRef, useState } from 'react';
import { ActivityIndicator, RefreshControl, Share, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import type { ScoringLinkGroup } from '../../../../lib/scoringLink/linkGroup';
import { Card, OutlinedButton, PageHead, PrimaryButton, text } from '../components/cup/round/parts';
import { ChevronIcon, DelIcon } from '../components/icons/Icons';
import { kickerHeader } from '../components/KickerHeader';
import { Tap } from '../components/Tap';
import { createScoringLink, fetchScoringLinks, turnOffScoringLink } from '../data/scoringLinks';
import { openOrReturn } from '../lib/backTo';
import {
  cardTitle,
  linkFailureText,
  linksLoadFailureText,
  linkStrokeLine,
  LINKS_TEXT,
  scoreForLine,
} from '../lib/cupLinksCopy';
import { formatNameList } from '../lib/display';
import { useLatestLoad } from '../lib/useLatestLoad';
import { useOnResume } from '../lib/useOnResume';
import type { ScreenProps } from '../navigation';
import { FONTS, fraunces, interLine, useTheme } from '../theme';
import { SearchScrollView } from '../components/KeyboardInset';
import { NoticeText } from '../components/NoticeText';

/** Telefonens delingsark. Å lukke det er ikke en feil. Feilen logges uten lenken. */
function shareLink(url: string) {
  Share.share({ message: url }).catch(() => {
    console.error('[CupScoringLinks] deling feilet');
  });
}

export function CupScoringLinks({ route, navigation }: ScreenProps<'CupScoringLinks'>) {
  const { colors, ui } = useTheme();
  const insets = useSafeAreaInsets();
  const { cupId, cupName, draft } = route.params;
  const [groups, setGroups] = useState<ScoringLinkGroup[] | null>(null);
  const [failure, setFailure] = useState<string | null>(null);
  const [pulling, setPulling] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  // `busy` tegnes ett bilde for sent. Refen stopper et nytt trykk før det.
  const sending = useRef(false);
  const [error, setError] = useState<{ gameId: string; text: string } | null>(null);

  useLayoutEffect(() => {
    navigation.setOptions(kickerHeader(cupName, LINKS_TEXT.title));
  }, [navigation, cupName]);

  const latest = useLatestLoad();
  const load = useCallback(async () => {
    const token = latest.begin();
    const result = await fetchScoringLinks(cupId);
    if (!latest.isCurrent(token)) return;
    if (result.ok) {
      setGroups(result.groups);
      setFailure(null);
    } else {
      if (result.reason === 'not_found' || result.reason === 'not_manager') setGroups(null);
      setFailure(result.reason);
    }
    setPulling(false);
  }, [cupId, latest]);

  useFocusEffect(
    useCallback(() => {
      void load();
    }, [load]),
  );
  useOnResume(load);

  const change = async (gameId: string, action: () => Promise<{ ok: true } | { ok: false; reason: string }>) => {
    if (sending.current) return;
    sending.current = true;
    setBusy(gameId);
    setError(null);
    const result = await action();
    if (!result.ok) setError({ gameId, text: linkFailureText(result.reason) });
    // Også etter et nei: mistet telefonen svaret, er lenken kanskje byttet likevel.
    await load();
    setBusy(null);
    sending.current = false;
  };

  if (groups === null && failure === null) {
    return (
      <View style={ui.centered} testID="cup-links-loading">
        <ActivityIndicator color={colors.primary} />
        <Text style={ui.muted}>{LINKS_TEXT.loading}</Text>
      </View>
    );
  }
  if (groups === null) {
    const final = failure === 'not_found' || failure === 'not_manager';
    return (
      <View style={ui.centered} testID="cup-links-failed">
        <Text style={[text.p14, styles.failure, { color: final ? colors.text : colors.danger }]}>
          {linksLoadFailureText(failure ?? 'load_failed')}
        </Text>
        {final ? null : <OutlinedButton label={LINKS_TEXT.retry} onPress={() => void load()} testID="cup-links-retry" />}
      </View>
    );
  }

  return (
    <SearchScrollView
      contentContainerStyle={[styles.scroll, { backgroundColor: colors.bg, paddingBottom: insets.bottom + 40 }]}
      refreshControl={
        <RefreshControl
          refreshing={pulling}
          onRefresh={() => {
            setPulling(true);
            void load();
          }}
          tintColor={colors.primary}
        />
      }
      testID="cup-links-screen"
    >
      <PageHead title={LINKS_TEXT.title} />
      <Text style={[text.p14, styles.intro, { color: colors.muted }]}>{LINKS_TEXT.intro}</Text>
      {/* Står det gamle igjen etter en feil, kan en lenke her være byttet. Da deles den ikke. */}
      {failure !== null ? (
        <Info text={linksLoadFailureText(failure)} testID="cup-links-stale" />
      ) : null}
      {/* Gruppa feilen gjelder, har fått et nytt kort. Lenken kan være på der. */}
      {error && !groups.some((group) => group.gameId === error.gameId) ? (
        <Text style={[text.p13, styles.error, { color: colors.danger }]} accessibilityRole="alert" testID="cup-links-saved-again">
          {LINKS_TEXT.savedAgain}
        </Text>
      ) : null}
      {groups.length === 0 ? <Info text={LINKS_TEXT.empty} testID="cup-links-empty" /> : null}
      {groups.map((group) => (
        <Group
          key={group.gameId}
          group={group}
          draft={draft}
          disabled={busy !== null || failure !== null}
          error={error?.gameId === group.gameId ? error.text : null}
          onMake={(replace) => void change(group.gameId, () => createScoringLink(cupId, group.gameId, replace))}
          onTurnOff={() => void change(group.gameId, () => turnOffScoringLink(cupId, group.gameId))}
          onScore={() =>
            group.active
              ? openOrReturn(navigation, 'Hole', { gameId: group.gameId, holeNumber: group.nextHole, scribe: { cupId, cupName, group: group.group } })
              : openOrReturn(navigation, 'GameHome', { gameId: group.gameId })
          }
          onCard={() =>
            openOrReturn(navigation, 'CupGroupCard', { cupId, cupName, gameId: group.gameId, group: group.group })
          }
        />
      ))}
    </SearchScrollView>
  );
}

function Group({
  group,
  draft,
  disabled,
  error,
  onMake,
  onTurnOff,
  onScore,
  onCard,
}: {
  group: ScoringLinkGroup;
  /** Cupen er et utkast: da er det cupen som skal startes, ikke runden. */
  draft: boolean;
  disabled: boolean;
  error: string | null;
  onMake: (replace: boolean) => void;
  onTurnOff: () => void;
  onScore: () => void;
  onCard: () => void;
}) {
  const { colors } = useTheme();
  const name = group.group ?? LINKS_TEXT.fallbackGroup;
  const { link } = group;
  const id = group.gameId;
  const offBody = group.finished ? LINKS_TEXT.finishedBody : group.hadLink ? LINKS_TEXT.offBody : LINKS_TEXT.noneBody;

  return (
    <View style={styles.group} testID={`cup-link-group-${id}`}>
      <View style={[styles.card, { backgroundColor: colors.surface, borderColor: colors.border }]}>
        <View style={styles.head}>
          <Text style={[styles.name, { color: colors.text }]} accessibilityRole="header">
            {name}
          </Text>
          <View
            style={[
              styles.state,
              link
                ? { backgroundColor: colors.primarySoft, borderColor: colors.chosenFill }
                : { backgroundColor: colors.surface, borderColor: colors.border },
            ]}
            testID={`cup-link-state-${id}`}
          >
            {link ? <View style={[styles.dot, { backgroundColor: colors.live }]} /> : null}
            <Text style={[styles.stateText, { color: link ? colors.primary : colors.muted }]}>
              {link ? LINKS_TEXT.on : LINKS_TEXT.off}
            </Text>
          </View>
        </View>
        <Text style={[text.p13, styles.names, { color: colors.muted }]}>{formatNameList(group.players)}</Text>

        {link ? (
          <>
            <PrimaryButton
              label={LINKS_TEXT.share}
              icon={<DelIcon color={colors.onPrimary} size={20} strokeWidth={1.8} />}
              accessibilityLabel={`${LINKS_TEXT.share}: ${name}`}
              disabled={disabled}
              onPress={() => shareLink(link.url)}
              testID={`cup-link-share-${id}`}
            />
            <Text style={[text.p13, styles.hint, { color: colors.muted }]}>{LINKS_TEXT.replaceHint}</Text>
            <View style={styles.two}>
              <OutlinedButton
                label={LINKS_TEXT.turnOff}
                accessibilityLabel={`${LINKS_TEXT.turnOff}: ${name}`}
                small
                disabled={disabled}
                onPress={onTurnOff}
                style={styles.half}
                testID={`cup-link-off-${id}`}
              />
              <OutlinedButton
                label={LINKS_TEXT.makeNew}
                accessibilityLabel={`${LINKS_TEXT.makeNew}: ${name}`}
                small
                disabled={disabled}
                onPress={() => onMake(true)}
                style={styles.half}
                testID={`cup-link-replace-${id}`}
              />
            </View>
          </>
        ) : (
          <>
            <Text style={[text.p14, styles.offBody, { color: colors.text }]}>{offBody}</Text>
            {group.finished ? null : (
              <PrimaryButton
                label={group.hadLink ? LINKS_TEXT.makeNew : LINKS_TEXT.make}
                accessibilityLabel={`${group.hadLink ? LINKS_TEXT.makeNew : LINKS_TEXT.make}: ${name}`}
                disabled={disabled}
                onPress={() => onMake(false)}
                testID={`cup-link-make-${id}`}
              />
            )}
          </>
        )}
        {error ? (
          <NoticeText style={[text.p13, styles.error, { color: colors.danger }]} accessibilityRole="alert" testID={`cup-link-error-${id}`}>
            {error}
          </NoticeText>
        ) : null}
      </View>
      {link ? <Info text={LINKS_TEXT.before} small testID={`cup-link-before-${id}`} /> : null}

      <View style={styles.doors}>
        {/* Er runden ikke startet, går døra til siden der den startes: en arrangør
            som ikke spiller, har ingen annen vei dit fra cupen. Den som ikke kan starte
            runden, har ingenting å gjøre der og får bare linja. */}
        {group.active || !(group.finished || draft) ? (
          <Door
            title={scoreForLine(group.group)}
            sub={group.active ? LINKS_TEXT.scoreForSub : group.canStart ? LINKS_TEXT.scoreForNotStarted : LINKS_TEXT.notStarted}
            onPress={group.active || group.canStart ? onScore : null}
            testID={`cup-link-score-${id}`}
          />
        ) : null}
        <Door
          title={cardTitle(group.group)}
          sub={linkStrokeLine(group.linkStrokes.length)}
          onPress={onCard}
          testID={`cup-link-card-${id}`}
        />
      </View>
    </View>
  );
}

/** Uten `onPress` er det en linje å lese, ikke en dør. */
function Door({ title, sub, onPress, testID }: { title: string; sub: string; onPress: (() => void) | null; testID: string }) {
  const { colors } = useTheme();
  const words = (
    <View style={styles.grow}>
      <Text style={[styles.doorTitle, { color: colors.text }]}>{title}</Text>
      <Text style={[text.p12, { color: colors.muted }]}>{sub}</Text>
    </View>
  );
  if (!onPress) {
    return (
      <Card>
        <View accessible style={styles.door} testID={testID}>
          {words}
        </View>
      </Card>
    );
  }
  return (
    <Card>
      <Tap accessibilityRole="button" onPress={onPress} style={styles.door} testID={testID}>
        {words}
        <ChevronIcon direction="right" color={colors.primary} size={16} strokeWidth={2} />
      </Tap>
    </Card>
  );
}

function Info({ text: children, small = false, testID }: { text: string; small?: boolean; testID: string }) {
  const { colors } = useTheme();
  return (
    <View style={[styles.info, { backgroundColor: colors.surface, borderColor: colors.border }]} testID={testID}>
      <Text style={[small ? text.p13 : text.p14, { color: colors.text }]}>{children}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  scroll: { flexGrow: 1, paddingTop: 8, paddingHorizontal: 16 },
  intro: { marginTop: 6 },
  failure: { textAlign: 'center' },
  group: { marginTop: 16 },
  card: { borderWidth: 1, borderRadius: 16, padding: 14 },
  head: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10 },
  name: { ...fraunces(500, 20, 26, { multiline: true }), flexShrink: 1 },
  state: { minHeight: 26, borderWidth: 1, borderRadius: 99, paddingHorizontal: 10, flexDirection: 'row', alignItems: 'center', gap: 6 },
  dot: { width: 7, height: 7, borderRadius: 3.5 },
  stateText: { ...interLine(12, 16), fontFamily: FONTS.sansSemiBold },
  names: { marginTop: 2, marginBottom: 12 },
  hint: { marginTop: 12 },
  two: { flexDirection: 'row', gap: 10, marginTop: 8 },
  half: { flex: 1 },
  offBody: { marginBottom: 12 },
  error: { marginTop: 10 },
  info: { borderWidth: 1, borderRadius: 12, paddingVertical: 11, paddingHorizontal: 12, marginTop: 10 },
  doors: { marginTop: 10, gap: 8 },
  door: { minHeight: 52, paddingVertical: 9, paddingHorizontal: 12, flexDirection: 'row', alignItems: 'center', gap: 10 },
  grow: { flex: 1, minWidth: 0 },
  doorTitle: { ...interLine(14, 20, { multiline: true }), fontFamily: FONTS.sansMedium },
});
