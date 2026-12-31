// #2297: arket «Oppdater handicap» fra kortet på spillsiden (tegningene
// `Hcp-forslag-ark-B-*`: linjal, skriv, ugyldig, lagrer, feil, uten nett, pluss
// og 320).
//
// Spilleren drar linjalen eller skriver tallet, fra +8 til 54, og lagrer uten å
// forlate spillet. Arket tar ikke spillet som prop: det vet bare om handicapet,
// så profilen og Hjem kan ta det i bruk senere.
//
// Lukking: ✕, et trykk på hinnen (to når tastaturet er oppe), dra ned fra toppen, tilbake på Android
// (`onRequestClose`) og VoiceOver-escape. Ingenting lagres da, og ingen av dem
// virker mens lagringen pågår.
//
// Tastaturet: `KeyboardAvoidingView` rundt arket, som avvisningsarket
// (`RejectSheet`), så «Lagre» står rett over tastaturet mens feltet er oppe.
// Talltastaturet på iPhone har ingen Ferdig-tast. Et trykk på arket utenfor
// feltet lukker det, og når tastaturet går ned (også med tilbake på Android,
// som ikke tar fokus fra feltet), kommer linjalen tilbake.
import { useEffect, useRef, useState } from 'react';
import {
  Animated,
  Keyboard,
  KeyboardAvoidingView,
  Modal,
  StyleSheet,
  Text,
  TextInput,
  View,
  type GestureResponderEvent,
} from 'react-native';
import { Tap } from '../Tap';
import { useWindowInsets } from '../windowInsets';
import type { ProfileSaveResult } from '../../data/profile';
import {
  describeHandicapSaveFailure,
  fromLastLine,
  HANDICAP_TEXT,
  plusBeyondMinLine,
  rulerA11yValue,
  saveLabel,
  sheetSubtitle,
} from '../../lib/handicapCopy';
import { hcpChange, parseRulerField, rulerFieldProblem, rulerMin } from '../../lib/hcpRuler';
import { formatHcpNb } from '../../lib/profileCopy';
import { useDeviceOnline } from '../../lib/useDeviceOnline';
import { FONTS, PILL, fraunces, interLine, sheetGrabber, sheetScrim, TAP, useTheme } from '../../theme';
import { FormArrow, LukkIcon } from '../icons/Icons';
import { useKeyboardGuard, useKeyboardShown } from '../KeyboardInset';
import { HcpRuler } from './HcpRuler';

/** Så langt ned toppen av arket må dras før det lukkes. */
const DRAG_CLOSE = 100;

/** Det lagrede tallet er ikke et valg: da følger arket det som er lagret. */
const chosenFrom = (next: number, stored: number) => (next === stored ? null : next);

