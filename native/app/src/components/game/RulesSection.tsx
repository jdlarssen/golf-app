// #2255: «Regler» nederst på spillets side — hvordan spillformen virker.
//
// Appen hadde ingen formatforklaring. Teksten er webbens (`formatGuideCopy.ts`),
// og nøkkelen velges med den delte `resolveFormatContentKey`, så stableford for
// par får 4BBB-teksten som på nettsiden. Flisa «Regler» på billetten ruller hit;
// `headingRef` er det skjermleseren flytter fokus til etter rullingen.
import type { ComponentRef, Ref } from 'react';
import { StyleSheet, Text, View, type LayoutChangeEvent } from 'react-native';
import { resolveFormatContentKey } from '../../../../../lib/games/formatLabel';
import { knockoutBallOf } from '../../../../../lib/games/miniCup';
import { showsStartHoleNote } from '../../../../../lib/games/startHoleNote';
import type { StartType } from '../../../../../lib/games/startType';
import { expectedTeamSize } from '../../../../../lib/games/teamScope';
import { MODE_LABELS, type GameMode } from '../../../../../lib/scoring/modes/types';
import { formatGuideFor } from '../../lib/formatGuideCopy';
import { START_HOLE_NOTE } from '../../lib/formatSetupCopy';
import { KNOCKOUT_BALL_GUIDE } from '../../lib/knockoutSetupCopy';
import { rulesHeading } from '../../lib/ticketCopy';
import { FONTS, useTheme } from '../../theme';

export function RulesSection({
  gameMode,
  modeConfig,
  status,
  startType,
  headingRef,
  onLayout,
}: {
  gameMode: string;
  modeConfig: unknown;
  /** Rundens status og start, til «Start på hull 1» (#3174). */
  status?: string;
  startType?: StartType;
  headingRef?: Ref<ComponentRef<typeof Text>>;
  /** Seksjonens plass i rullevisningen, til flisa «Regler». */
  onLayout?: (event: LayoutChangeEvent) => void;
}) {
  const { colors, ui } = useTheme();
  if (!Object.hasOwn(MODE_LABELS, gameMode)) return null;
  const mode = gameMode as GameMode;
  // #3199: formatets egen tekst handler om fire spillere og én runde.
  const guide = mode === 'mini_cup' && knockoutBallOf(modeConfig)
    ? KNOCKOUT_BALL_GUIDE
    : formatGuideFor(
        resolveFormatContentKey(mode, expectedTeamSize(modeConfig as { team_size?: number } | null)),
      );
  if (!guide) return null;

  return (
    <View onLayout={onLayout} style={styles.section} testID="rules-section">
      <Text
        ref={headingRef}
        accessibilityRole="header"
        style={ui.sectionHead}
        testID="rules-heading"
      >
        {rulesHeading(MODE_LABELS[mode])}
      </Text>
      <View style={[ui.card, styles.card]}>
        <Text style={ui.body}>{guide.summary}</Text>
        {status !== undefined && showsStartHoleNote({ mode, startType, status }) ? (
          <Text style={[ui.body, styles.note]}>{START_HOLE_NOTE}</Text>
        ) : null}
        {guide.points.map((point) => (
          <View key={point} style={styles.point}>
            <View
              style={[styles.dot, { backgroundColor: colors.primary }]}
              accessibilityElementsHidden
              importantForAccessibility="no-hide-descendants"
            />
            <Text style={[ui.body, styles.pointText]}>{point}</Text>
          </View>
        ))}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  section: { gap: 8 },
  // #2700: designets kortradius, som spillerlista over.
  card: { borderRadius: 16 },
  note: { fontFamily: FONTS.sansSemiBold },
  point: { flexDirection: 'row', alignItems: 'flex-start', gap: 10 },
  dot: { width: 6, height: 6, borderRadius: 3, marginTop: 9 },
  pointText: { flex: 1 },
});
