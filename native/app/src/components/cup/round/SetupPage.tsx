// #3174 (skjerm 2, forslag E): oppsettet for runden, og arket «Legg til spill».
import { StyleSheet, Text, View } from 'react-native';
import { draftTotals, type DraftGame, type DraftKind } from '../../../../../../lib/cup/roundDraft';
import { formatMessage } from '../../../lib/kavalkadeCopy';
import { KIND_TEXT, ROUND_TEXT, TEAM_BALL_KINDS, matchCount, pointCount } from '../../../lib/roundSetupCopy';
import { FONTS, interLine, useTheme } from '../../../theme';
import { PlussIcon } from '../../icons/Icons';
import { Tap } from '../../Tap';
import { RoundCalendar } from './RoundCalendar';
import { BottomSheet, Card, DoorRow, PageHead, PrimaryButton, SectionLabel, WORD_CAP, text } from './parts';

export function SetupPage({
  subtitle,
  games,
  fresh,
  pairingSub,
  awardsSub,
  notes,
  error,
  saveLabel,
  blocked,
  busy,
  onAdd,
  onOpenGame,
  onPairing,
  onAwards,
  onSave,
}: {
  subtitle: string;
  games: readonly DraftGame[];
  fresh: string | null;
  pairingSub: string;
  awardsSub: string;
  /** Det arrangøren må vite om gruppene, og taket for en personlig cup. */
  notes: readonly { id: string; text: string }[];
  error: string | null;
  saveLabel: string;
  blocked: boolean;
  busy: boolean;
  onAdd: () => void;
  onOpenGame: (gameId: string) => void;
  onPairing: () => void;
  onAwards: () => void;
  onSave: () => void;
}) {
  const { colors } = useTheme();
  const totals = draftTotals(games);
  return (
    <>
      <PageHead title={ROUND_TEXT.setupTitle} sub={subtitle} />
      <Tap
        accessibilityRole="button"
        disabled={busy}
        onPress={onAdd}
        style={[styles.add, { borderColor: colors.fieldBorder }]}
        testID="round-add-game"
      >
        <PlussIcon color={colors.primary} size={18} strokeWidth={2} />
        <Text style={[styles.addText, { color: colors.primary }]} maxFontSizeMultiplier={WORD_CAP}>
          {ROUND_TEXT.addGame}
        </Text>
      </Tap>
      {games.length > 0 ? (
        <RoundCalendar games={games} fresh={fresh} onOpen={(id) => (busy ? undefined : onOpenGame(id))} />
      ) : (
        <Text style={[text.p14, styles.empty, { color: colors.muted }]} testID="round-empty">
          {ROUND_TEXT.empty}
        </Text>
      )}
      <Card style={styles.doors}>
        <DoorRow title={ROUND_TEXT.pairing} sub={pairingSub} onPress={onPairing} testID="round-open-pairing" />
        <DoorRow title={ROUND_TEXT.awards} sub={awardsSub} ruled onPress={onAwards} testID="round-open-awards" />
      </Card>
      {notes.map((note) => (
        <Text key={note.id} style={[text.p13, styles.note, { color: colors.warningText }]} testID={`round-note-${note.id}`}>
          {note.text}
        </Text>
      ))}
      <View style={styles.push}>
        {error ? (
          <Text
            style={[text.p13, styles.error, { color: colors.danger }]}
            accessibilityLiveRegion="polite"
            testID="round-error"
          >
            {error}
          </Text>
        ) : null}
        {games.length > 0 ? (
          <Text style={[text.p13, styles.totals, { color: colors.muted }]} testID="round-totals">
            {formatMessage(ROUND_TEXT.totals, { matches: matchCount(totals.matches), points: pointCount(totals.points) })}
          </Text>
        ) : null}
        <PrimaryButton label={saveLabel} onPress={onSave} disabled={blocked} busy={busy} testID="round-save" />
      </View>
    </>
  );
}

const KINDS: readonly DraftKind[] = ['singles', 'bestBall'];

export function AddGameSheet({ onPick, onClose }: { onPick: (kind: DraftKind) => void; onClose: () => void }) {
  const { colors } = useTheme();
  return (
    <BottomSheet title={ROUND_TEXT.templateTitle} onClose={onClose} testID="round-add-sheet">
      <SectionLabel>{ROUND_TEXT.ownBall}</SectionLabel>
      <Card>
        {KINDS.map((kind, i) => (
          <DoorRow
            key={kind}
            serif
            title={KIND_TEXT[kind].name}
            sub={KIND_TEXT[kind].short}
            ruled={i > 0}
            onPress={() => onPick(kind)}
            testID={`round-add-${kind}`}
          />
        ))}
      </Card>
      <SectionLabel>{ROUND_TEXT.teamBall}</SectionLabel>
      <Card>
        {TEAM_BALL_KINDS.map((kind, i) => (
          <DoorRow
            key={kind.id}
            serif
            disabled
            title={kind.name}
            sub={kind.short}
            ruled={i > 0}
            testID={`round-add-${kind.id}`}
          />
        ))}
      </Card>
      <Text style={[text.p13, styles.later, { color: colors.muted }]}>{ROUND_TEXT.teamBallLater}</Text>
    </BottomSheet>
  );
}

const styles = StyleSheet.create({
  add: {
    minHeight: 48,
    borderWidth: 1.5,
    borderStyle: 'dashed',
    borderRadius: 14,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    marginVertical: 12,
  },
  addText: { ...interLine(15, 20, { multiline: true }), fontFamily: FONTS.sansSemiBold },
  empty: { textAlign: 'center', paddingVertical: 24 },
  doors: { marginTop: 14 },
  note: { marginTop: 10 },
  push: { marginTop: 'auto', paddingTop: 16 },
  error: { marginBottom: 10 },
  totals: { textAlign: 'center', marginBottom: 10 },
  later: { marginTop: 10 },
});
