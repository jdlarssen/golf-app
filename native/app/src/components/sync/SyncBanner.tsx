// native/app/src/components/sync/SyncBanner.tsx
// Native #1980: slag som strander i køen skal synes i butikkbygget.
//
// Karantene-radene (#668) og konfliktradene skrives av `syncWorker`/`realtime`,
// men den eneste flaten som leste dem var Sync-laben, som bare finnes i
// staging-bygget. Et slag som aldri kom fram var dermed usynlig for spilleren.
// Dette er speilet av webbens `components/sync/SyncBanner.tsx` i den scopede
// formen: hullene i runden på skjermen navngis, feilteksten vises, «Prøv igjen»
// drainer, og «Fjern varselet» spør først. Er all karantene låste avslag (#2211),
// sier varselet hvorfor og fjernes uten å spørre. Konfliktvarslene samles per runde
// og grunn, og OK fjerner hele gruppa. Fra andre runder tas av konfliktvarslene bare
// med slag som kom etter at laget hadde levert, som et antall med samme grunn (#3174).
//
// Oppsummeringen er webbens egen (`lib/sync/quarantineSummary.ts`) — én regel
// for hvilke hull som står fast, ett hjem. Aldri gatet på `isStagingBuild()`.
import { useCallback, useEffect, useState } from 'react';
import { Alert, StyleSheet, Text, View } from 'react-native';
import { Tap } from '../Tap';
import { isActiveForGame } from '../../../../../lib/sync/queueScope';
import { summarizeQuarantine } from '../../../../../lib/sync/quarantineSummary';
import { isLockedCardError } from '../../../../../lib/sync/classifyError';
import { groupConflicts } from '../../../../../lib/sync/conflictGroups';
import { refusedItems, refusedPlayers, type SyncPerson } from '../../../../../lib/sync/refusedStrokes';
import {
  deleteConflict,
  deleteQueueItem,
  deleteTeeShotQueueItem,
  getDb,
  listConflictsForGame,
  listQueue,
  listScoresForGame,
  listTeeShotQueue,
  markQueueDismissed,
  markTeeShotQueueDismissed,
  withTxn,
  type ConflictRecord,
  type LocalScore,
  type SyncQueueItem,
  type TeeShotQueueItem,
} from '../../data/db';
import { drainQueue } from '../../data/syncWorker';
import {
  SYNC_BANNER_TEXT,
  abandonedText,
  conflictText,
  quarantineHolesText,
  quarantineOtherGameText,
  refusedPlayerText,
} from '../../lib/syncBannerCopy';
import { FONTS, TAP, useTheme } from '../../theme';

/**
 * #2580: et element fra en av køene, slag (`sync_queue`) eller utslag
 * (`tee_shot_queue`, de med `teeShotId`). Opptellingen, avgrensningen og
 * oppsummeringen leser begge likt; «Fjern varselet» sletter hvert fra sin tabell.
 */
type BannerQueueItem = SyncQueueItem | TeeShotQueueItem;

function isTeeShotItem(item: BannerQueueItem): item is TeeShotQueueItem {
  return 'teeShotId' in item;
}

/** Begge køene, sekvensielt på samme forbindelse. */
async function listBothQueues(db: Awaited<ReturnType<typeof getDb>>): Promise<BannerQueueItem[]> {
  const scores = await listQueue(db);
  const teeShots = await listTeeShotQueue(db);
  return [...scores, ...teeShots];
}

/** Køene, konfliktpostene og, når serveren har sagt nei til noe, slagene med tallene. */
async function readAll(gameId: string) {
  const db = await getDb();
  // Sekvensielt: én forbindelse, én setning om gangen.
  const queue = await listBothQueues(db);
  const conflicts = await listConflictsForGame(db, gameId);
  const refused = queue.some((i) => isActiveForGame(i, gameId) && isLockedCardError(i.lastError));
  const scores = refused ? await listScoresForGame(db, gameId) : NO_SCORES;
  return { queue, conflicts, scores };
}

const NO_SCORES: LocalScore[] = [];

/** Samme takt som hull-skjermens SQLite-lesing. */
const POLL_MS = 1500;
/** Webbens `RETRY_MIN_FEEDBACK_MS`: «Sender…» skal rekke å synes. */
const RETRY_MIN_FEEDBACK_MS = 500;

