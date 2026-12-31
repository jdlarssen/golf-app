// native/app/src/components/moderation/ReportOrBlockSheet.tsx
// #3019: arket «Rapporter eller blokker» (Apple 1.2, Google Plays regel om
// brukerskapt innhold). Tegningene på designlerretet er fasiten:
//   2  `Rapport-2-ark-valg`        valget for en person
//   3  `Rapport-3-ark-grunn`       rapporten om en person, med «Blokker … også»
//   4  `Rapport-4-blokker-sporsmal` telefonens spørsmål før blokkering
//   5  `Rapport-5-sendt`           kvitteringen etter rapport
//   6  `Rapport-6-blokkert`        kvitteringen etter blokkering
//   8  `Rapport-8-pamelding-ark`   rapporten om en runde
//   10 `Rapport-10-startbillett-ark` valget mellom runden og en spiller
//
// **Ett ark, tre innganger.** Vennesiden åpner valget for personen (2), påmeldingen
// åpner rapporten om runden (8), og startbilletten åpner valget mellom runden og
// spillerne (10). Alt som skjer etterpå, er likt overalt.
//
// **Spørsmålet før blokkering står alene (4).** Arket skjules før telefonens
// spørsmål kommer, så siden står bak spørsmålet som på tegningen. «Avbryt» tar
// deg tilbake til arket. Spørsmålet vises når arket er borte (`onDismiss`), med
// et tak i tilfelle den ikke kommer.
//
// **Lange lister ruller (#3019, runde 3).** Arket er aldri høyere enn skjermen
// under statuslinja. Innholdet står i en rullende flate, så en runde med mange
// spillere aldri skyver tittelen ut av skjermen.
//
// **Ingenting lagres uten svar fra serveren.** Rapporten går til `POST
// /api/reports` og blokkeringen rett mot `user_blocks` (`data/`). Feiler en av
// dem, står arket med linja om hva som ikke ble lagret. Går rapporten, men
// «Blokker … også» feiler, sier kvitteringen det.
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Alert,
  KeyboardAvoidingView,
  Modal,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
  useWindowDimensions,
} from 'react-native';
import { useWindowInsets } from '../windowInsets';
import { nameInitials } from '../../../../../lib/names/initials';
import { blockUser } from '../../data/blocks';
import {
  REPORT_NOTE_MAX,
  REPORT_REASONS,
  sendReport,
  type ReportReason,
  type ReportTarget,
} from '../../data/reports';
import {
  MODERATION_TEXT,
  ORGANISER_ROLE,
  REPORT_REASON_LABELS,
  blockAlsoFailed,
  blockAlsoLabel,
  blockConfirmMessage,
  blockConfirmTitle,
  blockPersonRow,
  blockPersonSub,
  blockedTitle,
  describeBlockFailure,
  describeReportFailure,
  reportPersonBody,
  reportPersonRow,
  personName,
  reportPersonTitle,
  type Who,
} from '../../lib/moderationCopy';
import {
  DISC_TEXT_CAP,
  PILL,
  FONTS,
  fraunces,
  interLine,
  sheetGrabber,
  sheetScrim,
  useTheme,
  withAlpha,
} from '../../theme';
import { DesignSwitch, listSwitchOffColor } from '../DesignSwitch';
import { useKeyboardGuard, useSheetBottomInsetUnlessKeyboard } from '../KeyboardInset';
import { Tap } from '../Tap';
import { BetaltHakeIcon, BlokkerIcon, ChevronIcon, RapportFlaggIcon } from '../icons/Icons';

/**
 * `organiser`: arrangøren som ikke spiller i runden (#3030). Navnet kan ikke
 * leses i appen, så `name` er `null` og tekstene sier «arrangøren». Blokkeringen
 * trenger bare `userId`.
 */
export type ModerationPerson = { userId: string; name: string | null; organiser?: boolean };

/** Det tekstene omtaler personen med: navnet, eller rollen når navnet ikke finnes. */
const whoOf = (person: ModerationPerson): Who => (person.organiser ? ORGANISER_ROLE : person.name);

/** Runden, med målet rapporten skal ha: id-en, eller lenka fra påmeldingen. */
export type ModerationRound = { target: Extract<ReportTarget, { kind: 'game' | 'game_link' }>; name: string };

