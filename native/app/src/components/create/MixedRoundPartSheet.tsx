// #3209: valgene for én del av Byttelag, likt i alle oppsett. Bare valgene som gjelder
// for spillet og hullene, står her (`tieChoices`, og poeng samlet fra to hull).
import { StyleSheet, Text, View } from 'react-native';
import { FOUR_SEAT_PAIRINGS } from '../../../../../lib/games/fourSeats';
import type { MixedRoundPart, MixedRoundScoring } from '../../../../../lib/games/mixedRound';
import { tieChoices, type MixedRoundPartChange } from '../../../../../lib/games/mixedRoundDraft';
import { MIXED_ROUND_TEXT } from '../../lib/mixedRoundCopy';
import {
  holesTitle,
  MIXED_SETUP_TEXT as TEXT,
  pointsLabel,
  stretchText,
  tieText,
  wholePartText,
  whoText,
} from '../../lib/mixedRoundSetupCopy';
import { useTheme } from '../../theme';
import { ChevronIcon } from '../icons/Icons';
import { Tap } from '../Tap';
import { Card, Label, PrimaryButton, Stepper, text } from '../cup/round/parts';
import { ChoiceCard, MixedRoundPage } from './MixedRoundParts';

export function MixedRoundPartSheet({
  part,
  names,
  scoring,
  onChange,
  onGame,
  onHoles,
  onSave,
}: {
  part: MixedRoundPart;
  /** Plassene 1–4. */
  names: readonly string[];
  scoring: MixedRoundScoring;
  onChange: (change: MixedRoundPartChange) => void;
  onGame: () => void;
  onHoles: () => void;
  onSave: () => void;
}) {
  const { colors } = useTheme();
  const team = part.game === 'best_ball';
  const ties = tieChoices(part);
  return (
    <MixedRoundPage
      title={holesTitle(part)}
      footer={<PrimaryButton label={TEXT.save} onPress={onSave} testID="mixed-save" />}
    >
      <Card style={styles.rows}>
        <ValueRow label={TEXT.game} value={MIXED_ROUND_TEXT.game[part.game]} onPress={onGame} testID="mixed-row-game" />
        <View style={[styles.ruled, { borderTopColor: colors.divider }]}>
          <ValueRow label={TEXT.holes} value={stretchText(part)} onPress={onHoles} testID="mixed-row-holes" />
        </View>
      </Card>

      {'pairing' in part ? (
        <ChoiceCard
          label={team ? TEXT.whoTogether : TEXT.whoMeets}
          options={FOUR_SEAT_PAIRINGS.map((pairing) => ({
            value: pairing,
            label: whoText({ ...part, pairing }, names, scoring),
          }))}
          value={part.pairing}
          onChange={(pairing) => onChange({ pairing })}
          testID="mixed-pairing"
        />
      ) : null}

      {part.to > part.from ? (
        <ChoiceCard
          label={TEXT.whenPoints}
          options={[
            {
              value: 'hole',
              label: TEXT.everyHole,
              hint: team ? TEXT.everyHoleTeam : scoring === 'net' ? TEXT.everyHoleNet : TEXT.everyHoleGross,
            },
            { value: 'part', label: wholePartText(part), hint: team ? TEXT.wholePartTeam : TEXT.wholePartOwn },
          ]}
          value={part.per}
          onChange={(per) => onChange({ per })}
          testID="mixed-per"
        />
      ) : null}
      {team && part.per === 'part' ? (
        <Text style={[text.p13, styles.note, { color: colors.muted }]}>{TEXT.teamLevel}</Text>
      ) : null}

      {'tie' in part ? (
        <ChoiceCard
          label={TEXT.whenLevel}
          options={ties.map((tie) => ({ value: tie, ...tieText(tie, part) }))}
          value={part.tie}
          onChange={(tie) => onChange({ tie })}
          testID="mixed-tie"
        />
      ) : null}

      <Label>{pointsLabel(part)}</Label>
      <Stepper
        label={pointsLabel(part)}
        value={part.points}
        display={`${part.points}`}
        min={1}
        max={5}
        step={1}
        onChange={(points) => onChange({ points })}
        testID="mixed-points"
      />
    </MixedRoundPage>
  );
}

function ValueRow({ label, value, onPress, testID }: { label: string; value: string; onPress: () => void; testID: string }) {
  const { colors } = useTheme();
  return (
    <Tap accessibilityRole="button" accessibilityLabel={`${label}: ${value}`} onPress={onPress} style={styles.row} testID={testID}>
      <Text style={[text.p14, styles.grow, { color: colors.muted }]}>{label}</Text>
      <Text style={[text.b14, styles.value, { color: colors.text }]}>{value}</Text>
      <View style={styles.icon}>
        <ChevronIcon direction="right" color={colors.primary} size={18} strokeWidth={2} />
      </View>
    </Tap>
  );
}

const styles = StyleSheet.create({
  rows: { marginTop: 10 },
  row: { minHeight: 48, paddingVertical: 6, paddingHorizontal: 12, flexDirection: 'row', alignItems: 'center', gap: 10 },
  ruled: { borderTopWidth: 1 },
  grow: { flexGrow: 1 },
  value: { flexShrink: 1, textAlign: 'right' },
  icon: { marginLeft: 8 },
  note: { marginTop: 8 },
});
