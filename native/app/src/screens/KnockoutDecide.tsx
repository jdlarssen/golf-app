// #3199 (tegningen «Avgjør matchen»): arrangøren sier hvem som går videre i en match
// som mangler slag. Serveren har siste ord (`lib/knockout/awardMatch.ts`).
import { useLayoutEffect, useRef, useState } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import type { MiniCupMatchId } from '../../../../lib/games/miniCup';
import { Card, Label, PageHead, RadioMark, text } from '../components/cup/round/parts';
import { kickerHeader } from '../components/KickerHeader';
import { keepRanges, KnockoutLoading, SubmitButton, Versus } from '../components/knockout/parts';
import { Tap } from '../components/Tap';
import { awardMatch } from '../data/knockout';
import { backTo } from '../lib/backTo';
import { decideFailure, KNOCKOUT_TEXT, knockoutLoadFailure, knockoutNames } from '../lib/knockoutCopy';
import { matchToDecide } from '../lib/knockoutDecide';
import { MINI_CUP_TEXT } from '../lib/miniCupCopy';
import { useKnockout } from '../lib/useKnockout';
import { useLeaveWhenFocused } from '../lib/useLeaveWhenFocused';
import type { ScreenProps } from '../navigation';
import { useTheme } from '../theme';

/** Tak på den største teksten, så «bronsefinalen.» får plass på én linje ved siden av merket. */
const OPTION_CAP = 3.2;

/** Svarene der valget kan være lagret likevel. Da kan det samme valget sendes en gang til. */
const MAYBE_SAVED: readonly string[] = ['network', 'save_failed', 'write_failed'];

export function KnockoutDecide({ route, navigation }: ScreenProps<'KnockoutDecide'>) {
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const { knockoutId, gameId, matchId, fromBoard } = route.params;
  const { loaded, failure, reload } = useKnockout(knockoutId);
  const [chosen, setChosen] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const sending = useRef(false);
  const [message, setMessage] = useState<{ text: string; canRetry: boolean } | null>(null);
  const leaveWhenFocused = useLeaveWhenFocused(navigation);

  const name = loaded?.knockout.name;
  useLayoutEffect(() => {
    if (name) navigation.setOptions(kickerHeader(name, KNOCKOUT_TEXT.decide));
  }, [navigation, name]);

  if (!loaded) {
    return <KnockoutLoading failure={failure && knockoutLoadFailure(failure)} onRetry={() => void reload()} />;
  }
  const match = loaded.canManage
    ? matchToDecide(loaded.knockout, gameId, matchId, knockoutNames(loaded.knockout))
    : null;
  // En annen kan ha tatt plassen til den valgte siden siden ble åpnet.
  const isInMatch = match?.options.some(({ userId }) => userId === chosen);
  const selected = (isInMatch ? chosen : match?.winnerUserId) ?? null;
  // Samme valg en gang til gjør ingenting, unntatt når det forrige forsøket ikke kom helt fram.
  const isReady = selected !== null && (selected !== match?.winnerUserId || message?.canRetry === true);

  const submit = async () => {
    if (sending.current || selected === null || !match) return;
    sending.current = true;
    setBusy(true);
    setMessage(null);
    const answer = await awardMatch(knockoutId, {
      gameId,
      matchId: matchId as MiniCupMatchId,
      winnerUserId: selected,
      shownWinnerUserId: match.winnerUserId,
    });
    sending.current = false;
    setBusy(false);
    if (answer.ok && answer.resultUpdated) {
      leaveWhenFocused(() =>
        fromBoard ? backTo(navigation, 'Leaderboard', { gameId }) : backTo(navigation, 'Knockout', { knockoutId }),
      );
      return;
    }
    setMessage(
      answer.ok
        ? { text: KNOCKOUT_TEXT.notUpdated, canRetry: true }
        : { text: decideFailure(answer.reason), canRetry: MAYBE_SAVED.includes(answer.reason) },
    );
    // Matchen kan ha endret seg siden siden ble tegnet.
    void reload();
  };

  return (
    <ScrollView
      style={{ backgroundColor: colors.bg }}
      contentContainerStyle={[styles.scroll, { paddingBottom: insets.bottom + 24 }]}
      testID="knockout-decide-screen"
    >
      <PageHead title={KNOCKOUT_TEXT.decide} sub={match ? match.about : undefined} />
      {match ? (
        <>
          <Card style={styles.card}>
            <View style={styles.match}>
              <Versus
                sides={[
                  { name: match.names[0], won: false, isPlayer: true },
                  { name: match.names[1], won: false, isPlayer: true },
                ]}
                result={match.winnerUserId === null ? KNOCKOUT_TEXT.open : null}
              />
              <Text style={[text.p13, { color: colors.muted }]}>
                {match.winnerUserId === null ? match.standing : MINI_CUP_TEXT.byOrganiser}
              </Text>
            </View>
          </Card>
          <Label>{match.question}</Label>
          <Card>
            {match.options.map((option, i) => {
              const on = option.userId === selected;
              return (
                <Tap
                  key={option.userId}
                  accessibilityRole="radio"
                  accessibilityState={{ selected: on, disabled: busy }}
                  disabled={busy}
                  onPress={() => setChosen(option.userId)}
                  style={[styles.option, i > 0 && { borderTopWidth: 1, borderTopColor: colors.divider }]}
                  testID={`knockout-option-${option.userId}`}
                >
                  <RadioMark on={on} />
                  <View style={styles.grow}>
                    <Text style={[on ? text.b14 : text.p14, { color: colors.text }]}>{option.name}</Text>
                    <Text style={[text.p13, { color: colors.muted }]} maxFontSizeMultiplier={OPTION_CAP}>
                      {keepRanges(option.then)}
                    </Text>
                  </View>
                </Tap>
              );
            })}
          </Card>
          <Text style={[text.p13, styles.note, { color: colors.muted }]}>{match.note}</Text>
        </>
      ) : (
        <Text style={[text.p14, styles.card, { color: colors.text }]}>{KNOCKOUT_TEXT.notOpen}</Text>
      )}
      <View style={styles.push}>
        {message ? (
          <Text accessibilityRole="alert" style={[text.p13, styles.message, { color: colors.danger }]}>
            {message.text}
          </Text>
        ) : null}
        {match ? (
          <SubmitButton
            label={busy ? KNOCKOUT_TEXT.deciding : KNOCKOUT_TEXT.decide}
            isReady={isReady}
            busy={busy}
            onPress={() => void submit()}
            testID="knockout-decide-submit"
          />
        ) : null}
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  scroll: { flexGrow: 1, paddingHorizontal: 16, paddingTop: 8 },
  card: { marginTop: 14 },
  match: { minHeight: 56, paddingVertical: 8, paddingHorizontal: 12, gap: 2, justifyContent: 'center' },
  option: { minHeight: 50, paddingVertical: 7, paddingHorizontal: 12, flexDirection: 'row', alignItems: 'center', gap: 12 },
  grow: { flex: 1, minWidth: 0 },
  note: { marginTop: 8 },
  push: { marginTop: 'auto', paddingTop: 18 },
  message: { marginBottom: 8, textAlign: 'center' },
});
