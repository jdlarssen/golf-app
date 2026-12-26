// #3209: «Oppsettet for runden»: en rad per del, i rekkefølgen dere spiller dem.
// Høyden på blokka følger antall hull. Hull uten spill har stiplet kant.
import { AccessibilityInfo, StyleSheet, Text, View } from 'react-native';
import type { MixedRoundPart } from '../../../../../lib/games/mixedRound';
import {
  draftFact,
  draftName,
  emptyStretches,
  shuffleTeams,
  type HoleStretch,
  type MixedRoundDraft,
} from '../../../../../lib/games/mixedRoundDraft';
import { WIZARD_TEXT } from '../../lib/formatPickCopy';
import { START_HOLE_NOTE } from '../../lib/formatSetupCopy';
import { MIXED_ROUND_TEXT } from '../../lib/mixedRoundCopy';
import {
  factText,
  holesTitle,
  MIXED_SETUP_TEXT as TEXT,
  pointsLine,
  progressText,
  SETUP_NAME,
  stretchText,
  whoText,
} from '../../lib/mixedRoundSetupCopy';
import { useStackedText } from '../../lib/useStackedText';
import { FONTS, interLine, useTheme } from '../../theme';
import { ChevronIcon, PlussIcon } from '../icons/Icons';
import { Tap } from '../Tap';
import { LinkButton, PrimaryButton, text } from '../cup/round/parts';
import { MixedRoundPage } from './MixedRoundParts';

export function MixedRoundStep({
  draft,
  names,
  onParts,
  onPart,
  onEmpty,
  onNext,
}: {
  draft: MixedRoundDraft;
  /** Plassene 1–4. */
  names: readonly string[];
  onParts: (parts: MixedRoundPart[]) => void;
  onPart: (part: MixedRoundPart) => void;
  onEmpty: (stretch: HoleStretch) => void;
  onNext: () => void;
}) {
  const { colors } = useTheme();
  const stacked = useStackedText();
  const empty = emptyStretches(draft);
  const ready = empty.length === 0;
  const name = draftName(draft);
  const own = draft.template === 'own';
  const fill = own ? TEXT.addPart : TEXT.pickGame;
  const fact = draftFact(draft);
  const rows = [
    ...draft.parts.map((part) => ({ part, stretch: part as HoleStretch })),
    ...empty.map((stretch) => ({ part: null, stretch })),
  ].sort((a, b) => a.stretch.from - b.stretch.from);
  const muted = { color: colors.muted };
  const hasTeams = draft.parts.some((part) => 'pairing' in part);

  return (
    <MixedRoundPage
      title={TEXT.setupTitle}
      footer={
        <>
          {ready ? null : (
            <Text style={[text.p13, styles.missing, muted]} testID="mixed-missing">
              {draft.template === 'nine_nine' && name === 'nine_nine' ? TEXT.bothNeedGame : TEXT.allNeedGame}
            </Text>
          )}
          <PrimaryButton label={WIZARD_TEXT.next} onPress={onNext} disabled={!ready} testID="mixed-next" />
        </>
      }
    >
      <View style={[styles.under, hasTeams && styles.underLink, stacked && styles.underStacked]}>
        <Text style={[text.p14, !stacked && styles.grow, muted]} testID="mixed-setup-name">
          {own && !ready ? progressText(draft.parts) : SETUP_NAME[name]}
        </Text>
        {hasTeams ? (
          <LinkButton
            label={TEXT.shuffle}
            onPress={() => {
              onParts(shuffleTeams(draft.parts));
              AccessibilityInfo.announceForAccessibility(TEXT.shuffled);
            }}
            testID="mixed-shuffle"
          />
        ) : null}
      </View>

      <View style={styles.rows}>
        {rows.map(({ part, stretch }) => (
          <View key={stretch.from} style={[styles.row, stacked && styles.rowStacked]}>
            {/* Hullene står også i navnet på blokka. */}
            <Text
              style={[text.t15, stacked ? null : styles.holes, muted]}
              accessibilityElementsHidden
              importantForAccessibility="no"
            >
              {stretchText(stretch)}
            </Text>
            <View style={!stacked && styles.grow}>
              {part ? (
                <Block part={part} who={whoText(part, names, draft.scoring)} onPress={() => onPart(part)} />
              ) : (
                <Tap
                  accessibilityRole="button"
                  accessibilityLabel={`${holesTitle(stretch)}. ${fill}`}
                  onPress={() => onEmpty(stretch)}
                  style={[styles.block, styles.empty, { minHeight: heightFor(stretch), borderColor: colors.fieldBorder }]}
                  testID={`mixed-empty-${stretch.from}`}
                >
                  <PlussIcon color={colors.primary} size={18} strokeWidth={2} />
                  <Text style={[styles.name, styles.shrink, { color: colors.primary }]}>{fill}</Text>
                </Tap>
              )}
            </View>
          </View>
        ))}
      </View>

      {ready ? (
        <View style={styles.notes} testID="mixed-notes">
          {fact ? <Text style={[text.p13, muted]}>{factText(fact)}</Text> : null}
          <Text style={[text.p13, muted]}>{START_HOLE_NOTE}</Text>
          <Text style={[text.p13, muted]}>{TEXT.pressToChange}</Text>
        </View>
      ) : null}
    </MixedRoundPage>
  );
}

