// native/app/src/components/create/ReadyParts.tsx
// #3097 PR 2: delene av «Klar?», nettets `InvitationPreviewCard`,
// `ReadyChecklist`, `ReadySettings`-radene og `SeatsAndDeadlineCard` i appen
// (`Nyttspill-forslag-klar`, `-ark`, `-plasser`).
//
// Delene viser bare det skjermen gir dem. Hvilke rader som finnes, og hva de
// sier, avgjør de delte reglene (`readyChecklist`, `readySettingsRows`,
// `capStep`) i `SummaryStep`.
import DateTimePicker from '@react-native-community/datetimepicker';
import { useState } from 'react';
import { Platform, StyleSheet, Text, TextInput, useWindowDimensions, View } from 'react-native';
import type { ReadyRowStatus } from '../../../../../lib/wizard/readyChecklistRules';
import { READY_TEXT, SEATS_TEXT, SUMMARY_TEXT } from '../../lib/readyCopy';
import { DISC_TEXT_CAP, FONTS, fraunces, interLine, TAP, useTheme } from '../../theme';
import { Tap } from '../Tap';
import { ChevronIcon } from '../icons/Icons';
import { useWrappingRow } from '../LineText';
import { DesignSwitch, listSwitchOffColor } from '../DesignSwitch';
import { SettingsSheet } from './SettingsSheet';

/** Kickeren over en gruppe: 18 over, 8 under, 12 pt halvfet (DESIGN.md). */
export function Kicker({ children }: { children: string }) {
  const { colors } = useTheme();
  return <Text style={[styles.kicker, { color: colors.muted }]}>{children}</Text>;
}

/**
 * Invitasjonskortet, med navnet som felt midt i kortet. Uten `onName` er kortet
 * bare til lesing (#3097 PR 6, kvitteringen etter «Publiser», som nettets
 * `InvitationPreviewCard`): navnet er tekst uten den stiplede streken, og
 * hintet under kortet står ikke.
 */
export function InvitationCard({
  name,
  onName,
  when,
  details,
}: {
  name: string;
  onName?: (name: string) => void;
  /** «Lørdag 3. okt · 09:00», «Nå, når du publiserer», eller `null`. */
  when: string | null;
  /** «Byneset North · Gul tee · Best ball». */
  details: string;
}) {
  const { colors } = useTheme();
  return (
    <>
      <View style={[styles.paper, { backgroundColor: colors.surface }]} testID="ready-invitation">
        <View style={[styles.frame, { borderColor: colors.primary }]}>
          <View style={[styles.inner, { borderColor: colors.border }]}>
            <Text style={[styles.cardKicker, { color: colors.muted }]}>{READY_TEXT.cardKicker}</Text>
            {onName ? (
            <TextInput
              testID="create-name"
              accessibilityLabel={READY_TEXT.gameNameLabel}
              style={[styles.name, { color: colors.text, borderBottomColor: colors.fieldBorder }]}
              value={name}
              onChangeText={(next) => onName(next.replace(/[\r\n]+/g, ' '))}
              placeholder={READY_TEXT.gameNamePlaceholder}
              placeholderTextColor={colors.muted}
              autoCapitalize="sentences"
              returnKeyType="done"
              maxLength={120}
            />
            ) : (
              <Text style={[styles.name, styles.nameText, { color: colors.text }]} testID="ready-invitation-name">
                {name}
              </Text>
            )}
            {when ? <Text style={[styles.when, { color: colors.text }]}>{when}</Text> : null}
            <Text style={[styles.details, { color: colors.muted }]}>{details}</Text>
          </View>
        </View>
      </View>
      {/* Nettets `nameHint` under kortet, 10 ned og midtstilt, utenfor det skjeve arket. */}
      {onName ? (
        <Text style={[styles.nameHint, { color: colors.muted }]} testID="ready-name-hint">
          {READY_TEXT.nameHint}
        </Text>
      ) : null}
    </>
  );
}

export interface ChecklistRow {
  key: 'format' | 'setup' | 'semifinals' | 'draw' | 'round2' | 'course' | 'holes' | 'tee' | 'teeOff' | 'players';
  label: string;
  value: string;
  status: ReadyRowStatus;
  /** Et trykk tar arrangøren til steget raden hører til; `null` = raden er bare tekst. */
  onEdit: (() => void) | null;
}

/** Over dette går verdien ned på neste linje når den ikke får plass ved siden av etiketten. */
const BESIDE_MAX_FONT_SCALE = 1.35;

