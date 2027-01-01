// #3174: gjestene arrangøren har hatt med før, over skjemaet «Legg til gjest». Et trykk
// fyller ut navn, handicap og tee. Skjemaet avgjør om det er den samme gjesten eller en ny.
import { useEffect, useRef, useState, type Ref } from 'react';
import { Keyboard, StyleSheet, Text, View } from 'react-native';
import type { EarlierGuest } from '../../../../../lib/games/earlierGuests';
import { fetchEarlierGuests } from '../../data/guests';
import { EARLIER_GUESTS_HEADING } from '../../lib/guestCopy';
import { formatHcpNb } from '../../lib/profileCopy';
import { FONTS, PILL, interLine, useTheme } from '../../theme';
import { useShowOnScreen } from '../KeyboardInset';
import { Tap } from '../Tap';

/** Alle som alt står i runden eller cupen, så ingen tilbys to ganger. */
export type GuestsInRound = readonly { id: string; name: string | null }[];

const NONE: readonly EarlierGuest[] = [];

/**
 * Siden med skjemaet henter lista når den åpnes, før skjemaet, så gjestene oftest står der
 * fra første stund. Er lista tom når `again` endrer seg (skjemaet åpnes, eller siden prøver
 * igjen), hentes den på nytt: et forsøk uten nett gir også en tom liste.
 */
export function useEarlierGuests(again: string | boolean, isOn = true): readonly EarlierGuest[] {
  const [guests, setGuests] = useState(NONE);
  const hasGuests = guests.length > 0;
  useEffect(() => {
    if (!isOn || hasGuests) return;
    void fetchEarlierGuests().then((list) => {
      if (list.length > 0) setGuests(list);
    });
  }, [again, hasGuests, isOn]);
  return guests;
}

/**
 * Lista står over skjemaet og skyver det ned. Kommer den mens noen skriver, venter den til
 * skjemaet er tomt og uten fokus. Står den først, blir den stående. `field` er til feltene.
 */
export function useListWhenIdle(guests: readonly EarlierGuest[], isEmpty: boolean) {
  const [hasFocus, setHasFocus] = useState(false);
  const [isShown, setIsShown] = useState(false);
  if (!isShown && guests.length > 0 && isEmpty && !hasFocus) setIsShown(true);
  return {
    earlier: isShown ? guests : NONE,
    field: { onFocus: () => setHasFocus(true), onBlur: () => setHasFocus(false) },
  };
}

/**
 * Skjermen følger trykkene: et trykk på en gjest viser feltene og knappen, og når gjesten
 * er lagt til, kommer lista tilbake. `list` er rundt lista, `fields` på det første feltet
 * og `button` på «Legg til gjest».
 */
export function useGuestScroll() {
  const showOnScreen = useShowOnScreen();
  const list = useRef<View>(null);
  const fields = useRef<View>(null);
  const button = useRef<View>(null);
  const [added, setAdded] = useState(0);
  const shown = useRef(0);
  // Etter tegningen: den nye gjesten kan ha flyttet lista.
  useEffect(() => {
    if (added === shown.current) return;
    shown.current = added;
    showOnScreen(list.current);
  }, [added, showOnScreen]);
  return {
    list,
    fields,
    button,
    showFields: () => {
      Keyboard.dismiss();
      showOnScreen(fields.current, button.current);
    },
    showList: () => setAdded((n) => n + 1),
  };
}

export function EarlierGuests({
  guests,
  pickedId,
  disabled,
  onPick,
  ref,
  testID,
}: {
  /** `guestsToOffer`. */
  guests: readonly EarlierGuest[];
  /** Gjesten feltene er fylt ut med, så lenge ingenting er endret. */
  pickedId: string | null;
  disabled: boolean;
  onPick: (guest: EarlierGuest) => void;
  ref: Ref<View>;
  testID: string;
}) {
  const { colors } = useTheme();
  if (guests.length === 0) return null;
  return (
    <View style={styles.section} ref={ref} testID={testID}>
      <Text style={[styles.heading, { color: colors.muted }]} accessibilityRole="header">
        {EARLIER_GUESTS_HEADING}
      </Text>
      <View style={styles.pills}>
        {guests.map((guest) => {
          const on = guest.id === pickedId;
          return (
            <Tap
              key={guest.id}
              accessibilityRole="button"
              accessibilityState={{ selected: on, disabled }}
              accessibilityLabel={`${guest.name}, handicap ${formatHcpNb(guest.hcpIndex)}`}
              disabled={disabled}
              onPress={() => onPick(guest)}
              style={[
                styles.pill,
                on
                  ? { backgroundColor: colors.chosenFill, borderColor: colors.primary, borderWidth: 2, paddingHorizontal: 13 }
                  : { backgroundColor: colors.surface, borderColor: colors.fieldBorder },
                disabled && styles.dimmed,
              ]}
              testID={`${testID}-${guest.id}`}
            >
              {/* One text, so the handicap follows the name; an en space is the drawn gap of 8. */}
              <Text style={[styles.name, { color: colors.text }]}>
                {guest.name}
                {'\u2002'}
                <Text style={[styles.hcp, { color: colors.muted }]}>{formatHcpNb(guest.hcpIndex)}</Text>
              </Text>
            </Tap>
          );
        })}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  section: { marginTop: 18 },
  heading: { ...interLine(12, 16), fontFamily: FONTS.sansSemiBold, marginBottom: 8, paddingHorizontal: 4 },
  pills: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  pill: {
    minHeight: 44,
    paddingVertical: 8,
    paddingHorizontal: 14,
    borderRadius: PILL,
    borderWidth: 1,
    justifyContent: 'center',
  },
  name: { ...interLine(15, 18, { multiline: true }), fontFamily: FONTS.sansSemiBold },
  hcp: { ...interLine(15, 18), fontFamily: FONTS.sans, fontVariant: ['tabular-nums'] },
  dimmed: { opacity: 0.5 },
});