const heightFor = ({ from, to }: HoleStretch) => 52 + (to - from) * 7;

function Block({ part, who, onPress }: { part: MixedRoundPart; who: string; onPress: () => void }) {
  const { colors } = useTheme();
  const ink = { color: colors.text };
  const game = MIXED_ROUND_TEXT.game[part.game];
  const points = pointsLine(part);
  return (
    <Tap
      accessibilityRole="button"
      accessibilityLabel={[holesTitle(part), game, who, points].filter(Boolean).join('. ')}
      onPress={onPress}
      style={[
        styles.block,
        { minHeight: heightFor(part) },
        part.game === 'all'
          ? { backgroundColor: colors.surface, borderWidth: 1.5, borderColor: colors.accentText }
          : { backgroundColor: colors.chosenFill },
      ]}
      testID={`mixed-part-${part.from}`}
    >
      <View style={styles.grow}>
        <Text style={[styles.name, ink]}>{game}</Text>
        <Text style={[text.p12, ink]}>{who}</Text>
        {points ? <Text style={[text.p12, styles.semi, ink]}>{points}</Text> : null}
      </View>
      <ChevronIcon direction="right" color={colors.primary} size={18} strokeWidth={2} />
    </Tap>
  );
}

const styles = StyleSheet.create({
  under: { flexDirection: 'row', alignItems: 'center', gap: 12, marginTop: 4, marginBottom: 14 },
  // Lenka er 44 høy og har luften i seg.
  underLink: { marginTop: 2, marginBottom: 4 },
  underStacked: { flexDirection: 'column', alignItems: 'flex-start', gap: 0 },
  rows: { gap: 4 },
  row: { flexDirection: 'row', gap: 6 },
  rowStacked: { flexDirection: 'column', gap: 2, marginBottom: 6 },
  holes: { width: 50, paddingTop: 9 },
  grow: { flex: 1, minWidth: 0 },
  shrink: { flexShrink: 1 },
  block: { borderRadius: 12, paddingVertical: 8, paddingHorizontal: 12, flexDirection: 'row', alignItems: 'center', gap: 10 },
  empty: { borderWidth: 1.5, borderStyle: 'dashed', justifyContent: 'center' },
  name: { ...interLine(15, 20, { multiline: true }), fontFamily: FONTS.sansSemiBold },
  semi: { fontFamily: FONTS.sansSemiBold },
  notes: { marginTop: 12, gap: 4 },
  missing: { textAlign: 'center', marginBottom: 10 },
});