/**
 * Sammendraget øverst på «Klar?» (`Nyttspill-5-klar`): ett kort med en rad per
 * valg, etikett til venstre og verdien til høyre. Et trykk på en rad går til
 * steget raden hører til. Statusen står i fargen på verdien (gul, rød) og i
 * skjermleserens tekst, ikke i et eget merke.
 */
export function Checklist({ rows }: { rows: readonly ChecklistRow[] }) {
  const { colors } = useTheme();
  const large = useWindowDimensions().fontScale > BESIDE_MAX_FONT_SCALE;
  const word: Record<ReadyRowStatus, string> = {
    ok: READY_TEXT.statusOk,
    warn: READY_TEXT.statusWarn,
    block: READY_TEXT.statusBlock,
  };
  const ink: Record<ReadyRowStatus, string> = {
    ok: colors.text,
    warn: colors.warningText,
    block: colors.danger,
  };
  return (
    <View style={[styles.list, { backgroundColor: colors.surface, borderColor: colors.border }]} testID="ready-checklist">
      {rows.map((row, i) => {
        const body = (
          <>
            <Text style={[styles.rowLabel, { color: colors.muted }]}>{row.label}</Text>
            <Text style={[styles.rowValue, large ? styles.valueLarge : styles.valueBeside, { color: ink[row.status] }]}>{row.value}</Text>
          </>
        );
        const style = [styles.row, large && styles.rowLarge, i > 0 ? { borderTopWidth: 1, borderTopColor: colors.divider } : null];
        const label = `${word[row.status]} ${row.label} ${row.value}`;
        return row.onEdit ? (
          <Tap
            key={row.key}
            onPress={row.onEdit}
            style={style}
            accessibilityRole="button"
            accessibilityLabel={`${label}. ${READY_TEXT.edit}`}
            testID={`ready-row-${row.key}`}
          >
            {body}
          </Tap>
        ) : (
          <View key={row.key} style={style} accessible accessibilityLabel={label} testID={`ready-row-${row.key}`}>
            {body}
          </View>
        );
      })}
    </View>
  );
}

/** Navnet på runden: etikett over og et felt på 50 (`Nyttspill-5-klar`, «Spillnavn»). */
export function NameField({ name, onName }: { name: string; onName: (name: string) => void }) {
  const { colors } = useTheme();
  return (
    <>
      <Kicker>{SUMMARY_TEXT.nameKicker}</Kicker>
      <TextInput
        testID="create-name"
        accessibilityLabel={READY_TEXT.gameNameLabel}
        style={[styles.nameField, { color: colors.text, backgroundColor: colors.surface, borderColor: colors.fieldBorder }]}
        value={name}
        onChangeText={(next) => onName(next.replace(/[\r\n]+/g, ' '))}
        placeholder={READY_TEXT.gameNamePlaceholder}
        placeholderTextColor={colors.muted}
        autoCapitalize="sentences"
        returnKeyType="done"
        maxLength={120}
      />
    </>
  );
}

/**
 * En bryter alene i et kort (#2450 «Minn gjengen på runden», tegningen
 * `Nyttspill-forslag-paminnelse`): tittelen og linja under til venstre,
 * bryteren til høyre, som ventelista i «Plasser og frist».
 */
export function SwitchCard({
  title,
  hint,
  value,
  onChange,
  testID,
}: {
  title: string;
  hint: string;
  value: boolean;
  onChange: (value: boolean) => void;
  testID: string;
}) {
  const { colors, scheme } = useTheme();
  const wrap = useWrappingRow();
  return (
    <View style={[styles.list, { backgroundColor: colors.surface, borderColor: colors.border }]}>
      <View style={[styles.seatRow, wrap.row]}>
        <View style={[styles.grow, wrap.text, wrap.text && styles.besideSwitch]}>
          <Text style={[styles.rowTitle, { color: colors.text }]}>{title}</Text>
          <Text style={[styles.rowHint, { color: colors.muted }]}>{hint}</Text>
        </View>
        <DesignSwitch
          testID={testID}
          value={value}
          disabled={false}
          onValueChange={onChange}
          label={title}
          onColor={colors.primary}
          offColor={listSwitchOffColor(colors, scheme)}
        />
      </View>
    </View>
  );
}

