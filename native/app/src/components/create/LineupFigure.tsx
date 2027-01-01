// native/app/src/components/create/LineupFigure.tsx
// #3097 PR 3: prikkfiguren på det store formatkortet, som nettets
// `FormatLineupFigure` (variant `card`). Geometrien er den delte
// (`lib/wizard/lineupFigure.ts`): hvor mange prikker, hvor de står og fargen
// deres. Her tegnes den med views i stedet for SVG, skalert fra figurens
// `viewBox` til størrelsen, så tekstfonten («mot») er appens Inter.
//
// Pynt: figuren er skjult for skjermleseren, for linja under navnet sier det
// samme («Lag · 2 mot 2»).
import { StyleSheet, Text, View } from 'react-native';
import type { FormatLineup } from '../../../../../lib/wizard/formatLineup';
import { cardFigure, type LineupColor } from '../../../../../lib/wizard/lineupFigure';
import { FORMAT_GRID_TEXT } from '../../lib/formatPickCopy';
import { DISC_TEXT_CAP, FONTS, useTheme, type ThemeColors } from '../../theme';

/** Bredden «mot» midtstilles i, rundt figurens `x`. */
const LABEL_BOX = 40;

function colorFor(colors: ThemeColors, role: LineupColor): string {
  switch (role) {
    case 'solo':
      return colors.lineupSolo;
    case 'team':
      return colors.primary;
    case 'sideA':
      return colors.playerA;
    case 'sideB':
      return colors.playerB;
  }
}

export function LineupFigure({ lineup }: { lineup: FormatLineup }) {
  const { colors } = useTheme();
  const figure = cardFigure(lineup);
  const [, , boxW, boxH] = figure.viewBox.split(' ').map(Number);
  const scale = figure.height / boxH!;
  const width = boxW! * scale;
  return (
    <View
      testID="create-format-lineup"
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={{ width, height: figure.height }}
    >
      {figure.pill ? (
        <View
          testID="create-format-lineup-pill"
          style={[
            styles.pill,
            {
              left: 1 * scale,
              top: 1 * scale,
              width: figure.pill.width * scale,
              height: 22 * scale,
              borderRadius: 11 * scale,
              borderWidth: 1.5 * scale,
              borderColor: colors.accent,
            },
          ]}
        />
      ) : null}
      {figure.dots.map((dot, i) => (
        <View
          key={i}
          testID="create-format-lineup-dot"
          style={[
            styles.dot,
            {
              left: (dot.cx - dot.r) * scale,
              top: (dot.cy - dot.r) * scale,
              width: dot.r * 2 * scale,
              height: dot.r * 2 * scale,
              borderRadius: dot.r * scale,
              backgroundColor: colorFor(colors, dot.color),
            },
          ]}
        />
      ))}
      {figure.label ? (
        <Text
          testID="create-format-lineup-versus"
          maxFontSizeMultiplier={DISC_TEXT_CAP}
          style={[
            styles.label,
            {
              color: colors.muted,
              fontSize: figure.label.size * scale,
              lineHeight: figure.label.size * scale * 1.2,
              // SVG-teksten står på grunnlinja `y`; her midt på linja over den.
              top: (figure.label.y - figure.label.size * 0.85) * scale,
            },
            figure.label.anchor === 'middle'
              ? { left: figure.label.x * scale - LABEL_BOX / 2, width: LABEL_BOX, textAlign: 'center' }
              : { left: figure.label.x * scale },
          ]}
        >
          {FORMAT_GRID_TEXT.versus}
        </Text>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  dot: { position: 'absolute' },
  pill: { position: 'absolute' },
  label: { position: 'absolute', fontFamily: FONTS.sansSemiBold },
});
