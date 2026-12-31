// #3174: byggeklossene i oppsettet av en cuprunde. Målene er tegningenes
// (forslag E): piller på 44, stegvelger på 50, kort med hjørne 14, ark med hjørne 22.
import type { ReactNode } from 'react';
import { KeyboardAvoidingView, Modal, Platform, ScrollView, StyleSheet, Text, View } from 'react-native';
import { isTeamBallKind, type DraftGame } from '../../../../../../lib/cup/roundDraft';
import { useReduceMotion } from '../../../lib/useReduceMotion';
import { ROUND_TEXT } from '../../../lib/roundSetupCopy';
import { FONTS, PILL, fraunces, interLine, sheetGrabber, sheetScrim, TAP, useTheme } from '../../../theme';
import { ChevronIcon, LukkIcon } from '../../icons/Icons';
import { KEYBOARD_TAP_PROPS, useKeyboardGuard } from '../../KeyboardInset';
import { Tap } from '../../Tap';
import { useWindowInsets } from '../../windowInsets';

// Tak på den største teksten: så stort at det lengste ordet («endringene?», «Greensome»)
// fortsatt får plass på én linje på en 375-telefon. Uten taket deles det midt i ordet.
const TITLE_CAP = 2.6;
export const WORD_CAP = 2.9;

/** Siden sin tittel og linja under. */
export function PageHead({ title, sub }: { title: string; sub?: string }) {
  const { colors } = useTheme();
  return (
    <View>
      <Text style={[text.t26, { color: colors.text }]} maxFontSizeMultiplier={TITLE_CAP} accessibilityRole="header" testID="round-title">
        {title}
      </Text>
      {sub ? (
        <Text style={[text.p14, styles.sub, { color: colors.muted }]} testID="round-subtitle">
          {sub}
        </Text>
      ) : null}
    </View>
  );
}

/** Etiketten over et valg. */
export function Label({ children }: { children: string }) {
  const { colors } = useTheme();
  return <Text style={[styles.label, { color: colors.text }]}>{children}</Text>;
}

/** Overskriften over et kort. */
export function SectionLabel({ children, first = false }: { children: string; first?: boolean }) {
  const { colors } = useTheme();
  return (
    <Text style={[styles.section, first && styles.sectionFirst, { color: colors.muted }]} accessibilityRole="header">
      {children}
    </Text>
  );
}

export function Pills<T extends string | number>({
  options,
  value,
  onChange,
  disabled,
}: {
  options: readonly { value: T; label: string; testID: string }[];
  value: T;
  onChange: (value: T) => void;
  disabled?: boolean;
}) {
  const { colors } = useTheme();
  return (
    <View style={styles.pills}>
      {options.map((option) => {
        const on = option.value === value;
        return (
          <Tap
            key={option.testID}
            accessibilityRole="button"
            accessibilityState={{ selected: on }}
            disabled={disabled}
            onPress={() => onChange(option.value)}
            style={[
              styles.pill,
              on
                ? { backgroundColor: colors.chosenFill, borderColor: colors.primary, borderWidth: 2, paddingHorizontal: 13 }
                : { backgroundColor: colors.surface, borderColor: colors.fieldBorder },
              disabled && styles.dimmed,
            ]}
            testID={option.testID}
          >
            <Text style={[styles.pillText, { color: colors.text }, on && styles.semi]}>{option.label}</Text>
          </Tap>
        );
      })}
    </View>
  );
}

