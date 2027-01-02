// native/app/src/components/create/InviteEmailFields.tsx
// #3097: «Inviter på e-post» på spillersteget, nettets `InviteEmailForm` og
// `InviteEmailList` i appen. Adressene står i veiviseren til runden publiseres;
// da sender `publishGame` dem gjennom den samme ruta som «Styr spillere» bruker.
//
// Regelen for hva en adresse er, og hvor mange formatet har plass til, er
// nettets (`lib/games/inviteEmail.ts`, `inviteEmailRoom`). En valgt spiller går
// alltid foran en adresse: de som ikke får plass, merkes «Ikke plass» og sendes
// ikke, som på nettet.
import { StyleSheet, Text, TextInput, View } from 'react-native';
import { INVITE_EMAIL } from '../../lib/guestCopy';
import { CTA_TEXT_CAP, DISC_TEXT_CAP, TAP, useTheme } from '../../theme';
import { useStackedText } from '../../lib/useStackedText';
import { LineText, RowEnd, useWrappingRow } from '../LineText';
import { Tap } from '../Tap';
import { Field, MiniChip } from './primitives';
import type { TypedEmailField } from './useTypedInviteEmail';

/** Skjemaet under kortene. Feltet eies av veiviseren (`useTypedInviteEmail`). */
export function InviteEmailForm({
  typed: { inputRef, value, change, canAdd, reason, settle },
}: {
  typed: TypedEmailField;
}) {
  const { colors, ui } = useTheme();
  const error = reason === null ? null : reason === 'invalid' ? INVITE_EMAIL.invalid : INVITE_EMAIL.noRoomLeft;

  function add() {
    if (canAdd) settle();
  }

  return (
    <View testID="create-email-form" style={[ui.card, styles.card]}>
      <Text style={ui.label}>{INVITE_EMAIL.legend}</Text>
      <Text style={ui.muted}>{INVITE_EMAIL.hint}</Text>
      <Field label={INVITE_EMAIL.label}>
        {/* Over feltet: under det ville tastaturet dekket grunnen når lista er lang. */}
        {error ? (
          <Text
            testID="create-email-error"
            style={[ui.muted, { color: colors.danger }]}
            accessibilityLiveRegion="polite"
          >
            {error}
          </Text>
        ) : null}
        <TextInput
          ref={inputRef}
          testID="create-email-input"
          style={ui.input}
          value={value}
          onChangeText={change}
          accessibilityHint={error ?? undefined}
          onSubmitEditing={add}
          placeholderTextColor={colors.muted}
          autoCapitalize="none"
          autoCorrect={false}
          inputMode="email"
          keyboardType="email-address"
          returnKeyType="done"
        />
      </Field>
      <Tap
        testID="create-email-add"
        accessibilityRole="button"
        accessibilityState={{ disabled: !canAdd }}
        disabled={!canAdd}
        onPress={add}
        style={[ui.buttonSecondary, styles.add, !canAdd && styles.dimmed]}
      >
        <Text style={ui.buttonSecondaryText}>{INVITE_EMAIL.add}</Text>
      </Tap>
    </View>
  );
}

/** Adressene så langt. De første `room` sendes ved publisering. */
export function InviteEmailList({
  emails,
  room,
  onRemove,
}: {
  emails: readonly string[];
  room: number;
  onRemove: (email: string) => void;
}) {
  const { colors, ui } = useTheme();
  const wrap = useWrappingRow();
  const stacked = useStackedText();
  if (emails.length === 0) return null;
  const overflow = emails.length > room;
  return (
    <View testID="create-email-list" style={styles.list}>
      <Text style={ui.label}>{INVITE_EMAIL.listLegend}</Text>
      {overflow ? <Text style={ui.muted}>{INVITE_EMAIL.noRoomDescription}</Text> : null}
      <View style={[ui.card, styles.rows]}>
        {emails.map((email, i) => {
          const noRoom = i >= room;
          return (
            <View
              key={email}
              style={[
                styles.row,
                wrap.row,
                stacked && styles.rowAir,
                i > 0 ? { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.divider } : null,
              ]}
            >
              <LineText
                maxFontSizeMultiplier={CTA_TEXT_CAP}
                style={[ui.body, wrap.text ?? styles.email, noRoom ? { color: colors.muted } : null]}
                testID={`create-email-${i}`}
              >
                {email}
              </LineText>
              <RowEnd gap={8}>
                {noRoom ? <MiniChip>{INVITE_EMAIL.noRoom}</MiniChip> : null}
                <Tap
                  testID={`create-email-remove-${i}`}
                  accessibilityRole="button"
                  accessibilityLabel={INVITE_EMAIL.removeAria(email)}
                  onPress={() => onRemove(email)}
                  style={styles.remove}
                >
                  <Text maxFontSizeMultiplier={DISC_TEXT_CAP} style={[ui.body, { color: colors.muted }]}>×</Text>
                </Tap>
              </RowEnd>
            </View>
          );
        })}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  card: { marginTop: 12 },
  add: { marginTop: 12 },
  dimmed: { opacity: 0.5 },
  list: { marginTop: 16, gap: 6 },
  rows: { paddingVertical: 0, gap: 0 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 52 },
  rowAir: { paddingVertical: 8 },
  email: { flex: 1 },
  remove: { width: TAP, height: TAP, alignItems: 'center', justifyContent: 'center' },
});
