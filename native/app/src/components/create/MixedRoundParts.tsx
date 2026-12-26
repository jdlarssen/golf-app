// #3209: rammen rundt en side i oppsettet av Byttelag, og kortet med valg.
import type { ReactNode } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { TAP, useTheme } from '../../theme';
import { Tap } from '../Tap';
import { Card, Label, PageHead, RadioMark, text } from '../cup/round/parts';

/**
 * Siden står 16 fra kanten, og `footer` nederst: rulleflaten har `flexGrow: 1`,
 * så siden fyller høyden når innholdet er kort.
 */
export function MixedRoundPage({
  title,
  sub,
  children,
  footer,
}: {
  title: string;
  sub?: string;
  children: ReactNode;
  footer?: ReactNode;
}) {
  return (
    <View style={styles.page} testID="mixed-page">
      <PageHead title={title} sub={sub} />
      {children}
      {footer ? <View style={styles.footer}>{footer}</View> : null}
    </View>
  );
}

/** Ett valg av flere, med etiketten over. Raden er hele trykkflaten. */
export function ChoiceCard<T extends string>({
  label,
  options,
  value,
  onChange,
  testID,
}: {
  label: string;
  options: readonly { value: T; label: string; hint?: string }[];
  value: T;
  onChange: (value: T) => void;
  testID: string;
}) {
  const { colors } = useTheme();
  return (
    <View accessibilityRole="radiogroup" accessibilityLabel={label} testID={testID}>
      <Label>{label}</Label>
      <Card>
        {options.map((option, i) => {
          const on = option.value === value;
          return (
            <Tap
              key={option.value}
              accessibilityRole="radio"
              accessibilityState={{ checked: on }}
              onPress={() => onChange(option.value)}
              style={[styles.option, i > 0 && [styles.ruled, { borderTopColor: colors.divider }]]}
              testID={`${testID}-${option.value}`}
            >
              <RadioMark on={on} />
              <View style={styles.grow}>
                <Text style={[on ? text.b14 : text.p14, { color: colors.text }]}>{option.label}</Text>
                {option.hint ? <Text style={[text.p13, { color: colors.muted }]}>{option.hint}</Text> : null}
              </View>
            </Tap>
          );
        })}
      </Card>
    </View>
  );
}

const styles = StyleSheet.create({
  // Tittelen står 14 under stripen, som i de andre stegene (skjermen har 20 øverst).
  page: { flexGrow: 1, marginHorizontal: -4, marginTop: -6 },
  footer: { marginTop: 'auto', paddingTop: 16 },
  option: { minHeight: Math.max(50, TAP), flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 7, paddingHorizontal: 12 },
  ruled: { borderTopWidth: 1 },
  grow: { flex: 1, minWidth: 0 },
});
