// native/app/src/components/terminliste/TerminRow.tsx
// #2838: én runde i terminlista. Flyttet ut av `screens/Terminliste.tsx` i
// #2753, så Hjem-seksjonen «Klubbturneringer» viser radene likt (én hjem for
// raden, trap 4).
import type { ReactNode } from 'react';
import { StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { Tap } from '../Tap';
import type { AppTerminEntry } from '../../../../../lib/games/appTerminView';
import { capacityState, terminTimeNote } from '../../../../../lib/games/terminliste';
import type { AppLeagueSummary } from '../../../../../lib/league/appLeagueView';
import { nameInitials } from '../../../../../lib/names/initials';
import { formatClock, usableZone } from '../../lib/display';
import { useStackedText } from '../../lib/useStackedText';
import { teeOffZoneSuffix } from '../../../../../lib/format/zoneTime';
import { LEAGUE_TEXT } from '../../lib/leagueCopy';
import {
  TERMIN_TEXT,
  courseFormatLine,
  rowA11yLabel,
  signUpLabel,
  seatLineText,
  socialProofText,
  timeNoteText,
} from '../../lib/terminlisteCopy';
import { DISC_TEXT_CAP, FONTS, TAP, fraunces, interLine, useTheme } from '../../theme';

/** Den største skriften klokka vokser til. */
const CLOCK_TEXT_CAP = 1.6;
/** Den bredeste klokka i Fraunces 600 på 20 pt: «00:00» er 59,3 pt. */
const CLOCK_WIDTH = 60;
/** Luften til høyre i tidskolonnen, og streken. */
const TIME_AIR = 11;

/** Tidskolonnen vokser med klokka. 72 pt med vanlig skrift, som tegnet. */
function useTimeWidth(): number {
  const { fontScale } = useWindowDimensions();
  return Math.max(72, Math.ceil(CLOCK_WIDTH * Math.min(fontScale, CLOCK_TEXT_CAP) + TIME_AIR));
}

/**
 * Én runde: klokka med den lille linja under, navnet, «Bane · Format · lag på N»,
 * én tredje linje og «Meld på» / «Be om plass». Hele raden er ett trykkpunkt;
 * knappen er tegnet, ikke en egen trykkflate. En full runde har ingen knapp.
 */
export function TerminRow({
  entry,
  onPress,
  showClub = false,
}: {
  entry: AppTerminEntry;
  onPress: () => void;
  /** Hjem (#2753): klubben står foran banen, siden et medlem kan være med i flere klubber. */
  showClub?: boolean;
}) {
  const { colors } = useTheme();
  const timeWidth = useTimeWidth();
  const stacked = useStackedText();
  // #3099: klokka står på rundens egen klokke (`entry.timezone`; mangler den, er det
  // en runde fra før og enhetens tid). Blokken er for smal til «10:00 lokal tid»
  // på én linje, så «lokal tid» står på egen liten linje under klokka, som på nettet.
  const clock = formatClock(entry.scheduled_tee_off_at, entry.timezone);
  const zoneNote =
    clock !== null && usableZone(entry.timezone) ? teeOffZoneSuffix(entry.timezone, 'no').trim() : '';
  const note = timeNoteText(terminTimeNote(entry));
  const courseFormat = [
    showClub ? entry.clubName : null,
    courseFormatLine(entry.course_name, entry.modeLabel, entry.teamSize),
  ]
    .filter(Boolean)
    .join(' · ');
  const label = rowA11yLabel({
    name: entry.name,
    full: entry.full,
    cta: entry.cta,
    clock: clock !== null && zoneNote !== '' ? `${clock} ${zoneNote}` : clock,
    note,
    courseFormat,
    third: entry.capacity ? seatLineText(entry.capacity) : entry.socialProof ? socialProofText(entry.socialProof) : null,
  });
  return (
    <Tap
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={onPress}
      style={[styles.row, stacked && styles.rowWrap]}
      testID={`terminliste-row-${entry.id}`}
    >
      <View style={[styles.time, { width: timeWidth, borderRightColor: colors.divider }]}>
        <Text
          numberOfLines={1}
          maxFontSizeMultiplier={CLOCK_TEXT_CAP}
          style={[styles.clock, { color: clock ? colors.text : colors.muted }]}
          testID={`terminliste-clock-${entry.id}`}
        >
          {clock ?? '–'}
        </Text>
        {zoneNote !== '' ? (
          <Text style={[styles.note, { color: colors.muted }]} testID={`terminliste-zone-${entry.id}`}>
            {zoneNote}
          </Text>
        ) : null}
        {note ? <Text style={[styles.note, { color: colors.muted }]}>{note}</Text> : null}
      </View>
      <View style={stacked ? styles.bodyWrap : styles.body}>
        <Text style={[styles.name, { color: colors.text }]}>{entry.name}</Text>
        <Text style={[styles.line, { color: colors.muted }]}>{courseFormat}</Text>
        <ThirdLine entry={entry} />
      </View>
      {entry.full ? null : entry.cta === 'direct' ? (
        <View style={[styles.cta, { backgroundColor: colors.primary }]} testID={`terminliste-cta-${entry.id}`}>
          <Text style={[styles.ctaText, { color: colors.onPrimary }]}>{TERMIN_TEXT.signUp}</Text>
        </View>
      ) : (
        <View style={[styles.cta, { borderColor: colors.primary, borderWidth: 1 }]} testID={`terminliste-cta-${entry.id}`}>
          <Text style={[styles.ctaText, { color: colors.primary }]}>{TERMIN_TEXT.request}</Text>
        </View>
      )}
    </Tap>
  );
}

/**
 * #2839: en klubbliga du kan melde deg på, som en rad i samme kort som rundene,
 * med samme flate, luft og tekststil. En liga har ingen klokke, så blokken til
 * venstre har «Liga» og «starter» i klokkens stil og bredde; da står navnet
 * på linje med rundenavnene. «Meld på» står som på en runde, og et trykk åpner
 * ligasiden.
 */
export function TerminLeagueRow({
  league,
  onPress,
  showStartNote = true,
}: {
  league: AppLeagueSummary;
  onPress: () => void;
  /** Av i blokken «Klubbligaer», der startdagen er gått og det ikke står noen dato over raden. */
  showStartNote?: boolean;
}) {
  const { colors } = useTheme();
  const timeWidth = useTimeWidth();
  const stacked = useStackedText();
  return (
    <Tap
      accessibilityRole="button"
      accessibilityLabel={`${league.name}. ${LEAGUE_TEXT.homeNotJoined}. ${signUpLabel(league.name)}`}
      onPress={onPress}
      style={[styles.row, stacked && styles.rowWrap]}
      testID={`home-joinable-league-${league.id}`}
    >
      <View style={[styles.time, { width: timeWidth, borderRightColor: colors.divider }]} testID={`home-joinable-league-time-${league.id}`}>
        <Text numberOfLines={1} maxFontSizeMultiplier={CLOCK_TEXT_CAP} style={[styles.clock, { color: colors.text }]}>
          {LEAGUE_TEXT.homeSeasonLabel}
        </Text>
        {showStartNote ? <Text style={[styles.note, { color: colors.muted }]}>{LEAGUE_TEXT.homeSeasonNote}</Text> : null}
      </View>
      <View style={stacked ? styles.bodyWrap : styles.body}>
        <Text style={[styles.name, { color: colors.text }]}>{league.name}</Text>
        <Text style={[styles.line, { color: colors.muted }]} testID={`home-joinable-league-line-${league.id}`}>
          {LEAGUE_TEXT.homeNotJoined}
        </Text>
      </View>
      <View style={[styles.cta, { backgroundColor: colors.primary }]}>
        <Text style={[styles.ctaText, { color: colors.onPrimary }]}>{TERMIN_TEXT.signUp}</Text>
      </View>
    </Tap>
  );
}

/** Plass-linja, «Fullt», vennene som er med, antallet, eller ingenting. */
function ThirdLine({ entry }: { entry: AppTerminEntry }) {
  const { colors } = useTheme();
  const stacked = useStackedText();
  if (entry.capacity) {
    const { fillRatio, tone } = capacityState(entry.capacity);
    const warn = tone !== 'normal';
    return (
      <View style={[styles.third, stacked && styles.thirdStacked]} testID={`terminliste-seats-${entry.id}`}>
        <View style={[styles.track, { backgroundColor: colors.trackBg }]}>
          <View
            style={[styles.fill, { width: `${Math.round(fillRatio * 100)}%`, backgroundColor: warn ? colors.warning : colors.primary }]}
          />
        </View>
        <Text
          numberOfLines={stacked ? undefined : 1}
          style={[styles.small, styles.seatLabel, warn ? { color: colors.warningText, fontFamily: FONTS.sansSemiBold } : { color: colors.muted }]}
        >
          {seatLineText(entry.capacity)}
        </Text>
      </View>
    );
  }
  if (entry.full) {
    return (
      <View style={styles.third}>
        <Text style={[styles.small, { color: colors.warningText, fontFamily: FONTS.sansSemiBold }]}>{TERMIN_TEXT.full}</Text>
      </View>
    );
  }
  const text = entry.socialProof ? socialProofText(entry.socialProof) : null;
  if (text === null || !entry.socialProof) return null;
  const friends = entry.socialProof.knownFriendNames;
  return (
    <View style={styles.third} testID={`terminliste-proof-${entry.id}`}>
      {friends.map((friend, i) => (
        <View
          key={`${friend}-${i}`}
          accessibilityElementsHidden
          importantForAccessibility="no-hide-descendants"
          style={[
            styles.bubble,
            { backgroundColor: colors.primarySoft },
            i > 0 && { marginLeft: -6, borderWidth: 2, borderColor: colors.surface },
          ]}
        >
          <Text maxFontSizeMultiplier={DISC_TEXT_CAP} style={[styles.bubbleText, { color: colors.primary }]}>{nameInitials(friend)}</Text>
        </View>
      ))}
      <Text style={[styles.small, { color: colors.muted, marginLeft: friends.length > 0 ? 4 : 0 }]}>{text}</Text>
    </View>
  );
}

export function TerminDayHeading({ title, label }: { title: string; label?: string | null }) {
  const { colors } = useTheme();
  const stacked = useStackedText();
  return (
    <View style={[styles.heading, stacked && styles.headingStacked]} accessibilityRole="header" accessible testID="termin-day-heading">
      <Text style={[styles.headingTitle, { color: colors.text }]}>{title}</Text>
      {label ? <Text style={[styles.headingLabel, { color: colors.muted }]}>{label}</Text> : null}
    </View>
  );
}

export function TerminDayCard({ children }: { children: ReactNode }) {
  const { colors } = useTheme();
  return <View style={[styles.card, { backgroundColor: colors.surface, borderColor: colors.border }]}>{children}</View>;
}

const styles = StyleSheet.create({
  heading: { flexDirection: 'row', alignItems: 'baseline', gap: 10, marginBottom: 8, paddingHorizontal: 4 },
  headingStacked: { flexWrap: 'wrap', rowGap: 0 },
  headingTitle: { ...fraunces(600, 18, 22) },
  headingLabel: { ...interLine(12, 15), fontFamily: FONTS.sans },
  card: { borderWidth: 1, borderRadius: 16, overflow: 'hidden' },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 14, paddingVertical: 12, minHeight: TAP },
  // Nettet: 56 innhold + 10 luft + 1 strek (content-box), og klokka flyter ut i luften når «09:20» er bredere enn 56.
  // RN klipper i stedet, så blokken har 5 pt mer innhold (61 + 10 + 1) og tallene står i ro.
  time: { paddingRight: 10, borderRightWidth: 1, alignItems: 'center' },
  // Proporsjonale tall som i artboardet: tabellsifrene gjør «09:20» for bred for de 56 pt, og klokka brekker.
  clock: { ...fraunces(600, 20, 24) },
  note: { ...interLine(11, 14), fontFamily: FONTS.sans },
  body: { flex: 1, minWidth: 0 },
  // Med stor skrift går knappen ned på egen linje, i stedet for å ta plassen fra navnet på runden.
  // 150 pt holder navnet ved siden av klokka på en smal iPhone. Uten krymping, som i `LineText.tsx`.
  rowWrap: { flexWrap: 'wrap' },
  bodyWrap: { flexGrow: 1, flexShrink: 0, flexBasis: 150 },
  name: { ...interLine(15, 20, { multiline: true }), fontFamily: FONTS.sansSemiBold },
  line: { ...interLine(12, 16, { multiline: true }), fontFamily: FONTS.sans, marginTop: 2 },
  third: { flexDirection: 'row', alignItems: 'center', marginTop: 6, gap: 6 },
  // Med stor skrift har teksten hele bredden, og søylen står over.
  thirdStacked: { flexDirection: 'column', alignItems: 'flex-start' },
  small: { ...interLine(11, 14, { multiline: true }), fontFamily: FONTS.sans, flexShrink: 1 },
  // Teksten går først: søylen (64 pt i artboardet) gir etter, så «40 av 40 plasser ledige» står på én linje ved 390 pt.
  track: { width: 64, minWidth: 8, flexShrink: 1, height: 6, borderRadius: 3, overflow: 'hidden' },
  seatLabel: { flexShrink: 0 },
  fill: { height: 6 },
  bubble: { width: 22, height: 22, borderRadius: 11, alignItems: 'center', justifyContent: 'center' },
  bubbleText: { fontSize: 9, fontFamily: FONTS.sansSemiBold },
  cta: { minHeight: 36, paddingHorizontal: 14, borderRadius: 999, alignItems: 'center', justifyContent: 'center' },
  ctaText: { ...interLine(13, 16), fontFamily: FONTS.sansSemiBold },
});