/** «Vis avanserte innstillinger» med +, og «Skjul …» med – når de er åpne. */
export function AdvancedToggle({ open, onToggle }: { open: boolean; onToggle: () => void }) {
  const { colors } = useTheme();
  const large = useWindowDimensions().fontScale > BESIDE_MAX_FONT_SCALE;
  return (
    <Tap
      testID="create-advanced-toggle"
      accessibilityRole="button"
      accessibilityState={{ expanded: open }}
      onPress={onToggle}
      style={[styles.advanced, large && styles.advancedLarge, { backgroundColor: colors.surface, borderColor: colors.border }]}
    >
      <Text style={[styles.advancedText, large && styles.valueLarge, { color: colors.text }]}>{open ? SUMMARY_TEXT.advancedOpen : SUMMARY_TEXT.advanced}</Text>
      <Text style={[styles.advancedSign, large && styles.signLarge, { color: colors.muted }]} accessible={false}>
        {open ? '–' : '+'}
      </Text>
    </Tap>
  );
}

/** «Plasser og frist» ved åpen påmelding og godkjenning (#2482). */
export function SeatsAndDeadline({
  cap,
  canCap,
  canAddSeat,
  formatMax,
  flights,
  onLess,
  onMore,
  deadlineText,
  deadlineProblem,
  deadline,
  onDeadline,
  showsWaitlist,
  waitlist,
  onWaitlist,
}: {
  cap: number | null;
  /** Formatet har et tak å sette (ikke matchplay). */
  canCap: boolean;
  canAddSeat: boolean;
  /** Formatets eget tak. Det gjelder når arrangøren ikke har valgt et antall (#3199). */
  formatMax: number | null;
  flights: number | null;
  onLess: () => void;
  onMore: () => void;
  deadlineText: string | null;
  /** Why the deadline can not be published (`deadlineProblemText`), or null. */
  deadlineProblem: string | null;
  deadline: Date | null;
  onDeadline: (next: Date | null) => void;
  showsWaitlist: boolean;
  waitlist: boolean;
  onWaitlist: (next: boolean) => void;
}) {
  const { colors, scheme } = useTheme();
  const wrap = useWrappingRow();
  const [sheetOpen, setSheetOpen] = useState(false);
  // Android viser pickeren som en dialog: først dato, så klokkeslett.
  const [androidMode, setAndroidMode] = useState<'date' | 'time' | null>(null);
  // Uten frist starter pickeren et døgn fram.
  const [fallback] = useState(() => new Date(Date.now() + 24 * 60 * 60 * 1000));
  const draft = deadline ?? fallback;
  const roundButton = (label: string, glyph: string, disabled: boolean, onPress: () => void, testID: string) => (
    <Tap
      onPress={onPress}
      disabled={disabled}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled }}
      style={[styles.round, { borderColor: colors.border, backgroundColor: colors.surface }, disabled && styles.dimmed]}
      testID={testID}
    >
      <Text maxFontSizeMultiplier={DISC_TEXT_CAP} style={[styles.roundGlyph, { color: colors.text }]}>{glyph}</Text>
    </Tap>
  );

  return (
    <>
      <Kicker>{SEATS_TEXT.kicker}</Kicker>
      <View style={[styles.list, { backgroundColor: colors.surface, borderColor: colors.border }]} testID="seats-and-deadline">
        {canCap ? (
          <View style={[styles.seatRow, wrap.row]} testID="seats-row">
            <View style={[styles.grow, wrap.text]} testID="seats-text">
              <Text style={[styles.rowTitle, { color: colors.text }]}>{SEATS_TEXT.seatsTitle}</Text>
              {cap === null || flights !== null ? (
                <Text style={[styles.rowHint, { color: colors.muted }]}>
                  {cap !== null
                    ? SEATS_TEXT.seatsFlights(flights!)
                    : formatMax !== null
                      ? SEATS_TEXT.seatsFormatMax(formatMax)
                      : SEATS_TEXT.seatsNone}
                </Text>
              ) : null}
            </View>
            <View style={styles.stepper}>
              {roundButton(SEATS_TEXT.seatsLess, '−', cap === null, onLess, 'seats-less')}
              <Text style={[styles.seatValue, { color: colors.text }]} testID="seats-value">
                {cap ?? '–'}
              </Text>
              {roundButton(SEATS_TEXT.seatsMore, '+', !canAddSeat, onMore, 'seats-more')}
            </View>
          </View>
        ) : null}
        <Tap
          onPress={() => setSheetOpen(true)}
          style={[styles.settingRow, canCap ? { borderTopWidth: 1, borderTopColor: colors.divider } : null]}
          accessibilityRole="button"
          accessibilityLabel={`${SEATS_TEXT.deadlineTitle}: ${deadlineText ?? SEATS_TEXT.deadlineNone}. ${READY_TEXT.edit}`}
          testID="deadline-row"
        >
          <View style={styles.grow}>
            <Text style={[styles.rowTitle, { color: colors.text }]}>{SEATS_TEXT.deadlineTitle}</Text>
            <Text
              style={[
                styles.rowHint,
                deadlineProblem
                  ? { color: colors.warningText, fontFamily: FONTS.sansSemiBold }
                  : { color: colors.muted },
              ]}
              testID="deadline-value"
            >
              {deadlineText ?? SEATS_TEXT.deadlineNone}
              {deadlineProblem ? ` · ${deadlineProblem}` : ''}
            </Text>
          </View>
          <ChevronIcon color={colors.muted} size={16} direction="right" />
        </Tap>
        {showsWaitlist ? (
          // Tegningen `Nyttspill-forslag-plasser`: tittel og linja under til venstre,
          // bryteren til høyre, som radene over.
          <View style={[styles.seatRow, wrap.row, { borderTopWidth: 1, borderTopColor: colors.divider }]} testID="waitlist-row">
            <View style={[styles.grow, wrap.text, wrap.text && styles.besideSwitch]} testID="waitlist-text">
              <Text style={[styles.rowTitle, { color: colors.text }]}>{SEATS_TEXT.waitlistTitle}</Text>
              <Text style={[styles.rowHint, { color: colors.muted }]}>{SEATS_TEXT.waitlistHint}</Text>
            </View>
            <DesignSwitch
              testID="waitlist-toggle"
              value={waitlist}
              disabled={false}
              onValueChange={onWaitlist}
              label={SEATS_TEXT.waitlistTitle}
              onColor={colors.primary}
              offColor={listSwitchOffColor(colors, scheme)}
            />
          </View>
        ) : null}
      </View>

      <SettingsSheet
        open={sheetOpen}
        title={SEATS_TEXT.deadlineTitle}
        onClose={() => setSheetOpen(false)}
        testID="deadline-sheet"
      >
        <Text style={[styles.rowTitle, { color: colors.text }]}>{SEATS_TEXT.deadlineLabel}</Text>
        {Platform.OS === 'ios' ? (
          <DateTimePicker
            testID="deadline-picker"
            value={draft}
            mode="datetime"
            display="inline"
            minimumDate={new Date()}
            onChange={(_event, picked) => picked && onDeadline(picked)}
            locale="nb-NO"
          />
        ) : (
          <>
            <Tap
              onPress={() => setAndroidMode('date')}
              style={[styles.fieldButton, { borderColor: colors.fieldBorder, backgroundColor: colors.surface }]}
              accessibilityRole="button"
              testID="deadline-open-picker"
            >
              <Text style={[styles.fieldText, { color: deadlineText ? colors.text : colors.muted }]}>
                {deadlineText ?? SEATS_TEXT.deadlineNone}
              </Text>
            </Tap>
            {androidMode ? (
              <DateTimePicker
                testID="deadline-picker"
                value={draft}
                mode={androidMode}
                is24Hour
                minimumDate={androidMode === 'date' ? new Date() : undefined}
                onChange={(event, picked) => {
                  if (event.type !== 'set' || !picked) {
                    setAndroidMode(null);
                    return;
                  }
                  onDeadline(picked);
                  setAndroidMode(androidMode === 'date' ? 'time' : null);
                }}
              />
            ) : null}
          </>
        )}
        <Text style={[styles.rowHint, { color: colors.muted }]}>{SEATS_TEXT.deadlineHint}</Text>
        {deadline ? (
          <Tap
            onPress={() => onDeadline(null)}
            style={styles.remove}
            accessibilityRole="button"
            testID="deadline-remove"
          >
            <Text style={[styles.edit, { color: colors.primary }]}>{SEATS_TEXT.deadlineRemove}</Text>
          </Tap>
        ) : null}
      </SettingsSheet>
    </>
  );
}

