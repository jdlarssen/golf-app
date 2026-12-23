// #3042 K17: arket «Slag i gruppa» fra «Se alle» på billetten. Én rad per sete,
// i samme rekkefølge som radene på hullsiden, med summen til høyre.
//
// Samme hinne og grep-strek som de andre arkene (`NewVersionSheet.tsx`). Lista
// ruller inne i arket ved stor tekst, og «Lukk» står fast nederst.
import { useEffect, useState } from 'react';
import { AccessibilityInfo, Modal, ScrollView, StyleSheet, Text, View } from 'react-native';
import { strokesPatternLine, type GroupSeat, type GroupStrokes } from '../../lib/groupStrokes';
import {
  GROUP_STROKES_TEXT,
  differenceIntro,
  roundTotalValue,
} from '../../lib/groupStrokesCopy';
import { GUEST_BADGE } from '../../lib/guestCopy';
import { FONTS, TAP, fraunces, interLine, sheetGrabber, sheetScrim, useTheme } from '../../theme';
import { MiniChip } from '../create/primitives';
import { Tap } from '../Tap';
import { useWindowInsets } from '../windowInsets';

function useReduceMotion(): boolean {
  const [reduce, setReduce] = useState(false);
  useEffect(() => {
    let active = true;
    void AccessibilityInfo.isReduceMotionEnabled()
      .then((value) => {
        if (active) setReduce(value);
      })
      .catch(() => undefined);
    const sub = AccessibilityInfo.addEventListener('reduceMotionChanged', setReduce);
    return () => {
      active = false;
      sub.remove();
    };
  }, []);
  return reduce;
}

/** Linja under navnet: den laveste i en match med forskjell, ellers mønsteret. */
function seatLine(seat: GroupSeat, difference: boolean): string | null {
  if (difference && seat.total === 0) return GROUP_STROKES_TEXT.lowest;
  return strokesPatternLine(seat.perHole);
}

export function GroupStrokesSheet({ group, onClose }: { group: GroupStrokes; onClose: () => void }) {
  const { colors, scheme } = useTheme();
  const insets = useWindowInsets();
  const reduceMotion = useReduceMotion();
  const { seats, difference, teamBall } = group;
  const intro = difference
    ? differenceIntro(seats.length)
    : teamBall
      ? GROUP_STROKES_TEXT.teamsIntro
      : GROUP_STROKES_TEXT.playersIntro;

  return (
    <Modal
      visible
      transparent
      animationType={reduceMotion ? 'none' : 'slide'}
      onRequestClose={onClose}
      testID="group-strokes-modal"
    >
      <View style={styles.root}>
        <Tap
          feedback="none"
          style={[StyleSheet.absoluteFill, { backgroundColor: sheetScrim(colors, scheme) }]}
          onPress={onClose}
          accessible={false}
          testID="group-strokes-scrim"
        />
        <View
          style={[styles.sheet, { backgroundColor: colors.bg, paddingBottom: 16 + insets.bottom }]}
          accessibilityViewIsModal
          onAccessibilityEscape={onClose}
          testID="group-strokes-sheet"
        >
          <View style={[styles.grabber, { backgroundColor: sheetGrabber(scheme) }]} />
          <ScrollView style={styles.scroll} bounces={false}>
            <Text style={[styles.title, { color: colors.text }]} accessibilityRole="header">
              {difference ? GROUP_STROKES_TEXT.matchTitle : GROUP_STROKES_TEXT.groupTitle}
            </Text>
            <Text style={[styles.intro, { color: colors.muted }]} testID="group-strokes-intro">
              {intro}
            </Text>
            <View style={[styles.card, { backgroundColor: colors.surface, borderColor: colors.border }]}>
              {seats.map((seat, index) => {
                const name = seat.isMe && !teamBall ? `${seat.name} (deg)` : seat.name;
                const line = seatLine(seat, difference);
                const value = roundTotalValue(seat.total);
                return (
                  <View
                    key={seat.id}
                    accessible
                    accessibilityLabel={[
                      name,
                      seat.isGuest ? GUEST_BADGE : null,
                      `${value} slag`,
                      line,
                    ]
                      .filter(Boolean)
                      .join(', ')}
                    style={[styles.row, index > 0 && [styles.ruled, { borderTopColor: colors.border }]]}
                    testID={`group-strokes-row-${seat.id}`}
                  >
                    <View style={styles.who}>
                      <View style={styles.nameLine}>
                        <Text style={[styles.name, { color: colors.text }]}>{name}</Text>
                        {seat.isGuest ? <MiniChip>{GUEST_BADGE}</MiniChip> : null}
                      </View>
                      {line ? (
                        <Text style={[styles.line, { color: colors.muted }]} testID={`group-strokes-line-${seat.id}`}>
                          {line}
                        </Text>
                      ) : null}
                    </View>
                    <Text style={[styles.total, { color: colors.text }]} testID={`group-strokes-total-${seat.id}`}>
                      {value}
                    </Text>
                  </View>
                );
              })}
            </View>
          </ScrollView>
          <Tap
            accessibilityRole="button"
            onPress={onClose}
            style={[styles.close, { borderColor: colors.primary }]}
            testID="group-strokes-close"
          >
            <Text style={[styles.closeText, { color: colors.primary }]}>{GROUP_STROKES_TEXT.close}</Text>
          </Tap>
        </View>
      </View>
    </Modal>
  );
}

const TITLE_LINE = fraunces(500, 22, 28, { multiline: true });
const TOTAL_LINE = fraunces(600, 28, 32);

const styles = StyleSheet.create({
  root: { flex: 1, justifyContent: 'flex-end' },
  sheet: {
    maxHeight: '90%',
    borderTopLeftRadius: 22,
    borderTopRightRadius: 22,
    paddingTop: 10,
    paddingHorizontal: 16,
    gap: 12,
  },
  grabber: { alignSelf: 'center', width: 40, height: 4, borderRadius: 2 },
  scroll: { flexGrow: 0, flexShrink: 1 },
  title: TITLE_LINE,
  intro: { ...interLine(14, 20, { multiline: true }), fontFamily: FONTS.sans, marginTop: 2, marginBottom: 10 },
  card: { borderWidth: 1, borderRadius: 14 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 64, paddingHorizontal: 12, paddingVertical: 9 },
  ruled: { borderTopWidth: 1 },
  who: { flex: 1 },
  nameLine: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', columnGap: 6 },
  name: { ...interLine(15, 20, { multiline: true }), fontFamily: FONTS.sansSemiBold, flexShrink: 1 },
  line: { ...interLine(13, 18, { multiline: true }), fontFamily: FONTS.sans },
  total: { ...TOTAL_LINE, fontVariant: ['tabular-nums'], minWidth: 40, textAlign: 'right' },
  close: {
    minHeight: Math.max(48, TAP),
    borderWidth: 1,
    borderRadius: 999,
    paddingHorizontal: 16,
    paddingVertical: 8,
    alignItems: 'center',
    justifyContent: 'center',
  },
  closeText: { ...interLine(16, 20), fontFamily: FONTS.sansSemiBold },
});
