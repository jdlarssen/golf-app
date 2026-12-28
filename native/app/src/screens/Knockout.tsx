// #3199 (tegningene «Bilde A» og «Lista for seksten»): hele sluttspillet som en
// liste. Din match øverst, så runde 2 ball for ball, så runde 1. Rekkefølgen og
// ordene kommer fra `lib/knockout/listText.ts`, som nettet også bruker.
import { useEffect, useState } from 'react';
import { RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { knockoutList, type KnockoutListRound, type MatchAt } from '../../../../lib/knockout/listText';
import { matchSheet } from '../../../../lib/knockout/matchSheet';
import { spokenText } from '../../../../lib/leaderboard/miniCupText';
import { Card, PrimaryButton, text } from '../components/cup/round/parts';
import { ChevronIcon } from '../components/icons/Icons';
import { MatchHolesSheet } from '../components/knockout/MatchHolesSheet';
import { BallCard, KnockoutLoading, MATCH_TITLE_CAP } from '../components/knockout/parts';
import { PageTitle } from '../components/PageTitle';
import { Tap } from '../components/Tap';
import { guestOnlyText, KNOCKOUT_TEXT, knockoutLoadFailure, knockoutNames, knockoutWhen } from '../lib/knockoutCopy';
import { miniCupT } from '../lib/miniCupCopy';
import { useKnockout } from '../lib/useKnockout';
import type { ScreenProps } from '../navigation';
import { currentDeviceUserId } from '../supabase';
import { FONTS, interLine, useTheme } from '../theme';

export function Knockout({ route, navigation }: ScreenProps<'Knockout'>) {
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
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
  const list = knockoutList(knockout, { ...words, viewerId, when: knockoutWhen });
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
      contentContainerStyle={[styles.scroll, { paddingBottom: insets.bottom + 40 }]}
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
      <PageTitle title={knockout.name} size="medium" />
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
          style={[styles.top, { backgroundColor: colors.surface, borderColor: colors.primary }]}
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
      {list.rounds.map((round) => (
        <Round
          key={`${round.round}-${round.isFolded}`}
          round={round}
          onOpen={setOpened}
          onDecide={decide}
        />
      ))}
      {sheet ? <MatchHolesSheet sheet={sheet} onClose={() => setOpened(null)} onDecide={decide} /> : null}
    </ScrollView>
  );
}

function Round({
  round,
  onOpen,
  onDecide,
}: {
  round: KnockoutListRound;
  onOpen: (match: MatchAt) => void;
  onDecide: (match: MatchAt) => void;
}) {
  const { colors } = useTheme();
  const [open, setOpen] = useState(!round.isFolded);
  return (
    <View>
      {round.isFolded ? (
        <Card style={styles.fold}>
          <Tap
            accessibilityRole="button"
            accessibilityState={{ expanded: open }}
            onPress={() => setOpen(!open)}
            style={styles.foldRow}
            testID={`knockout-round-${round.round}`}
          >
            <View style={styles.grow}>
              <Text style={[styles.foldTitle, { color: colors.text }]}>{round.title}</Text>
              <Text style={[text.p13, { color: colors.muted }]}>{round.summary}</Text>
            </View>
            <ChevronIcon up={open} color={colors.muted} size={14} strokeWidth={2} />
          </Tap>
        </Card>
      ) : (
        <Text accessibilityRole="header" style={[text.t18, styles.round, { color: colors.text }]}>
          {round.title}
        </Text>
      )}
      {open ? round.balls.map((ball) => <BallCard key={ball.key} ball={ball} onOpen={onOpen} onDecide={onDecide} />) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  scroll: { paddingHorizontal: 16, paddingTop: 8 },
  note: { marginTop: 8 },
  noteCard: { marginTop: 12, padding: 12 },
  top: { marginTop: 12, borderWidth: 1.5, borderRadius: 18, padding: 14 },
  sub: { marginTop: 2 },
  action: { marginTop: 12 },
  // Overskriften på den første ballen har 18 pt over; tegningen har 12 under «Runde 2».
  round: { marginTop: 22, marginBottom: -6 },
  fold: { marginTop: 18 },
  foldRow: { minHeight: 56, paddingVertical: 8, paddingHorizontal: 12, flexDirection: 'row', alignItems: 'center', gap: 10 },
  foldTitle: { ...interLine(15, 20, { multiline: true }), fontFamily: FONTS.sansMedium },
  grow: { flex: 1, minWidth: 0 },
});
