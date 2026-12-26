// #3209: reglene for hele runden i Byttelag, under «Vis avanserte innstillinger» på «Klar?».
import { StyleSheet, Text, View } from 'react-native';
import {
  MIXED_ROUND_ALLOWANCE,
  MIXED_ROUND_SCORINGS,
  MIXED_ROUND_WITHDRAWALS,
  type MixedRoundAllowance,
  type MixedRoundConfig,
} from '../../../../../lib/games/mixedRound';
import { MIXED_SETUP_TEXT as TEXT } from '../../lib/mixedRoundSetupCopy';
import { useStackedText } from '../../lib/useStackedText';
import { useTheme } from '../../theme';
import { Label, Pills, Stepper, text } from '../cup/round/parts';
import { ChoiceCard } from './MixedRoundParts';

type Rules = Pick<MixedRoundConfig, 'scoring' | 'allowance' | 'withdrawal'>;

export function MixedRoundRules({ rules, onChange }: { rules: Rules; onChange: (change: Partial<Rules>) => void }) {
  const { colors } = useTheme();
  const stacked = useStackedText();
  const { scoring, allowance, withdrawal } = rules;
  const share = (key: keyof MixedRoundAllowance, label: string, testID: string) => (
    <View style={!stacked && styles.share}>
      <Text style={[text.p13, styles.shareLabel, { color: colors.muted }]}>{label}</Text>
      <Stepper
        label={label}
        value={allowance[key]}
        display={`${allowance[key]} %`}
        {...MIXED_ROUND_ALLOWANCE}
        step={5}
        onChange={(value) => onChange({ allowance: { ...allowance, [key]: value } })}
        testID={testID}
      />
    </View>
  );
  return (
    <View testID="mixed-rules">
      <Label>{TEXT.handicap}</Label>
      <Pills
        options={MIXED_ROUND_SCORINGS.map((value) => ({ value, label: TEXT.scoring[value], testID: `mixed-scoring-${value}` }))}
        value={scoring}
        onChange={(value) => onChange({ scoring: value })}
      />
      {scoring === 'net' ? (
        <View style={[styles.shares, stacked && styles.sharesStacked]} testID="mixed-shares">
          {share('best_ball', TEXT.shareBestBall, 'mixed-share-best-ball')}
          {share('own', TEXT.shareOwn, 'mixed-share-own')}
        </View>
      ) : null}
      <ChoiceCard
        label={TEXT.whenWithdrawn}
        options={MIXED_ROUND_WITHDRAWALS.map((value) => ({ value, ...TEXT.withdrawal[value] }))}
        value={withdrawal}
        onChange={(value) => onChange({ withdrawal: value })}
        testID="mixed-withdrawal"
      />
    </View>
  );
}

const styles = StyleSheet.create({
  // Den lengste etiketten går over to linjer: feltene står likevel på samme høyde.
  shares: { flexDirection: 'row', alignItems: 'flex-end', gap: 12, marginTop: 12 },
  sharesStacked: { flexDirection: 'column', alignItems: 'stretch' },
  share: { flex: 1, minWidth: 0 },
  shareLabel: { marginBottom: 6 },
});
