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
// Over skjemaet står gjestene arrangøren har hatt med før (#3174). Et trykk fyller ut
// feltene. Det som er skrevet, eier siden (`useTypedGuest`). Er ingenting endret når arrangøren legger til, brukes den samme gjesten, og
// ingen ny lages.
//
// Tee-kategorien klemmes ved lesing, som på nettet (#2437): skjemaet viser en
// kategori teen rater, og plassen i runden får den. Gjesten selv beholder sin egen
// (#3174), så den er riktig i neste runde.
//
// Målene er tegningens (`Nyttspill-4-tee-gjest`): kortet 16 i hjørnene og 14
// inni, feltene 50 høye, en valgt kategori fylt med skoggrønt, og knappen en
// 48 pt pille med ramme. Overskriften over kortet står i setningsstil, ikke
// versaler (DESIGN.md, eierens valg 31.10).
import { useRef, useState } from 'react';
import { ActivityIndicator, StyleSheet, Text, TextInput, View } from 'react-native';
import { clampGenderToTee } from '../../../../../lib/games/clampGenderToTee';
import { guestTeeDb, guestsToOffer, type EarlierGuest } from '../../../../../lib/games/earlierGuests';
import type { GuestTee } from '../../../../../lib/games/guestProfile';
import { PLAYER_NAME_MAX } from '../../../../../lib/moderation/textLimits';
import { createGuest, type CreatedGuest } from '../../data/guests';
import { describeCreateGuestFailure, GUEST_FORM, GUEST_NOT_ADDED } from '../../lib/guestCopy';
import type { TeeGenderAvailability } from '../../lib/teeChoice';
import { FONTS, PILL, interLine, useTheme } from '../../theme';
import { Tap } from '../Tap';
import { EarlierGuests, useGuestScroll, useListWhenIdle, type GuestsInRound } from './EarlierGuests';
import { SameNameHint } from './SameNameHint';
import { useShowStopped, type TypedGuest } from './useTypedGuest';

const TEE_LABELS: Record<GuestTee, string> = {
  M: GUEST_FORM.teeMens,
  D: GUEST_FORM.teeLadies,
  J: GUEST_FORM.teeJuniors,
};

