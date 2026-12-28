// #3199: arket med én liste å velge fra: bane, tee, minutter mellom ballene, og en
// annen spiller. Med `footer` velger et trykk bare raden, og knappen bekrefter.
import { useState, type ReactNode } from 'react';
import { StyleSheet, Text, TextInput, View } from 'react-native';
import { FONTS, interLine, useTheme } from '../../theme';
import { BottomSheet, Card, LinkButton, RadioMark, text } from '../cup/round/parts';
import { Tap } from '../Tap';
import { KNOCKOUT_TEXT, ROUND_2_TEXT } from '../../lib/knockoutCopy';
import { useStackedText } from '../../lib/useStackedText';

export type Choice = { id: string; title: string; right?: string };

export function ChoiceSheet({
  title,
  sub,
  choices,
  failed = false,
  onRetry,
  selected,
  onSelect,
  search,
  after,
  footer,
  onClose,
  testID,
}: {
  title: string;
  sub?: string;
  /** `null` mens lista hentes. */
  choices: readonly Choice[] | null;
  failed?: boolean;
  onRetry?: () => void;
  selected: string | null;
  onSelect: (id: string) => void;
  /** Teksten i søkefeltet. Utelatt: ingen søk. */
  search?: string;
  /** Under lista, og rett over knappen når den står der. */
  after?: ReactNode;
  /** Knappen som bekrefter valget. */
  footer?: ReactNode;
  onClose: () => void;
  testID: string;
}) {
  const { colors } = useTheme();
  // På stor skrift dekker knappen treffene mens du søker, så der kommer den med valget.
  const stacked = useStackedText();
  const showsFooter = footer !== undefined && (!stacked || selected !== null);
  const [query, setQuery] = useState('');
  const wanted = query.trim().toLocaleLowerCase('nb');
  const shown = choices?.filter((choice) => choice.title.toLocaleLowerCase('nb').includes(wanted)) ?? null;
  const note = failed ? ROUND_2_TEXT.listFailed : shown === null ? KNOCKOUT_TEXT.loadingList : shown.length === 0 ? ROUND_2_TEXT.noMatch : null;
  return (
    <BottomSheet
      title={title}
      onClose={onClose}
      footer={
        showsFooter ? (
          <View style={styles.footer} testID={`${testID}-footer`}>
            {stacked ? null : after}
            {footer}
          </View>
        ) : null
      }
      testID={testID}
    >
      {sub ? <Text style={[text.p13, styles.sub, { color: colors.muted }]}>{sub}</Text> : null}
      {search ? (
        <TextInput
          style={[styles.search, { backgroundColor: colors.surface, borderColor: colors.fieldBorder, color: colors.text }]}
          value={query}
          onChangeText={setQuery}
          placeholder={search}
          placeholderTextColor={colors.muted}
          accessibilityLabel={search}
          autoCorrect={false}
          testID={`${testID}-search`}
        />
      ) : null}
      {note ? (
        <Text style={[text.p14, styles.list, { color: colors.muted }]} testID={`${testID}-note`}>
          {note}
        </Text>
      ) : (
        <Card style={styles.list}>
          {shown?.map((choice, i) => {
            const on = choice.id === selected;
            return (
              <Tap
                key={choice.id}
                accessibilityRole="radio"
                accessibilityState={{ selected: on }}
                onPress={() => onSelect(choice.id)}
                style={[styles.row, i > 0 && { borderTopWidth: 1, borderTopColor: colors.divider }]}
                testID={`${testID}-${choice.id}`}
              >
                <RadioMark on={on} />
                <View style={styles.words}>
                  <Text style={[on ? text.b14 : text.p14, styles.title, { color: colors.text }]}>{choice.title}</Text>
                  {choice.right ? <Text style={[text.p13, { color: colors.muted }]}>{choice.right}</Text> : null}
                </View>
              </Tap>
            );
          })}
        </Card>
      )}
      {failed && onRetry ? <LinkButton label={KNOCKOUT_TEXT.retry} onPress={onRetry} testID={`${testID}-retry`} /> : null}
      {showsFooter && !stacked ? null : after}
    </BottomSheet>
  );
}

const styles = StyleSheet.create({
  sub: { marginTop: 2 },
  search: {
    ...interLine(15, 20),
    fontFamily: FONTS.sans,
    minHeight: 48,
    borderWidth: 1,
    borderRadius: 12,
    paddingHorizontal: 14,
    marginTop: 12,
  },
  list: { marginTop: 10 },
  footer: { marginTop: 14, gap: 6 },
  row: { minHeight: 48, paddingVertical: 7, paddingHorizontal: 12, flexDirection: 'row', alignItems: 'center', gap: 12 },
  words: { flex: 1, minWidth: 0, flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', alignContent: 'center', columnGap: 12 },
  title: { flexGrow: 1, flexShrink: 0, maxWidth: '100%' },
});
