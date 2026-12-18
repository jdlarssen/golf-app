// native/app/src/screens/Klubbhus.tsx
// #3101: Klubbhuset, fanen i bunnmenyen (tegningen `3101-klubbhus.html`). Eierens
// svar 18.12: «Ja, bare Baner». Resten av nettets Klubbhus (ny runde, rundene dine,
// klubber, cuper) står på Hjem i appen, eller finnes ikke her ennå.
//
// Skjermen kjenner ingen seksjon. Den tegner overskriften og så seksjonene som står
// på i `KLUBBHUS_SECTIONS`, i lista-rekkefølgen. En ny seksjon endrer ikke denne fila.
//
// Som Hjem har den ingen topp-rad: tittelen står 16 pt under statuslinja, og
// stripa over statuslinja står når innholdet ruller under den.
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { KEYBOARD_SCROLL_PROPS, useBottomInsetUnlessKeyboard } from '../components/KeyboardInset';
import { StatusBarBand } from '../components/StatusBarBand';
import { KLUBBHUS_TEXT } from '../lib/klubbhusCopy';
import { KLUBBHUS_SECTIONS } from '../lib/klubbhusSections';
import type { ScreenProps } from '../navigation';
import { fraunces, useTheme } from '../theme';

export function Klubbhus({ navigation }: ScreenProps<'Klubbhus'>) {
  const { colors, ui } = useTheme();
  const insets = useSafeAreaInsets();
  const bottomInset = useBottomInsetUnlessKeyboard();
  return (
    <>
      <ScrollView
        {...KEYBOARD_SCROLL_PROPS}
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={[
          ui.scroll,
          styles.scroll,
          { paddingTop: insets.top + 16, paddingBottom: bottomInset + 20 },
        ]}
        testID="klubbhus-screen"
      >
        <Text accessibilityRole="header" style={[styles.title, { color: colors.text }]}>
          {KLUBBHUS_TEXT.heading}
        </Text>
        {KLUBBHUS_SECTIONS.filter((section) => section.enabled).map(({ key, heading, Component }) => (
          <View key={key} testID={`klubbhus-section-${key}`}>
            <Text accessibilityRole="header" style={ui.sectionHead}>
              {heading}
            </Text>
            <Component navigation={navigation} />
          </View>
        ))}
      </ScrollView>
      <StatusBarBand color={colors.bg} />
    </>
  );
}

const styles = StyleSheet.create({
  // Kortene står 16 pt fra kanten og tekstene 20 inn, som på Hjem.
  scroll: { paddingHorizontal: 16 },
  title: { ...fraunces(500, 28, undefined, { multiline: true }), marginHorizontal: 4 },
});
