// native/app/src/components/create/CourseStep.tsx
// Native N6a (#1854, #2753), #3097 PR 4: steg 3 — «Hvor og når?», som nettets
// `BasicsSection` (`Nyttspill-3-bane`, `Nyttspill-forslag-bane`).
//
// #3097 tillegg 5: ett kort, «Bane og tidspunkt», med tre sammenfoldede linjer
// (`FoldLine`): Bane, Tee og Tee-off. Et trykk åpner linja på stedet, og bare én
// linje er åpen om gangen. Velger du en bane, foldes Bane sammen, og Tee åpnes
// når ingen tee er valgt. Velger du en tee, foldes Tee sammen og viser teen. Shotgun-start står som egen linje under kortet. Under
// hver linje er innholdet det samme som før:
//
// - «Sist brukt»: de to banene du brukte sist som kort, med «3 runder i høst»
//   eller «Sist 12. aug» (`recentCourseCards`, nettets regel). En bane du har
//   valgt på en annen måte, står først som «Valgt».
// - Søket over alle baner, og «Finner du ikke banen? Opprett ny bane», som
//   alltid står der (kontrakt-tillegg 18.12).
// - Tee som knapper med fargeprikk og hvem teen er vurdert for, og «Legg til
//   tee» på en valgt bane (`AddTeeSheet`, gjennom ruta til #3104).
// - Tee-off (`TeeOffPicker`): «Nå» eller «Senere», dato og tidshjul.
// - «Shotgun-start» (#2258), med nettets tekst.
//
// Cupen (#2752) bruker samme steg uten «Sist brukt», «Nå», shotgun og «Legg til
// tee», og med tee-off som kan slås av.
//
// **Tee-off kan ikke bli tom.** Et påkrevd felt som starter tomt er den
// vanligste grunnen til at noen står fast i en veiviser. Pickeren sperrer en
// passert tid for i dag, men det er ikke porten: den delte `isTeeOffInPast`
// avgjør ved publisering.
import { useMemo, useState } from 'react';
import { ActivityIndicator, StyleSheet, Text, TextInput, View } from 'react-native';
import {
  recentCourseCardLine,
  recentCourseCards,
  type RecentCourse,
} from '../../../../../lib/wizard/recentCourseCards';
import { holeChoiceLabelKey, holeChoicesFor, type HoleChoice } from '../../../../../lib/games/holeChoice';
import { teeDotColor } from '../../../../../lib/courses/teeColors';
import type { CourseChangeResult } from '../../data/courseChange';
import type { CourseOption } from '../../data/createGame';
import type { TeeDraft } from '../../lib/courseDraft';
import { currentTime, localDay, teeOffPassed } from '../../lib/teeOffChoice';
import {
  ADD_TEE_TEXT,
  recentCardLineText,
  teeOffLineText,
  teeRatingText,
  WHERE_WHEN_TEXT,
} from '../../lib/whereWhenCopy';
import { useStackedText } from '../../lib/useStackedText';
import { fraunces, interLine, FONTS, TAP, useTheme } from '../../theme';
import { useSearchToTop } from '../KeyboardInset';
import { Tap } from '../Tap';
import { KalenderIcon } from '../icons/Icons';
import { WebLinkButton } from '../WebLinkButton';
import { AddTeeSheet } from './AddTeeSheet';
import { FoldLine } from './FoldLine';
import { SegmentedControl } from './SegmentedControl';
import { FIELD_SPACE, linkTarget, SelectRow, ToggleRow } from './primitives';
import { TeeDot } from './TeeDot';
import { TeeOffPicker } from './TeeOffPicker';

type LineId = 'course' | 'tee' | 'teeoff';

/** Store og små bokstaver teller ikke: «byn» finner «Byneset North». */
const normalise = (text: string) => text.trim().toLowerCase();

