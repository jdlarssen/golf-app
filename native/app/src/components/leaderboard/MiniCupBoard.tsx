// #3199 (tegningene «Stillingen» og «Resultatet»): matchene i en minicup.
// Underveis står de alene, med de siste øverst når de er i gang. Ferdig står
// plassene på den mørke flaten først. Bare den som vant hele sluttspillet, er gull.
// Ordene kommer ferdige fra `lib/leaderboard/miniCupText.ts`.
import { StyleSheet, Text, View } from 'react-native';
import {
  miniCupBoard,
  miniCupPlaces,
  miniCupResultSections,
  spokenText,
  type MiniCupMatchRow,
  type MiniCupPlaces,
  type MiniCupSection,
  type MiniCupTextOptions,
} from '../../../../../lib/leaderboard/miniCupText';
import { CHAMP } from '../../../../../lib/og/palette';
import type { MiniCupResult } from '../../../../../lib/scoring/modes/miniCup';
import { MINI_CUP_TEXT, miniCupT } from '../../lib/miniCupCopy';
import { openRoundCardLabel } from '../../lib/roundCardCopy';
import type { OpenerOf } from '../../lib/useBoardSheet';
import { useStackedText } from '../../lib/useStackedText';
import { FONTS, fraunces, interLine, useTheme } from '../../theme';
import { ChevronIcon } from '../icons/Icons';
import { Tap } from '../Tap';
import { CardRow } from './CardRow';
import { RESULT_BOX_TEXT_CAP, RESULT_TEXT_CAP } from './resultTextCap';

/** Plasskolonnen i tegningen, med 6 pt til navnet. */
const PLACE_W = 40;
/** Plassen er ikke avgjort: kampen om den ble aldri ferdig. */
const NO_PLACE = '–';

/** Stillingen mens runden går. Overskriften «Stillingen» står på skjermen. */
export function MiniCupLive({
  result,
  text,
  anyStrokes,
  openerOf,
}: {
  result: MiniCupResult;
  text: MiniCupTextOptions;
  /** Om noen har ført et slag, på et hvilket som helst hull. */
  anyStrokes: boolean;
  /** #3199: raden åpner matchen hull for hull. */
  openerOf?: OpenerOf;
}) {
  const { colors } = useTheme();
  const board = miniCupBoard(result, { ...text, anyStrokes });
  return (
    <View testID="mini-cup-board">
      {board.after ? (
        <Text style={[styles.after, { color: colors.muted }]} testID="mini-cup-after">
          {board.after}
        </Text>
      ) : null}
      <Sections sections={board.sections} openerOf={openerOf} />
    </View>
  );
}

/** Resultatet under toppen: de fire plassene, så matchene med de siste først. */
export function MiniCupFinished({
  result,
  text,
  viewerUserId,
  onOpenCard,
  openerOf,
}: {
  result: MiniCupResult;
  text: MiniCupTextOptions;
  viewerUserId: string | null;
  /** #3113: raden åpner kortet til spilleren. */
  onOpenCard?: (userId: string) => void;
  /** #3199: raden åpner matchen hull for hull. */
  openerOf?: OpenerOf;
}) {
  const { colors, scheme } = useTheme();
  const head = [styles.headText, { color: colors.onStrong }];
  const places = miniCupPlaces(result, text.t);
  return (
    <View testID="mini-cup-result">
      <View
        style={[
          styles.slab,
          { backgroundColor: colors.boardSlab },
          scheme === 'dark' && { borderWidth: 1, borderColor: colors.boardSlabBorder },
        ]}
        testID="leaderboard-table"
      >
        <View style={styles.row} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
          <Text maxFontSizeMultiplier={RESULT_BOX_TEXT_CAP} style={[head, styles.headPlace]}>
            {places.place}
          </Text>
          <Text maxFontSizeMultiplier={RESULT_TEXT_CAP} style={[head, styles.headPlayer]}>
            {places.player}
          </Text>
        </View>
        {places.rows.map((row) => (
          <PlaceRow
            key={row.userId}
            row={row}
            placeLabel={places.place}
            name={text.nameOf(row.userId)}
            you={row.userId === viewerUserId}
            onOpenCard={onOpenCard}
          />
        ))}
      </View>
      <View style={styles.matches}>
        <Sections sections={miniCupResultSections(result, text)} openerOf={openerOf} />
      </View>
    </View>
  );
}

function PlaceRow({
  row,
  placeLabel,
  name,
  you,
  onOpenCard,
}: {
  row: MiniCupPlaces['rows'][number];
  /** «Plass», eller «Nr.» i runde 1 av et sluttspill. */
  placeLabel: string;
  name: string;
  you: boolean;
  onOpenCard?: (userId: string) => void;
}) {
  const { colors } = useTheme();
  const stacked = useStackedText();
  const winner = row.isChampion;
  const cell = [
    styles.cell,
    { backgroundColor: colors.surface },
    winner && [styles.cellWinner, { borderColor: CHAMP }],
  ];
  const ink = { color: colors.text };
  const place = row.place === null ? NO_PLACE : String(row.place);
  return (
    <CardRow
      onPress={onOpenCard ? () => onOpenCard(row.userId) : undefined}
      hint={openRoundCardLabel(name)}
      label={[
        row.place === null ? miniCupT('notDecided') : `${placeLabel} ${place}`,
        name,
        you ? MINI_CUP_TEXT.you : null,
      ]
        .filter(Boolean)
        .join(', ')}
      style={styles.row}
      testID={`mini-cup-place-${row.userId}`}
    >
      <View style={[cell, styles.placeCell]}>
        <Text maxFontSizeMultiplier={RESULT_TEXT_CAP} style={[styles.place, ink]}>
          {place}
        </Text>
      </View>
      <View style={[cell, styles.nameCell, stacked && styles.nameCellStacked]} testID={`mini-cup-name-${row.userId}`}>
        <Text style={[winner ? styles.winnerName : styles.name, styles.shrink, ink]} numberOfLines={stacked ? 2 : 1}>
          {name}
        </Text>
        {you ? (
          <Text style={[styles.you, winner && styles.youWinner, { color: colors.primary }]}>{MINI_CUP_TEXT.you}</Text>
        ) : null}
      </View>
    </CardRow>
  );
}

