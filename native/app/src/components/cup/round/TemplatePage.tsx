// #3174 (skjerm 1): malvalget. En mal er et ferdig oppsett, og stripene viser hva dere
// spiller på de 18 hullene. «Bygg selv» starter tomt.
import { StyleSheet, Text, View } from 'react-native';
import { ROUND_TEMPLATES } from '../../../../../../lib/cup/cupTemplates';
import { draftTotals, type DraftGame } from '../../../../../../lib/cup/roundDraft';
import { gamesByColumn } from '../../../../../../lib/cup/roundLayout';
import { formatMessage } from '../../../lib/kavalkadeCopy';
import { KIND_TEXT, ROUND_TEXT, matchCount, pointCount } from '../../../lib/roundSetupCopy';
import { useTheme } from '../../../theme';
import { Tap } from '../../Tap';
import { PageHead, PartStrip, PrimaryButton, RadioMark, text } from './parts';

/** Valget uten mal. */
export const BUILD_OWN = 'bygg-selv';

export function TemplatePage({
  chosen,
  onChoose,
  onNext,
}: {
  chosen: string;
  onChoose: (presetId: string) => void;
  onNext: () => void;
}) {
  const options = [
    ...ROUND_TEMPLATES,
    { presetId: BUILD_OWN, name: ROUND_TEXT.buildOwn, description: ROUND_TEXT.buildOwnDescription, games: [] },
  ];
  return (
    <>
      <PageHead title={ROUND_TEXT.templateTitle} sub={ROUND_TEXT.templateSub} />
      <View style={styles.list}>
        {options.map((option) => (
          <TemplateCard
            key={option.presetId}
            {...option}
            on={option.presetId === chosen}
            onPress={() => onChoose(option.presetId)}
          />
        ))}
      </View>
      <View style={styles.push}>
        <PrimaryButton label={ROUND_TEXT.next} onPress={onNext} testID="round-template-next" />
      </View>
    </>
  );
}

function TemplateCard({
  presetId,
  name,
  description,
  games,
  on,
  onPress,
}: {
  presetId: string;
  name: string;
  description: string;
  games: readonly DraftGame[];
  on: boolean;
  onPress: () => void;
}) {
  const { colors } = useTheme();
  const totals = draftTotals(games);
  return (
    <Tap
      accessibilityRole="button"
      accessibilityState={{ selected: on }}
      onPress={onPress}
      style={[
        styles.card,
        on
          ? { borderColor: colors.primary, borderWidth: 2, padding: 11, backgroundColor: colors.primarySoft }
          : { borderColor: colors.border, backgroundColor: colors.surface },
      ]}
      testID={`round-template-${presetId}`}
    >
      <View style={styles.head}>
        <View style={styles.grow}>
          <Text style={[text.t18, { color: colors.text }]}>{name}</Text>
          <Text style={[text.p13, { color: colors.muted }]}>{description}</Text>
        </View>
        <RadioMark on={on} />
      </View>
      {games.length > 0 ? (
        <>
          <View style={styles.strips}>
            {gamesByColumn(games).map((line) => (
              <PartStrip key={line[0].id} games={line} label={(game) => KIND_TEXT[game.kind].name} template />
            ))}
          </View>
          <Text style={[text.p12, styles.totals, { color: colors.muted }]}>
            {formatMessage(ROUND_TEXT.templateTotals, {
              matches: matchCount(totals.matches),
              points: pointCount(totals.points),
            })}
          </Text>
        </>
      ) : null}
    </Tap>
  );
}

const styles = StyleSheet.create({
  list: { marginTop: 14, gap: 8 },
  card: { borderWidth: 1, borderRadius: 14, padding: 12 },
  head: { flexDirection: 'row', gap: 10, alignItems: 'flex-start' },
  grow: { flex: 1, minWidth: 0 },
  strips: { marginTop: 10, gap: 3 },
  totals: { marginTop: 8 },
  push: { marginTop: 'auto', paddingTop: 16 },
});