export function CourseStep({
  courses,
  failed,
  courseId,
  teeBoxId,
  teeOff,
  onCourse,
  onTee,
  onTeeOff,
  onRetry,
  onCreateCourse,
  isAdmin,
  optionalTeeOff,
  recentCourses,
  teeOffNow,
  shotgun,
  holes,
  onAddTee,
  loadPendingSince,
  onTeeAdded,
  nowMs,
}: {
  /** `null` mens hentingen pågår. */
  courses: CourseOption[] | null;
  failed: boolean;
  courseId: string | null;
  teeBoxId: string | null;
  teeOff: Date;
  onCourse: (courseId: string) => void;
  onTee: (teeBoxId: string) => void;
  onTeeOff: (date: Date) => void;
  onRetry: () => void;
  /**
   * #2757: «Finner du ikke banen? Opprett ny bane», med det du har søkt på som
   * forslag til navn. Uten denne er døra borte: skjemaet går tilbake til «Nytt
   * spill», ikke til cupen (#2752).
   */
  onCreateCourse?: (search: string) => void;
  /**
   * En cup kan stå uten starttid (#2752): da starter arrangøren rundene selv. Uten
   * denne er tiden påkrevd, som i et vanlig spill.
   */
  optionalTeeOff?: { enabled: boolean; onEnabled: (enabled: boolean) => void; label: string; hint: string };
  /**
   * Om arrangøren slipper inn i tee-editoren på nettsiden (#1934). Gjelder bare
   * uten «Legg til tee» (cupen). Påkrevd, og med vilje uten default.
   */
  isAdmin: boolean;
  /** #3097 PR 4: «Sist brukt». Utelatt eller tom: bare søket, som for en ny bruker. */
  recentCourses?: readonly RecentCourse[];
  /** #3097 PR 4: «Nå» / «Senere». Utelatt: bare dato og tid. */
  teeOffNow?: { value: boolean; onChange: (now: boolean) => void };
  /** #3097 PR 4: «Shotgun-start». Utelatt: ingen bryter. */
  shotgun?: { value: boolean; onChange: (shotgun: boolean) => void };
  /** #3198: «Hull», rett under banen når den er valgt. Utelatt: formatet har ikke valget. */
  holes?: { value: HoleChoice; onChange: (choice: HoleChoice) => void };
  /** #3097 PR 4: «Legg til tee» på den valgte banen. Utelatt: ingen knapp. */
  onAddTee?: (tee: TeeDraft) => Promise<CourseChangeResult>;
  /** K14-2: når ditt ventende forslag på banen kom, så «Legg til tee» kan si at det nye erstatter det. */
  loadPendingSince?: () => Promise<string | null>;
  /** Teen finnes på banen: hent banene og velg den, etter id når den er et forslag (#3104 19.12). */
  onTeeAdded?: (teeName: string, teeId?: string) => void;
  /** Klokka testene står på. */
  nowMs?: number;
}) {
  const { ref: searchBox, onFocus: searchFocus, onBlur: searchBlur } = useSearchToTop();
  const { colors, ui } = useTheme();
  const stacked = useStackedText();
  const [search, setSearch] = useState('');
  const [searchOpen, setSearchOpen] = useState(false);
  const [addTeeOpen, setAddTeeOpen] = useState(false);
  // Hvilken linje som står åpen. Uten bane åpner Bane; med bane og uten tee
  // åpner Tee; ellers står alle sammenfoldet.
  const [open, setOpen] = useState<LineId | null>(() =>
    courseId === null ? 'course' : teeBoxId === null ? 'tee' : null,
  );
  // Et banevalg er gjort: neste tegning har den nye banen og teen fra veiviseren
  // (begge settes i samme trykk), så linjene velges da. Bane foldes sammen; Tee
  // åpnes når den ikke er valgt (en bane med bare én tee har den valgt).
  const [settling, setSettling] = useState(false);
  if (settling) {
    setSettling(false);
    setOpen(courseId !== null && teeBoxId === null ? 'tee' : null);
  }
  // En tee er valgt (også av veiviseren, etter «Legg til tee»): Tee foldes sammen
  // og viser teen. Bare når Tee står åpen, så en annen åpen linje blir stående.
  const [seenTee, setSeenTee] = useState(teeBoxId);
  if (seenTee !== teeBoxId) {
    setSeenTee(teeBoxId);
    if (teeBoxId !== null && open === 'tee') setOpen(null);
  }
  const toggle = (line: LineId) => setOpen((current) => (current === line ? null : line));
  // Dagen sesongen leses fra, telefonens kalender, fra da steget åpnet.
  const [today] = useState(() => localDay(new Date(nowMs ?? Date.now())));

  const list = useMemo(() => courses ?? [], [courses]);
  const byId = useMemo(() => new Map(list.map((c) => [c.id, c])), [list]);
  const selectedCourse = courseId ? (byId.get(courseId) ?? null) : null;
  const cards = useMemo(
    () => recentCourseCards(recentCourses ?? [], byId.keys(), courseId ?? ''),
    [recentCourses, byId, courseId],
  );
  const hasHistory = cards.some((c) => c.kind === 'recent');
  const needle = normalise(search);
  const matches = needle === '' ? list : list.filter((c) => normalise(c.name).includes(needle));
  // Lista over alle baner står åpen når det ikke finnes kort å velge (en ny
  // bruker): da er lista det eneste valget, og et ekstra trykk i søket ville
  // vært en blindvei. Ellers åpner den seg i søket, som på nettet.
  const showMatches = courses !== null && (searchOpen || needle !== '' || cards.length === 0);

  function choose(id: string) {
    onCourse(id);
    setSearch('');
    setSearchOpen(false);
    setSettling(true);
  }

  const chosenTee = selectedCourse?.tees.find((tee) => tee.id === teeBoxId) ?? null;
  const nowChosen = teeOffNow?.value === true;
  const teeOffIsPast = !nowChosen && teeOffPassed(teeOff, currentTime(nowMs).getTime());

  return (
    <View testID="create-step-course">
      {failed ? (
        <View style={ui.banner}>
          <Text style={ui.error} testID="create-course-error">
            Fikk ikke hentet banene. Sjekk nettet og prøv igjen.
          </Text>
          {/* #2928: en ekte knapp, som «Prøv igjen» i formatsteget. */}
          <Tap
            onPress={onRetry}
            hitSlop={linkTarget().hitSlop}
            testID="create-course-retry"
            accessibilityRole="button"
          >
            <Text style={ui.linkText}>Prøv igjen</Text>
          </Tap>
        </View>
      ) : null}

      {courses === null && !failed ? (
        <View style={ui.banner}>
          <ActivityIndicator color={colors.primary} testID="create-course-loading" />
          <Text style={ui.muted}>Henter banene …</Text>
        </View>
      ) : null}

      <Text style={[ui.kicker, styles.cardTitle]} accessibilityRole="header">
        {WHERE_WHEN_TEXT.cardTitle}
      </Text>
      <View style={[ui.banner, styles.panel]} testID="create-where-when-card">
        <FoldLine
          label={WHERE_WHEN_TEXT.courseLabel}
          testID="create-course-line"
          valueTestID="create-course-value"
          valueText={selectedCourse?.name ?? WHERE_WHEN_TEXT.coursePlaceholder}
          placeholder={selectedCourse === null}
          open={open === 'course'}
          onToggle={() => toggle('course')}
        >
          {hasHistory ? <Text style={ui.kicker}>{WHERE_WHEN_TEXT.recentKicker}</Text> : null}
          {cards.length > 0 ? (
            <View style={styles.grid} testID="create-recent-cards">
              {cards.map((card) => {
                const course = byId.get(card.courseId);
                if (!course) return null;
                const pressed = card.courseId === courseId;
                const line = recentCardLineText(recentCourseCardLine(card, today), course.nineHoles === true);
                return (
                  <Tap
                    key={card.courseId}
                    testID={`create-recent-${card.courseId}`}
                    accessibilityRole="button"
                    accessibilityState={{ selected: pressed }}
                    onPress={() => choose(card.courseId)}
                    style={[
                      styles.card,
                      stacked ? styles.wide : null,
                      pressed
                        ? { backgroundColor: colors.primarySoft, borderColor: colors.primary, ...styles.pressed }
                        : { backgroundColor: colors.surface, borderColor: colors.border },
                    ]}
                  >
                    <Text style={[styles.cardName, { color: colors.text }]}>{course.name}</Text>
                    {line ? <Text style={[styles.cardLine, { color: colors.muted }]}>{line}</Text> : null}
                  </Tap>
                );
              })}
            </View>
          ) : null}

          <View ref={searchBox}>
            <TextInput
              testID="create-course-search"
              style={ui.input}
              value={search}
              onChangeText={(text) => {
                setSearch(text);
                setSearchOpen(true);
              }}
              onFocus={() => {
                setSearchOpen(true);
                searchFocus();
              }}
              onBlur={searchBlur}
              placeholder={WHERE_WHEN_TEXT.searchPlaceholder}
              accessibilityLabel={WHERE_WHEN_TEXT.searchPlaceholder}
              placeholderTextColor={colors.muted}
              autoCapitalize="none"
              autoCorrect={false}
            />
          </View>
          {showMatches ? (
            <View testID="create-course-list">
              {matches.length === 0 ? (
                <Text style={ui.muted} testID="create-course-none">
                  {WHERE_WHEN_TEXT.noMatch}
                </Text>
              ) : (
                matches.map((course) => (
                  <SelectRow
                    key={course.id}
                    testID={`create-course-${course.id}`}
                    title={course.name}
                    subtitle={course.nineHoles ? WHERE_WHEN_TEXT.nineHoles : null}
                    selected={course.id === courseId}
                    onPress={() => choose(course.id)}
                  />
                ))
              )}
            </View>
          ) : null}

          {courses !== null && onCreateCourse ? (
            <View style={styles.inline}>
              <Text style={[ui.muted, styles.small]}>{WHERE_WHEN_TEXT.courseNotFoundHint} </Text>
              <Tap
                testID="create-course-new"
                accessibilityRole="button"
                style={styles.inlineLink}
                onPress={() => onCreateCourse(search.trim())}
              >
                <Text style={[styles.small, styles.link, { color: colors.primary }]}>
                  {WHERE_WHEN_TEXT.courseCreateLink}
                </Text>
              </Tap>
            </View>
          ) : null}
        </FoldLine>

        {holes && selectedCourse !== null ? (
          <HoleChoiceField value={holes.value} nineHoles={selectedCourse.nineHoles ?? false} onChange={holes.onChange} />
        ) : null}

        <FoldLine
          label={WHERE_WHEN_TEXT.teeLabel}
          testID="create-tee-line"
          valueTestID={selectedCourse === null ? 'create-tee-no-course' : 'create-tee-value'}
          valueText={
            selectedCourse === null
              ? WHERE_WHEN_TEXT.teePlaceholderNoCourse
              : (chosenTee?.name ?? WHERE_WHEN_TEXT.teePlaceholder)
          }
          placeholder={chosenTee === null}
          lead={
            chosenTee ? <TeeDot color={teeDotColor({ color: chosenTee.color ?? null, name: chosenTee.name })} /> : undefined
          }
          disabled={selectedCourse === null}
          open={open === 'tee' && selectedCourse !== null}
          onToggle={() => toggle('tee')}
        >
          {selectedCourse !== null ? (
            <>
              {selectedCourse.tees.length === 0 && !onAddTee ? (
                // Cupen, uten «Legg til tee» (#1934): admin får nettets tee-editor,
                // resten får vite hva som må skje.
                isAdmin ? (
                  <>
                    <Text style={ui.muted} testID="create-tee-none">
                      Denne banen har ingen aktive teer. Velg en annen bane, eller
                      legg inn teene på nettsiden.
                    </Text>
                    <WebLinkButton
                      label="Legg inn teer på nettsiden"
                      path={`/admin/courses/${encodeURIComponent(selectedCourse.id)}/edit`}
                      testID="create-tee-none-link"
                    />
                  </>
                ) : (
                  <Text style={ui.muted} testID="create-tee-none">
                    Denne banen har ingen aktive teer. Velg en annen bane, eller be
                    en administrator legge dem inn.
                  </Text>
                )
              ) : null}
              <View style={styles.grid} testID="create-tee-buttons">
                {selectedCourse.tees.map((tee) => {
                  const pressed = tee.id === teeBoxId;
                  return (
                    <Tap
                      key={tee.id}
                      testID={`create-tee-${tee.id}`}
                      accessibilityRole="button"
                      accessibilityState={{ selected: pressed }}
                      onPress={() => {
                        onTee(tee.id);
                        setOpen(null);
                      }}
                      style={[
                        styles.tee,
                        stacked ? styles.wide : null,
                        pressed
                          ? { backgroundColor: colors.primarySoft, borderColor: colors.primary, ...styles.teePressed }
                          : { backgroundColor: colors.surface, borderColor: colors.border },
                      ]}
                    >
                      <View style={styles.teeName}>
                        <TeeDot color={teeDotColor({ color: tee.color ?? null, name: tee.name })} />
                        <Text style={[styles.teeNameText, { color: colors.text }]}>{tee.name}</Text>
                      </View>
                      <Text style={[styles.cardLine, { color: colors.muted }]}>{teeRatingText(tee)}</Text>
                    </Tap>
                  );
                })}
              </View>
              {onAddTee ? (
                <Tap
                  testID="create-tee-add"
                  accessibilityRole="button"
                  style={styles.inlineLink}
                  onPress={() => setAddTeeOpen(true)}
                >
                  <Text style={[styles.small, styles.link, { color: colors.primary }]}>{ADD_TEE_TEXT.link}</Text>
                </Tap>
              ) : null}
            </>
          ) : null}
        </FoldLine>
        {/* Arket står utenfor linja: velger veiviseren den nye teen, foldes Tee
            sammen, og arket med «Banen er lagret» skal ikke forsvinne med den. */}
        {onAddTee && addTeeOpen && selectedCourse !== null ? (
          <AddTeeSheet
            key={selectedCourse.id}
            open
            onClose={() => setAddTeeOpen(false)}
            tees={selectedCourse.tees}
            onSubmit={onAddTee}
            loadPendingSince={loadPendingSince}
            onSaved={(...added) => onTeeAdded?.(...added)}
          />
        ) : null}

        {optionalTeeOff ? (
          // `ToggleRow` har egen luft over; kortet har allerede mellomrommet.
          <View style={styles.cardToggle}>
            <ToggleRow
              label={optionalTeeOff.label}
              hint={optionalTeeOff.hint}
              value={optionalTeeOff.enabled}
              onChange={optionalTeeOff.onEnabled}
              testID="create-teeoff-toggle"
            />
          </View>
        ) : null}
        {optionalTeeOff && !optionalTeeOff.enabled ? null : (
          <FoldLine
            label={WHERE_WHEN_TEXT.teeOffLabel}
            testID="create-teeoff-line"
            valueTestID="create-teeoff-value"
            valueText={nowChosen ? WHERE_WHEN_TEXT.teeOffNow : teeOffLineText(teeOff)}
            danger={teeOffIsPast}
            lead={<KalenderIcon color={colors.muted} size={18} />}
            open={open === 'teeoff'}
            onToggle={() => toggle('teeoff')}
          >
            <TeeOffPicker value={teeOff} onChange={onTeeOff} now={teeOffNow} nowMs={nowMs} courseId={courseId} />
          </FoldLine>
        )}
      </View>

      {shotgun ? (
        <ToggleRow
          label={WHERE_WHEN_TEXT.shotgunLabel}
          hint={WHERE_WHEN_TEXT.shotgunHint}
          value={shotgun.value}
          onChange={shotgun.onChange}
          testID="create-shotgun"
        />
      ) : null}
    </View>
  );
}

