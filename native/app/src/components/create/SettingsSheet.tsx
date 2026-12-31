// native/app/src/components/create/SettingsSheet.tsx
// #3097 PR 2: bunn-arket «Endre» åpner på «Klar?», som nettets `BottomSheet`
// og tegningen `Nyttspill-forslag-ark`: håndtak, tittel, bare radens felt, og
// «Ferdig» nederst. Feltene skriver rett i utkastet, så «Ferdig», krysset og
// et trykk utenfor lukker arket likt.
//
// Arket ruller selv når feltene er høyere enn skjermen (premiebordet). Et ark
// som åpner et annet (hullvalget i sideturneringen) legger det inne i dette
// vinduet, så det står øverst.
//
// #3097 PR 4: et ark som sender noe («Legg til tee») bytter «Ferdig» med sin
// egen knapp (`action`). Krysset og et trykk utenfor lukker fortsatt.
//
// Tastaturet: `padding` på begge plattformer, som `RejectSheet` og `HandicapSheet`
// (en `Modal` med edge-to-edge på Android endrer ikke vinduets størrelse, så uten
// `padding` lå feltene og «Legg til tee-en» under tastaturet).
import type { ReactNode } from 'react';
import { KeyboardAvoidingView, Modal, ScrollView, StyleSheet, Text, View } from 'react-native';
import { KEYBOARD_TAP_PROPS } from '../KeyboardInset';
import { useWindowInsets } from '../windowInsets';
import { SETTINGS_TEXT } from '../../lib/readyCopy';
import { fraunces, interLine, FONTS, PILL, sheetScrim, TAP, useTheme } from '../../theme';
import { LukkIcon } from '../icons/Icons';
import { Tap } from '../Tap';

export function SettingsSheet({
  open,
  title,
  onClose,
  testID,
  children,
  action,
}: {
  open: boolean;
  title: string;
  onClose: () => void;
  testID: string;
  children: ReactNode;
  /** Knappen nederst i stedet for «Ferdig». */
  action?: { label: string; onPress: () => void; disabled?: boolean };
}) {
  const { colors, scheme } = useTheme();
  // #3101: the window's inset, not the stack's (0 under the bottom menu).
  const insets = useWindowInsets();
  if (!open) return null;
  return (
    <Modal transparent visible animationType="slide" onRequestClose={onClose}>
      <KeyboardAvoidingView
        style={styles.fill}
        behavior="padding"
        testID={testID}
      >
        <Tap
          feedback="none"
          style={[StyleSheet.absoluteFill, { backgroundColor: sheetScrim(colors, scheme) }]}
          onPress={onClose}
          accessible={false}
          testID={`${testID}-scrim`}
        />
        <View
          style={[styles.sheet, { backgroundColor: colors.bg, paddingBottom: 24 + insets.bottom }]}
          accessibilityViewIsModal
          onAccessibilityEscape={onClose}
        >
          <View style={[styles.handle, { backgroundColor: colors.border }]} />
          <View style={styles.head}>
            <Text style={[styles.title, { color: colors.text }]} accessibilityRole="header">
              {title}
            </Text>
            <Tap
              onPress={onClose}
              style={[styles.close, { backgroundColor: colors.surface2 }]}
              accessibilityRole="button"
              accessibilityLabel={SETTINGS_TEXT.close}
              testID={`${testID}-close`}
            >
              <LukkIcon color={colors.text} size={18} strokeWidth={2} />
            </Tap>
          </View>
          <ScrollView style={styles.body} {...KEYBOARD_TAP_PROPS} testID={`${testID}-scroll`}>
            {children}
          </ScrollView>
          <Tap
            onPress={action ? action.onPress : onClose}
            disabled={action?.disabled === true}
            style={[styles.done, { backgroundColor: colors.primary }, action?.disabled === true && styles.dimmed]}
            accessibilityRole="button"
            accessibilityState={{ disabled: action?.disabled === true }}
            testID={`${testID}-done`}
          >
            <Text style={[styles.doneText, { color: colors.onPrimary }]}>{action ? action.label : SETTINGS_TEXT.done}</Text>
          </Tap>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1, justifyContent: 'flex-end' },
  // Tegningen: 22 i de øvre hjørnene, 10 over håndtaket, 16 til sidene.
  sheet: { borderTopLeftRadius: 22, borderTopRightRadius: 22, paddingTop: 10, paddingHorizontal: 16, maxHeight: '88%', gap: 12 },
  handle: { alignSelf: 'center', width: 40, height: 5, borderRadius: 999 },
  head: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12 },
  title: { ...fraunces(600, 22, 26.4, { multiline: true }), flexShrink: 1 },
  close: { width: TAP, height: TAP, borderRadius: 999, alignItems: 'center', justifyContent: 'center' },
  body: { flexGrow: 0 },
  done: { minHeight: 52, paddingVertical: 8, paddingHorizontal: 16, borderRadius: PILL, alignItems: 'center', justifyContent: 'center' },
  doneText: { ...interLine(16, 20), fontFamily: FONTS.sansSemiBold, textAlign: 'center' },
  dimmed: { opacity: 0.5 },
});
