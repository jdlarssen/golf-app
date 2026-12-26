// #3174 (tegning 5, `3174-runde8`): stillingen i matchene dine, fast under
// hullnummeret. Én eller to matcher står i hver sin rute. Flere står på én
// linje, og et trykk åpner arket med alle.
import { useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import type { HoleMatches } from '../../lib/roundMatches';
import { useReportSheet } from '../../lib/useReportSheet';
import { useStackedText } from '../../lib/useStackedText';
import { matchesOnHole, standingsLine, standingText } from '../../lib/roundMatchesCopy';
import { FONTS, fraunces, interLine, useTheme } from '../../theme';
import { ChevronIcon } from '../icons/Icons';
import { Tap } from '../Tap';
import { HOLE_TEXT_CAP } from './holeTextCap';
import { MatchSheet } from './MatchSheet';

export function MatchStandings({
  holeNumber,
  matches,
  onSheet,
}: {
  holeNumber: number;
  matches: HoleMatches;
  /** Sier fra når arket åpnes og lukkes. */
  onSheet?: (open: boolean) => void;
}) {
  const { colors, hole } = useTheme();
  // Med stor tekst står rutene under hverandre.
  const stacked = useStackedText();
  const [open, setOpen] = useState(false);
  // Arket står bare i den kompakte visningen, og en trukket match kan ta den bort.
  useReportSheet(open && matches.compact, onSheet);
  const rule = { borderBottomWidth: hole.borderW, borderBottomColor: colors.border };

  if (matches.compact) {
    const count = matchesOnHole(matches.rows.length);
    const line = standingsLine(matches.rows);
    return (
      <>
        <Tap
          accessibilityRole="button"
          accessibilityLabel={`${count}. ${line}`}
          onPress={() => setOpen(true)}
          style={[styles.line, rule]}
          testID="hole-matches-line"
        >
          <View style={styles.lineText}>
            <Text maxFontSizeMultiplier={HOLE_TEXT_CAP} style={[styles.count, { color: colors.text }]}>
              {count}
            </Text>
            <Text
              maxFontSizeMultiplier={HOLE_TEXT_CAP}
              style={[styles.summary, { color: colors.muted }]}
              testID="hole-matches-summary"
            >
              {line}
            </Text>
          </View>
          <ChevronIcon direction="right" color={colors.primary} size={16} strokeWidth={2} />
        </Tap>
        {open ? <MatchSheet holeNumber={holeNumber} matches={matches} onClose={() => setOpen(false)} /> : null}
      </>
    );
  }

  return (
    <View style={[styles.cells, stacked && styles.stacked, rule]} testID="hole-matches">
      {matches.rows.map((row, i) => (
        <View
          key={row.match.id}
          accessible
          accessibilityLabel={`${row.label}: ${standingText(row.standing, row.side)}`}
          style={[
            styles.cell,
            stacked && styles.cellStacked,
            i > 0 &&
              (stacked
                ? { borderTopWidth: hole.borderW, borderTopColor: colors.border }
                : { borderLeftWidth: hole.borderW, borderLeftColor: colors.border }),
          ]}
          testID={`hole-match-${row.match.id}`}
        >
          <Text maxFontSizeMultiplier={HOLE_TEXT_CAP} style={[styles.label, { color: colors.text }]}>
            {row.label}
          </Text>
          <Text maxFontSizeMultiplier={HOLE_TEXT_CAP} style={[styles.result, { color: colors.primary }]}>
            {standingText(row.standing, row.side)}
          </Text>
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  cells: { flexDirection: 'row' },
  stacked: { flexDirection: 'column' },
  cell: {
    flexGrow: 1,
    flexShrink: 1,
    flexBasis: 0,
    minHeight: 48,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    paddingHorizontal: 20,
    paddingVertical: 6,
  },
  // Under hverandre følger høyden teksten, så et langt lagnavn får to linjer.
  cellStacked: { flexGrow: 0, flexShrink: 0, flexBasis: 'auto' },
  label: { ...interLine(14, 20, { multiline: true }), fontFamily: FONTS.sans, flexShrink: 1 },
  result: { ...fraunces(500, 18, 24) },
  line: {
    minHeight: 48,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 20,
    paddingVertical: 6,
  },
  // Tallet til høyre går ned på egen linje når teksten er stor.
  lineText: {
    flex: 1,
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    justifyContent: 'space-between',
    columnGap: 10,
  },
  count: { ...interLine(14, 20, { multiline: true }), fontFamily: FONTS.sansSemiBold },
  summary: { ...interLine(13, 18, { multiline: true }), fontFamily: FONTS.sans },
});
