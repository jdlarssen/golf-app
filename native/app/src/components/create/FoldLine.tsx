// native/app/src/components/create/FoldLine.tsx
// #3097 tillegg 5: en sammenfoldet linje i kortet «Bane og tidspunkt»
// (`Nyttspill-3-bane`). Etikett over, så et felt på 50 pt med verdien og en pil,
// og et trykk åpner linja på stedet: innholdet står under feltet.
//
// Tegningens mål: etikett 13 halvfet, felt 50 høyt med 12 i hjørnene, 14 inni,
// 16 pt tekst, pil 16. Uten pil og dempet (`disabled`) er linja ikke til å velge
// ennå («Velg bane først»).
import type { ReactNode } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { Tap } from '../Tap';
import { ChevronIcon } from '../icons/Icons';
import { FONTS, interLine, useTheme } from '../../theme';
import { LineText } from '../LineText';

export function FoldLine({
  label,
  testID,
  valueTestID,
  valueText,
  placeholder = false,
  danger = false,
  disabled = false,
  open,
  onToggle,
  lead,
  accessibilityLabel,
  children,
}: {
  label: string;
  /** Trykkflaten. Innholdet får `${testID}-body`. */
  testID: string;
  /** Teksten med verdien, for tester og skjermleser. */
  valueTestID?: string;
  valueText: string;
  /** Ingenting valgt ennå: verdien står dempet. */
  placeholder?: boolean;
  /** Verdien er ugyldig (en tee-off som har passert): rød. */
  danger?: boolean;
  /** Ikke til å åpne ennå: dempet, uten pil. */
  disabled?: boolean;
  open: boolean;
  onToggle: () => void;
  /** Foran verdien: tee-prikken eller kalenderen. */
  lead?: ReactNode;
  /** Skjermleserens tekst når den skal si noe annet enn «etikett, verdi». */
  accessibilityLabel?: string;
  /** Det som står under feltet når linja er åpen. */
  children?: ReactNode;
}) {
  const { colors, ui } = useTheme();
  return (
    <View style={[styles.line, disabled && styles.disabled]}>
      <Text style={[styles.label, { color: colors.text }]}>{label}</Text>
      <Tap
        testID={testID}
        accessibilityRole="button"
        accessibilityLabel={accessibilityLabel ?? `${label}, ${valueText}`}
        accessibilityState={{ expanded: disabled ? undefined : open, disabled }}
        disabled={disabled}
        onPress={onToggle}
        style={[styles.field, { backgroundColor: colors.surface, borderColor: colors.fieldBorder }]}
      >
        {lead}
        <LineText
          testID={valueTestID}
          style={[
            ui.body,
            styles.value,
            { color: danger ? colors.danger : placeholder ? colors.muted : colors.text },
          ]}
        >
          {valueText}
        </LineText>
        {disabled ? null : (
          <ChevronIcon color={colors.muted} size={16} direction={open ? 'up' : 'down'} testID={`${testID}-arrow`} />
        )}
      </Tap>
      {open && children ? (
        <View style={styles.body} testID={`${testID}-body`}>
          {children}
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  line: { gap: 6 },
  // Tegningens 55 % på «Velg bane først».
  disabled: { opacity: 0.55 },
  label: { ...interLine(13, 16), fontFamily: FONTS.sansSemiBold },
  field: {
    minHeight: 50,
    borderRadius: 12,
    borderWidth: 1,
    paddingHorizontal: 14,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  value: { flex: 1 },
  body: { gap: 8, paddingTop: 2 },
});
