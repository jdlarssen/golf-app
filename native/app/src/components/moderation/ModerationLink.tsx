// native/app/src/components/moderation/ModerationLink.tsx
// #3019: den stille lenka som åpner «Rapporter eller blokker»: under «Fjern venn»
// (tegning 1A), nederst på startbilletten (9) og under påmeldingskortet (7).
// Dempet tekst uten ramme, 44 pt høy, så Apple finner den uten at den roper til
// vennene. Margen over settes av skjermen, fordi den er ulik på de tre stedene.
import { StyleSheet, Text, type StyleProp, type ViewStyle } from 'react-native';
import { FONTS, useTheme } from '../../theme';
import { Tap } from '../Tap';

export function ModerationLink({
  label,
  onPress,
  style,
  testID,
}: {
  label: string;
  onPress: () => void;
  style?: StyleProp<ViewStyle>;
  testID: string;
}) {
  const { colors } = useTheme();
  return (
    <Tap style={[styles.link, style]} onPress={onPress} accessibilityRole="button" testID={testID}>
      <Text style={[styles.text, { color: colors.muted }]}>{label}</Text>
    </Tap>
  );
}

const styles = StyleSheet.create({
  link: { minHeight: 44, paddingHorizontal: 14, marginHorizontal: 16, alignItems: 'center', justifyContent: 'center' },
  text: { fontSize: 15, lineHeight: 19, fontFamily: FONTS.sansSemiBold, textAlign: 'center' },
});