/** Minus, verdi og pluss. Knappen er død ved grensa, ikke borte. */
export function Stepper({
  label,
  value,
  display,
  min,
  max,
  step,
  onChange,
  testID,
}: {
  label: string;
  value: number;
  display: string;
  min: number;
  max: number;
  step: number;
  onChange: (value: number) => void;
  testID: string;
}) {
  const { colors } = useTheme();
  const button = (sign: '−' | '+', next: number, name: string) => {
    const disabled = sign === '−' ? value <= min : value >= max;
    return (
      <Tap
        accessibilityRole="button"
        accessibilityLabel={`${name}: ${label}`}
        accessibilityState={{ disabled }}
        disabled={disabled}
        onPress={() => onChange(Math.min(max, Math.max(min, next)))}
        style={[styles.stepButton, disabled && styles.dimmed]}
        testID={`${testID}-${sign === '−' ? 'minus' : 'plus'}`}
      >
        <Text style={[styles.stepSign, { color: colors.primary }]} maxFontSizeMultiplier={1.4}>
          {sign}
        </Text>
      </Tap>
    );
  };
  return (
    <View style={[styles.stepper, { backgroundColor: colors.surface, borderColor: colors.fieldBorder }]}>
      {button('−', value - step, ROUND_TEXT.less)}
      <Text
        style={[styles.stepValue, { color: colors.text }]}
        accessibilityLabel={`${label}: ${display}`}
        accessibilityLiveRegion="polite"
        numberOfLines={1}
        adjustsFontSizeToFit
        testID={testID}
      >
        {display}
      </Text>
      {button('+', value + step, ROUND_TEXT.more)}
    </View>
  );
}

export function RadioMark({ on }: { on: boolean }) {
  const { colors } = useTheme();
  return (
    <View
      style={[
        styles.radio,
        on ? { borderWidth: 6, borderColor: colors.primary } : { borderWidth: 1.5, borderColor: colors.muted },
      ]}
    />
  );
}

/** Kort med rader. Radene står i samme kort, med en strek mellom. */
export function Card({ children, style }: { children: ReactNode; style?: object }) {
  const { colors } = useTheme();
  return (
    <View style={[styles.card, { backgroundColor: colors.surface, borderColor: colors.border }, style]}>{children}</View>
  );
}

/** En rad som fører videre. */
export function DoorRow({
  title,
  sub,
  serif = false,
  ruled = false,
  disabled = false,
  onPress,
  testID,
}: {
  title: string;
  sub: string;
  serif?: boolean;
  ruled?: boolean;
  disabled?: boolean;
  onPress?: () => void;
  testID: string;
}) {
  const { colors } = useTheme();
  return (
    <Tap
      accessibilityRole="button"
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={onPress}
      style={[
        styles.row,
        serif && styles.rowTall,
        ruled && [styles.ruled, { borderTopColor: colors.divider }],
        disabled && styles.off,
      ]}
      testID={testID}
    >
      <View style={styles.grow}>
        <Text style={[serif ? text.t18 : text.b14, { color: colors.text }]} maxFontSizeMultiplier={WORD_CAP}>
          {title}
        </Text>
        <Text style={[text.p13, { color: colors.muted }]}>{sub}</Text>
      </View>
      {disabled ? null : <ChevronIcon direction="right" color={colors.primary} size={18} strokeWidth={2} />}
    </Tap>
  );
}

export function PrimaryButton({
  label,
  icon,
  accessibilityLabel,
  onPress,
  disabled = false,
  busy = false,
  testID,
}: {
  label: string;
  icon?: ReactNode;
  /** Når flere like knapper står på siden. */
  accessibilityLabel?: string;
  onPress: () => void;
  disabled?: boolean;
  busy?: boolean;
  testID: string;
}) {
  const { colors } = useTheme();
  return (
    <Tap
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      accessibilityState={{ disabled: disabled || busy, busy }}
      disabled={disabled || busy}
      onPress={onPress}
      style={[styles.button, { backgroundColor: colors.primary }, (disabled || busy) && styles.dimmed]}
      testID={testID}
    >
      {icon}
      <Text style={[styles.buttonText, icon ? styles.shrink : null, { color: colors.onPrimary }]} maxFontSizeMultiplier={WORD_CAP}>
        {label}
      </Text>
    </Tap>
  );
}

