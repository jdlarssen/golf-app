// native/app/src/components/home/LostStrokesNotice.tsx
// Hjem: én linje per runde med slag som ikke kom med på kortet, eller som en annen
// telefon byttet ut, og én per runde med slag serveren sier nei til. Linja åpner runden,
// der varselet har hullene og tallene (`SyncBanner`). Uten den fikk en spiller som ikke
// åpnet runden igjen, aldri vite det.
//
// Leses mens Hjem er framme, i samme takt som SyncBanner: køen gjør opp slagene i
// bakgrunnen, også uten at noen rører skjermen.
import { useCallback, useState } from 'react';
import { StyleSheet, Text } from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import { lostPerRound, type LostRound } from '../../../../../lib/sync/lostPerRound';
import { getDb, listConflicts, listQueue } from '../../data/db';
import { lostRoundTexts } from '../../lib/syncBannerCopy';
import { FONTS, TAP, interLine, useTheme } from '../../theme';
import { Tap } from '../Tap';

const POLL_MS = 1500;

export function LostStrokesNotice({
  viewerId,
  names,
  onOpen,
}: {
  viewerId: string;
  /** Rundene Hjem kjenner navnet på. */
  names: readonly { gameId: string; name: string }[];
  onOpen: (gameId: string) => void;
}) {
  const { colors } = useTheme();
  const [rounds, setRounds] = useState<LostRound[]>([]);

  useFocusEffect(
    useCallback(() => {
      let cancelled = false;
      const read = async () => {
        try {
          const db = await getDb();
          const queue = await listQueue(db);
          const next = lostPerRound(queue, await listConflicts(db), viewerId);
          if (!cancelled) setRounds((shown) => (JSON.stringify(shown) === JSON.stringify(next) ? shown : next));
        } catch {
          // En base som ikke svarer skal ikke velte Hjem; neste runde prøver igjen.
        }
      };
      void read();
      const interval = setInterval(() => void read(), POLL_MS);
      return () => {
        cancelled = true;
        clearInterval(interval);
      };
    }, [viewerId]),
  );

  return rounds.flatMap((round) =>
    lostRoundTexts(round, names.find((n) => n.gameId === round.gameId)?.name).map((text) => (
      <Tap
        key={`${round.gameId}:${text.message}`}
        accessibilityRole="link"
        accessibilityLabel={`${text.message} ${text.action}`}
        onPress={() => onOpen(round.gameId)}
        style={[styles.box, { borderColor: colors.danger, backgroundColor: colors.surface }]}
        testID="home-lost-strokes"
      >
        <Text style={[styles.message, { color: colors.danger }]}>
          {text.message} <Text style={styles.action}>{text.action}</Text>
        </Text>
      </Tap>
    )),
  );
}

const styles = StyleSheet.create({
  box: { minHeight: TAP, justifyContent: 'center', borderWidth: 1, borderRadius: 12, paddingHorizontal: 12, paddingVertical: 10 },
  message: { ...interLine(14, 20, { multiline: true }), fontFamily: FONTS.sansMedium },
  action: { textDecorationLine: 'underline' },
});