export function GuestForm({
  typed,
  teeAvailability,
  disabled = false,
  earlierGuests,
  inRound = [],
  people,
  onAdded,
  kicker = false,
  testID = 'guest-form',
}: {
  /** «Legg til gjest» over kortet, der ingen knapp alt sier det (spillersteget). */
  kicker?: boolean;
  typed: TypedGuest;
  teeAvailability: TeeGenderAvailability;
  /** Lista er full: knappen står grå. */
  disabled?: boolean;
  /** Gjestene fra før (`useEarlierGuests`), hentet av siden skjemaet står på. */
  earlierGuests: readonly EarlierGuest[];
  /** De som alt er i runden: de tilbys ikke over skjemaet. */
  inRound?: GuestsInRound;
  /** Alle i runden, også de med konto. */
  people: GuestsInRound;
  /**
   * Gjesten er laget. Gir en setning tilbake når neste steg feilet (raden i
   * runden), ellers ingenting, og da tømmes skjemaet. `more`: det er flere gjester
   * fra før å legge til, så skjemaet blir stående.
   */
  onAdded: (guest: CreatedGuest, more: boolean) => Promise<string | null> | void;
  testID?: string;
}) {
  const { colors, ui } = useTheme();
  const { name, hcp, tee, ownTee, setTee, change, nameRef, hcpRef, again, pick: fill, clear, isTyped, stopped } = typed;
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  // `busy` er først låst når den er tegnet; refen stopper trykk nummer to før det.
  const sending = useRef(false);
  // The guest made on a try whose next step failed. A new tap with the same
  // fields retries only that step, so no second guest account is made.
  const [made, setMade] = useState<{ key: string; guest: CreatedGuest } | null>(null);

  const { earlier, field } = useListWhenIdle(earlierGuests, name === '' && hcp === '');
  const { list: listRef, fields: fieldsRef, button: buttonRef, showFields, showList } = useGuestScroll();
  const hcpBox = useRef<View>(null);
  useShowStopped(typed, fieldsRef, hcpBox);

  // En gjest har ikke kjønn (J lagrer ingen), så en junior får første sett.
  const teeShown = clampGenderToTee(tee, teeAvailability, null);
  const blocked = disabled || busy;
  // I en full liste kan det som er skrevet, fortsatt tømmes: «Neste» venter på det.
  const canType = !busy && (!disabled || isTyped);
  const stored = ownTee ?? teeShown;
  const key = `${name.trim()}|${hcp.trim()}|${stored}`;
  // Gikk svaret fra runden tapt, kan gjesten stå i lista likevel. Da er det ikke en annen med
  // samme navn, og et etternavn ville laget en gjest til.
  const sent = again?.id ?? (made?.key === key ? made.guest.id : null);
  const canAdd = !blocked && name.trim() !== '' && hcp.trim() !== '';

  function pick(guest: EarlierGuest) {
    fill(guest);
    setError(null);
    showFields();
  }

  async function add() {
    if (!canAdd || sending.current) return;
    sending.current = true;
    setBusy(true);
    setError(null);
    try {
      const result = again
        ? ({ ok: true, guest: { ...again, ...guestTeeDb(again.tee) } } as const)
        : made?.key === key
          ? ({ ok: true, guest: made.guest } as const)
          : await createGuest({ name, hcp, tee: stored });
      if (!result.ok) {
        setError(describeCreateGuestFailure(result.reason));
        return;
      }
      const more = guestsToOffer(earlier, [...inRound, result.guest]).length > 0;
      const next = await onAdded({ ...result.guest, tee: teeShown }, more);
      setMade(next ? { key, guest: result.guest } : null);
      if (next) {
        setError(next);
        return;
      }
      clear();
      if (more) showList();
    } finally {
      sending.current = false;
      setBusy(false);
    }
  }

  const notAdded = (
    <Text style={[styles.hint, { color: colors.danger }]} testID={`${testID}-not-added`}>
      {GUEST_NOT_ADDED}
    </Text>
  );

  const inputStyle = [
    styles.input,
    { borderColor: colors.fieldBorder, backgroundColor: colors.surface, color: colors.text },
  ];

  return (
    <View testID={testID}>
      <EarlierGuests
        ref={listRef}
        guests={guestsToOffer(earlier, inRound)}
        pickedId={again?.id ?? null}
        disabled={blocked}
        onPick={pick}
        testID={`${testID}-earlier`}
      />
      {kicker ? (
        <Text style={[styles.kicker, { color: colors.muted }]}>{GUEST_FORM.sectionHeading}</Text>
      ) : null}
      <View style={[styles.card, { backgroundColor: colors.surface, borderColor: colors.border }]}>
        <Text style={[styles.hint, { color: colors.muted }]}>{GUEST_FORM.hint}</Text>
        <View style={styles.field} ref={fieldsRef}>
          <Text style={[styles.label, { color: colors.text }]}>{GUEST_FORM.nameLabel}</Text>
          {/* Over feltet: under det ville tastaturet dekket setningen. */}
          {stopped === 'name' ? notAdded : null}
          <TextInput
            ref={nameRef}
            testID={`${testID}-name`}
            style={inputStyle}
            value={name}
            onChangeText={(next) => change('name', next)}
            accessibilityLabel={GUEST_FORM.nameLabel}
            {...field}
            placeholder={GUEST_FORM.namePlaceholder}
            placeholderTextColor={colors.muted}
            autoCapitalize="words"
            autoCorrect={false}
            editable={canType}
            maxLength={PLAYER_NAME_MAX}
          />
        </View>
        <View style={styles.field} ref={hcpBox}>
          <Text style={[styles.label, { color: colors.text }]}>{GUEST_FORM.hcpLabel}</Text>
          {stopped === 'hcp' ? notAdded : null}
          <TextInput
            ref={hcpRef}
            testID={`${testID}-hcp`}
            style={inputStyle}
            value={hcp}
            onChangeText={(next) => change('hcp', next)}
            accessibilityLabel={GUEST_FORM.hcpLabel}
            {...field}
            placeholder={GUEST_FORM.hcpPlaceholder}
            placeholderTextColor={colors.muted}
            // «+» for plusshandicap: tallfeltet på iPhone har ikke pluss.
            keyboardType="numbers-and-punctuation"
            autoCorrect={false}
            editable={canType}
          />
        </View>
        <Text style={[styles.teeLabel, { color: colors.text }]}>{GUEST_FORM.teeLabel}</Text>
        <View style={styles.pills} accessibilityRole="radiogroup">
          {(['M', 'D', 'J'] as const).map((g) => {
            const on = teeShown === g;
            const off = blocked || !teeAvailability[g];
            return (
              <Tap
                key={g}
                testID={`${testID}-tee-${g}`}
                accessibilityRole="radio"
                accessibilityState={{ selected: on, disabled: off }}
                disabled={off}
                onPress={() => setTee(g)}
                style={[
                  styles.pill,
                  on
                    ? { backgroundColor: colors.primary, borderColor: colors.primary }
                    : { backgroundColor: colors.surface, borderColor: colors.border },
                  off && !on && styles.dimmed,
                ]}
              >
                <Text style={[styles.pillText, { color: on ? colors.onPrimary : colors.text }]}>
                  {TEE_LABELS[g]}
                </Text>
              </Tap>
            );
          })}
        </View>
        {/* Mens gjesten legges til, kan det være gjesten selv som alt står der. */}
        {busy ? null : (
          <SameNameHint
            name={name}
            people={people}
            own={sent === null ? [] : [sent]}
            style={styles.hint}
            testID={`${testID}-same-name`}
          />
        )}
        {error ? (
          <Text style={ui.error} testID={`${testID}-error`} accessibilityRole="alert">
            {error}
          </Text>
        ) : null}
        <View ref={buttonRef}>
          <Tap
            testID={`${testID}-submit`}
            accessibilityRole="button"
            accessibilityState={{ disabled: !canAdd }}
            disabled={!canAdd}
            onPress={() => void add()}
            style={[
              styles.submit,
              { borderColor: colors.primary, backgroundColor: colors.surface },
              !canAdd && styles.dimmed,
            ]}
          >
            {busy ? <ActivityIndicator color={colors.primary} /> : null}
            <Text style={[styles.submitText, { color: colors.primary }]}>
              {busy ? GUEST_FORM.submitPending : GUEST_FORM.submitButton}
            </Text>
          </Tap>
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  // Tegningens kicker: 18 over, 8 under, 12 pt halvfet i dempet farge.
  kicker: { ...interLine(12, 16), fontFamily: FONTS.sansSemiBold, marginTop: 18, marginBottom: 8, paddingHorizontal: 4 },
  card: { borderWidth: 1, borderRadius: 16, padding: 14, gap: 12, marginTop: 12 },
  hint: { ...interLine(13, 19), fontFamily: FONTS.sans },
  field: { gap: 6 },
  label: { ...interLine(13, 16), fontFamily: FONTS.sansSemiBold },
  input: { minHeight: 50, paddingVertical: 8, borderWidth: 1, borderRadius: 12, paddingHorizontal: 14, fontSize: 16, fontFamily: FONTS.sans },
  teeLabel: { ...interLine(14, 17), fontFamily: FONTS.sansSemiBold },
  pills: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  pill: { minHeight: 44, paddingVertical: 8, paddingHorizontal: 14, borderRadius: PILL, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
  pillText: { ...interLine(14, 17), fontFamily: FONTS.sansSemiBold, textAlign: 'center' },
  submit: {
    minHeight: 48,
    paddingVertical: 8,
    paddingHorizontal: 16,
    borderRadius: PILL,
    borderWidth: 1,
    flexDirection: 'row',
    gap: 8,
    alignItems: 'center',
    justifyContent: 'center',
  },
  submitText: { ...interLine(15, 18), fontFamily: FONTS.sansSemiBold, flexShrink: 1 },
  dimmed: { opacity: 0.5 },
});