/** Knappen med bare kant (`.btn.sec`). `small`: to ved siden av hverandre, 15 pt. */
export function OutlinedButton({
  label,
  accessibilityLabel,
  onPress,
  disabled = false,
  small = false,
  danger = false,
  style,
  testID,
}: {
  label: string;
  accessibilityLabel?: string;
  onPress: () => void;
  disabled?: boolean;
  small?: boolean;
  danger?: boolean;
  style?: object;
  testID: string;
}) {
  const { colors } = useTheme();
  const color = danger ? colors.danger : colors.primary;
  return (
    <Tap
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={onPress}
      style={[styles.button, styles.outlined, { borderColor: color }, disabled && styles.dimmed, style]}
      testID={testID}
    >
      <Text style={[styles.buttonText, small && styles.buttonTextSmall, { color }]} maxFontSizeMultiplier={WORD_CAP}>
        {label}
      </Text>
    </Tap>
  );
}

export function LinkButton({
  label,
  onPress,
  danger = false,
  centered = false,
  disabled,
  testID,
}: {
  label: string;
  onPress: () => void;
  danger?: boolean;
  centered?: boolean;
  disabled?: boolean;
  testID: string;
}) {
  const { colors } = useTheme();
  return (
    <Tap
      accessibilityRole="button"
      disabled={disabled}
      onPress={onPress}
      style={[styles.link, centered && styles.linkCentered, disabled && styles.dimmed]}
      testID={testID}
    >
      <Text style={[styles.linkText, { color: danger ? colors.danger : colors.primary }]}>{label}</Text>
    </Tap>
  );
}

