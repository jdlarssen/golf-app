// #3174: scorekortet til én gruppe, for arrangøren (`10-arrangorens-lenker`). Hvert tall
// som kom via føringslenken, har ramme, og et trykk på et tall retter det.
//
// Tallene er telefonens egne rader, som på hullsiden: seedet, fulgt i sanntid, og rettet
// med `writeScore` og køen. Hvilke som kom via lenken, sier serveren, med slagets egen
// klokke. Rammen står bare mens raden er det slaget, så en retting mister den med en gang,
// også uten nett. Retten til å føre er RLS (0276), ikke denne skjermen.
import { useFocusEffect } from '@react-navigation/native';
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import type { LinkStroke } from '../../../../lib/scoringLink/linkGroup';
import { syncChipState } from '../../../../lib/sync/roundSyncState';
import { Card, OutlinedButton, PageHead, Pills, text } from '../components/cup/round/parts';
import { SpecificValueSheet } from '../components/hole/SpecificValueSheet';
import { SyncChip } from '../components/hole/SyncChip';
import { SyncSheet } from '../components/hole/SyncSheet';
import { kickerHeader } from '../components/KickerHeader';
import { SyncBanner } from '../components/sync/SyncBanner';
import { bundleSyncPeople } from '../lib/syncPeople';
import { Tap } from '../components/Tap';
import type { LocalScore } from '../data/db';
import { fetchScoringLinks } from '../data/scoringLinks';
import { onStrokeReplaced } from '../data/strokeReplaced';
import { drainQueue } from '../data/syncWorker';
import { writeScore } from '../data/writeScore';
import { cardTitle, GROUP_CARD_TEXT, legendLine, teamBallLegend, LINKS_TEXT, submittedLine } from '../lib/cupLinksCopy';
import { shortNamesByUserId } from '../lib/display';
import { toRoster } from '../lib/roster';
import { roundTeams } from '../lib/roundMatches';
import { syncChipText } from '../lib/syncChipCopy';
import { cardModeFor } from '../lib/teamPlay';
import { formatMessage } from '../lib/kavalkadeCopy';
import { gameHoles } from '../lib/segmentRound';
import { parForPlayer } from '../../../../lib/games/parDisplay';
import { teamBallOnHole, type ScoringGender } from '../../../../lib/scoring/modes/types';
import { useDeviceOnline } from '../lib/useDeviceOnline';
import { useGameBundle, useLocalScores, useTeamScores } from '../lib/useGameData';
import { useLatestLoad } from '../lib/useLatestLoad';
import { useOnResume } from '../lib/useOnResume';
import { useRoundSyncState } from '../lib/useRoundSyncState';
import { useScoreCatchUp } from '../lib/useScoreCatchUp';
import type { ScreenProps } from '../navigation';
import { useSession } from '../session';
import { FONTS, fraunces, interLine, useTheme } from '../theme';

const POLL_MS = 4000;
const MARKS_SETTLE_MS = 400;
type Half = 'front' | 'back';

/** Radene som fortsatt er slaget lenken førte. Øyeblikk sammenlignes, ikke strenger. */
function markedCells(strokes: readonly LinkStroke[], scores: readonly LocalScore[]): Set<string> {
  const key = (userId: string, hole: number) => `${userId}#${hole}`;
  const at = new Map(strokes.map((stroke) => [key(stroke.userId, stroke.hole), Date.parse(stroke.clientUpdatedAt)]));
  return new Set(
    scores
      .filter((row) => row.strokes !== null && at.get(key(row.userId, row.holeNumber)) === Date.parse(row.clientUpdatedAt))
      .map((row) => key(row.userId, row.holeNumber)),
  );
}

