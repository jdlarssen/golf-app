// native/app/src/components/create/SummaryStep.tsx
// #3097 tillegg 5, punkt 8: siste steg, «Klar?», etter tegningene `Nyttspill-5-klar`,
// `-mangler`, `-avansert-a`, `-avansert-b` og `-publiser` (lys og natt).
//
// Øverst et sammendrag i ett kort: Format, Bane, Tee, Tee-off og Spillere, med
// verdien til høyre; et trykk på en rad går til steget den hører til. Under det
// «Spillnavn», så «Plasser og frist» ved åpen påmelding og godkjenning. Så raden
// «Vis avanserte innstillinger», som folder ut feltene som ellers lå i bunn-ark
// (scoring, kontingent, under runden, sideturnering og premiebord). «Gjenta hver
// uke» står under, så «Minn gjengen på runden» med «Slik ser den ut» (#2450,
// `Nyttspill-forslag-paminnelse`), så Publiser-knappen med hva som publiseres, og
// «Mangler: …» under den når knappen er grå.
//
// Rent presentasjons-lag: skjermen bygger radene med de delte reglene og gir
// de avanserte feltene sine, så denne fila aldri kan vise noe annet enn det som
// sendes. Knappen låses mens skrivingen pågår og åpnes igjen ved feil: et
// dobbelttrykk ville laget to runder.
import { useState, type ReactNode } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import type { ReadySettingsKey } from '../../../../../lib/wizard/readySettingsRules';
import { CREATE_ON_WEB_LABEL, CREATE_ON_WEB_PATH, EDIT_PROFILE_LABEL } from '../../lib/createGameCopy';
import { READY_TEXT } from '../../lib/readyCopy';
import { REPEAT_WEEKLY_TITLE } from '../../lib/repeatWeeklyCopy';
import { EVENING_REMINDER_TEXT, type EveningReminderPreviewText } from '../../lib/eveningReminderCopy';
import { DISC_TEXT_CAP, FONTS, PILL, fraunces, interLine, useTheme, TITLE_TEXT_CAP } from '../../theme';
import { Tap } from '../Tap';
import { WebLinkButton } from '../WebLinkButton';
import { ToggleRow } from './primitives';
import { AdvancedToggle, Checklist, Kicker, NameField, SwitchCard, type ChecklistRow } from './ReadyParts';

/**
 * #2460 «Gjenta hver uke». Skjermen gir den bare der runden kan gjentas
 * (`canRepeatWeekly`), ellers står bryteren ikke her.
 */
export interface RepeatWeeklyControl {
  value: boolean;
  onChange: (value: boolean) => void;
  /** Linja under bryteren når den er på (`repeatWeeklyNextText`). */
  nextText: string;
}

/**
 * #2450 «Minn gjengen på runden», på fra start. Skjermen gir den der runden har
 * et klokkeslett (ikke «Nå»), ellers står bryteren ikke her.
 */
export interface EveningReminderControl {
  value: boolean;
  onChange: (value: boolean) => void;
  /** «Slik ser den ut» (`eveningReminderPreviewText`); `null` uten tidspunkt. */
  preview: EveningReminderPreviewText | null;
}

/** En avansert innstilling: nøkkelen, verdien og feltene som står i den utfoldede delen. */
export interface SettingsEntry {
  key: ReadySettingsKey;
  value: string;
  sheet: ReactNode;
}

