// native/app/src/components/create/SegmentedControl.tsx
// #3097 tillegg 5: to (eller flere) like brede valg på én rad: Nå / Senere og
// I dag / Annen dag. Valgt og ikke valgt har samme skriftstørrelse, samme høyde
// og samme ramme; bare fargen og vekten skifter. Det gamle `Chips` tegnet det
// valgte i 16 pt og det andre i 14, så «Senere» og «Annen dag» ble større.
import { StyleSheet, Text, View } from 'react-native';
import { Tap } from '../Tap';
import { FONTS, TAP, interLine, useTheme } from '../../theme';

export interface SegmentOption<T extends string> {
  value: T;
  label: string;
  testID: string;
}

export function SegmentedControl<T extends string>({
  options,
  value,
  onChange,
  testID,
}: {
  options: readonly SegmentOption<T>[];
  value: T;
  onChange: (value: T) => void;
  testID?: string;
}) {
  const { colors } = useTheme();
  return (
    <View style={styles.row} testID={testID}>
      {options.map((option) => {
        const active = option.value === value;
        return (
          <Tap
            key={option.testID}
            testID={option.testID}
            accessibilityRole="button"
            accessibilityState={{ selected: active }}
            onPress={() => onChange(option.value)}
            style={[
              styles.segment,
              active
                ? { backgroundColor: colors.primarySoft, borderColor: colors.primary }
                : { backgroundColor: colors.bg, borderColor: colors.border },
            ]}
          >
            <Text
              style={[
                styles.text,
                { color: colors.text, fontFamily: active ? FONTS.sansSemiBold : FONTS.sansMedium },
              ]}
            >
              {option.label}
            </Text>
          </Tap>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', gap: 8 },
  segment: {
    flex: 1,
    minHeight: TAP,
    borderRadius: 999,
    borderWidth: 1,
    paddingHorizontal: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  text: { ...interLine(15, 18) },
});