export function CupGroupCard({ route, navigation }: ScreenProps<'CupGroupCard'>) {
  const { colors, ui } = useTheme();
  const insets = useSafeAreaInsets();
  const { userId } = useSession();
  const { cupId, cupName, gameId, group } = route.params;
  const { bundle, loading, refresh } = useGameBundle(gameId);
  const { scores: localScores, reload } = useLocalScores(gameId, POLL_MS);
  // #2067: hullene en trukket kaptein førte, teller for laget.
  const scores = useTeamScores(localScores, bundle);
  useScoreCatchUp(gameId, reload, { live: true });
  const [strokes, setStrokes] = useState<LinkStroke[]>([]);
  const [marksFailed, setMarksFailed] = useState(false);
  const [pulling, setPulling] = useState(false);
  const [ownHalf, setOwnHalf] = useState<Half | null>(null);
  const [cell, setCell] = useState<{ userId: string; hole: number } | null>(null);
  const [saveFailed, setSaveFailed] = useState(false);
  const people = useMemo(() => bundleSyncPeople(bundle), [bundle]);
  const sync = useRoundSyncState(gameId, localScores, { viewerId: userId, people });
  const chipState = syncChipState(sync.state);
  const online = useDeviceOnline();
  const [syncOpen, setSyncOpen] = useState(false);
  const title = cardTitle(group);

  useLayoutEffect(() => {
    navigation.setOptions(kickerHeader(cupName, title));
  }, [navigation, cupName, title]);

  const latest = useLatestLoad();
  const loadMarks = useCallback(async () => {
    const token = latest.begin();
    const result = await fetchScoringLinks(cupId);
    if (!latest.isCurrent(token)) return;
    setMarksFailed(!result.ok);
    if (result.ok) setStrokes(result.groups.find((entry) => entry.gameId === gameId)?.linkStrokes ?? []);
    setPulling(false);
  }, [cupId, gameId, latest]);
  useFocusEffect(
    useCallback(() => {
      void loadMarks();
    }, [loadMarks]),
  );
  useOnResume(loadMarks);
  // Et slag ble avvist: noen kan ha levert siden sist, så låsen leses på nytt.
  useEffect(() => onStrokeReplaced(gameId, () => void refresh()), [gameId, refresh]);

  // Tallene er levende, merkene hentes. Kommer det et slag som kan være lenkens, hentes
  // merkene på nytt. Lenken lagrer i spillerens eget navn, så bare et slag arrangøren førte
  // for en annen, er sikkert ikke lenkens. Fire slag på samme hull gir én henting.
  const maybeLink = useMemo(
    () =>
      scores
        .filter((row) => row.enteredBy !== userId || row.userId === userId)
        .map((row) => `${row.userId}#${row.holeNumber}@${row.clientUpdatedAt}`)
        .sort()
        .join(),
    [scores, userId],
  );
  const seen = useRef(maybeLink);
  useEffect(() => {
    if (seen.current === maybeLink) return;
    const timer = setTimeout(() => {
      seen.current = maybeLink;
      void loadMarks();
    }, MARKS_SETTLE_MS);
    return () => clearTimeout(timer);
  }, [maybeLink, loadMarks]);

  const marked = useMemo(() => markedCells(strokes, scores), [strokes, scores]);

  if (!bundle) {
    return (
      <View style={ui.centered} testID="cup-group-card-loading">
        {loading ? (
          <ActivityIndicator color={colors.primary} />
        ) : (
          <>
            <Text style={[text.p14, { color: colors.danger }]}>{GROUP_CARD_TEXT.loadFailed}</Text>
            <OutlinedButton label={LINKS_TEXT.retry} onPress={() => void refresh()} testID="cup-group-card-retry" />
          </>
        )}
      </View>
    );
  }

  const inPlay = bundle.players.filter((player) => player.withdrawnAt === null);
  const names = shortNamesByUserId(inPlay);
  const nameOf = (id: string) => names.get(id) ?? '';
  // Lag, så navn: samme rekkefølge som i lista over lenkene og på siden lenken åpner.
  const players = inPlay.sort(
    (a, b) => (a.teamNumber ?? 0) - (b.teamNumber ?? 0) || nameOf(a.userId).localeCompare(nameOf(b.userId), 'nb'),
  );
  const holes = gameHoles(bundle);
  // Der laget deler ball, står scoren i én rute over begge, og ligger på lagets rad.
  const cardMode = cardModeFor(bundle.game);
  const teams = roundTeams(bundle, toRoster(inPlay), userId).sort((a, b) => a.teamNumber - b.teamNumber);
  const teamOf = (id: string) => teams.find((team) => team.memberIds.includes(id));
  const sharedOn = (hole: number) => teamBallOnHole(cardMode, hole) !== null;
  const byCell = new Map(scores.map((row) => [`${row.userId}#${row.holeNumber}`, row]));
  // Åpner på halvdelen gruppa sist førte på.
  const lastScored = Math.max(0, ...scores.filter((row) => row.strokes !== null).map((row) => row.holeNumber));
  const half: Half = ownHalf ?? (lastScored > 9 ? 'back' : 'front');
  const shown = holes.filter((hole) => (half === 'front' ? hole.holeNumber <= 9 : hole.holeNumber > 9));
  const active = bundle.game.status === 'active';
  const submitted = players.filter((player) => player.submittedAt !== null);
  const legend = legendLine([...marked].map((key) => Number(key.slice(key.lastIndexOf('#') + 1))));
  const sharedLegend = typeof cardMode === 'object' ? teamBallLegend(cardMode.teamBall) : null;
  const lockLine = active
    ? submittedLine(submitted.map((player) => nameOf(player.userId)))
    : bundle.game.status === 'finished'
      ? GROUP_CARD_TEXT.finished
      : GROUP_CARD_TEXT.notStarted;

  const parOf = (at: { userId: string; hole: number }) => {
    const hole = holes.find((entry) => entry.holeNumber === at.hole)!;
    const player = players.find((entry) => entry.userId === at.userId)!;
    return parForPlayer({ mens: hole.parMens, ladies: hole.parLadies, juniors: hole.parJuniors }, player.teeGender as ScoringGender);
  };
  const canWrite = (at: { userId: string; hole: number }) => {
    // Lagets lås er `teamDeliveredAt`, som på hullsiden og i databasen (0279).
    const team = sharedOn(at.hole) ? teamOf(at.userId) : undefined;
    return active && (team ? team.submittedAt === null : !submitted.some((player) => player.userId === at.userId));
  };
  const cellName = (at: { userId: string; hole: number }) =>
    (sharedOn(at.hole) ? teamOf(at.userId)?.label : undefined) ?? nameOf(at.userId);
  /** Rutene på et hull: én per lag der laget deler ball, ellers én per spiller. */
  const cellsOn = (hole: number) =>
    sharedOn(hole)
      ? teams.map((team) => ({ userId: team.captainId, span: team.memberIds.length, shared: true }))
      : players.map((player) => ({ userId: player.userId, span: 1, shared: false }));

  const save = async (at: { userId: string; hole: number }, value: number | null) => {
    // Kortet kan være levert mens arket sto åpent.
    if (!canWrite(at)) return;
    setSaveFailed(false);
    try {
      await writeScore({ gameId, userId: at.userId, holeNumber: at.hole, strokes: value, enteredBy: userId });
    } catch (err: unknown) {
      console.error('[CupGroupCard] lagring feilet', err);
      setSaveFailed(true);
      return;
    }
    await reload();
    void drainQueue('retting');
  };

  return (
    <ScrollView
      contentContainerStyle={[styles.scroll, { backgroundColor: colors.bg, paddingBottom: insets.bottom + 40 }]}
      refreshControl={
        <RefreshControl
          refreshing={pulling}
          onRefresh={() => {
            setPulling(true);
            void refresh();
            void loadMarks();
          }}
          tintColor={colors.primary}
        />
      }
      testID="cup-group-card-screen"
    >
      {/* Som på hullsiden, men bare når noe venter eller ikke ble lagret. */}
      {chipState !== 'saved' ? (
        <SyncChip
          state={chipState}
          text={syncChipText(chipState, {
            pendingScoreCount: sync.state.pendingScoreCount,
            quarantinedHoleCount: sync.state.quarantinedHoles.length,
          })}
          expanded={syncOpen}
          sunlight={false}
          onPress={() => setSyncOpen(true)}
        />
      ) : null}
      {/* Et avvist slag forsvinner fra ruta. Her står hvorfor. */}
      <SyncBanner gameId={gameId} viewerId={userId} people={people} />
      <PageHead title={title} />
      {shown.some(({ holeNumber: hole }) => cellsOn(hole).some(({ userId: id }) => canWrite({ userId: id, hole }))) ? (
        <Text style={[text.p14, styles.hint, { color: colors.muted }]}>{GROUP_CARD_TEXT.hint}</Text>
      ) : null}
      {lockLine ? (
        <Text style={[text.p14, styles.hint, { color: colors.muted }]} testID="cup-group-card-locked">
          {lockLine}
        </Text>
      ) : null}
      {saveFailed ? (
        <Text style={[text.p14, styles.hint, { color: colors.danger }]} accessibilityRole="alert" testID="cup-group-card-save-failed">
          {GROUP_CARD_TEXT.saveFailed}
        </Text>
      ) : null}
      <View style={styles.halves}>
        <Pills
          options={[
            { value: 'front' as Half, label: GROUP_CARD_TEXT.front, testID: 'cup-group-card-front' },
            { value: 'back' as Half, label: GROUP_CARD_TEXT.back, testID: 'cup-group-card-back' },
          ]}
          value={half}
          onChange={setOwnHalf}
        />
      </View>
      <Card>
        <View style={styles.headRow}>
          <Text style={[styles.holeCell, styles.headText, { color: colors.muted }]}>{GROUP_CARD_TEXT.hole}</Text>
          {players.map((player) => (
            <Text key={player.userId} numberOfLines={1} style={[styles.headText, styles.column, { color: colors.muted }]}>
              {nameOf(player.userId)}
            </Text>
          ))}
        </View>
        {shown.map((hole) => (
          <View key={hole.holeNumber} style={[styles.row, { borderTopColor: colors.divider }]}>
            <Text style={[styles.holeCell, styles.holeText, { color: colors.muted }]}>{hole.holeNumber}</Text>
            {cellsOn(hole.holeNumber).map(({ userId: cellUserId, span, shared }) => {
              const at = { userId: cellUserId, hole: hole.holeNumber };
              const key = `${at.userId}#${at.hole}`;
              const value = byCell.get(key)?.strokes ?? null;
              const viaLink = marked.has(key);
              return (
                <Tap
                  key={cellUserId}
                  accessibilityRole="button"
                  accessibilityLabel={[
                    formatMessage(GROUP_CARD_TEXT.cell, {
                      name: cellName(at),
                      hole: at.hole,
                      value: value ?? GROUP_CARD_TEXT.noScore,
                    }),
                    viaLink ? GROUP_CARD_TEXT.viaLink : null,
                  ]
                    .filter(Boolean)
                    .join(', ')}
                  disabled={!canWrite(at)}
                  onPress={() => setCell(at)}
                  style={[styles.column, styles.cell, { flex: span }]}
                  testID={`cup-group-cell-${cellUserId}-${hole.holeNumber}`}
                >
                  <View
                    style={[
                      styles.box,
                      viaLink && { backgroundColor: colors.primarySoft, borderColor: colors.primary },
                      shared && [styles.teamBox, { borderColor: colors.accentText }],
                    ]}
                    testID={viaLink ? `cup-group-link-${cellUserId}-${hole.holeNumber}` : undefined}
                  >
                    <Text style={value === null ? [styles.none, { color: colors.muted }] : [styles.value, { color: colors.text }]}>
                      {value ?? GROUP_CARD_TEXT.empty}
                    </Text>
                  </View>
                </Tap>
              );
            })}
          </View>
        ))}
      </Card>
      {sharedLegend ? (
        <View style={styles.legend} testID="cup-group-card-team-legend">
          <View style={[styles.swatch, { borderColor: colors.accentText }]} />
          <Text style={[text.p13, styles.grow, { color: colors.text }]}>{sharedLegend}</Text>
        </View>
      ) : null}
      {legend ? (
        <View style={styles.legend} testID="cup-group-card-legend">
          <View style={[styles.swatch, { backgroundColor: colors.primarySoft, borderColor: colors.primary }]} />
          <Text style={[text.p13, styles.grow, { color: colors.text }]}>{legend}</Text>
        </View>
      ) : null}
      {marksFailed ? (
        <Text style={[text.p13, styles.marksFailed, { color: colors.muted }]} testID="cup-group-card-marks-failed">
          {GROUP_CARD_TEXT.marksFailed}
        </Text>
      ) : null}
      <SpecificValueSheet
        open={cell !== null && canWrite(cell)}
        title={cell ? `${cellName(cell)} · hull ${cell.hole}` : undefined}
        par={cell ? parOf(cell) : 4}
        onPick={(value) => {
          if (cell) void save(cell, value);
        }}
        onClear={() => {
          if (cell) void save(cell, null);
        }}
        onClose={() => setCell(null)}
      />
      <SyncSheet
        open={syncOpen}
        state={sync.state}
        refused={sync.refused}
        waiting={sync.waiting}
        people={people}
        scoredHoles={sync.scoredHoles}
        holes={holes.map((hole) => hole.holeNumber)}
        online={online}
        sunlight={false}
        onGoToHole={(hole) => {
          setSyncOpen(false);
          setOwnHalf(hole > 9 ? 'back' : 'front');
        }}
        onRetried={() => void sync.reload()}
        onClose={() => setSyncOpen(false)}
      />
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  scroll: { flexGrow: 1, paddingTop: 8, paddingHorizontal: 16 },
  hint: { marginTop: 6 },
  halves: { marginVertical: 12 },
  headRow: { flexDirection: 'row', alignItems: 'center', minHeight: 36 },
  row: { flexDirection: 'row', alignItems: 'center', minHeight: 44, borderTopWidth: 1 },
  holeCell: { width: 58, paddingLeft: 12 },
  headText: { ...interLine(12, 16), fontFamily: FONTS.sansSemiBold },
  holeText: { ...interLine(13, 18), fontFamily: FONTS.sans, fontVariant: ['tabular-nums'] },
  column: { flex: 1, textAlign: 'center' },
  cell: { minHeight: 44, alignItems: 'center', justifyContent: 'center' },
  box: { minWidth: 38, minHeight: 34, borderRadius: 9, borderWidth: 1.5, borderColor: 'transparent', alignItems: 'center', justifyContent: 'center' },
  teamBox: { alignSelf: 'stretch', marginHorizontal: 5 },
  value: { ...fraunces(600, 18, 24), fontVariant: ['tabular-nums'] },
  none: { ...interLine(15, 20), fontFamily: FONTS.sans },
  legend: { flexDirection: 'row', alignItems: 'center', gap: 10, marginTop: 12 },
  swatch: { width: 30, height: 26, borderRadius: 8, borderWidth: 1.5 },
  grow: { flex: 1 },
  marksFailed: { marginTop: 12 },
});
