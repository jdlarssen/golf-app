// native/app/src/components/klubbhus/CoursesSection.tsx
// #3101: innholdet på banesiden (`screens/Courses.tsx`, tegningen `3101-klubbhus.html`). Søket gjelder alle
// baner, banene du har lagt inn står under, og «Legg til en bane» åpner «Ny bane».
//
// Søket filtrerer lokalt over `fetchCourses()`, som banesteget i veiviseren: ingen
// lesing per tastetrykk. Tomt søk viser bare «Lagt inn av deg». Begge listene
// hentes på nytt ved hvert fokus, så en bane du nettopp la inn, står der når du
// kommer tilbake.
//
// Et trykk på en bane åpner «Rett banen» (#3101 PR 2): samme skjema som «Ny bane»,
// fylt ut med banen. Svaret kommer tilbake hit som kvittering.
import { useFocusEffect } from '@react-navigation/native';
import { useCallback, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { fetchCourses, type CourseOption } from '../../data/createGame';
import { fetchOwnCourses, type OwnCourse } from '../../data/courses';
import { KLUBBHUS_TEXT, courseMeta, teeCountText } from '../../lib/klubbhusCopy';
import type { ScreenProps } from '../../navigation';
import { useSession } from '../../session';
import { FONTS, interLine, useTheme } from '../../theme';
import { PickerSearchField } from '../PickerSearch';
import { Tap } from '../Tap';
import { ChevronIcon } from '../icons/Icons';

type Row = { id: string; name: string; meta: string };

export function CoursesSection({ navigation }: { navigation: ScreenProps<'Courses'>['navigation'] }) {
  const { ui } = useTheme();
  const { userId } = useSession();
  const [query, setQuery] = useState('');
  const [all, setAll] = useState<CourseOption[] | null>(null);
  const [own, setOwn] = useState<OwnCourse[] | null>(null);
  const [failed, setFailed] = useState(false);

  const load = useCallback(() => {
    // En feilet henting lar det forrige svaret stå; linja sier fra bare når vi
    // ikke har noe å vise.
    void Promise.allSettled([
      fetchOwnCourses(userId).then(setOwn),
      fetchCourses().then(setAll),
    ]).then((results) => setFailed(results.some((result) => result.status === 'rejected')));
  }, [userId]);

  useFocusEffect(load);

  const needle = query.trim().toLowerCase();
  const searching = needle !== '';
  const rows: Row[] | null = searching
    ? (all?.filter((course) => course.name.toLowerCase().includes(needle)).map((course) => ({
        id: course.id,
        name: course.name,
        meta: teeCountText(course.tees.length),
      })) ?? null)
    : (own?.map((course) => ({ id: course.id, name: course.name, meta: courseMeta(course) })) ?? null);

  return (
    <View style={styles.section} testID="klubbhus-courses">
      <PickerSearchField
        value={query}
        onChange={setQuery}
        label={KLUBBHUS_TEXT.searchLabel}
        placeholder={KLUBBHUS_TEXT.searchPlaceholder}
        testID="klubbhus-course-search"
      />

      {searching ? null : (
        <Text accessibilityRole="header" style={ui.sectionHead}>
          {KLUBBHUS_TEXT.ownHeading}
        </Text>
      )}

      {rows === null ? (
        failed ? (
          <View style={styles.failed}>
            <Text style={ui.error} testID="klubbhus-courses-error">
              {KLUBBHUS_TEXT.loadFailed}
            </Text>
            <Tap style={ui.link} accessibilityRole="button" onPress={load} testID="klubbhus-courses-retry">
              <Text style={ui.linkText}>{KLUBBHUS_TEXT.retry}</Text>
            </Tap>
          </View>
        ) : null
      ) : rows.length === 0 ? (
        <Text style={[ui.muted, styles.empty]} testID={searching ? 'klubbhus-no-match' : 'klubbhus-own-empty'}>
          {searching ? KLUBBHUS_TEXT.noMatch : KLUBBHUS_TEXT.ownEmpty}
        </Text>
      ) : (
        <CourseList
          rows={rows}
          onOpen={(courseId) => navigation.navigate('CreateCourse', { courseId, returnTo: 'Courses' })}
          testID={searching ? 'klubbhus-search-results' : 'klubbhus-own-courses'}
        />
      )}

      <Tap
        style={[ui.buttonSecondary, styles.add]}
        accessibilityRole="button"
        onPress={() => navigation.navigate('CreateCourse', { returnTo: 'Courses' })}
        testID="klubbhus-add-course"
      >
        <Text style={ui.buttonSecondaryText}>{KLUBBHUS_TEXT.addCourse}</Text>
      </Tap>
    </View>
  );
}

/** Lista i ett kort, med strek mellom radene, som tegningen. */
function CourseList({ rows, onOpen, testID }: { rows: Row[]; onOpen: (courseId: string) => void; testID: string }) {
  const { colors } = useTheme();
  return (
    <View style={[styles.list, { backgroundColor: colors.surface, borderColor: colors.border }]} testID={testID}>
      {rows.map((row, index) => (
        <Tap
          key={row.id}
          accessibilityRole="button"
          accessibilityLabel={`${row.name}, ${row.meta}`}
          onPress={() => onOpen(row.id)}
          style={[styles.row, index > 0 ? { borderTopWidth: 1, borderTopColor: colors.divider } : null]}
          testID={`klubbhus-course-${row.id}`}
        >
          <View style={styles.rowText}>
            <Text style={[styles.name, { color: colors.text }]}>{row.name}</Text>
            <Text style={[styles.meta, { color: colors.muted }]}>{row.meta}</Text>
          </View>
          <ChevronIcon direction="right" color={colors.muted} size={16} strokeWidth={2} />
        </Tap>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  section: { gap: 8 },
  list: { borderWidth: 1, borderRadius: 14 },
  row: {
    minHeight: 44,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingVertical: 11,
    paddingHorizontal: 12,
  },
  rowText: { flex: 1, minWidth: 0, gap: 2 },
  name: { ...interLine(15, 20, { multiline: true }), fontFamily: FONTS.sansSemiBold },
  meta: { ...interLine(12, 16), fontFamily: FONTS.sans },
  empty: { marginHorizontal: 4 },
  failed: { gap: 4 },
  add: { marginTop: 8 },
});