/** Hvor arket åpnes fra. */
export type ReportOrBlockStart =
  | { kind: 'person'; person: ModerationPerson }
  | { kind: 'round'; round: ModerationRound }
  | { kind: 'game'; round: ModerationRound; players: readonly ModerationPerson[] };

type Subject = { kind: 'person'; person: ModerationPerson } | { kind: 'round' };

type Step =
  | { kind: 'pick' }
  | { kind: 'choose'; person: ModerationPerson }
  | { kind: 'report'; subject: Subject }
  | { kind: 'sent'; blockFailedFor: ModerationPerson | null }
  | { kind: 'blocked'; person: ModerationPerson };

function firstStep(start: ReportOrBlockStart): Step {
  if (start.kind === 'person') return { kind: 'choose', person: start.person };
  if (start.kind === 'round') return { kind: 'report', subject: { kind: 'round' } };
  return { kind: 'pick' };
}

/** Taket på ventetiden før spørsmålet vises, hvis `onDismiss` aldri kommer. */
const ALERT_FALLBACK_MS = 450;

export type ReportOrBlockSheetProps = {
  start: ReportOrBlockStart;
  /** Deg: blokkeringen lagres med deg som den som blokkerer. */
  blockerId: string;
  /** Arket lukkes. `blocked` er dem som ble blokkert mens det sto åpent. */
  onClose: (outcome: { blocked: string[] }) => void;
};

