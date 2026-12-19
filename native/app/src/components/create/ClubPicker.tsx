// native/app/src/components/create/ClubPicker.tsx
// #2753: «Hvilken klubb?» øverst på formatsteget for «Klubb-turnering».
//
// Nettets `ClubPicker` (artboardet `Nyttspill-forslag-klubb-forst`): klubbnavnet
// og antall medlemmer, med rollen din der du styrer klubben. Det finnes ikke noe
// «Ingen klubb»: med én klubb er den valgt fra start, ellers venter «Neste» på et
// valg (`lib/wizard/clubChoice.ts`).
//
// #3097 tillegg 5: ett valg gir en kompakt liste, ikke store kort. Hver klubb er
// én rad (`SelectRow`, som banene og formatene), valgt og ikke valgt like høye.
import { StyleSheet, Text, View } from 'react-native';
import type { AppClubOption } from '../../../../../lib/clubs/appClubOptionsView';
import { CLUB_TEXT, clubCardLine } from '../../lib/arrangementCopy';
import { FONTS, interLine, useTheme } from '../../theme';
import { SelectRow } from './primitives';

export function ClubPicker({
  clubs,
  selected,
  onSelect,
}: {
  clubs: readonly AppClubOption[];
  selected: string;
  onSelect: (clubId: string) => void;
}) {
  const { colors, ui } = useTheme();

  return (
    <View testID="create-club-picker" style={styles.picker}>
      <Text style={[ui.kicker, styles.title]} accessibilityRole="header">
        {CLUB_TEXT.legend}
      </Text>
      {/* Radene har 8 over seg og står 16 fra kanten (skjermen har 20). */}
      <View style={styles.list}>
        {clubs.map((club) => (
          <SelectRow
            key={club.id}
            testID={`create-club-${club.id}`}
            title={club.name}
            subtitle={clubCardLine(club.role, club.memberCount)}
            selected={club.id === selected}
            onPress={() => onSelect(club.id)}
          />
        ))}
      </View>
      <Text style={[styles.hint, { color: colors.muted }]}>{CLUB_TEXT.hint}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  picker: { marginBottom: 6 },
  title: { marginTop: 10, paddingHorizontal: 4 },
  list: { marginHorizontal: -4 },
  hint: {
    ...interLine(12, 17.4, { multiline: true }),
    fontFamily: FONTS.sans,
    marginTop: 8 + interLine(12, 17.4, { multiline: true }).marginTop,
  },
});
