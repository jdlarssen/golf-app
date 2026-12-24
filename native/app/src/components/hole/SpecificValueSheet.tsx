// #2252: «Annet»-arket på skinna, appens motstykke til webbens
// `components/hole/SpecificValueSheet.tsx` (#2251).
//
// Hele det lovlige spennet i ett rutenett (1 til `MAX_STROKES`), så et
// kollapshull er ett trykk og ikke sju på stepperen. X fjerner scoren. I
// stableford-familien står «Stryk» under rutenettet: netto dobbel bogey.
// Kalleren skriver etiketten, så arket regner ingenting.
//
// Ingen animasjon, som på web: arket står der med en gang og forsvinner med en
// gang.
//
// Bakgrunnen og arket er søsken, ikke forelder og barn. En Pressable er
// tilgjengelig som standard, og på iOS gjør det alt inni til ÉTT element for
// VoiceOver. Lå knappene inni bakgrunnen, hørte en skjermleser bare «Lukk».
import { Modal, StyleSheet, Text, View } from 'react-native';
import { Tap } from '../Tap';
import { useWindowInsets } from '../windowInsets';
import { MAX_STROKES } from '../../../../../lib/scorecard/strokeEntry';
import { FONTS, fraunces, sheetGrabber, sheetScrim, useTheme } from '../../theme';
import { HOLE_TEXT_CAP } from './holeTextCap';

export type SpecificValueSheetProps = {
  open: boolean;
  par: number;
  onPick: (value: number) => void;
  onClear: () => void;
  onClose: () => void;
  /** «Stryk» i stableford-familien: verdien og etiketten. */
  strike?: { value: number; label: string };
  /** Hvem og hvilket hull, der siden bak ikke sier det (#3174). */
  title?: string;
};

const VALUES: number[] = Array.from({ length: MAX_STROKES }, (_, i) => i + 1);

export function SpecificValueSheet({
  open,
  par,
  onPick,
  onClear,
  onClose,
  strike,
  title = 'Spesifikk score',
}: SpecificValueSheetProps) {
  const { colors, hole, scheme, ui } = useTheme();
  // #1954 D3: en Modal i bunnen går under navigasjonslinja med kant til kant.
  // Arkets luft står over linja, som WinnerSheet og RejectSheet.
  const insets = useWindowInsets();
  if (!open) return null;

  const cell = [
    styles.cell,
    { borderWidth: hole.borderW, borderColor: colors.border, backgroundColor: colors.bg },
  ];
  const cellText = [styles.cellText, { color: colors.text }];

  return (
    <Modal transparent visible animationType="none" onRequestClose={onClose}>
      <View
        style={[styles.backdrop, { backgroundColor: sheetScrim(colors, scheme) }]}
        testID="specific-value-modal"
        // VoiceOver holdes inne i arket, og «tilbake»-bevegelsen (to fingre i
        // Z) lukker det, uansett om fokus står på «Lukk» eller en knapp.
        // `accessibilityViewIsModal` gjør også at knappene ligger rett under
        // denne visningen i det native treet, så bevegelsen når dem. Fjernes
        // den, må `collapsable={false}` inn i stedet.
        accessibilityViewIsModal
        onAccessibilityEscape={onClose}
      >
        <Tap
          feedback="none"
          style={StyleSheet.absoluteFill}
          onPress={onClose}
          // Et dobbelttrykk med VoiceOver trykker ellers midt på bakgrunnen,
          // og der ligger arket på en liten telefon.
          onAccessibilityTap={onClose}
          testID="specific-value-backdrop"
          accessibilityRole="button"
          accessibilityLabel="Lukk"
        />
        <View
          style={[styles.sheet, { backgroundColor: colors.surface, paddingBottom: SHEET_BOTTOM + insets.bottom }]}
          testID="specific-value-sheet"
        >
          <View style={[styles.handle, { backgroundColor: sheetGrabber(scheme) }]} />
          <Text maxFontSizeMultiplier={HOLE_TEXT_CAP} style={[ui.kicker, styles.kicker]} accessibilityRole="header">
            {title}
          </Text>
          <View style={styles.grid}>
            {VALUES.map((v) => (
              <Tap
                key={v}
                onPress={() => {
                  onPick(v);
                  onClose();
                }}
                // Par-knappen er ankeret øyet finner i et rutenett på 16.
                style={[cell, v === par && { borderColor: colors.primary }]}
                testID={`specific-value-${v}`}
                accessibilityRole="button"
                accessibilityLabel={`Sett score til ${v}`}
              >
                <Text maxFontSizeMultiplier={HOLE_TEXT_CAP} style={cellText}>{v}</Text>
              </Tap>
            ))}
            <Tap
              onPress={() => {
                onClear();
                onClose();
              }}
              style={cell}
              testID="specific-value-clear"
              accessibilityRole="button"
              accessibilityLabel="Fjern score"
            >
              <Text maxFontSizeMultiplier={HOLE_TEXT_CAP} style={cellText}>X</Text>
            </Tap>
          </View>
          {strike ? (
            <Tap
              onPress={() => {
                onPick(strike.value);
                onClose();
              }}
              style={[cell, styles.strike]}
              testID="specific-value-strike"
              accessibilityRole="button"
            >
              <Text maxFontSizeMultiplier={HOLE_TEXT_CAP} style={[styles.strikeText, { color: colors.text }]}>{strike.label}</Text>
            </Tap>
          ) : null}
          <Text maxFontSizeMultiplier={HOLE_TEXT_CAP} style={[styles.caption, { color: colors.muted }]}>
            Trykk for å sette. X fjerner.
          </Text>
        </View>
      </View>
    </Modal>
  );
}

/** Luften under arket, over systemlinja (`paddingBottom` settes i komponenten). */
const SHEET_BOTTOM = 36;

const styles = StyleSheet.create({
  // Hinnen og grep-streken er appens felles arkverdier (#2700), så «Annet»
  // mørkner bak arket som de andre arkene, også i klubbhus-natt.
  backdrop: {
    flex: 1,
    justifyContent: 'flex-end',
  },
  sheet: {
    borderTopLeftRadius: 18,
    borderTopRightRadius: 18,
    paddingTop: 20,
    paddingHorizontal: 18,
  },
  handle: { width: 36, height: 4, borderRadius: 2, alignSelf: 'center', marginBottom: 16 },
  // Designets kicker (10 pt, 0,2em) som resten av appen; bare luften under er egen.
  kicker: { marginBottom: 14 },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  // Fire i bredden.
  cell: {
    flexBasis: '22%',
    flexGrow: 1,
    minHeight: 52,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  cellText: { ...fraunces(600, 22), fontVariant: ['tabular-nums'] },
  strike: { flexBasis: 'auto', marginTop: 8 },
  strikeText: { fontSize: 16, fontFamily: FONTS.sansSemiBold, fontVariant: ['tabular-nums'] },
  caption: { fontSize: 12, fontFamily: FONTS.sans, textAlign: 'center', marginTop: 14 },
});