export function ReportOrBlockSheet({ start, blockerId, onClose }: ReportOrBlockSheetProps) {
  const { colors, scheme } = useTheme();
  const insets = useWindowInsets();
  const bottomInset = useSheetBottomInsetUnlessKeyboard();
  const keyboardGuard = useKeyboardGuard();
  const { height: windowHeight } = useWindowDimensions();

  const [step, setStep] = useState<Step>(() => firstStep(start));
  const [visible, setVisible] = useState(true);
  const [busy, setBusy] = useState(false);
  const [line, setLine] = useState<string | null>(null);
  const [reason, setReason] = useState<ReportReason>('offensive');
  const [note, setNote] = useState('');
  const [blockAlso, setBlockAlso] = useState(false);
  const blocked = useRef<string[]>([]);
  // Spørsmålet som venter på at arket er borte.
  const pendingAlert = useRef<(() => void) | null>(null);
  const alertTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  // `busy` er først låst når den er tegnet; refen stopper trykk nummer to før det.
  const inFlight = useRef(false);

  useEffect(
    () => () => {
      if (alertTimer.current) clearTimeout(alertTimer.current);
    },
    [],
  );

  const close = useCallback(() => {
    if (inFlight.current) return;
    onClose({ blocked: [...blocked.current] });
  }, [onClose]);

  const go = useCallback((next: Step) => {
    setLine(null);
    setStep(next);
  }, []);

  const flushAlert = useCallback(() => {
    if (alertTimer.current) clearTimeout(alertTimer.current);
    alertTimer.current = null;
    const show = pendingAlert.current;
    pendingAlert.current = null;
    show?.();
  }, []);

  const doBlock = useCallback(
    async (person: ModerationPerson) => {
      if (inFlight.current) return;
      inFlight.current = true;
      setVisible(true);
      setBusy(true);
      setLine(null);
      const result = await blockUser(blockerId, person.userId);
      inFlight.current = false;
      setBusy(false);
      if (!result.ok) {
        setLine(describeBlockFailure(result.reason, 'block'));
        return;
      }
      blocked.current.push(person.userId);
      setStep({ kind: 'blocked', person });
    },
    [blockerId],
  );

  const askBlock = useCallback(
    (person: ModerationPerson) => {
      if (inFlight.current) return;
      setLine(null);
      // To knapper, og spørsmålet kan ikke avvises: svaret kommer fra en av dem,
      // som «Fjern venn».
      pendingAlert.current = () =>
        Alert.alert(
          blockConfirmTitle(whoOf(person)),
          blockConfirmMessage(whoOf(person)),
          [
            { text: MODERATION_TEXT.cancel, style: 'cancel', onPress: () => setVisible(true) },
            { text: MODERATION_TEXT.blockConfirm, style: 'destructive', onPress: () => void doBlock(person) },
          ],
          { cancelable: false },
        );
      setVisible(false);
      alertTimer.current = setTimeout(flushAlert, ALERT_FALLBACK_MS);
    },
    [doBlock, flushAlert],
  );

  const submit = useCallback(
    async (subject: Subject) => {
      if (inFlight.current) return;
      inFlight.current = true;
      setBusy(true);
      setLine(null);
      const target: ReportTarget =
        subject.kind === 'person' ? { kind: 'user', userId: subject.person.userId } : roundOf(start).target;
      const result = await sendReport({ target, reason, note });
      if (!result.ok) {
        inFlight.current = false;
        setBusy(false);
        setLine(describeReportFailure(result.reason));
        return;
      }
      let blockFailedFor: ModerationPerson | null = null;
      if (subject.kind === 'person' && blockAlso) {
        const block = await blockUser(blockerId, subject.person.userId);
        if (block.ok) blocked.current.push(subject.person.userId);
        else blockFailedFor = subject.person;
      }
      inFlight.current = false;
      setBusy(false);
      setStep({ kind: 'sent', blockFailedFor });
    },
    [blockAlso, blockerId, note, reason, start],
  );

  const text = { color: colors.text };
  const muted = { color: colors.muted };

  const header = (title: string, subtitle?: string | null) => (
    <View>
      <Text style={[styles.title, text]} accessibilityRole="header" testID="moderation-sheet-title">
        {title}
      </Text>
      {subtitle ? (
        <Text style={[styles.subtitle, muted]} testID="moderation-sheet-subtitle">
          {subtitle}
        </Text>
      ) : null}
    </View>
  );

  const cancelButton = (
    <Tap
      style={styles.cancel}
      onPress={close}
      disabled={busy}
      accessibilityRole="button"
      testID="moderation-cancel"
    >
      <Text style={[styles.cancelText, { color: colors.primary }]}>{MODERATION_TEXT.cancel}</Text>
    </Tap>
  );

  const errorLine = line ? (
    <Text style={[styles.error, { color: colors.danger }]} testID="moderation-error">
      {line}
    </Text>
  ) : null;

  let body: React.ReactNode;
  if (step.kind === 'pick') {
    const round = roundOf(start);
    const players = start.kind === 'game' ? start.players : [];
    body = (
      <>
        {header(MODERATION_TEXT.pickTitle, round.name)}
        <ChoiceRow
          icon={<RapportFlaggIcon color={colors.text} />}
          iconColor={colors.surface2}
          label={MODERATION_TEXT.pickRound}
          sub={MODERATION_TEXT.pickRoundSub}
          last={false}
          onPress={() => go({ kind: 'report', subject: { kind: 'round' } })}
          testID="moderation-pick-round"
        />
        {players.length > 0 ? (
          <Text style={[styles.section, muted]} testID="moderation-pick-players">
            {MODERATION_TEXT.pickPlayers}
          </Text>
        ) : null}
        {players.map((person, index) => (
          <ChoiceRow
            key={person.userId}
            icon={
              <Text maxFontSizeMultiplier={DISC_TEXT_CAP} style={[styles.initials, { color: colors.onStrong }]}>
                {person.organiser ? 'A' : nameInitials(person.name)}
              </Text>
            }
            iconColor={colors.surfaceStrong}
            label={personName(whoOf(person))}
            last={index === players.length - 1}
            onPress={() => go({ kind: 'choose', person })}
            testID={`moderation-pick-${person.userId}`}
          />
        ))}
        {cancelButton}
      </>
    );
  } else if (step.kind === 'choose') {
    const { person } = step;
    body = (
      <>
        {header(MODERATION_TEXT.sheetTitle, person.organiser ? personName(ORGANISER_ROLE) : person.name)}
        <ChoiceRow
          icon={<RapportFlaggIcon color={colors.text} />}
          iconColor={colors.surface2}
          label={reportPersonRow(whoOf(person))}
          sub={MODERATION_TEXT.reportPersonSub}
          last={false}
          disabled={busy}
          onPress={() => go({ kind: 'report', subject: { kind: 'person', person } })}
          testID="moderation-choose-report"
        />
        <ChoiceRow
          icon={<BlokkerIcon color={colors.danger} />}
          iconColor={colors.surface2}
          label={busy ? MODERATION_TEXT.blocking : blockPersonRow(whoOf(person))}
          labelColor={colors.danger}
          sub={blockPersonSub(whoOf(person))}
          last
          disabled={busy}
          onPress={() => askBlock(person)}
          testID="moderation-choose-block"
        />
        {errorLine}
        {cancelButton}
      </>
    );
  } else if (step.kind === 'report') {
    const { subject } = step;
    const person = subject.kind === 'person' ? subject.person : null;
    body = (
      <>
        {person
          ? header(reportPersonTitle(whoOf(person)))
          : header(MODERATION_TEXT.reportRound, roundOf(start).name)}
        <Text style={[styles.lede, muted]}>
          {person ? reportPersonBody(whoOf(person)) : MODERATION_TEXT.roundBody}
        </Text>
        <Text style={[styles.reasonLabel, muted]} nativeID="moderation-reason-label">
          {MODERATION_TEXT.reasonLabel}
        </Text>
        <View
          style={[styles.reasons, { borderColor: colors.border }]}
          accessibilityRole="radiogroup"
          accessibilityLabelledBy="moderation-reason-label"
        >
          {REPORT_REASONS.map((value, index) => {
            const selected = value === reason;
            return (
              <Tap
                key={value}
                onPress={() => setReason(value)}
                disabled={busy}
                accessibilityRole="radio"
                accessibilityState={{ checked: selected, disabled: busy }}
                style={[
                  styles.reason,
                  index < REPORT_REASONS.length - 1 && {
                    borderBottomWidth: 1,
                    borderBottomColor: colors.divider,
                  },
                ]}
                testID={`moderation-reason-${value}`}
              >
                <View style={[styles.radio, { borderColor: selected ? colors.primary : colors.fieldBorder }]}>
                  {selected ? <View style={[styles.radioDot, { backgroundColor: colors.primary }]} /> : null}
                </View>
                <Text style={[styles.reasonText, text, selected ? styles.reasonOn : null]}>
                  {REPORT_REASON_LABELS[value]}
                </Text>
              </Tap>
            );
          })}
        </View>
        <View style={styles.noteField}>
          <Text style={[styles.noteLabel, muted]} nativeID="moderation-note-label">
            {MODERATION_TEXT.noteLabel}
          </Text>
          <TextInput
            value={note}
            onChangeText={setNote}
            multiline
            maxLength={REPORT_NOTE_MAX}
            editable={!busy}
            textAlignVertical="top"
            placeholder={MODERATION_TEXT.notePlaceholder}
            placeholderTextColor={withAlpha(colors.muted, 0.8)}
            accessibilityLabel={MODERATION_TEXT.noteLabel}
            accessibilityLabelledBy="moderation-note-label"
            style={[
              styles.note,
              { borderColor: colors.fieldBorder, backgroundColor: colors.surface, color: colors.text },
            ]}
            testID="moderation-note"
          />
        </View>
        {person ? (
          <View style={styles.switchRow}>
            <Text style={[styles.switchLabel, text]}>{blockAlsoLabel(whoOf(person))}</Text>
            <DesignSwitch
              value={blockAlso}
              disabled={busy}
              onValueChange={setBlockAlso}
              label={blockAlsoLabel(whoOf(person))}
              onColor={colors.primary}
              offColor={listSwitchOffColor(colors, scheme)}
              testID="moderation-block-also"
            />
          </View>
        ) : null}
        {errorLine}
        <Tap
          style={[styles.primary, { backgroundColor: colors.primary }]}
          onPress={() => void submit(subject)}
          disabled={busy}
          accessibilityRole="button"
          accessibilityState={{ disabled: busy }}
          testID="moderation-send"
        >
          <Text style={[styles.primaryText, { color: colors.onPrimary }]}>
            {busy ? MODERATION_TEXT.sending : MODERATION_TEXT.send}
          </Text>
        </Tap>
        {cancelButton}
      </>
    );
  } else {
    const title = step.kind === 'sent' ? MODERATION_TEXT.sentTitle : blockedTitle(whoOf(step.person));
    const lead = step.kind === 'sent' ? MODERATION_TEXT.sentBody : MODERATION_TEXT.blockedBody;
    const failedFor = step.kind === 'sent' ? step.blockFailedFor : null;
    body = (
      <>
        <View style={[styles.check, { backgroundColor: colors.primarySoft }]}>
          <BetaltHakeIcon color={colors.primary} size={28} strokeWidth={2.2} />
        </View>
        <Text style={[styles.receiptTitle, text]} accessibilityRole="header" testID="moderation-receipt-title">
          {title}
        </Text>
        <Text style={[styles.receiptBody, muted]}>{lead}</Text>
        {failedFor ? (
          <Text style={[styles.error, styles.centered, { color: colors.danger }]} testID="moderation-block-also-failed">
            {blockAlsoFailed(whoOf(failedFor))}
          </Text>
        ) : null}
        <Tap
          style={[styles.primary, styles.receiptDone, { backgroundColor: colors.primary }]}
          onPress={close}
          accessibilityRole="button"
          testID="moderation-done"
        >
          <Text style={[styles.primaryText, { color: colors.onPrimary }]}>{MODERATION_TEXT.done}</Text>
        </Tap>
      </>
    );
  }

  const receipt = step.kind === 'sent' || step.kind === 'blocked';

  return (
    <Modal
      transparent
      visible={visible}
      animationType="none"
      onRequestClose={close}
      onDismiss={flushAlert}
    >
      <View style={styles.root}>
        <Tap
          feedback="none"
          style={[StyleSheet.absoluteFill, { backgroundColor: sheetScrim(colors, scheme) }]}
          // Med tastaturet oppe lukker første trykk bare det, så teksten ikke blir borte.
          onPress={() => {
            if (!keyboardGuard()) close();
          }}
          accessible={false}
          testID="moderation-backdrop"
        />
        <KeyboardAvoidingView behavior="padding">
          <View
            style={[
              styles.sheet,
              {
                backgroundColor: colors.surface,
                maxHeight: windowHeight - insets.top - 12,
                paddingBottom: Math.max(20, bottomInset),
              },
            ]}
            accessibilityViewIsModal
            onAccessibilityEscape={close}
            testID="moderation-sheet"
          >
            <View
              style={[styles.grabber, receipt ? styles.grabberReceipt : null, { backgroundColor: sheetGrabber(scheme) }]}
            />
            <ScrollView
              style={styles.scroll}
              contentContainerStyle={styles.content}
              keyboardShouldPersistTaps="handled"
              bounces={false}
              testID="moderation-scroll"
            >
              {body}
            </ScrollView>
          </View>
        </KeyboardAvoidingView>
      </View>
    </Modal>
  );
}