function Sections({ sections, openerOf }: { sections: MiniCupSection[]; openerOf?: OpenerOf }) {
  const { colors } = useTheme();
  return sections.map((section) => (
    <View key={section.id} testID={`mini-cup-section-${section.id}`}>
      <Text
        accessibilityRole="header"
        accessibilityLabel={spokenText(section.title)}
        style={[styles.section, { color: colors.muted }]}
      >
        {section.title}
      </Text>
      <View style={[styles.card, { backgroundColor: colors.surface, borderColor: colors.border }]}>
        {section.note ? (
          <View style={styles.match}>
            <Text style={[styles.why, { color: colors.muted }]}>{section.note}</Text>
          </View>
        ) : null}
        {section.rows.map((row, index) => (
          <MatchRow key={row.id} row={row} first={index === 0} onOpen={openerOf?.(row.id)} />
        ))}
      </View>
    </View>
  ));
}

function MatchRow({ row, first, onOpen }: { row: MiniCupMatchRow; first: boolean; onOpen?: () => void }) {
  const { colors } = useTheme();
  // Med stor tekst går tallet ned på egen linje, så navnene ikke brytes i ordet.
  const stacked = useStackedText();
  const [a, b] = row.sides;
  const name = (side: MiniCupMatchRow['sides'][number]) => (
    <Text style={side.won ? styles.won : null}>{side.name}</Text>
  );
  const testID = `mini-cup-match-${row.id}`;
  const rule = first ? null : { borderTopWidth: 1, borderTopColor: colors.divider };
  const words = (
    <>
      <View style={[styles.matchTop, stacked && styles.matchTopStacked]}>
        <Text style={[styles.who, stacked ? null : styles.grow, { color: colors.text }]}>
          {name(a)}
          <Text style={[styles.versus, { color: colors.muted }]}>{` ${MINI_CUP_TEXT.versusWord} `}</Text>
          {name(b)}
        </Text>
        {row.result ? <Text style={[styles.result, { color: colors.primary }]}>{row.result}</Text> : null}
      </View>
      {row.why ? <Text style={[styles.why, { color: colors.muted }]}>{row.why}</Text> : null}
    </>
  );
  return onOpen ? (
    <Tap
      accessibilityRole="button"
      accessibilityLabel={row.label}
      onPress={onOpen}
      style={[styles.match, styles.tappable, rule]}
      testID={testID}
    >
      <View style={[styles.grow, styles.words]}>{words}</View>
      <ChevronIcon direction="right" color={colors.primary} size={18} strokeWidth={2} />
    </Tap>
  ) : (
    <View accessible accessibilityLabel={row.label} style={[styles.match, rule]} testID={testID}>
      {words}
    </View>
  );
}

const styles = StyleSheet.create({
  after: { ...interLine(14, 20, { multiline: true }), fontFamily: FONTS.sans, marginTop: 4 },
  section: {
    ...interLine(12, 16, { multiline: true }),
    fontFamily: FONTS.sansSemiBold,
    marginTop: 18,
    marginBottom: 6,
  },
  card: { borderWidth: 1, borderRadius: 14 },
  match: { minHeight: 56, paddingVertical: 8, paddingHorizontal: 12, gap: 2, justifyContent: 'center' },
  tappable: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  words: { gap: 2 },
  matchTop: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  matchTopStacked: { flexDirection: 'column', alignItems: 'flex-start', gap: 2 },
  grow: { flex: 1 },
  shrink: { flexShrink: 1 },
  who: { ...interLine(15, 20, { multiline: true }), fontFamily: FONTS.sans },
  won: { fontFamily: FONTS.sansSemiBold },
  versus: { fontSize: 12 },
  result: { ...fraunces(500, 17, 24) },
  why: { ...interLine(13, 18, { multiline: true }), fontFamily: FONTS.sans },
  // Flaten går 10 pt opp i båndet; `ResultHero` trekker den.
  slab: { marginHorizontal: 10, borderRadius: 18, padding: 10, gap: 6 },
  row: { flexDirection: 'row', alignItems: 'stretch', gap: 6 },
  headText: { ...interLine(12, 16), fontFamily: FONTS.sansSemiBold },
  headPlace: { width: PLACE_W, textAlign: 'center' },
  headPlayer: { flex: 1, paddingLeft: 4 },
  cell: { borderRadius: 7, minHeight: 44, justifyContent: 'center' },
  cellWinner: { minHeight: 50, borderWidth: 1.5 },
  placeCell: { width: PLACE_W, alignItems: 'center' },
  nameCell: { flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'flex-start', gap: 8, paddingHorizontal: 12 },
  // Med stor tekst tar «Du» plassen navnet trenger.
  nameCellStacked: { flexDirection: 'column', alignItems: 'flex-start', justifyContent: 'center', gap: 0 },
  place: { ...fraunces(500, 22, 28) },
  name: { ...interLine(15, 20, { multiline: true }), fontFamily: FONTS.sansSemiBold },
  winnerName: { ...fraunces(500, 18, 24, { multiline: true }) },
  you: { ...interLine(13, 20), fontFamily: FONTS.sansSemiBold },
  youWinner: { fontFamily: FONTS.sans },
  matches: { paddingTop: 4, paddingHorizontal: 16 },
});
