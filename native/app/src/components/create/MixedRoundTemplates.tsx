// #3209: «Velg oppsett», den første siden i oppsettet av Byttelag. Hvert kort viser
// hvor bytta kommer, som en stripe over de 18 hullene.
import { StyleSheet, Text, View } from 'react-native';
import {
  draftForTemplate,
  emptyStretches,
  type HoleStretch,
  type MixedRoundTemplate,
} from '../../../../../lib/games/mixedRoundDraft';
import { WIZARD_TEXT } from '../../lib/formatPickCopy';
import { MIXED_SETUP_TEXT as TEXT, SETUP_NAME, stretchText } from '../../lib/mixedRoundSetupCopy';
import { FONTS, interLine, useTheme } from '../../theme';
import { Tap } from '../Tap';
import { PrimaryButton, RadioMark, text } from '../cup/round/parts';
import { MixedRoundPage } from './MixedRoundParts';

const CARDS = ['nine_nine', 'six_six_six', 'three_by_six'] as const satisfies readonly MixedRoundTemplate[];

export function MixedRoundTemplates({
  chosen,
  onChoose,
  onNext,
}: {
  chosen: MixedRoundTemplate;
  onChoose: (template: MixedRoundTemplate) => void;
  onNext: () => void;
}) {
  const { colors } = useTheme();
  return (
    <MixedRoundPage
      title={TEXT.templatesTitle}
      sub={TEXT.templatesSub}
      footer={<PrimaryButton label={WIZARD_TEXT.next} onPress={onNext} testID="mixed-next" />}
    >
      <View accessibilityRole="radiogroup" accessibilityLabel={TEXT.templatesTitle}>
        {CARDS.map((template) => {
          const on = template === chosen;
          return (
            <Tap
              key={template}
              accessibilityRole="radio"
              accessibilityState={{ checked: on }}
              onPress={() => onChoose(template)}
              style={[
                styles.card,
                on
                  ? { backgroundColor: colors.chosenFill, borderColor: colors.primary, borderWidth: 2, padding: 11 }
                  : { backgroundColor: colors.surface, borderColor: colors.border },
              ]}
              testID={`mixed-template-${template}`}
            >
              <View style={styles.head}>
                <View style={styles.grow}>
                  <Text style={[text.t18, { color: colors.text }]}>{SETUP_NAME[template]}</Text>
                  {/* På den valgte flaten er den dempede fargen for svak. */}
                  <Text style={[text.p13, { color: on ? colors.text : colors.muted }]}>{TEXT.templateLine[template]}</Text>
                </View>
                <RadioMark on={on} />
              </View>
              <Strip template={template} on={on} />
            </Tap>
          );
        })}
      </View>
    </MixedRoundPage>
  );
}

/** Pynt for øyet: navnet og linja sier det samme til skjermleseren. */
function Strip({ template, on }: { template: MixedRoundTemplate; on: boolean }) {
  const { colors } = useTheme();
  const draft = draftForTemplate(template);
  const cells: (HoleStretch & { all: boolean })[] = [
    ...draft.parts.map(({ from, to, game }) => ({ from, to, all: game === 'all' })),
    ...emptyStretches(draft).map((stretch) => ({ ...stretch, all: false })),
  ];
  return (
    <View style={styles.strip} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      {cells.map((cell) => (
        <View key={cell.from} style={{ flex: cell.to - cell.from + 1 }}>
          <View
            style={[
              styles.bar,
              cell.all
                ? { backgroundColor: colors.surface, borderWidth: 1.5, borderColor: colors.accentText }
                : { backgroundColor: on ? colors.primary : colors.chosenFill },
            ]}
          >
            <Text
              style={[styles.barText, { color: on && !cell.all ? colors.onPrimary : colors.text }]}
              numberOfLines={1}
              adjustsFontSizeToFit
              minimumFontScale={0.4}
            >
              {stretchText(cell)}
            </Text>
          </View>
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  card: { borderWidth: 1, borderRadius: 14, padding: 12, marginTop: 10 },
  head: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  grow: { flex: 1, minWidth: 0 },
  strip: { flexDirection: 'row', gap: 2, marginTop: 10 },
  bar: { flexGrow: 1, minHeight: 26, borderRadius: 6, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 2 },
  barText: { ...interLine(12, 16), fontFamily: FONTS.sansSemiBold },
});