function roundOf(start: ReportOrBlockStart): ModerationRound {
  if (start.kind === 'person') throw new Error('[ReportOrBlockSheet] arket for en person har ingen runde');
  return start.round;
}

/** En rad i valget (2, 10): sirkel, tekst, pil. 64 pt høy, streken under. */
function ChoiceRow({
  icon,
  iconColor,
  label,
  labelColor,
  sub,
  last,
  disabled = false,
  onPress,
  testID,
}: {
  icon: React.ReactNode;
  iconColor: string;
  label: string;
  labelColor?: string;
  sub?: string;
  last: boolean;
  disabled?: boolean;
  onPress: () => void;
  testID: string;
}) {
  const { colors } = useTheme();
  return (
    <Tap
      onPress={onPress}
      disabled={disabled}
      accessibilityRole="button"
      accessibilityState={{ disabled }}
      style={[styles.choice, !last && { borderBottomWidth: 1, borderBottomColor: colors.divider }]}
      testID={testID}
    >
      <View style={[styles.choiceIcon, { backgroundColor: iconColor }]}>{icon}</View>
      <View style={styles.choiceTexts}>
        <Text style={[styles.choiceLabel, { color: labelColor ?? colors.text }]}>{label}</Text>
        {sub ? <Text style={[styles.choiceSub, { color: colors.muted }]}>{sub}</Text> : null}
      </View>
      <ChevronIcon direction="right" color={colors.primary} size={16} strokeWidth={2} />
    </Tap>
  );
}

