// #3174: gruppa en spiller står i. Feltet er tegningens (`11-gjester`): 50 høyt, med
// hvor mange plasser som er tatt. Et trykk viser gruppene med ledig plass for laget.
// Hvilke det er, sier `cupGroups.ts`, som serveren også spør.
import { useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { groupsWithSeat, PLAYERS_IN_GROUP, type CupTeam, type GroupMember } from '../../../../../lib/cup/cupGroups';
import { GUEST_TEXT } from '../../lib/cupSetupCopy';
import { formatMessage } from '../../lib/kavalkadeCopy';
import { FONTS, interLine, useTheme } from '../../theme';
import { ChevronIcon } from '../icons/Icons';
import { Tap } from '../Tap';
import { Card, RadioMark } from './round/parts';

export function GroupSelect({
  others,
  team,
  value,
  onChange,
  disabled,
  testID,
}: {
  /** Alle på lista unntatt spilleren selv. */
  others: readonly GroupMember[];
  team: CupTeam;
  value: number | null;
  onChange: (group: number | null) => void;
  disabled?: boolean;
  testID: string;
}) {
  const { colors } = useTheme();
  const [open, setOpen] = useState(false);

  const taken = (group: number) => others.filter((member) => member.groupNumber === group).length;
  const label = (group: number | null) =>
    group === null
      ? GUEST_TEXT.noGroup
      : formatMessage(GUEST_TEXT.groupSeats, { group, taken: taken(group), seats: PLAYERS_IN_GROUP });
  const offered = groupsWithSeat(others, team).map((seat) => seat.number);
  // Gruppa spilleren alt står i, er alltid et valg, også når den er blitt for full.
  const numbers = value === null || offered.includes(value) ? offered : [value, ...offered].sort((a, b) => a - b);

  return (
    <View>
      <Tap
        accessibilityRole="button"
        accessibilityLabel={`${GUEST_TEXT.group}: ${label(value)}`}
        accessibilityState={{ expanded: open }}
        disabled={disabled}
        onPress={() => setOpen((now) => !now)}
        style={[styles.field, { backgroundColor: colors.surface, borderColor: colors.fieldBorder }, disabled && styles.dimmed]}
        testID={testID}
      >
        <Text style={[styles.value, { color: colors.text }]}>{label(value)}</Text>
        <ChevronIcon up={open} color={colors.muted} size={16} strokeWidth={2} />
      </Tap>
      {open ? (
        <Card style={styles.options}>
          {[...numbers, null].map((group, i) => (
            <Tap
              key={group ?? 'none'}
              accessibilityRole="radio"
              accessibilityState={{ selected: group === value }}
              disabled={disabled}
              onPress={() => {
                onChange(group);
                setOpen(false);
              }}
              style={[styles.option, i > 0 && [styles.ruled, { borderTopColor: colors.divider }], disabled && styles.dimmed]}
              testID={`${testID}-${group ?? 'none'}`}
            >
              <RadioMark on={group === value} />
              <Text style={[styles.optionText, { color: colors.text }]}>{label(group)}</Text>
            </Tap>
          ))}
        </Card>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  field: {
    minHeight: 50,
    borderWidth: 1,
    borderRadius: 12,
    paddingHorizontal: 14,
    paddingVertical: 8,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  value: { ...interLine(16, 20, { multiline: true }), fontFamily: FONTS.sans, flex: 1 },
  options: { marginTop: 8 },
  option: { minHeight: 48, flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 12, paddingVertical: 8 },
  ruled: { borderTopWidth: 1 },
  dimmed: { opacity: 0.45 },
  optionText: { ...interLine(14, 20, { multiline: true }), fontFamily: FONTS.sans, flex: 1 },
});