/**
 * «Hull» (#3198, tegning A): etikett og piller, åpent i kortet fordi valget
 * endrer hva runden er. På en bane med 9 hull sier linja under at 18 hull er
 * banen to ganger.
 */
function HoleChoiceField({
  value,
  nineHoles,
  onChange,
}: {
  value: HoleChoice;
  nineHoles: boolean;
  onChange: (choice: HoleChoice) => void;
}) {
  const { colors, ui } = useTheme();
  return (
    <View style={styles.holes}>
      <Text style={[styles.holesLabel, { color: colors.text }]}>{WHERE_WHEN_TEXT.holesLabel}</Text>
      <SegmentedControl
        testID="create-holes"
        role="radio"
        value={value}
        onChange={onChange}
        options={holeChoicesFor(nineHoles).map((choice) => ({
          value: choice,
          label: WHERE_WHEN_TEXT[holeChoiceLabelKey(choice, nineHoles)],
          testID: `create-holes-${choice}`,
        }))}
      />
      {nineHoles && value === 'full' ? (
        <Text style={[ui.muted, styles.small]} testID="create-holes-twice">
          {WHERE_WHEN_TEXT.holesTwiceHint}
        </Text>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  // Som `FoldLine`: etikett 13 halvfet, og 6 mellom den og feltet.
  holes: { gap: 6 },
  holesLabel: { ...interLine(13, 16), fontFamily: FONTS.sansSemiBold },
  // Tegningens kort: 16 fra kanten (trinnet har 20), 16 i hjørnene, 14 inni og
  // 14 mellom linjene. Overskriften over står som de andre kickerne.
  cardTitle: { marginTop: 10 },
  panel: { marginTop: 0, marginHorizontal: -4, gap: 14 },
  cardToggle: { marginTop: -FIELD_SPACE },
  // To kort per rad og tre tee-knapper per rad, med 8 mellom, som nettet.
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  // Ett kort per linje med stor skrift, så navnet ikke deles midt i et ord.
  wide: { width: '100%' },
  // Nettets kort: 72 høyt, 16 i hjørnene, 12 × 10 inni. Valgt: 2 pt ramme, og
  // pikselen tas fra luften, så navnet ikke brekker om.
  card: { width: '48%', minHeight: 72, borderRadius: 16, borderWidth: 1, paddingHorizontal: 12, paddingVertical: 10, justifyContent: 'center' },
  pressed: { borderWidth: 2, paddingHorizontal: 11, paddingVertical: 9 },
  cardName: { ...fraunces(600, 16, 19.7, { multiline: true }) },
  cardLine: { ...interLine(12, 14.5, { multiline: true }), fontFamily: FONTS.sans, marginTop: 2 },
  // Nettets tee-knapp: minst 64 høy, 14 i hjørnene, 10 inni.
  tee: { width: '31%', minHeight: 64, borderRadius: 14, borderWidth: 1, padding: 10, justifyContent: 'center' },
  teePressed: { borderWidth: 2, padding: 9 },
  teeName: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  teeNameText: { ...fraunces(600, 15, 18.5, { multiline: true }), flexShrink: 1 },
  inline: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', minHeight: TAP },
  inlineLink: { minHeight: TAP, justifyContent: 'center' },
  small: { fontSize: 13 },
  link: { fontFamily: FONTS.sansSemiBold, textDecorationLine: 'underline' },
});