export function HandicapSheet({
  open,
  stored,
  updatedAt,
  onSave,
  onSaved,
  onCancel,
  onDismissed,
}: {
  open: boolean;
  /** Det lagrede handicapet, signert (plusshandicap er negativt). */
  stored: number;
  /** `users.handicap_updated_at`. */
  updatedAt: string;
  /** `null`: ingenting er lagret. Tallet er endret et annet sted, og `stored` er det nye. */
  onSave: (signed: number) => Promise<ProfileSaveResult | null>;
  /** Lagringen gikk gjennom. Kalleren lukker arket. */
  onSaved: (signed: number) => void;
  /** Lukket uten å lagre. */
  onCancel: () => void;
  /** iOS: arket har glidd helt ut (fokus kan flyttes nå). */
  onDismissed?: () => void;
}) {
  const { colors, scheme } = useTheme();
  const insets = useWindowInsets();
  const keyboardShown = useKeyboardShown();
  const keyboardGuard = useKeyboardGuard();
  const online = useDeviceOnline();
  const min = rulerMin(stored);
  // Bare det spilleren har valgt selv. Ellers følger arket det lagrede tallet.
  const [chosen, setChosen] = useState<number | null>(null);
  const choose = (next: number) => setChosen(chosenFrom(next, stored));
  const value = chosen ?? stored;
  // Tallet linjalen ble tegnet for. Har spilleren dratt den, står den når det lagrede tallet endres.
  const [ruledFor, setRuledFor] = useState(stored);
  if (ruledFor !== stored && chosen === null) setRuledFor(stored);
  const [typing, setTyping] = useState(false);
  const [written, setWritten] = useState<string | null>(null);
  const text = written ?? formatHcpNb(value);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [drag] = useState(() => new Animated.Value(0));
  const dragFrom = useRef<number | null>(null);
  const dragged = useRef(0);

  const typed = typing ? parseRulerField(text, min) : null;
  // Mens feltet er oppe, er det feltet som gjelder. Et tomt felt er ikke en
  // feil ennå, men det er heller ikke et tall å lagre.
  const candidate = typing && written !== null ? typed : value;
  const invalid = typing && text.trim() !== '' && typed === null;
  const change = hcpChange(stored, candidate ?? value);
  // Et tomt eller ugyldig felt har ikke noe tall å måle fra.
  const fromLast = candidate === null ? null : fromLastLine(change);
  const canSave = candidate !== null && online && !pending;

  const cancel = () => {
    if (!pending) onCancel();
  };

  const save = async () => {
    if (candidate === null || !online || pending) return;
    setPending(true);
    setError(null);
    const result = await onSave(candidate);
    setPending(false);
    if (result === null) return;
    if (result.ok) onSaved(candidate);
    else setError(describeHandicapSaveFailure(result.reason));
  };

  const startTyping = () => {
    setWritten(null);
    setTyping(true);
  };

  const stopTyping = () => {
    // Linjalen kommer tilbake på det skrevne tallet når det kan leses, ellers
    // på det siste gyldige.
    if (written !== null && typed !== null) choose(typed);
    setTyping(false);
    setWritten(null);
  };

  // Tastaturet gikk ned mens feltet var oppe: tilbake til linjalen.
  useEffect(() => {
    if (!typing) return undefined;
    const sub = Keyboard.addListener('keyboardDidHide', () => {
      if (written !== null && typed !== null) setChosen(chosenFrom(typed, stored));
      setTyping(false);
      setWritten(null);
    });
    return () => sub.remove();
  }, [stored, typing, typed, written]);

  // Dra ned fra toppen av arket. Rå berøringer, ikke en responder: ✕ i samme
  // rad skal fortsatt få trykket sitt. `pageY` er skjermens, så arket som
  // flytter seg under fingeren endrer ikke målingen.
  const onTouchStart = (event: GestureResponderEvent) => {
    dragFrom.current = event.nativeEvent.pageY;
    dragged.current = 0;
  };
  const onTouchMove = (event: GestureResponderEvent) => {
    if (dragFrom.current === null || pending) return;
    dragged.current = Math.max(0, event.nativeEvent.pageY - dragFrom.current);
    drag.setValue(dragged.current);
  };
  const endDrag = () => {
    const far = dragged.current >= DRAG_CLOSE;
    dragFrom.current = null;
    dragged.current = 0;
    // Lukkes arket, glir det ut der det står. En fjær tilbake samtidig ville
    // rykket det opp før det forsvant.
    if (far && !pending) onCancel();
    else Animated.spring(drag, { toValue: 0, useNativeDriver: true }).start();
  };

  const saveText = pending ? HANDICAP_TEXT.saving : saveLabel(candidate);
  const invalidLine =
    rulerFieldProblem(text, min) === 'plus_beyond_min' ? plusBeyondMinLine(min) : HANDICAP_TEXT.invalidRange;

  return (
    <Modal
      visible={open}
      transparent
      animationType="slide"
      onRequestClose={cancel}
      onDismiss={onDismissed}
      testID="hcp-sheet-modal"
    >
      <View style={styles.root}>
        <Tap
          feedback="none"
          style={[StyleSheet.absoluteFill, { backgroundColor: sheetScrim(colors, scheme) }]}
          // Med feltet oppe lukker første trykk bare tastaturet, og tallet står på linjalen.
          onPress={() => {
            if (!keyboardGuard()) cancel();
          }}
          accessible={false}
          testID="hcp-sheet-backdrop"
        />
        <KeyboardAvoidingView behavior="padding">
          <Animated.View
            style={[
              styles.sheet,
              {
                backgroundColor: colors.surface,
                paddingBottom: keyboardShown ? 16 : 24 + insets.bottom,
                transform: [{ translateY: drag }],
              },
            ]}
            accessibilityViewIsModal
            onAccessibilityEscape={cancel}
            testID="hcp-sheet"
          >
            {/* Mens feltet er oppe: et trykk på arket utenfor feltet og
                knappene lukker tastaturet. Feltet og knappene ligger dypere og
                tar trykket sitt selv (en grå «Lagre» gjør ikke det, og da
                lukkes tastaturet). */}
            <View
              style={styles.body}
              onStartShouldSetResponder={() => typing}
              onResponderRelease={() => Keyboard.dismiss()}
              testID="hcp-sheet-body"
            >
              <View
                style={styles.top}
                onTouchStart={onTouchStart}
                onTouchMove={onTouchMove}
                onTouchEnd={endDrag}
                onTouchCancel={endDrag}
                testID="hcp-sheet-top"
              >
                <View style={[styles.grabber, { backgroundColor: sheetGrabber(scheme) }]} />
                <View style={styles.head}>
                  <View style={styles.headText}>
                    <Text accessibilityRole="header" style={[styles.title, { color: colors.text }]}>
                      {HANDICAP_TEXT.sheetTitle}
                    </Text>
                    <Text style={[styles.subtitle, { color: colors.muted }]} testID="hcp-sheet-subtitle">
                      {sheetSubtitle(updatedAt, stored)}
                    </Text>
                  </View>
                  <Tap
                    onPress={cancel}
                    style={styles.close}
                    accessibilityRole="button"
                    accessibilityLabel={HANDICAP_TEXT.close}
                    testID="hcp-sheet-close"
                  >
                    <LukkIcon color={colors.text} size={20} strokeWidth={2} />
                  </Tap>
                </View>
              </View>

              {typing ? (
                <View style={styles.fieldBlock}>
                  <TextInput
                    value={text}
                    onChangeText={setWritten}
                    onBlur={stopTyping}
                    editable={!pending}
                    autoFocus
                    keyboardType="decimal-pad"
                    autoComplete="off"
                    autoCorrect={false}
                    accessibilityLabel={HANDICAP_TEXT.fieldLabel}
                    style={[styles.field, { color: colors.text, borderBottomColor: colors.primary }]}
                    testID="hcp-sheet-field"
                  />
                  {invalid ? (
                    <Text
                      accessibilityRole="alert"
                      style={[styles.alert, { color: colors.danger }]}
                      testID="hcp-sheet-invalid"
                    >
                      {invalidLine}
                    </Text>
                  ) : (
                    <FromLast change={change.direction} line={fromLast} />
                  )}
                </View>
              ) : (
                <>
                  <View style={styles.numberBlock}>
                    {/* Ingen live-region: linjalen sier tallet selv, og TalkBack
                        ville ellers lest hver tidel mens den dras. */}
                    <Text style={[styles.number, { color: colors.text }]} testID="hcp-sheet-number">
                      {formatHcpNb(value)}
                    </Text>
                    <FromLast change={change.direction} line={fromLast} />
                  </View>
                  <HcpRuler
                    // Linjalen leser bare startverdien, og den måler fra `min`.
                    key={`${ruledFor}:${min}`}
                    value={value}
                    min={min}
                    stored={stored}
                    onChange={choose}
                    // Tallet som lagres står fast til svaret kommer.
                    disabled={pending}
                    accessibilityValueText={rulerA11yValue(value, change)}
                  />
                  <Tap
                    onPress={startTyping}
                    disabled={pending}
                    style={styles.typeButton}
                    accessibilityRole="button"
                    testID="hcp-sheet-type"
                  >
                    <Text style={[styles.typeText, { color: colors.primary }]}>{HANDICAP_TEXT.typeNumber}</Text>
                  </Tap>
                </>
              )}

              <Tap
                onPress={() => void save()}
                disabled={!canSave}
                accessibilityRole="button"
                accessibilityState={{ disabled: !canSave, busy: pending }}
                style={[styles.save, { backgroundColor: colors.primary }, !canSave && styles.off]}
                testID="hcp-sheet-save"
              >
                <Text style={[styles.saveText, { color: colors.onPrimary }]}>{saveText}</Text>
              </Tap>
              {error ? (
                <Text
                  accessibilityRole="alert"
                  style={[styles.alert, { color: colors.danger }]}
                  testID="hcp-sheet-error"
                >
                  {error}
                </Text>
              ) : null}
              {!online ? (
                <Text style={[styles.offline, { color: colors.muted }]} testID="hcp-sheet-offline">
                  {HANDICAP_TEXT.needsNetwork}
                </Text>
              ) : null}
            </View>
          </Animated.View>
        </KeyboardAvoidingView>
      </View>
    </Modal>
  );
}