export function SummaryStep({
  name,
  onName,
  checklist,
  checklistNote = null,
  seats = null,
  rules,
  settings,
  repeatWeekly = null,
  eveningReminder = null,
  selfPending = false,
  onEditProfile,
  missingLine = null,
  error,
  errorAction = null,
  publishText,
  busy,
  canPublish,
  onPublish,
}: {
  name: string;
  onName: (name: string) => void;
  checklist: readonly ChecklistRow[];
  /** En rolig linje rett under sjekklista (#3199, #3209). */
  checklistNote?: string | null;
  /** «Plasser og frist», bare ved åpen påmelding og godkjenning. */
  seats?: ReactNode;
  /** #3209: reglene for Byttelag, først i den utfoldede delen og uten kort rundt. */
  rules?: ReactNode;
  settings: readonly SettingsEntry[];
  repeatWeekly?: RepeatWeeklyControl | null;
  eveningReminder?: EveningReminderControl | null;
  /**
   * Din egen profil mangler navn eller handicap (#1979, #2441). Stopper ikke
   * publiseringen, bare starten, så «Rediger profil» står under sjekklista.
   */
  selfPending?: boolean;
  onEditProfile?: () => void;
  /** «Mangler: …» under knappen når den er grå, som nettet. */
  missingLine?: string | null;
  error: string | null;
  /**
   * `'web'`: formatet finnes, men appen har ikke flaten (#1891). Skjermen
   * avgjør (`createFailureBelongsOnWeb`); her rendres bare knappen.
   */
  errorAction?: 'web' | null;
  /** «Publiser — 4 spillere · Best ball · Byneset North» (`publishLabel`). */
  publishText: string;
  busy: boolean;
  canPublish: boolean;
  onPublish: () => void;
}) {
  const { colors, ui } = useTheme();
  const [advancedOpen, setAdvancedOpen] = useState(false);
  const disabled = busy || !canPublish;

  return (
    <View testID="create-step-summary">
      <Text maxFontSizeMultiplier={TITLE_TEXT_CAP} style={[styles.title, { color: colors.text }]} accessibilityRole="header">
        {READY_TEXT.title}
      </Text>

      {/* Tegningen: kortene står 16 fra kanten, tittelen og kickerne 20. */}
      <View style={styles.body}>
        <Checklist rows={checklist} />
        {checklistNote ? <Text style={[ui.muted, styles.note]}>{checklistNote}</Text> : null}

        {selfPending && onEditProfile ? (
          <Tap
            testID="create-warning-profile"
            accessibilityRole="button"
            style={[ui.buttonSecondary, styles.profile]}
            onPress={onEditProfile}
          >
            <Text style={ui.buttonSecondaryText}>{EDIT_PROFILE_LABEL}</Text>
          </Tap>
        ) : null}

        <NameField name={name} onName={onName} />

        {seats}

        <AdvancedToggle open={advancedOpen} onToggle={() => setAdvancedOpen((open) => !open)} />
        {advancedOpen ? rules : null}
        {advancedOpen
          ? settings.map((entry) => (
              <View
                key={entry.key}
                style={[styles.advancedCard, { backgroundColor: colors.surface, borderColor: colors.border }]}
                testID={`ready-advanced-${entry.key}`}
              >
                {entry.sheet}
              </View>
            ))
          : null}

        {repeatWeekly ? (
          // Bryterens egen tittel er overskriften: en kicker «Gjenta» over «Gjenta hver uke» ville vært to like.
          <View style={[styles.repeat, { backgroundColor: colors.surface, borderColor: colors.border }]}>
            <ToggleRow
              testID="create-repeat-weekly"
              label={REPEAT_WEEKLY_TITLE}
              hint={repeatWeekly.value ? repeatWeekly.nextText : undefined}
              value={repeatWeekly.value}
              onChange={repeatWeekly.onChange}
            />
          </View>
        ) : null}

        {eveningReminder ? (
          <>
            <Kicker>{EVENING_REMINDER_TEXT.kicker}</Kicker>
            <SwitchCard
              testID="create-evening-reminder"
              title={EVENING_REMINDER_TEXT.title}
              hint={EVENING_REMINDER_TEXT.when}
              value={eveningReminder.value}
              onChange={eveningReminder.onChange}
            />
            {eveningReminder.value && eveningReminder.preview ? (
              <>
                <Kicker>{EVENING_REMINDER_TEXT.previewKicker}</Kicker>
                <ReminderPreview preview={eveningReminder.preview} />
              </>
            ) : null}
          </>
        ) : null}

        {error ? (
          <Text style={[ui.error, styles.error]} testID="create-error">
            {error}
          </Text>
        ) : null}
        {error && errorAction === 'web' ? (
          <WebLinkButton label={CREATE_ON_WEB_LABEL} path={CREATE_ON_WEB_PATH} testID="create-error-link" />
        ) : null}

        {/* Grå knapp når noe mangler (`Nyttspill-5-mangler`): kantfarge som bunn, dempet tekst. */}
        <Tap
          testID="create-publish"
          accessibilityRole="button"
          accessibilityState={{ disabled }}
          style={[
            styles.publish,
            { backgroundColor: canPublish ? colors.primary : colors.border },
            busy && canPublish && styles.dimmed,
          ]}
          disabled={disabled}
          onPress={onPublish}
        >
          <Text style={[styles.publishText, { color: canPublish ? colors.onPrimary : colors.muted }]}>
            {busy ? READY_TEXT.publishPending : publishText}
          </Text>
        </Tap>
        {missingLine && !canPublish ? (
          <Text style={[styles.missing, { color: colors.warningText }]} testID="create-publish-missing">
            {missingLine}
          </Text>
        ) : null}
      </View>
    </View>
  );
}

