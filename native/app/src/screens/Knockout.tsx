// #3199 (tegningen «B for seksten» og den bevegelige skissen): hele sluttspillet.
// Din match øverst, så treet med veien til finalen, så matchene om plass. Ordene
// kommer fra `lib/knockout/treeText.ts` og `listText.ts`, som nettet også bruker.
//
// Er sluttspillet stanset, fører ingen match til en finale. Da står lista per runde.
import { useEffect, useState, type ReactNode } from 'react';
import { RefreshControl, ScrollView, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { knockoutList, type KnockoutListBall, type MatchAt } from '../../../../lib/knockout/listText';
import { matchSheet } from '../../../../lib/knockout/matchSheet';
import { treeRoom } from '../../../../lib/knockout/treeLayout';
import { knockoutTree } from '../../../../lib/knockout/treeText';
import { spokenText } from '../../../../lib/leaderboard/miniCupText';
import { Card, PrimaryButton, text } from '../components/cup/round/parts';
import { ChevronIcon } from '../components/icons/Icons';
import { MatchHolesSheet } from '../components/knockout/MatchHolesSheet';
import { KnockoutTree, treeHeadsHeight } from '../components/knockout/KnockoutTree';
import { BallCard, KnockoutLoading, MATCH_TITLE_CAP } from '../components/knockout/parts';
import { PageTitle } from '../components/PageTitle';
import { Tap } from '../components/Tap';
import { guestOnlyText, KNOCKOUT_TEXT, knockoutLoadFailure, knockoutNames, knockoutWhen } from '../lib/knockoutCopy';
import { miniCupT } from '../lib/miniCupCopy';
import { useKnockout } from '../lib/useKnockout';
import type { ScreenProps } from '../navigation';
import { currentDeviceUserId } from '../supabase';
import { FONTS, interLine, useTheme } from '../theme';

/** Skissen gjør toppen tettere på en skjerm som er lavere enn dette, så åtte kort får plass. */
const LOW_SCREEN = 740;
/** Navigasjonstoppen, tittelen, kortet øverst og fanene, til skjermen har målt selv. */
const ABOVE_AND_BELOW = 320;

export function Knockout({ route, navigation }: ScreenProps<'Knockout'>) {
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const { height: windowHeight, fontScale } = useWindowDimensions();
  const isLow = windowHeight < LOW_SCREEN;
  // Høyden på skjermen mellom toppen og fanene, og hvor langt ned treet starter.
  const [screenHeight, setScreenHeight] = useState<number | null>(null);
  const [treeTop, setTreeTop] = useState<number | null>(null);
  const { knockoutId, guestOnlyBalls = [] } = route.params;
  const { loaded, failure, reload } = useKnockout(knockoutId);
  // Bare dra-ned viser hjulet; en henting ved fokus går stille.
  const [pulling, setPulling] = useState(false);
  const [viewerId, setViewerId] = useState<string | null>(null);
  // Hvilken match arket viser, ikke en kopi av den: en ny henting endrer også arket.
  const [opened, setOpened] = useState<MatchAt | null>(null);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      const id = await currentDeviceUserId();
      if (!cancelled) setViewerId(id);
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  // Beskjeden om gjestene gjelder runden som nettopp ble satt opp, ikke neste besøk.
  // Arket ligger over alle skjermer, så det lukkes når en annen åpnes fra et varsel.
  useEffect(
    () =>
      navigation.addListener('blur', () => {
        navigation.setParams({ guestOnlyBalls: undefined });
        setOpened(null);
      }),
    [navigation],
  );

  if (!loaded) {
    return <KnockoutLoading failure={failure && knockoutLoadFailure(failure)} onRetry={() => void reload()} />;
  }
  const { knockout, canManage } = loaded;
  const words = { t: miniCupT, nameOf: knockoutNames(knockout), canManage };
  const listOptions = { ...words, viewerId, when: knockoutWhen };
  const list = knockoutList(knockout, listOptions);
  const tree = knockoutTree(knockout, listOptions);
  const space =
    screenHeight === null || treeTop === null
      ? windowHeight - ABOVE_AND_BELOW
      : screenHeight - treeTop - treeHeadsHeight(fontScale);
  const sheet = opened && matchSheet(knockout, opened, words);
  // Matchen kan ikke åpnes lenger. Arket skal ikke komme tilbake av seg selv.
  if (opened && !sheet) setOpened(null);
  const decide = ({ gameId, matchId }: MatchAt) => {
    setOpened(null);
    navigation.push('KnockoutDecide', { knockoutId, gameId, matchId });
  };

  return (
    <ScrollView
      style={{ backgroundColor: colors.bg }}
      contentContainerStyle={[styles.scroll, isLow && styles.scrollLow, { paddingBottom: insets.bottom + 40 }]}
      onLayout={(e) => setScreenHeight(e.nativeEvent.layout.height)}
      refreshControl={
        <RefreshControl
          refreshing={pulling}
          onRefresh={() => {
            setPulling(true);
            void reload().finally(() => setPulling(false));
          }}
          tintColor={colors.primary}
        />
      }
      testID="knockout-screen"
    >
      <PageTitle title={knockout.name} size={isLow ? 'low' : 'medium'} />
      {failure ? (
        <Text style={[text.p13, styles.note, { color: colors.danger }]} accessibilityRole="alert" testID="knockout-stale">
          {knockoutLoadFailure(failure)}
        </Text>
      ) : null}
      {[guestOnlyBalls.length > 0 ? guestOnlyText(guestOnlyBalls) : null, list.note, list.organiserGone].map((note) =>
        note ? (
          <Card key={note} style={styles.noteCard}>
            <Text style={[text.p14, { color: colors.text }]}>{note}</Text>
          </Card>
        ) : null,
      )}
      {list.top ? (
        <View
          accessible
          accessibilityLabel={[list.top.title, list.top.sub && spokenText(list.top.sub)].filter(Boolean).join('. ')}
          style={[styles.top, isLow && styles.topLow, { backgroundColor: colors.surface, borderColor: colors.primary }]}
          testID="knockout-top"
        >
          <Text style={[text.t18, { color: colors.text }]} maxFontSizeMultiplier={MATCH_TITLE_CAP}>
            {list.top.title}
          </Text>
          {list.top.sub ? <Text style={[text.p13, styles.sub, { color: colors.muted }]}>{list.top.sub}</Text> : null}
        </View>
      ) : null}
      {list.canSetUpRound2 ? (
        <View style={styles.action}>
          <PrimaryButton
            label={KNOCKOUT_TEXT.setUpRound2}
            onPress={() => navigation.push('KnockoutRound2', { knockoutId })}
            testID="knockout-set-up"
          />
        </View>
      ) : null}
      {tree ? (
        <>
          {tree.undecided.length > 0 ? (
            <View testID="knockout-undecided">
              <Balls balls={tree.undecided} onOpen={setOpened} onDecide={decide} />
            </View>
          ) : null}
          {tree.corrected.map((line) => (
            <Text key={line} style={[text.p13, styles.corrected, { color: colors.muted }]} accessibilityLabel={spokenText(line)}>
              {line}
            </Text>
          ))}
          <View
            style={[styles.tree, isLow && styles.treeLow]}
            onLayout={(e) => setTreeTop(e.nativeEvent.layout.y)}
            testID="knockout-tree-place"
          >
            <KnockoutTree
              columns={tree.columns}
              available={treeRoom(space, tree.columns[0].matches.length)}
              onOpen={setOpened}
              onDecide={decide}
            />
          </View>
          <RoundTitle title={tree.places.title} />
          <Balls balls={tree.places.balls} onOpen={setOpened} onDecide={decide} />
          <Fold
            key={`placings-${tree.placings.isOpen}`}
            title={tree.placings.title}
            summary={tree.placings.summary}
            startsOpen={tree.placings.isOpen}
            testID="knockout-placings"
          >
            <Balls balls={tree.placings.balls} onOpen={setOpened} onDecide={decide} />
          </Fold>
        </>
      ) : (
        list.rounds.map((round) => (
          <View key={round.round}>
            <RoundTitle title={round.title} />
            <Balls balls={round.balls} onOpen={setOpened} onDecide={decide} />
          </View>
        ))
      )}
      {sheet ? <MatchHolesSheet sheet={sheet} onClose={() => setOpened(null)} onDecide={decide} /> : null}
    </ScrollView>
  );
}

function RoundTitle({ title }: { title: string }) {
  const { colors } = useTheme();
  return (
    <Text accessibilityRole="header" style={[text.t18, styles.round, { color: colors.text }]}>
      {title}
    </Text>
  );
}

function Balls({
  balls,
  onOpen,
  onDecide,
}: {
  balls: KnockoutListBall[];
  onOpen: (match: MatchAt) => void;
  onDecide: (match: MatchAt) => void;
}) {
  return balls.map((ball) => <BallCard key={ball.key} ball={ball} onOpen={onOpen} onDecide={onDecide} />);
}

/** Én rad som viser resten når du trykker. */
function Fold({
  title,
  summary,
  startsOpen,
  children,
  testID,
}: {
  title: string;
  summary: string;
  startsOpen: boolean;
  children: ReactNode;
  testID: string;
}) {
  const { colors } = useTheme();
  const [open, setOpen] = useState(startsOpen);
  return (
    <View>
      <Card style={styles.fold}>
        <Tap
          accessibilityRole="button"
          accessibilityState={{ expanded: open }}
          onPress={() => setOpen(!open)}
          style={styles.foldRow}
          testID={testID}
        >
          <View style={styles.grow}>
            <Text style={[styles.foldTitle, { color: colors.text }]}>{title}</Text>
            <Text style={[text.p13, { color: colors.muted }]}>{summary}</Text>
          </View>
          <ChevronIcon up={open} color={colors.muted} size={14} strokeWidth={2} />
        </Tap>
      </Card>
      {open ? children : null}
    </View>
  );
}

const styles = StyleSheet.create({
  scroll: { paddingHorizontal: 16, paddingTop: 8 },
  scrollLow: { paddingTop: 0 },
  note: { marginTop: 8 },
  noteCard: { marginTop: 12, padding: 12 },
  top: { marginTop: 12, borderWidth: 1.5, borderRadius: 18, padding: 14 },
  topLow: { marginTop: 6, paddingVertical: 9 },
  sub: { marginTop: 2 },
  corrected: { marginTop: 10 },
  // Treet går helt ut til kantene av skjermen.
  tree: { marginTop: 14, marginHorizontal: -16 },
  treeLow: { marginTop: 8 },
  action: { marginTop: 12 },
  // Overskriften på den første ballen har 18 pt over; tegningen har 12 under «Runde 2».
  round: { marginTop: 22, marginBottom: -6 },
  fold: { marginTop: 18 },
  foldRow: { minHeight: 56, paddingVertical: 8, paddingHorizontal: 12, flexDirection: 'row', alignItems: 'center', gap: 10 },
  foldTitle: { ...interLine(15, 20, { multiline: true }), fontFamily: FONTS.sansMedium },
  grow: { flex: 1, minWidth: 0 },
});