/** Pila og «0,4 fra sist». Ned (lavere handicap) er bedre og får formfargen. */
function FromLast({ change, line }: { change: 'up' | 'down' | 'none'; line: string | null }) {
  const { colors } = useTheme();
  if (change === 'none' || line === null) return null;
  const color = change === 'down' ? colors.formUp : colors.muted;
  return (
    <View style={styles.fromLast} testID="hcp-sheet-from-last">
      <FormArrow direction={change} color={color} />
      <Text style={[styles.fromLastText, { color }]}>{line}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, justifyContent: 'flex-end' },
  // Tegningen: hjørner 22, 10 over grep-streken, 20 til sidene og 14 mellom delene.
  sheet: {
    borderTopLeftRadius: 22,
    borderTopRightRadius: 22,
    paddingTop: 10,
    paddingHorizontal: 20,
  },
  body: { gap: 14 },
  top: { gap: 14 },
  grabber: { alignSelf: 'center', width: 40, height: 5, borderRadius: 999 },
  head: { flexDirection: 'row', alignItems: 'flex-start', gap: 12 },
  headText: { flexGrow: 1, flexShrink: 1, minWidth: 0 },
  title: fraunces(500, 22, 27),
  subtitle: {
    ...interLine(13, 16),
    marginTop: 2 + interLine(13, 16).marginTop,
    fontFamily: FONTS.sans,
    fontVariant: ['tabular-nums'],
  },
  close: {
    width: TAP,
    height: TAP,
    marginTop: -8,
    marginRight: -10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  numberBlock: { alignItems: 'center', gap: 4 },
  number: { ...fraunces(600, 52, 52), fontVariant: ['tabular-nums'] },
  fromLast: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 4 },
  fromLastText: { ...interLine(12, 15), fontFamily: FONTS.sansSemiBold, fontVariant: ['tabular-nums'] },
  fieldBlock: { alignItems: 'center', gap: 8, paddingTop: 4 },
  field: {
    width: 160,
    paddingTop: 0,
    paddingHorizontal: 0,
    // Tegningen har `line-height: 1` og 6 under. Et iOS-felt med linjehøyde 52
    // klipper toppen av sifrene, så linja er 58, og luften under er 3: da står
    // sifrene 19 pt over streken, som i tegningen (målt i simulatoren).
    paddingBottom: 3,
    borderBottomWidth: 2,
    textAlign: 'center',
    fontFamily: fraunces(600, 52).fontFamily,
    fontSize: 52,
    lineHeight: 58,
    fontVariant: ['tabular-nums'],
  },
  alert: { ...interLine(15, 20, { multiline: true }), fontFamily: FONTS.sans, textAlign: 'center' },
  typeButton: { alignSelf: 'center', minHeight: TAP, paddingHorizontal: 16, justifyContent: 'center' },
  typeText: { ...interLine(15, 18), fontFamily: FONTS.sansSemiBold },
  save: { minHeight: 54, paddingVertical: 8, paddingHorizontal: 16, borderRadius: PILL, alignItems: 'center', justifyContent: 'center' },
  saveText: { ...interLine(16, 19), fontFamily: FONTS.sansSemiBold, textAlign: 'center' },
  off: { opacity: 0.4 },
  offline: { ...interLine(14, 18, { multiline: true }), fontFamily: FONTS.sans, textAlign: 'center' },
});