/**
 * «Slik ser den ut»: varselet slik spillerne får det kvelden før, som en
 * innboksrad (tegningen: 36 pt ikon med «T», avsender og tidspunkt, tittel og
 * linja under).
 */
function ReminderPreview({ preview }: { preview: EveningReminderPreviewText }) {
  const { colors } = useTheme();
  return (
    <View testID="create-evening-reminder-preview" style={[styles.preview, { backgroundColor: colors.surface2 }]}>
      <View style={[styles.previewIcon, { backgroundColor: colors.primary }]} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
        <Text maxFontSizeMultiplier={DISC_TEXT_CAP} style={[styles.previewIconText, { color: colors.onPrimary }]}>T</Text>
      </View>
      <View style={styles.previewBody}>
        <View style={styles.previewHead} testID="create-evening-reminder-head">
          <Text style={[styles.previewMeta, { color: colors.muted }]}>{EVENING_REMINDER_TEXT.sender}</Text>
          <Text style={[styles.previewMeta, { color: colors.muted }]}>{preview.stamp}</Text>
        </View>
        <Text style={[styles.previewTitle, { color: colors.text }]}>{preview.title}</Text>
        <Text style={[styles.previewDetail, { color: colors.text }]}>{preview.detail}</Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  // Tegningen: Fraunces 26 og 14 ned til sammendraget (skjermen har 20 til sidene).
  title: { ...fraunces(500, 26, 29.9) },
  body: { marginHorizontal: -4, marginTop: 14 },
  profile: { marginTop: 12 },
  note: { marginTop: 8, marginHorizontal: 4 },
  // 14 inni; første felt har ingen luft over seg (`first`), så toppen er også 14.
  advancedCard: { borderWidth: 1, borderRadius: 16, padding: 14, marginTop: 12 },
  repeat: { borderWidth: 1, borderRadius: 16, paddingHorizontal: 14, paddingBottom: 12, marginTop: 18 },
  // Tegningen: 18 i hjørnene, 12 over og under, 14 til sidene, 12 mellom ikonet og teksten.
  preview: { flexDirection: 'row', alignItems: 'flex-start', gap: 12, borderRadius: 18, paddingHorizontal: 14, paddingVertical: 12 },
  previewIcon: { width: 36, height: 36, borderRadius: 10, alignItems: 'center', justifyContent: 'center' },
  previewIconText: { ...fraunces(600, 18) },
  previewBody: { flex: 1, minWidth: 0 },
  previewHead: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', columnGap: 8 },
  previewMeta: { ...interLine(12, 15), fontFamily: FONTS.sans },
  previewTitle: { ...interLine(14, 17), fontFamily: FONTS.sansSemiBold, marginTop: 2 },
  previewDetail: { ...interLine(13, 18.2, { multiline: true }), fontFamily: FONTS.sans },
  error: { marginTop: 16 },
  // Tegningen: 18 over, minst 54 høy, 15 pt halvfet i to linjer om teksten er lang.
  publish: {
    minHeight: 54,
    borderRadius: PILL,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 18,
    paddingVertical: 6,
    marginTop: 18,
  },
  publishText: { ...interLine(15, 19.5, { multiline: true }), fontFamily: FONTS.sansSemiBold, textAlign: 'center' },
  missing: { ...interLine(13, 16, { multiline: true }), fontFamily: FONTS.sansSemiBold, textAlign: 'center', marginTop: 8 },
  dimmed: { opacity: 0.5 },
});
