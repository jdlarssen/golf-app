// native/app/src/components/create/GuestForm.tsx
// #3097: «Legg til gjest», nettets `GuestPlayerFields` (`Nyttspill-4-tee-gjest`)
// i appen. Brukes av «+ Gjest» i «Nytt spill» og under «Styr spillere».
//
// Skjemaet lager gjesten selv (`createGuest`): et ugyldig navn eller handicap
// stoppes på telefonen med nettets feiltekst, før et kall går ut. Hva som skjer
// med gjesten etterpå, avgjør flaten: veiviseren legger den i lista, «Styr
// spillere» skriver raden i runden. Feiler det neste steget, gir `onAdded`
// setningen tilbake, og den står her under knappen.
//
// Tee-kategorien klemmes ved lesing, som på nettet (#2437): skjemaet viser og
// sender en kategori teen rater, også når teen bare har dame- eller juniorsett.
import { useState } from 'react';
import { ActivityIndicator, StyleSheet, Text, TextInput, View } from 'react-native';
import { clampGenderToTee } from '../../../../../lib/games/clampGenderToTee';
import type { GuestTee } from '../../../../../lib/games/guestProfile';
import { createGuest, type CreatedGuest } from '../../data/guests';
import { describeCreateGuestFailure, GUEST_FORM } from '../../lib/guestCopy';
import type { TeeGenderAvailability } from '../../lib/teeChoice';
import { useTheme } from '../../theme';
import { Tap } from '../Tap';
import { Chips, Field } from './primitives';

const TEE_LABELS: Record<GuestTee, string> = {
  M: GUEST_FORM.teeMens,
  D: GUEST_FORM.teeLadies,
  J: GUEST_FORM.teeJuniors,
};

export function GuestForm({
  teeAvailability,
  disabled = false,
  onAdded,
  testID = 'guest-form',
}: {
  teeAvailability: TeeGenderAvailability;
  /** Lista er full: knappen står grå. */
  disabled?: boolean;
  /**
   * Gjesten er laget. Gir en setning tilbake når neste steg feilet (raden i
   * runden), ellers ingenting, og da tømmes skjemaet.
   */
  onAdded: (guest: CreatedGuest) => Promise<string | null> | void;
  testID?: string;
}) {
  const { colors, ui } = useTheme();
  const [name, setName] = useState('');
  const [hcp, setHcp] = useState('');
  const [tee, setTee] = useState<GuestTee>('M');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const teeShown = clampGenderToTee(tee, teeAvailability);
  const blocked = disabled || busy;
  const canAdd = !blocked && name.trim() !== '' && hcp.trim() !== '';

  async function add() {
    if (!canAdd) return;
    setBusy(true);
    setError(null);
    try {
      const result = await createGuest({ name, hcp, tee: teeShown });
      if (!result.ok) {
        setError(describeCreateGuestFailure(result.reason));
        return;
      }
      const next = await onAdded(result.guest);
      if (next) {
        setError(next);
        return;
      }
      setName('');
      setHcp('');
      setTee('M');
    } finally {
      setBusy(false);
    }
  }

  return (
    <View testID={testID} style={[ui.card, styles.card]}>
      <Text style={ui.muted}>{GUEST_FORM.hint}</Text>
      <Field label={GUEST_FORM.nameLabel}>
        <TextInput
          testID={`${testID}-name`}
          style={ui.input}
          value={name}
          onChangeText={setName}
          placeholder={GUEST_FORM.namePlaceholder}
          placeholderTextColor={colors.muted}
          autoCapitalize="words"
          autoCorrect={false}
          editable={!blocked}
          maxLength={80}
        />
      </Field>
      <Field label={GUEST_FORM.hcpLabel}>
        <TextInput
          testID={`${testID}-hcp`}
          style={ui.input}
          value={hcp}
          onChangeText={setHcp}
          placeholder={GUEST_FORM.hcpPlaceholder}
          placeholderTextColor={colors.muted}
          // «+» for plusshandicap: tallfeltet på iPhone har ikke pluss.
          keyboardType="numbers-and-punctuation"
          autoCorrect={false}
          editable={!blocked}
        />
      </Field>
      <Field label={GUEST_FORM.teeLabel}>
        <Chips
          testID={`${testID}-tee`}
          value={teeShown}
          onChange={setTee}
          options={(['M', 'D', 'J'] as const).map((g) => ({
            value: g,
            label: TEE_LABELS[g],
            testID: `${testID}-tee-${g}`,
            disabled: blocked || !teeAvailability[g],
          }))}
        />
      </Field>
      {error ? (
        <Text style={ui.error} testID={`${testID}-error`} accessibilityRole="alert">
          {error}
        </Text>
      ) : null}
      <Tap
        testID={`${testID}-submit`}
        accessibilityRole="button"
        accessibilityState={{ disabled: !canAdd }}
        disabled={!canAdd}
        onPress={() => void add()}
        style={[ui.buttonSecondary, styles.submit, !canAdd && styles.dimmed]}
      >
        <View style={styles.submitInner}>
          {busy ? <ActivityIndicator color={colors.primary} /> : null}
          <Text style={ui.buttonSecondaryText}>
            {busy ? GUEST_FORM.submitPending : GUEST_FORM.submitButton}
          </Text>
        </View>
      </Tap>
    </View>
  );
}

const styles = StyleSheet.create({
  card: { marginTop: 12 },
  submit: { marginTop: 12 },
  submitInner: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  dimmed: { opacity: 0.5 },
});
