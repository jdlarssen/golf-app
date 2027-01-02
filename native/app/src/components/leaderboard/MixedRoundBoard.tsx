// #3209 (tegningene «Stillingen», «Når noen trekker seg» og «Resultatet»):
// plassene i Byttelag, og hvilken del poengene kom fra. Ferdig står plassene på
// den mørke flaten, og bare vinneren er gull. Ordene kommer ferdige fra
// `lib/leaderboard/mixedRoundText.ts`.
import { StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import {
  mixedRoundBoard,
  type MixedRoundBoard as Board,
  type MixedRoundBoardPart,
  type MixedRoundBoardPlayer,
} from '../../../../../lib/leaderboard/mixedRoundText';
import { CHAMP } from '../../../../../lib/og/palette';
import type { MixedRoundResult } from '../../../../../lib/scoring/modes/mixedRound';
import { BOARD_TEXT } from '../../lib/boardCopy';
import { MINI_CUP_TEXT } from '../../lib/miniCupCopy';
import { MIXED_ROUND_TEXT, mixedRoundT } from '../../lib/mixedRoundCopy';
import { openRoundCardLabel } from '../../lib/roundCardCopy';
import { useStackedText } from '../../lib/useStackedText';
import { FONTS, fraunces, interLine, useTheme } from '../../theme';
import { CardRow } from './CardRow';
import { RESULT_BOX_TEXT_CAP, RESULT_TEXT_CAP } from './resultTextCap';
import { WithdrawnPlayers } from './WithdrawnPlayers';

/** Ingen plass: ingen har poeng ennå. */
const NO_PLACE = '–';

/** Fra kanten av skjermen til det som står i et kort: luft, ramme og innrykk, på begge sider. */
const CARD_INSET = 2 * (16 + 1 + 12);
const HOLES_W = 50;
/** «Alle mot alle», det lengste navnet på en del. */
const GAME_W = 75;
const SEAT_W = 40;

/**
 * Bredden på et navn i overskriftene (Inter halvfet, 12 pt), regnet litt for stor:
 * hver bokstav teller som den bredeste i gruppa si.
 */
const nameWidth = (name: string) =>
  [...name].reduce((sum, c) => {
    if (/[mwæ]/i.test(c)) return sum + 1.02;
    if (/[fijlrt .']/.test(c)) return sum + 0.4;
    return sum + (c === c.toLowerCase() ? 0.63 : 0.78);
  }, 0) * 12;

/** Bredden hver av de fire kolonnene trenger for å vise hele navnet, eller `null` uten plass til det. */
function useSeatWidth(names: string[]): number | null {
  const { width, fontScale } = useWindowDimensions();
  const stacked = useStackedText();
  const seat = Math.max(SEAT_W, ...names.map((name) => Math.ceil(nameWidth(name) * fontScale) + 4));
  const room = width - CARD_INSET - HOLES_W - GAME_W * fontScale;
  return stacked || seat * names.length > room ? null : seat;
}

export function MixedRoundBoard({
  result,
  nameOf,
  finished,
  anyStrokes,
  viewerUserId,
  onOpenCard,
}: {
  result: MixedRoundResult;
  nameOf: (userId: string) => string;
  finished: boolean;
  /** Om noen har ført et slag, på et hvilket som helst hull. */
  anyStrokes: boolean;
  viewerUserId: string | null;
  /** #3113: raden åpner kortet til spilleren. */
  onOpenCard?: (userId: string) => void;
}) {
  const { colors } = useTheme();
  const board = mixedRoundBoard(result, { t: mixedRoundT, nameOf, anyStrokes, finished });
  const rows = board.players.map((player) => ({
    player,
    you: player.userId === viewerUserId,
    onPress: onOpenCard ? () => onOpenCard(player.userId) : undefined,
  }));
  return (
    <View testID={finished ? 'mixed-round-result' : 'mixed-round-board'}>
      {!finished && board.after ? (
        <Text style={[styles.after, { color: colors.muted }]} testID="mixed-round-after">
          {board.after}
        </Text>
      ) : null}
      {rows.length === 0 ? null : finished ? <FinishedPlaces rows={rows} /> : <LivePlaces rows={rows} />}
      <View style={finished ? [styles.under, rows.length === 0 && styles.underBand] : null}>
        <WithdrawnPlayers
          players={board.withdrawn.map(({ userId, name, points, label }) => ({ userId, name, points, label }))}
        />
        <Parts board={board} />
      </View>
    </View>
  );
}

interface PlaceRow {
  player: MixedRoundBoardPlayer;
  you: boolean;
  onPress?: () => void;
}

/** Raden for skjermleseren: «1. plass. Selma, 8 poeng. Du». */
const rowProps = ({ player, you, onPress }: PlaceRow) => ({
  onPress,
  hint: openRoundCardLabel(player.name),
  label: you ? `${player.label}. ${MIXED_ROUND_TEXT.you}` : player.label,
  testID: `mixed-round-place-${player.userId}`,
});

function LivePlaces({ rows }: { rows: PlaceRow[] }) {
  const { colors } = useTheme();
  const ink = { color: colors.text };
  return (
    <View
      style={[styles.card, styles.liveCard, { backgroundColor: colors.surface, borderColor: colors.border }]}
      testID="leaderboard-table"
    >
      {rows.map((row, i) => (
        <CardRow
          key={row.player.userId}
          {...rowProps(row)}
          style={[styles.liveRow, i > 0 && { borderTopWidth: 1, borderTopColor: colors.divider }]}
        >
          <View style={[styles.ring, { borderColor: row.player.rank === null ? `${colors.border}80` : colors.border }]}>
            <Text
              maxFontSizeMultiplier={RESULT_BOX_TEXT_CAP}
              style={[styles.ringText, row.player.rank === null ? { color: colors.muted } : ink]}
            >
              {row.player.rank ?? NO_PLACE}
            </Text>
          </View>
          <Text style={[styles.name, styles.grow, ink]}>
            {row.player.name}
            {row.you ? <Text style={[styles.you, { color: colors.muted }]}>{` ${MIXED_ROUND_TEXT.you}`}</Text> : null}
          </Text>
          <Text maxFontSizeMultiplier={RESULT_TEXT_CAP} style={[styles.livePoints, ink]}>
            {row.player.points}
          </Text>
        </CardRow>
      ))}
    </View>
  );
}

function FinishedPlaces({ rows }: { rows: PlaceRow[] }) {
  const { colors, scheme } = useTheme();
  // Med stor tekst står «Du» under navnet, så navnet ikke brytes midt i ordet.
  const stacked = useStackedText();
  const head = [styles.headText, { color: colors.onStrong }];
  const ink = { color: colors.text };
  return (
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
          {MINI_CUP_TEXT.place}
        </Text>
        <Text maxFontSizeMultiplier={RESULT_BOX_TEXT_CAP} style={[head, styles.headPlayer]}>
          {MINI_CUP_TEXT.player}
        </Text>
        <Text maxFontSizeMultiplier={RESULT_BOX_TEXT_CAP} style={[head, styles.headPoints]}>
          {BOARD_TEXT.colPoints}
        </Text>
      </View>
      {rows.map((row) => {
        const winner = row.player.rank === 1;
        const cell = [
          styles.cell,
          { backgroundColor: colors.surface },
          winner && [styles.cellWinner, { borderColor: CHAMP }],
        ];
        return (
          <CardRow key={row.player.userId} {...rowProps(row)} style={styles.row}>
            <View style={[cell, styles.placeCell]}>
              <Text
                maxFontSizeMultiplier={RESULT_BOX_TEXT_CAP}
                style={[styles.figure, row.player.rank === null ? { color: colors.muted } : ink]}
              >
                {row.player.rank ?? NO_PLACE}
              </Text>
            </View>
            <View
              style={[cell, styles.nameCell, stacked && styles.nameStacked]}
              testID={`mixed-round-name-${row.player.userId}`}
            >
              <Text
                maxFontSizeMultiplier={RESULT_TEXT_CAP}
                style={[winner ? styles.winnerName : styles.name, styles.shrink, ink]}
              >
                {row.player.name}
              </Text>
              {row.you ? (
                <Text maxFontSizeMultiplier={RESULT_TEXT_CAP} style={[styles.you, { color: colors.primary }]}>
                  {MIXED_ROUND_TEXT.you}
                </Text>
              ) : null}
            </View>
            <View style={[cell, styles.pointsCell]}>
              <Text maxFontSizeMultiplier={RESULT_BOX_TEXT_CAP} style={[styles.figure, ink]}>
                {row.player.points}
              </Text>
            </View>
          </CardRow>
        );
      })}
    </View>
  );
}

/** «Slik kom poengene»: én rad per del, med de fire i rekkefølgen plass 1–4. */
function Parts({ board }: { board: Board }) {
  const { colors } = useTheme();
  // Er det ikke plass til fire hele navn ved siden av hverandre, står navnet
  // foran tallet under hver del.
  const seatWidth = useSeatWidth(board.columns.map((column) => column.name));
  const stacked = seatWidth === null;
  const nameOf = (userId: string) => board.columns.find((c) => c.userId === userId)?.name;
  if (board.parts.length === 0 && !board.missing) return null;
  const head = [styles.headText, { color: colors.muted }];
  return (
    <View testID="mixed-round-parts">
      {board.parts.length === 0 ? null : (
        <Text accessibilityRole="header" style={[styles.section, { color: colors.muted }]}>
          {MIXED_ROUND_TEXT.howPoints}
        </Text>
      )}
      <View
        style={
          board.parts.length === 0
            ? null
            : [styles.card, { backgroundColor: colors.surface, borderColor: colors.border }]
        }
      >
        {stacked || board.parts.length === 0 ? null : (
          <View style={styles.part} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
            <View style={styles.partTop}>
              <Text style={[head, styles.holes]}>{MIXED_ROUND_TEXT.column.holes}</Text>
              <Text style={[head, styles.grow]}>{MIXED_ROUND_TEXT.column.game}</Text>
              {board.columns.map((column) => (
                <Text key={column.userId} numberOfLines={1} style={[head, styles.seat, { width: seatWidth }]}>
                  {column.name}
                </Text>
              ))}
            </View>
          </View>
        )}
        {board.parts.map((part, i) => (
          <PartRow key={part.holes} part={part} first={stacked && i === 0} nameOf={nameOf} seatWidth={seatWidth} />
        ))}
      </View>
      {board.missing ? (
        <Text style={[styles.note, styles.missing, { color: colors.muted }]} testID="mixed-round-missing">
          {board.missing}
        </Text>
      ) : null}
    </View>
  );
}

function PartRow({
  part,
  first,
  nameOf,
  seatWidth,
}: {
  part: MixedRoundBoardPart;
  first: boolean;
  nameOf: (userId: string) => string | undefined;
  /** `null`: navnet står foran hvert tall i stedet for over en kolonne. */
  seatWidth: number | null;
}) {
  const { colors } = useTheme();
  const ink = { color: colors.text };
  const stacked = seatWidth === null;
  const given = part.cells.filter((cell) => cell.points !== null);
  const pointsStyle = (points: string | null) =>
    points === NO_PLACE ? [styles.points, styles.noPoints, { color: colors.muted }] : [styles.points, ink];
  return (
    <View
      accessible
      accessibilityLabel={part.label}
      style={[styles.part, first ? null : { borderTopWidth: 1, borderTopColor: colors.divider }]}
      testID={`mixed-round-part-${part.holes}`}
    >
      <View style={styles.partTop}>
        <Text style={[styles.holesText, stacked ? styles.holesInline : styles.holes, ink]}>{part.holes}</Text>
        <Text style={[styles.game, styles.grow, ink]}>{part.game}</Text>
        {stacked || given.length === 0
          ? null
          : part.cells.map((cell) => (
              <Text key={cell.userId} style={[pointsStyle(cell.points), styles.seat, { width: seatWidth }]}>
                {cell.points ?? ''}
              </Text>
            ))}
      </View>
      {stacked
        ? given.map((cell) => (
            <Text key={cell.userId} style={[styles.game, ink]}>
              {`${nameOf(cell.userId)} `}
              <Text style={pointsStyle(cell.points)}>{cell.points}</Text>
            </Text>
          ))
        : null}
      {part.notes.map((note) => (
        <Text key={note} style={[styles.note, stacked ? null : styles.noteInset, { color: colors.muted }]}>
          {note}
        </Text>
      ))}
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
  liveCard: { marginTop: 12 },
  liveRow: {
    minHeight: 60,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 18,
    paddingVertical: 10,
    paddingHorizontal: 12,
  },
  ring: {
    minWidth: 32,
    minHeight: 32,
    borderWidth: 1,
    borderRadius: 999,
    alignItems: 'center',
    justifyContent: 'center',
  },
  ringText: { ...fraunces(500, 18, 24) },
  grow: { flex: 1 },
  shrink: { flexShrink: 1 },
  name: { ...interLine(15, 20, { multiline: true }), fontFamily: FONTS.sansSemiBold },
  you: { ...interLine(13, 20), fontFamily: FONTS.sans },
  livePoints: { ...fraunces(500, 26, 32), textAlign: 'right' },
  under: { paddingTop: 4, paddingHorizontal: 16 },
  // Uten flaten: 10 pt ligger under båndet.
  underBand: { paddingTop: 14 },
  // Flaten går 10 pt opp i båndet; `ResultHero` trekker den.
  slab: { marginHorizontal: 10, borderRadius: 18, padding: 10, gap: 6 },
  row: { flexDirection: 'row', alignItems: 'stretch', gap: 6 },
  headText: { ...interLine(12, 16), fontFamily: FONTS.sansSemiBold },
  headPlace: { width: 40, textAlign: 'center' },
  headPlayer: { flex: 1, paddingLeft: 4 },
  headPoints: { width: 54, textAlign: 'center' },
  cell: { borderRadius: 7, minHeight: 44, justifyContent: 'center' },
  cellWinner: { minHeight: 50, borderWidth: 1.5 },
  placeCell: { width: 40, alignItems: 'center' },
  pointsCell: { width: 54, alignItems: 'center' },
  nameCell: { flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'flex-start', gap: 8, paddingHorizontal: 12 },
  nameStacked: { flexDirection: 'column', alignItems: 'flex-start', justifyContent: 'center', gap: 0, paddingVertical: 6 },
  figure: { ...fraunces(500, 22, 28) },
  winnerName: { ...fraunces(500, 18, 24, { multiline: true }) },
  part: { paddingVertical: 9, paddingHorizontal: 12, gap: 6 },
  partTop: { flexDirection: 'row', alignItems: 'center' },
  holes: { width: HOLES_W },
  holesInline: { marginRight: 12 },
  holesText: { ...fraunces(500, 15, 20) },
  game: { ...interLine(13, 20, { multiline: true }), fontFamily: FONTS.sans },
  seat: { textAlign: 'center' },
  points: { ...interLine(15, 20), fontFamily: FONTS.sansSemiBold },
  noPoints: { fontFamily: FONTS.sans },
  note: { ...interLine(13, 18, { multiline: true }), fontFamily: FONTS.sans },
  noteInset: { marginLeft: HOLES_W },
  missing: { marginTop: 8 },
});