/** Runden på en stripe, med spill som ikke deler hull. Kortene i malvalget (`template`) har ett navn på hver del. */
export function PartStrip({
  games,
  label,
  template = false,
}: {
  games: readonly DraftGame[];
  label: (game: DraftGame, partIndex: number) => string;
  template?: boolean;
}) {
  const { colors } = useTheme();
  // Lagball skiller seg ut: lys flate i malvalget, gullkant på siden til spillet.
  const teamTone = template
    ? { backgroundColor: colors.trackBg, borderWidth: 1, borderColor: colors.fieldBorder }
    : { backgroundColor: colors.surface, borderWidth: 1.5, borderColor: colors.accentText };
  const parts = games
    .flatMap((game) => game.parts.map(({ holes }, i) => ({ game, holes, i })))
    .sort((a, b) => a.holes.from - b.holes.from);
  let hole = 1;
  const cells: ReactNode[] = [];
  parts.forEach(({ game, holes, i }) => {
    if (holes.from > hole) cells.push(<View key={`gap-${hole}`} style={{ flex: holes.from - hole }} />);
    cells.push(
      // Bredden står på ytterste flate: luft og kant på samme flate gjør den bredere enn hullene.
      <View key={holes.from} style={{ flex: holes.to - holes.from + 1 }}>
        <View
          style={[
            styles.bar,
            { minHeight: template ? 22 : 26 },
            isTeamBallKind(game.kind) ? teamTone : { backgroundColor: colors.chosenFill },
          ]}
        >
          <Text style={[styles.barText, { color: colors.text }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.4}>
            {label(game, i)}
          </Text>
        </View>
      </View>,
    );
    hole = holes.to + 1;
  });
  if (hole <= 18) cells.push(<View key="rest" style={{ flex: 19 - hole }} />);
  return (
    <View testID="round-strip" style={styles.strip} accessible={false} importantForAccessibility="no-hide-descendants" accessibilityElementsHidden>
      {cells}
    </View>
  );
}

/** Arket fra bunnen, som `components/hole/MatchSheet`: innholdet ruller, arket fyller aldri hele skjermen. */
export function BottomSheet({
  title,
  onClose,
  children,
  footer,
  closeButton = false,
  scrolls = true,
  testID,
}: {
  title: string;
  onClose: () => void;
  children: ReactNode;
  /** Står fast under innholdet, også når det ruller. */
  footer?: ReactNode;
  /** Krysset til høyre for tittelen. */
  closeButton?: boolean;
  /** `false`: tittelen står fast, og innholdet ruller selv den delen som skal rulle. */
  scrolls?: boolean;
  testID: string;
}) {
  const { colors, scheme } = useTheme();
  const insets = useWindowInsets();
  const reduceMotion = useReduceMotion();
  const keyboardGuard = useKeyboardGuard();
  // Arket med kryss er tegnet med bare feltet til hjemstreken under seg. På Android er feltet knapper.
  const below = closeButton && Platform.OS === 'ios' ? 0 : 16;
  const content = (
    <>
      <Text
        style={[text.t22, closeButton && styles.besideClose, { color: colors.text }]}
        maxFontSizeMultiplier={TITLE_CAP}
        accessibilityRole="header"
      >
        {title}
      </Text>
      {closeButton ? (
        <Tap accessibilityRole="button" accessibilityLabel="Lukk" onPress={onClose} style={styles.close} testID={`${testID}-close`}>
          <LukkIcon color={colors.muted} size={20} strokeWidth={2} />
        </Tap>
      ) : null}
      {children}
    </>
  );
  return (
    <Modal visible transparent animationType={reduceMotion ? 'none' : 'slide'} onRequestClose={onClose} testID={`${testID}-modal`}>
      {/* `padding` på begge plattformer: vinduet til en `Modal` krymper ikke for tastaturet. */}
      <KeyboardAvoidingView style={styles.sheetRoot} behavior="padding">
        <Tap
          feedback="none"
          style={[StyleSheet.absoluteFill, { backgroundColor: sheetScrim(colors, scheme) }]}
          // Det som er skrevet i arket, skal ikke bli borte av et trykk utenfor.
          onPress={() => {
            if (!keyboardGuard()) onClose();
          }}
          accessible={false}
          testID={`${testID}-scrim`}
        />
        <View
          style={[styles.sheet, { backgroundColor: colors.bg, paddingBottom: Math.max(34, below + insets.bottom) }]}
          accessibilityViewIsModal
          onAccessibilityEscape={onClose}
          testID={testID}
        >
          <View style={[styles.grabber, { backgroundColor: sheetGrabber(scheme) }]} />
          {scrolls ? (
            <ScrollView
              style={[styles.sheetScroll, closeButton && styles.closeRoom]}
              contentContainerStyle={closeButton && styles.closePadding}
              bounces={false}
              {...KEYBOARD_TAP_PROPS}
            >
              {content}
            </ScrollView>
          ) : (
            <View style={[styles.sheetScroll, closeButton && [styles.closeRoom, styles.closePadding]]}>{content}</View>
          )}
          {footer}
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

/** Spør før noe som ikke er lagret, forsvinner. */
export function DiscardSheet({ onKeep, onDiscard }: { onKeep: () => void; onDiscard: () => void }) {
  const { colors } = useTheme();
  return (
    <BottomSheet title={ROUND_TEXT.discardTitle} onClose={onKeep} testID="round-discard-sheet">
      <Text style={[text.p14, styles.sub, { color: colors.muted }]}>{ROUND_TEXT.discardBody}</Text>
      <View style={styles.sheetActions}>
        <PrimaryButton label={ROUND_TEXT.keepEditing} onPress={onKeep} testID="round-discard-keep" />
        <OutlinedButton label={ROUND_TEXT.discard} onPress={onDiscard} danger testID="round-discard-confirm" />
      </View>
    </BottomSheet>
  );
}

/** Skriftstørrelsene i tegningene. */
export const text = StyleSheet.create({
  t26: fraunces(500, 26, 31, { multiline: true }),
  t22: fraunces(500, 22, 28, { multiline: true }),
  t18: fraunces(500, 18, 24, { multiline: true }),
  t15: fraunces(500, 15, 20, { multiline: true }),
  p14: { ...interLine(14, 20, { multiline: true }), fontFamily: FONTS.sans },
  b14: { ...interLine(14, 20, { multiline: true }), fontFamily: FONTS.sansSemiBold },
  p13: { ...interLine(13, 18, { multiline: true }), fontFamily: FONTS.sans },
  p12: { ...interLine(12, 16, { multiline: true }), fontFamily: FONTS.sans },
});

const styles = StyleSheet.create({
  sub: { marginTop: 4 },
  label: { ...interLine(13, 16, { multiline: true }), fontFamily: FONTS.sansSemiBold, marginTop: 16, marginBottom: 6 },
  section: { ...interLine(12, 16, { multiline: true }), fontFamily: FONTS.sansSemiBold, marginTop: 18, marginBottom: 6 },
  // Øverst på siden, rett under tittelen.
  sectionFirst: { marginTop: 12 },
  pills: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  pill: {
    minHeight: TAP,
    borderWidth: 1,
    // Halve høyden, ikke 999: går teksten over to linjer, skjærer et rundere hjørne i den.
    borderRadius: TAP / 2,
    paddingHorizontal: 14,
    paddingVertical: 6,
    justifyContent: 'center',
  },
  pillText: { ...interLine(14, 20, { multiline: true }), fontFamily: FONTS.sansMedium, textAlign: 'center' },
  semi: { fontFamily: FONTS.sansSemiBold },
  stepper: { minHeight: 50, borderWidth: 1, borderRadius: 12, flexDirection: 'row', alignItems: 'center' },
  stepButton: { width: 48, minHeight: 48, alignItems: 'center', justifyContent: 'center' },
  stepSign: { fontSize: 22, fontFamily: FONTS.sans },
  stepValue: { ...fraunces(500, 18, 24), flex: 1, textAlign: 'center' },
  radio: { width: 20, height: 20, borderRadius: 10 },
  card: { borderWidth: 1, borderRadius: 14, overflow: 'hidden' },
  row: { minHeight: 52, paddingVertical: 9, paddingHorizontal: 12, flexDirection: 'row', alignItems: 'center', gap: 10 },
  rowTall: { minHeight: 60, paddingVertical: 8 },
  ruled: { borderTopWidth: 1 },
  off: { opacity: 0.45 },
  grow: { flex: 1, minWidth: 0 },
  button: {
    minHeight: 48,
    borderRadius: PILL,
    paddingHorizontal: 16,
    paddingVertical: 8,
    flexDirection: 'row',
    gap: 8,
    alignItems: 'center',
    justifyContent: 'center',
  },
  shrink: { flexShrink: 1 },
  outlined: { borderWidth: 1 },
  buttonText: { ...interLine(16, 20, { multiline: true }), fontFamily: FONTS.sansSemiBold, textAlign: 'center' },
  buttonTextSmall: interLine(15, 20, { multiline: true }),
  dimmed: { opacity: 0.45 },
  link: { minHeight: TAP, justifyContent: 'center' },
  linkCentered: { alignItems: 'center' },
  linkText: { ...interLine(14, 20, { multiline: true }), fontFamily: FONTS.sansMedium, textDecorationLine: 'underline' },
  strip: { flexDirection: 'row', gap: 2 },
  bar: { flexGrow: 1, borderRadius: 6, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 4, minWidth: 0 },
  barText: { ...interLine(12, 16), fontFamily: FONTS.sansMedium },
  sheetRoot: { flex: 1, justifyContent: 'flex-end' },
  sheet: { maxHeight: '90%', borderTopLeftRadius: 22, borderTopRightRadius: 22, paddingTop: 10, paddingHorizontal: 16 },
  sheetScroll: { flexGrow: 0, flexShrink: 1 },
  sheetActions: { marginTop: 14, gap: 8 },
  besideClose: { paddingRight: 44 },
  // Krysset står 8 over tittelen og 12 utenfor teksten. Innholdet får den plassen, og like
  // mye luft tilbake: utenfor det ville en `ScrollView` klippet krysset, og Android ikke tatt imot trykket.
  closeRoom: { marginTop: -8, marginHorizontal: -16 },
  closePadding: { paddingTop: 8, paddingHorizontal: 16 },
  close: { position: 'absolute', top: 0, right: 4, width: TAP, height: TAP, alignItems: 'center', justifyContent: 'center' },
  grabber: { alignSelf: 'center', width: 40, height: 4, borderRadius: 2, marginBottom: 14 },
});