const styles = StyleSheet.create({
  kicker: { ...interLine(12, 16), fontFamily: FONTS.sansSemiBold, marginTop: 18, marginBottom: 8, paddingHorizontal: 4 },
  // Tegningen: 28 fra kanten (skjermen har 20), litt skjevt, med skygge.
  paper: {
    marginHorizontal: 8,
    marginTop: 14,
    borderRadius: 6,
    padding: 6,
    transform: [{ rotate: '-1deg' }],
    shadowColor: '#1A2E1F',
    shadowOpacity: 0.14,
    shadowRadius: 11,
    shadowOffset: { width: 0, height: 10 },
    elevation: 6,
  },
  frame: { borderWidth: 1, borderRadius: 3, padding: 3 },
  inner: { borderWidth: 1, borderRadius: 2, paddingHorizontal: 12, paddingVertical: 14, alignItems: 'center', gap: 6 },
  nameHint: { ...interLine(12, 15), fontFamily: FONTS.sans, textAlign: 'center', marginTop: 10 },
  cardKicker: { ...interLine(12, 15), fontFamily: FONTS.sansSemiBold },
  name: {
    ...fraunces(500, 24, 28.8),
    alignSelf: 'stretch',
    textAlign: 'center',
    minHeight: 44,
    borderBottomWidth: 1.5,
    borderStyle: 'dashed',
    paddingVertical: 0,
  },
  /** Navnet som tekst: samme mål, uten streken, og et langt navn brytes. */
  nameText: { ...fraunces(500, 24, 28.8, { multiline: true }), borderBottomWidth: 0, paddingVertical: 8 },
  when: { ...interLine(13, 16), fontFamily: FONTS.sans },
  details: { ...interLine(12, 15, { multiline: true }), fontFamily: FONTS.sans, textAlign: 'center' },
  // Kickeren over kortet har 8 under, så kortet har ingen egen marg.
  list: { borderWidth: 1, borderRadius: 16, overflow: 'hidden' },
  // Tegningen: 10 over og under, 14 til sidene, 12 mellom etikett og verdi; minst 44 høy (tap-mål).
  row: { flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between', gap: 12, minHeight: TAP, paddingHorizontal: 14, paddingVertical: 10 },
  rowLabel: { ...interLine(12, 16), fontFamily: FONTS.sansSemiBold },
  rowValue: { ...interLine(14, 18, { multiline: true }), fontFamily: FONTS.sans, textAlign: 'right' },
  valueBeside: { flex: 1, minWidth: 0 },
  rowLarge: { flexWrap: 'wrap', rowGap: 2 },
  valueLarge: { flexGrow: 1, flexShrink: 0, maxWidth: '100%' },
  nameField: { minHeight: 50, borderRadius: 12, borderWidth: 1, paddingHorizontal: 14, ...interLine(16, 20), fontFamily: FONTS.sans },
  advanced: {
    minHeight: 52,
    marginTop: 16,
    borderRadius: 16,
    borderWidth: 1,
    paddingHorizontal: 14,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  // #3199: med den største skriften sto tegnet utenfor kortet. Det går ned når det ikke får plass.
  advancedLarge: { flexWrap: 'wrap', paddingVertical: 8 },
  signLarge: { marginLeft: 'auto' },
  advancedText: { ...interLine(15, 18), fontFamily: FONTS.sansSemiBold },
  advancedSign: { ...interLine(20, 24), fontFamily: FONTS.sans },
  edit: { ...interLine(13, 16), fontFamily: FONTS.sansSemiBold },
  settingRow: { flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 52, paddingHorizontal: 14, paddingVertical: 8 },
  seatRow: { flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 64, paddingHorizontal: 14, paddingVertical: 8 },
  grow: { flex: 1, minWidth: 0, gap: 2 },
  // Bryteren er 52 bred. Med 81 prosent til teksten går den ned på telefoner som er 375 brede og
  // smalere. Der er «Venteliste» med største skrift (257) for bred til å stå ved siden av den.
  besideSwitch: { flexBasis: '81%' },
  rowTitle: { ...interLine(15, 18), fontFamily: FONTS.sansSemiBold },
  rowHint: { ...interLine(12, 15, { multiline: true }), fontFamily: FONTS.sans },
  stepper: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  round: { width: TAP, height: TAP, borderRadius: 999, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
  roundGlyph: { ...interLine(20, 22), fontFamily: FONTS.sansSemiBold },
  seatValue: { ...fraunces(600, 22), minWidth: 28, textAlign: 'center', fontVariant: ['tabular-nums'] },
  dimmed: { opacity: 0.4 },
  fieldButton: { minHeight: 50, paddingVertical: 8, borderWidth: 1, borderRadius: 12, paddingHorizontal: 14, justifyContent: 'center' },
  fieldText: { ...interLine(16, 20), fontFamily: FONTS.sans },
  remove: { minHeight: TAP, justifyContent: 'center' },
});
