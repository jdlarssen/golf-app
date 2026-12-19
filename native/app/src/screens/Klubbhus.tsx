// native/app/src/screens/Klubbhus.tsx
// #3101: Klubbhuset, fanen i bunnmenyen (tegningen `3101-klubbhus.html`). Eierens
// svar 18.12: «Ja, bare Baner». Resten av nettets Klubbhus (ny runde, rundene dine,
// klubber, cuper) står på Hjem i appen, eller finnes ikke her ennå.
//
// Skjermen kjenner ingen seksjon. Den tegner overskriften og så seksjonene som står
// på i `KLUBBHUS_SECTIONS`, i lista-rekkefølgen. En ny seksjon endrer ikke denne fila.
//
// Kvitteringen fra «Rett banen» (#3101 PR 2) står øverst til du går videre, som
// kvitteringen for en slettet cup på Hjem.
//
// Som Hjem har den ingen topp-rad: tittelen står 16 pt under statuslinja, og
// stripa over statuslinja står når innholdet ruller under den.
import { useEffect, useRef } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { KEYBOARD_SCROLL_PROPS, useBottomInsetUnlessKeyboard } from '../components/KeyboardInset';
import { StatusBarBand } from '../components/StatusBarBand';
import { COURSE_CHANGE_TEXT } from '../lib/courseCopy';
import { KLUBBHUS_TEXT } from '../lib/klubbhusCopy';
import { KLUBBHUS_SECTIONS } from '../lib/klubbhusSections';
import type { ScreenProps } from '../navigation';
import { FONTS, fraunces, interLine, useTheme } from '../theme';

export function Klubbhus({ navigation, route }: ScreenProps<'Klubbhus'>) {
  const { colors, ui } = useTheme();
  const insets = useSafeAreaInsets();
  const bottomInset = useBottomInsetUnlessKeyboard();
  const notice = route.params?.notice;
  const courseName = route.params?.courseName ?? '';
  useEffect(
    () => navigation.addListener('blur', () => navigation.setParams({ notice: undefined, courseName: undefined })),
    [navigation],
  );
  // Klubbhuset står montert der du forlot det; kvitteringen er øverst.
  const scroll = useRef<ScrollView>(null);
  useEffect(() => {
    if (notice) scroll.current?.scrollTo({ y: 0, animated: false });
  }, [notice]);
  return (
    <>
      <ScrollView
        ref={scroll}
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
        {notice ? (
          <View
            style={[styles.notice, { backgroundColor: colors.surface, borderColor: colors.border }]}
            testID={`klubbhus-notice-${notice}`}
          >
            <Text style={[styles.noticeHeading, { color: colors.text }]}>
              {notice === 'course_saved' ? COURSE_CHANGE_TEXT.savedHeading : COURSE_CHANGE_TEXT.proposedHeading}
            </Text>
            <Text style={ui.muted}>
              {notice === 'course_saved' ? COURSE_CHANGE_TEXT.savedBody(courseName) : COURSE_CHANGE_TEXT.proposedBody}
            </Text>
          </View>
        ) : null}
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
  notice: { borderWidth: 1, borderRadius: 12, paddingVertical: 10, paddingHorizontal: 12, marginTop: 12, gap: 2 },
  noticeHeading: { ...interLine(15, 20), fontFamily: FONTS.sansSemiBold },
});
