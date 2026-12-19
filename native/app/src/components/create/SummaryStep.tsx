// native/app/src/components/create/SummaryStep.tsx
// #3097 PR 2: siste steg, «Klar?», som nettets `ReadyStep`
// (`Nyttspill-forslag-klar`, `-ark`, `-plasser`, `-gjenta`).
//
// Øverst invitasjonen slik gjengen får den, med navnet som felt. Under den
// ett kort per tema (#3097 tillegg 5, punkt 8), alle med samme linje, «etikett ·
// verdi» og en pil: «Runden» (Bane, Format, Tee-off og Spillere, hver med status,
// og et trykk tar deg til steget linja hører til), «Plasser og frist» ved åpen
// påmelding og godkjenning, «Regler» og «Penger og sideturnering» (et trykk
// åpner et bunn-ark med bare den linjas felt). «Gjenta hver uke» står under, og
// «Publiser og del invitasjonen» nederst.
//
// Rent presentasjons-lag: skjermen bygger radene med de delte reglene og gir
// arkene sine felt, så denne fila aldri kan vise noe annet enn det som sendes.
// Knappen låses mens skrivingen pågår og åpnes igjen ved feil: et dobbelttrykk
// ville laget to runder.
import { useState, type ReactNode } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import type { ReadySettingsKey } from '../../../../../lib/wizard/readySettingsRules';
import { CREATE_ON_WEB_LABEL, CREATE_ON_WEB_PATH, EDIT_PROFILE_LABEL } from '../../lib/createGameCopy';
import { READY_TEXT, SETTINGS_CARD, SETTINGS_TEXT, SUMMARY_TEXT } from '../../lib/readyCopy';
import { REPEAT_WEEKLY_TITLE } from '../../lib/repeatWeeklyCopy';
import { FONTS, fraunces, interLine, useTheme } from '../../theme';
import { Tap } from '../Tap';
import { WebLinkButton } from '../WebLinkButton';
import { ToggleRow } from './primitives';
import { Checklist, InvitationCard, SettingsRows, type ChecklistRow } from './ReadyParts';
import { SettingsSheet } from './SettingsSheet';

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

/** En INNSTILLINGER-rad med verdien og feltene arket viser. */
export interface SettingsEntry {
  key: ReadySettingsKey;
  value: string;
  sheet: ReactNode;
}

export function SummaryStep({
  name,
  onName,
  cardWhen,
  cardDetails,
  checklist,
  seats = null,
  settings,
  repeatWeekly = null,
  selfPending = false,
  onEditProfile,
  missingLine = null,
  error,
  errorAction = null,
  busy,
  canPublish,
  onPublish,
}: {
  name: string;
  onName: (name: string) => void;
  cardWhen: string | null;
  cardDetails: string;
  checklist: readonly ChecklistRow[];
  /** «Plasser og frist», bare ved åpen påmelding og godkjenning. */
  seats?: ReactNode;
  settings: readonly SettingsEntry[];
  repeatWeekly?: RepeatWeeklyControl | null;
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
  busy: boolean;
  canPublish: boolean;
  onPublish: () => void;
}) {
  const { colors, ui } = useTheme();
  const [open, setOpen] = useState<ReadySettingsKey | null>(null);
  const openEntry = settings.find((entry) => entry.key === open) ?? null;

  return (
    <View testID="create-step-summary">
      <Text style={[styles.title, { color: colors.text }]} accessibilityRole="header">
        {READY_TEXT.title}
      </Text>
      <Text style={[styles.subtitle, { color: colors.muted }]}>{READY_TEXT.subtitle}</Text>

      <InvitationCard name={name} onName={onName} when={cardWhen} details={cardDetails} />

      <Checklist kicker={SUMMARY_TEXT.round} rows={checklist} />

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

      {seats}

      {(['rules', 'money'] as const).map((card) => {
        const rows = settings.filter((entry) => SETTINGS_CARD[entry.key] === card);
        return rows.length > 0 ? (
          <SettingsRows
            key={card}
            kicker={SUMMARY_TEXT[card]}
            testID={`ready-settings-${card}`}
            rows={rows.map((entry) => ({
              key: entry.key,
              label: SETTINGS_TEXT.rows[entry.key],
              value: entry.value,
              onEdit: () => setOpen(entry.key),
            }))}
          />
        ) : null;
      })}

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

      {error ? (
        <Text style={[ui.error, styles.error]} testID="create-error">
          {error}
        </Text>
      ) : null}
      {error && errorAction === 'web' ? (
        <WebLinkButton label={CREATE_ON_WEB_LABEL} path={CREATE_ON_WEB_PATH} testID="create-error-link" />
      ) : null}

      <Tap
        testID="create-publish"
        accessibilityRole="button"
        accessibilityState={{ disabled: busy || !canPublish }}
        style={[styles.publish, { backgroundColor: colors.primary }, (busy || !canPublish) && styles.dimmed]}
        disabled={busy || !canPublish}
        onPress={onPublish}
      >
        <Text style={[styles.publishText, { color: colors.onPrimary }]}>
          {busy ? READY_TEXT.publishPending : READY_TEXT.publishButton}
        </Text>
      </Tap>
      {missingLine && !canPublish ? (
        <Text style={[styles.missing, { color: colors.warningText }]} testID="create-publish-missing">
          {missingLine}
        </Text>
      ) : null}

      <SettingsSheet
        open={openEntry !== null}
        title={openEntry ? SETTINGS_TEXT.rows[openEntry.key] : ''}
        onClose={() => setOpen(null)}
        testID={`ready-sheet-${open ?? 'none'}`}
      >
        {openEntry?.sheet}
      </SettingsSheet>
    </View>
  );
}

const styles = StyleSheet.create({
  // Tegningen: Fraunces 26, så 13 pt dempet linje 4 under.
  title: { ...fraunces(500, 26, 29.9) },
  subtitle: { ...interLine(13, 16), fontFamily: FONTS.sans, marginTop: 4 },
  profile: { marginTop: 12 },
  repeat: { borderWidth: 1, borderRadius: 16, paddingHorizontal: 14, paddingBottom: 12, marginTop: 18 },
  error: { marginTop: 16 },
  publish: { height: 52, borderRadius: 999, alignItems: 'center', justifyContent: 'center', marginTop: 24 },
  publishText: { ...interLine(16, 20), fontFamily: FONTS.sansSemiBold },
  missing: { ...interLine(13, 16, { multiline: true }), fontFamily: FONTS.sansSemiBold, textAlign: 'center', marginTop: 8 },
  dimmed: { opacity: 0.5 },
});