export function SyncBanner({
  gameId,
  viewerId,
  people,
}: {
  gameId: string;
  /** Den som er logget inn: et avslag på eget kort er en annen sak. */
  viewerId: string;
  /** Rundens spillere (`bundleSyncPeople`). */
  people: readonly SyncPerson[];
}) {
  const { colors, hole } = useTheme();
  const [queue, setQueue] = useState<BannerQueueItem[]>([]);
  const [conflicts, setConflicts] = useState<ConflictRecord[]>([]);
  const [scores, setScores] = useState<LocalScore[]>(NO_SCORES);
  const [retrying, setRetrying] = useState(false);

  const reload = useCallback(async () => {
    try {
      const next = await readAll(gameId);
      setQueue(next.queue);
      setConflicts(next.conflicts);
      setScores(next.scores);
    } catch {
      // En base som ikke svarer skal ikke velte skjermen; neste runde prøver igjen.
    }
  }, [gameId]);

  // Førstelesningen skrives inn her og ikke via `reload`, samme grep som
  // `useLocalScores`: en skjerm som er borte før SQLite svarer, får ingen state.
  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const next = await readAll(gameId);
        if (cancelled) return;
        setQueue(next.queue);
        setConflicts(next.conflicts);
        setScores(next.scores);
      } catch {
        // Som i `reload`.
      }
    })();
    const interval = setInterval(() => {
      void reload();
    }, POLL_MS);
    return () => {
      cancelled = true;
      clearInterval(interval);
    };
  }, [gameId, reload]);

  // Revisjonen 20.11 (p18): et avvist varsel vises ikke mer, men elementet står
  // i køen, så hullet fortsatt sier «ikke lagret».
  const shown = queue.filter((i) => i.dismissedAt == null);
  const abandoned = shown.filter((i) => i.abandonedAt != null);
  // Slag serveren sier nei til for en medspiller, har sin egen boks med tallene.
  const refused = refusedItems(
    queue.filter((i): i is SyncQueueItem => !isTeeShotItem(i)),
    { gameId, viewerId, people },
  );
  const refusedIds = new Set(refused.map((i) => i.id));
  const active = queue.filter((i) => isActiveForGame(i, gameId) && !refusedIds.has(i.id));
  const refusedByPlayer = refusedPlayers(refused, scores);

  const conflictGroups = groupConflicts(conflicts, gameId);

  if (abandoned.length === 0 && refusedByPlayer.length === 0 && conflictGroups.length === 0) return null;

  const retry = async () => {
    if (retrying) return;
    setRetrying(true);
    await Promise.all([
      drainQueue('prøv igjen').catch(() => undefined),
      new Promise((r) => setTimeout(r, RETRY_MIN_FEEDBACK_MS)),
    ]);
    setRetrying(false);
    await reload();
  };

  const summary = abandoned.length > 0 ? summarizeQuarantine(shown, gameId) : null;

  // Bare id-ene som sto i karantene da varselet ble tegnet: et slag som
  // fortsatt prøver, blir aldri feid med.
  const dismissQuarantine = () => {
    const stranded = [...abandoned];
    const remove = () => {
      void (async () => {
        try {
          // Transaksjonskøen: en drain kan stå i en transaksjon akkurat nå, og
          // en sletting utenfor køen gir «database is locked» (#1954 A4).
          // Et låst avslag er gjort opp: telefonen viser serverens tall, så
          // elementet går. Alt annet kom aldri fram (p18): det merkes bare, så
          // hullet fortsatt sier «ikke lagret».
          const dismissedAt = new Date().toISOString();
          await withTxn(async (txn) => {
            for (const item of stranded) {
              const locked = isLockedCardError(item.lastError);
              if (isTeeShotItem(item)) {
                if (locked) await deleteTeeShotQueueItem(txn, item.id);
                else await markTeeShotQueueDismissed(txn, item.id, dismissedAt);
              } else if (locked) await deleteQueueItem(txn, item.id);
              else await markQueueDismissed(txn, item.id, dismissedAt);
            }
          });
        } catch {
          // Varselet blir stående; neste trykk prøver igjen.
        }
        await reload();
      })();
    };
    // #2211: bekreftelsen verner slag som ennå kan sendes. Et låst avslag kan
    // aldri sendes, og telefonen viser alt serverens tall — spør ikke.
    if (summary?.lockedOnly) {
      remove();
      return;
    }
    Alert.alert(SYNC_BANNER_TEXT.quarantineDismiss, SYNC_BANNER_TEXT.quarantineDismissConfirm, [
      { text: 'Avbryt', style: 'cancel' },
      {
        text: SYNC_BANNER_TEXT.quarantineDismiss,
        style: 'destructive',
        onPress: remove,
      },
    ]);
  };

  const dismissConflicts = async (ids: string[]) => {
    try {
      await withTxn(async (txn) => {
        for (const id of ids) await deleteConflict(txn, id);
      });
    } catch {
      // Som over: varselet blir stående.
    }
    await reload();
  };

  // Temaets kant: 3 i sollys på hullsiden (#2252), ellers 1.
  const edge = { borderWidth: hole.borderW };
  const tone = { borderColor: colors.danger, backgroundColor: colors.surface, ...edge };
  const actionStyle = [styles.action, edge, { borderColor: colors.danger }];
  const actionText = [styles.actionText, { color: colors.danger }];

  return (
    <View style={styles.stack} accessibilityRole="alert" testID="sync-banner">
      {/* Ingenting å fjerne her: slagene er ikke sendt, og telefonen har det eneste tallet. */}
      {refusedByPlayer.length > 0 && (
        <View style={[styles.box, tone]} testID="refused-strokes">
          {refusedByPlayer.map((player) => {
            const { message, hint } = refusedPlayerText(player, people);
            return (
              <View key={player.userId} style={styles.refused}>
                <Text style={[styles.message, { color: colors.danger }]}>{message}</Text>
                <Text style={[styles.refusedHint, { color: colors.muted }]}>{hint}</Text>
              </View>
            );
          })}
          <View style={styles.actions}>
            <Tap
              accessibilityRole="button"
              onPress={() => void retry()}
              disabled={retrying}
              style={[actionStyle, retrying && styles.disabled]}
              testID="refused-retry"
            >
              <Text style={actionText}>{retrying ? SYNC_BANNER_TEXT.retrying : SYNC_BANNER_TEXT.retry}</Text>
            </Tap>
          </View>
        </View>
      )}
      {summary && (
        <View style={[styles.box, tone]} testID="quarantine-banner">
          {summary.currentGame && (
            <Text style={[styles.message, { color: colors.danger }]} testID="quarantine-holes">
              {quarantineHolesText(summary.currentGame.holes)}
            </Text>
          )}
          {summary.otherGames.map((game) => (
            <Text key={game.gameId} style={[styles.message, { color: colors.danger }]}>
              {quarantineOtherGameText(game.count)}
            </Text>
          ))}
          {!summary.currentGame && summary.otherGames.length === 0 && (
            <Text style={[styles.message, { color: colors.danger }]}>
              {abandonedText(summary.totalCount)}
            </Text>
          )}
          {summary.lockedOnly ? (
            <Text style={[styles.hint, { color: colors.muted }]} testID="quarantine-locked-hint">
              {SYNC_BANNER_TEXT.quarantineLockedHint}
            </Text>
          ) : (
            <Text style={[styles.hint, { color: colors.muted }]}>
              {SYNC_BANNER_TEXT.quarantineRecoveryHint}
            </Text>
          )}
          {summary.errors.length > 0 && (
            <View testID="quarantine-errors">
              <Text style={[styles.hint, { color: colors.muted, fontFamily: FONTS.sansSemiBold }]}>
                {SYNC_BANNER_TEXT.quarantineDetailsTitle}
              </Text>
              {summary.errors.map((error) => (
                <Text key={error} style={[styles.hint, { color: colors.muted }]}>
                  {error}
                </Text>
              ))}
            </View>
          )}
          <View style={styles.actions}>
            <Tap
              accessibilityRole="button"
              onPress={dismissQuarantine}
              style={actionStyle}
              testID="quarantine-dismiss"
            >
              <Text style={actionText}>{SYNC_BANNER_TEXT.quarantineDismiss}</Text>
            </Tap>
            {active.length > 0 && (
              <Tap
                accessibilityRole="button"
                onPress={() => void retry()}
                disabled={retrying}
                style={[actionStyle, retrying && styles.disabled]}
                testID="quarantine-retry"
              >
                <Text style={actionText}>
                  {retrying ? SYNC_BANNER_TEXT.retrying : SYNC_BANNER_TEXT.retry}
                </Text>
              </Tap>
            )}
          </View>
        </View>
      )}
      {conflictGroups.map((group) => (
        <View
          key={`${group.gameId}:${group.reason}`}
          style={[styles.box, styles.row, edge, { borderColor: colors.border, backgroundColor: colors.surface }]}
          testID="conflict-notice"
        >
          <Text style={[styles.message, styles.flex, { color: colors.text }]}>
            {group.gameId === gameId
              ? conflictText(group)
              : `${quarantineOtherGameText(group.ids.length)} ${SYNC_BANNER_TEXT.conflictTeamDeliveredHint}`}
          </Text>
          <Tap
            accessibilityRole="button"
            onPress={() => void dismissConflicts(group.ids)}
            style={[styles.action, edge, { borderColor: colors.text }]}
            testID="conflict-dismiss"
          >
            <Text style={[styles.actionText, { color: colors.text }]}>
              {SYNC_BANNER_TEXT.conflictDismiss}
            </Text>
          </Tap>
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  stack: { gap: 6, marginBottom: 8 },
  box: { borderRadius: 12, paddingHorizontal: 12, paddingVertical: 8, gap: 4 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  flex: { flex: 1 },
  message: { fontSize: 14, fontFamily: FONTS.sansMedium },
  hint: { fontSize: 12, fontFamily: FONTS.sans },
  refused: { gap: 4 },
  refusedHint: { fontSize: 13, fontFamily: FONTS.sans },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 4 },
  action: {
    minHeight: TAP,
    borderRadius: 6,
    paddingHorizontal: 12,
    justifyContent: 'center',
  },
  actionText: { fontSize: 12, fontFamily: FONTS.sansSemiBold },
  disabled: { opacity: 0.5 },
});
