// native/app/src/screens/Courses.tsx
// #3101: banesiden bak raden «Baner» i Klubbhuset (tegningen `3101-klubbhus.html`).
// Innholdet er `CoursesSection`: søk, «Lagt inn av deg» og «Legg til en bane».
//
// Kvitteringen fra «Rett banen» (#3101 PR 2) står øverst til du går videre, som
// kvitteringen for en slettet cup på Hjem. Banen du rettet, er på denne siden, så
// svaret kommer tilbake hit.
//
// Toppen er navigatorens (pila til Klubbhuset); tittelen står i innholdet.
import { useEffect, useRef } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { CoursesSection } from '../components/klubbhus/CoursesSection';
import { KEYBOARD_SCROLL_PROPS, useBottomInsetUnlessKeyboard } from '../components/KeyboardInset';
import { PageTitle } from '../components/PageTitle';
import { COURSE_CHANGE_TEXT } from '../lib/courseCopy';
import { KLUBBHUS_TEXT } from '../lib/klubbhusCopy';
import type { ScreenProps } from '../navigation';
import { FONTS, interLine, useTheme } from '../theme';

export function Courses({ navigation, route }: ScreenProps<'Courses'>) {
  const { colors, ui } = useTheme();
  const bottomInset = useBottomInsetUnlessKeyboard();
  const notice = route.params?.notice;
  const courseName = route.params?.courseName ?? '';
  useEffect(
    () => navigation.addListener('blur', () => navigation.setParams({ notice: undefined, courseName: undefined })),
    [navigation],
  );
  // Siden står montert der du forlot den; kvitteringen er øverst.
  const scroll = useRef<ScrollView>(null);
  useEffect(() => {
    if (notice) scroll.current?.scrollTo({ y: 0, animated: false });
  }, [notice]);
  return (
    <ScrollView
      ref={scroll}
      {...KEYBOARD_SCROLL_PROPS}
      keyboardShouldPersistTaps="handled"
      contentContainerStyle={[ui.scroll, styles.scroll, { paddingBottom: bottomInset + 20 }]}
      testID="courses-screen"
    >
      <PageTitle title={KLUBBHUS_TEXT.courses} size="settings" />
      {notice ? (
        <View
          style={[styles.notice, { backgroundColor: colors.surface, borderColor: colors.border }]}
          testID={`courses-notice-${notice}`}
        >
          <Text style={[styles.noticeHeading, { color: colors.text }]}>
            {notice === 'course_saved' ? COURSE_CHANGE_TEXT.savedHeading : COURSE_CHANGE_TEXT.proposedHeading}
          </Text>
          <Text style={ui.muted}>
            {notice === 'course_saved' ? COURSE_CHANGE_TEXT.savedBody(courseName) : COURSE_CHANGE_TEXT.proposedBody}
          </Text>
        </View>
      ) : null}
      <CoursesSection navigation={navigation} />
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  // Kortene står 16 pt fra kanten og tekstene 20 inn, som på Hjem og i Klubbhuset.
  scroll: { paddingHorizontal: 16, paddingTop: 8 },
  notice: { borderWidth: 1, borderRadius: 12, paddingVertical: 10, paddingHorizontal: 12, marginTop: 12, gap: 2 },
  noticeHeading: { ...interLine(15, 20), fontFamily: FONTS.sansSemiBold },
});