const TITLE = fraunces(500, 22, 27, { multiline: true });
const RECEIPT_TITLE = fraunces(500, 24, 30, { multiline: true });
const SUBTITLE = interLine(13, 18);
const LEDE = interLine(13, 18, { multiline: true });
const SECTION = interLine(12, 15);
const CHOICE_SUB = interLine(12, 16, { multiline: true });
const RECEIPT_BODY = interLine(15, 21, { multiline: true });

/**
 * Linjeboksen har egne marger (`theme.ts`); tegningens marg legges oppå, så
 * teksten står der tegningen har den.
 */
function shifted<T extends { marginTop: number; marginBottom: number }>(
  line: T,
  { top = 0, bottom = 0 }: { top?: number; bottom?: number },
): T {
  return { ...line, marginTop: line.marginTop + top, marginBottom: line.marginBottom + bottom };
}

const styles = StyleSheet.create({
  root: { flex: 1, justifyContent: 'flex-end' },
  // Tegningene: radius 22 øverst, 10 pt over grep-streken, 20 pt på sidene og
  // 34 under (hjemlinja), 14 pt mellom delene.
  sheet: {
    borderTopLeftRadius: 22,
    borderTopRightRadius: 22,
    paddingTop: 10,
    paddingHorizontal: 20,
    gap: 14,
  },
  grabber: { alignSelf: 'center', width: 40, height: 5, borderRadius: 2.5 },
  grabberReceipt: { marginBottom: 6 },
  // Rullende flate som aldri vokser forbi arkets makshøyde.
  scroll: { flexGrow: 0, flexShrink: 1 },
  content: { gap: 14 },
  title: TITLE,
  subtitle: { ...shifted(SUBTITLE, { top: 2 }), fontFamily: FONTS.sans },
  lede: { ...shifted(LEDE, { top: -6 }), fontFamily: FONTS.sans },
  // Tegning 10: 4 pt ekstra over «En spiller», og 10 pt mindre enn arkets 14 under.
  section: { ...shifted(SECTION, { top: 4, bottom: -10 }), fontFamily: FONTS.sansSemiBold },
  error: { ...interLine(14, 19, { multiline: true }), fontFamily: FONTS.sans },
  centered: { textAlign: 'center' },
  choice: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 64, paddingVertical: 10 },
  choiceIcon: { width: 36, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center' },
  choiceTexts: { flex: 1, minWidth: 0 },
  choiceLabel: { ...interLine(15, 20), fontFamily: FONTS.sansSemiBold },
  choiceSub: { ...shifted(CHOICE_SUB, { top: 2 }), fontFamily: FONTS.sans },
  initials: { fontSize: 13, lineHeight: 16, fontFamily: FONTS.sansSemiBold },
  reasonLabel: { ...shifted(SECTION, { bottom: -6 }), fontFamily: FONTS.sansSemiBold },
  reasons: { borderWidth: 1, borderRadius: 14, overflow: 'hidden' },
  reason: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 48, paddingHorizontal: 14 },
  radio: { width: 22, height: 22, borderRadius: 11, borderWidth: 2, alignItems: 'center', justifyContent: 'center' },
  radioDot: { width: 10, height: 10, borderRadius: 5 },
  reasonText: { ...interLine(15, 20), fontFamily: FONTS.sans },
  reasonOn: { fontFamily: FONTS.sansSemiBold },
  noteField: { gap: 6 },
  noteLabel: { ...interLine(14, 18), fontFamily: FONTS.sansMedium },
  note: {
    minHeight: 76,
    borderWidth: 1,
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 15,
    lineHeight: 20,
    fontFamily: FONTS.sans,
  },
  switchRow: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 44 },
  switchLabel: { ...interLine(15, 20, { multiline: true }), fontFamily: FONTS.sansSemiBold, flex: 1 },
  primary: { minHeight: 52, borderRadius: PILL, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 16 },
  primaryText: { fontSize: 16, lineHeight: 19, fontFamily: FONTS.sansSemiBold, textAlign: 'center' },
  cancel: { minHeight: 44, paddingVertical: 8, alignItems: 'center', justifyContent: 'center', marginTop: -6 },
  cancelText: { fontSize: 15, fontFamily: FONTS.sansSemiBold },
  check: { width: 56, height: 56, borderRadius: 28, alignItems: 'center', justifyContent: 'center', alignSelf: 'center' },
  receiptTitle: { ...RECEIPT_TITLE, textAlign: 'center' },
  receiptBody: { ...shifted(RECEIPT_BODY, { top: -4 }), fontFamily: FONTS.sans, textAlign: 'center' },
  receiptDone: { marginTop: 4 },
});
