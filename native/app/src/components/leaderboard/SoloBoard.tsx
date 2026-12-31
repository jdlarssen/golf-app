// #2579: tavla for solo stableford og slagspill, etter designlerretet
// (`Tavle-forslag` live, `Tavle-ferdig-forslag-lys`/`-natt` ferdig).
//
// Den mørke flaten med skiltene: plass, spiller, hull og tallet. Live har
// pilene og de fem prikkene for siste hull, og tegnforklaringen under. Ferdig
// har vinneren i gull og «Likt med X · avgjort på siste ni». Alle tall og
// tekster kommer ferdige fra `soloBoardFor` (`lib/soloBoard.ts`); her tegnes de.
//
// Stripa nederst («Din runde», «Ditt resultat») er en egen komponent fordi
// skjermen legger den fast over innholdet, utenfor rullingen.
//
// #3113: på en avsluttet runde åpner raden kortet til spilleren
// (`onOpenCard`), med pila ytterst som tegn. Reaksjonene (#2754) er tatt ut av
// appen; raden var før knappen til dem.
import { useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { Tap } from '../Tap';
import { toneKey, visibleBoardRows } from '../../../../../lib/leaderboard/boardRules';
import type { ScoreTone } from '../../../../../lib/scoring/scoreTone';
import { BOARD_APP_TEXT, BOARD_TEXT } from '../../lib/boardCopy';
import { openRoundCardLabel } from '../../lib/roundCardCopy';
import { useStackedText } from '../../lib/useStackedText';
import { LineText } from '../LineText';
import { CARD_CHEVRON_W, CardChevron, CardRow } from './CardRow';
import { Medal } from './Medal';
import { RESULT_BOX_TEXT_CAP, RESULT_TEXT_CAP } from './resultTextCap';
import { formatMessage } from '../../lib/kavalkadeCopy';
import type { SoloBoardModel, SoloBoardRow, SoloBoardStrip } from '../../lib/soloBoard';
import {
  PILL,
  BOARD_PLAQUE_SHADOW,
  FONTS,
  TAP,
  boardRing,
  boardSlabShadow,
  boardStripShadow,
  fraunces,
  interLine,
  useTheme,
  type ThemeColors,
} from '../../theme';

/** Kolonnene i tegningen: plass 44, spiller, hull 46 og tallet 58, med 6 mellom. */
const PLACE_W = 44;
const HOLES_W = 46;
const TOTAL_W = 58;

export function SoloBoard({
  model,
  onOpenCard,
}: {
  model: SoloBoardModel;
  /** #3113: raden åpner kortet til spilleren. Bare på en avsluttet runde, for en deltaker. */
  onOpenCard?: (userId: string) => void;
}) {
  const { colors, scheme } = useTheme();
  const [showAll, setShowAll] = useState(false);
  const live = model.variant === 'live';
  const { visible, canCollapse } = visibleBoardRows(
    model.rows,
    model.viewerId,
    showAll,
    (row) => row.userId,
  );

  return (
    <View testID="solo-board">
      <View
        style={[
          styles.slab,
          { backgroundColor: colors.boardSlab, boxShadow: boardSlabShadow(scheme) },
          // #2931: natta er ikke tegnet for den levende tavla, så den følger
          // `Tavle-ferdig-forslag-natt`. Uten kant glir flaten inn i skjermen bak.
          // I lys står den levende uten kant, som `Tavle-forslag`: kanten
          // flytter innholdet 1 pt inn.
          (!live || scheme === 'dark') && { borderWidth: 1, borderColor: colors.boardSlabBorder },
        ]}
        testID="leaderboard-table"
      >
        {/* Kolonnene har fast bredde. Uten tak brekker titlene bokstav for bokstav, og
            tallene kuttes (#2756, #3044). */}
        <View style={styles.head} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
          <Text maxFontSizeMultiplier={RESULT_BOX_TEXT_CAP} style={[styles.headText, styles.center, { width: PLACE_W, color: colors.onStrongWarm }]}>
            {BOARD_TEXT.colPlace}
          </Text>
          <Text maxFontSizeMultiplier={RESULT_TEXT_CAP} style={[styles.headText, styles.grow, { color: colors.onStrongWarm }]}>
            {BOARD_TEXT.colPlayer}
          </Text>
          {model.showHoles ? (
            <Text maxFontSizeMultiplier={RESULT_BOX_TEXT_CAP} style={[styles.headText, styles.center, { width: HOLES_W, color: colors.onStrongWarm }]}>
              {BOARD_TEXT.colHoles}
            </Text>
          ) : null}
          <Text maxFontSizeMultiplier={RESULT_BOX_TEXT_CAP} style={[styles.headText, styles.center, { width: TOTAL_W, color: colors.onStrongWarm }]}>
            {model.totalHeading}
          </Text>
          {onOpenCard ? <View style={{ width: CARD_CHEVRON_W }} /> : null}
        </View>

        {visible.map((item) =>
          item === 'gap' ? (
            <Text key="gap" style={[styles.gap, { color: colors.onStrongWarm }]} testID="board-gap">
              …
            </Text>
          ) : (
            <BoardRow key={item.userId} row={item} live={live} showHoles={model.showHoles} onOpenCard={onOpenCard} />
          ),
        )}

        {live ? <Legend colors={colors} /> : null}
      </View>

      {canCollapse ? (
        <Tap
          onPress={() => setShowAll((value) => !value)}
          accessibilityRole="button"
          accessibilityState={{ expanded: showAll }}
          style={[styles.toggle, { borderColor: colors.border, backgroundColor: colors.surface }]}
          testID="board-toggle"
        >
          <Text style={[styles.toggleText, { color: colors.primary }]}>
            {showAll
              ? BOARD_TEXT.showFewer
              : formatMessage(BOARD_TEXT.showAll, { count: model.rows.length })}
          </Text>
        </Tap>
      ) : null}
    </View>
  );
}

function BoardRow({
  row,
  live,
  showHoles,
  onOpenCard,
}: {
  row: SoloBoardRow;
  live: boolean;
  showHoles: boolean;
  onOpenCard?: (userId: string) => void;
}) {
  const { colors, scheme } = useTheme();
  const stacked = useStackedText();
  // Lederen live har hvite skilt og ringen rundt navnet; vinneren ferdig har
  // gull fyll og ring på alle tre.
  const winner = !live && row.leader;
  const fill = winner ? colors.leaderFill : row.you ? colors.youFill : colors.surface;
  const ring = `inset 0 0 0 ${winner ? 1.5 : 1}px ${boardRing(colors, scheme)}`;
  const plaque = [styles.plaque, { backgroundColor: fill, boxShadow: BOARD_PLAQUE_SHADOW }];
  const winnerPlaque = winner ? { boxShadow: `${BOARD_PLAQUE_SHADOW}, ${ring}` } : null;
  // Små tekster på din rad er `text` i natt: `muted` er for svak mot `youFill`.
  const small = row.you && scheme === 'dark' ? colors.text : colors.muted;
  const num = live ? null : styles.tabular;
  // Med stor skrift har navnet hele bredden: «Du» står under det, og pila på linja med prikkene.
  const youBelow =
    row.you && stacked ? (
      <Text maxFontSizeMultiplier={RESULT_TEXT_CAP} style={[styles.you, { color: colors.primary }]} testID="board-you-below">
        {BOARD_TEXT.you}
      </Text>
    ) : null;
  // Navneskiltet bærer gullringen til lederen.
  const nameRings = [BOARD_PLAQUE_SHADOW, live && row.leader ? ring : null, winner ? ring : null].filter(Boolean);

  return (
    <CardRow
      onPress={onOpenCard ? () => onOpenCard(row.userId) : undefined}
      hint={openRoundCardLabel(row.shortName)}
      style={[styles.row, !live && { minHeight: winner ? 54 : 44 }]}
      label={row.a11y}
      testID={`board-row-${row.userId}`}
    >
      <View style={[plaque, styles.cellCenter, { width: PLACE_W }, winnerPlaque]} testID={`board-row-${row.userId}-place`}>
        {row.leader ? (
          <View
            style={[
              live ? styles.disc : styles.discWinner,
              { backgroundColor: colors.accent },
            ]}
            testID="board-leader-disc"
          >
            <Text maxFontSizeMultiplier={RESULT_BOX_TEXT_CAP}
              style={[
                live ? styles.discText : styles.discWinnerText,
                // Blekket på skiva: skogblekket i lys, `onAccent` i natt (tegningen).
                { color: scheme === 'dark' ? colors.onAccent : colors.text },
                num,
              ]}
            >
              {row.place}
            </Text>
          </View>
        ) : row.medal ? (
          <Medal maxFontSizeMultiplier={RESULT_BOX_TEXT_CAP} rank={row.medal} size={30} label={row.place} labelStyle={[styles.discWinnerText, num]} />
        ) : (
          <Text maxFontSizeMultiplier={RESULT_BOX_TEXT_CAP} style={[styles.place, { color: colors.text }, num]}>{row.place}</Text>
        )}
      </View>

      <View
        style={[
          plaque,
          styles.nameCell,
          { boxShadow: nameRings.join(', ') },
          !live && (winner ? styles.nameWinner : styles.nameFinished),
          !live && winner && stacked && styles.nameWinnerStacked,
        ]}
        testID={`board-row-${row.userId}-name`}
      >
        {live ? (
          <>
            <View style={styles.nameTop}>
              <LineText maxFontSizeMultiplier={RESULT_TEXT_CAP} style={[styles.name, styles.shrink, { color: colors.text }]}>
                {row.name}
                {row.you && !stacked ? (
                  <Text style={[styles.you, { color: colors.primary }]}>
                    {' '}
                    {BOARD_TEXT.you}
                  </Text>
                ) : null}
              </LineText>
              {stacked ? null : <Movement movement={row.movement} small={small} />}
            </View>
            {youBelow}
            <View style={[styles.dotsLine, stacked && styles.dotsLineStacked]} testID="board-dots-line">
              <View style={styles.dots}>
                {row.recent.map((tone, index) => (
                  <View
                    key={index}
                    style={[styles.dot, { backgroundColor: dotColor(colors, tone) }]}
                    testID="board-dot"
                  />
                ))}
              </View>
              {stacked ? <Movement movement={row.movement} small={small} /> : null}
            </View>
          </>
        ) : (
          <>
            <View style={[styles.finishedLine, winner && !stacked ? styles.shrink : null]}>
              <View style={[styles.nameLine, styles.shrink]}>
                <LineText maxFontSizeMultiplier={RESULT_TEXT_CAP}
                  style={[winner ? styles.nameWinnerText : styles.name, styles.shrink, { color: colors.text }]}
                >
                  {row.name}
                </LineText>
                {row.you && !stacked ? <Text maxFontSizeMultiplier={RESULT_TEXT_CAP} style={[styles.you, { color: colors.primary }]}>{BOARD_TEXT.you}</Text> : null}
              </View>
            </View>
            {winner ? null : youBelow}
            {winner ? (
              <View style={[styles.winnerSide, stacked && styles.winnerSideStacked]}>
                <Text maxFontSizeMultiplier={RESULT_TEXT_CAP} style={[styles.winnerWord, { color: colors.accentText }]}>{BOARD_APP_TEXT.winner}</Text>
                {youBelow}
              </View>
            ) : null}
            {row.note ? (
              <Text maxFontSizeMultiplier={RESULT_TEXT_CAP} style={[styles.note, { color: small }]} testID="board-tie-note">
                {row.note}
              </Text>
            ) : null}
          </>
        )}
      </View>

      {showHoles ? (
        <View style={[plaque, styles.cellCenter, { width: HOLES_W }, winnerPlaque]} testID={`board-row-${row.userId}-holes`}>
          <Text maxFontSizeMultiplier={RESULT_BOX_TEXT_CAP} style={[styles.holes, { color: colors.text }, num]}>{row.holesPlayed}</Text>
        </View>
      ) : null}

      <View style={[plaque, styles.cellCenter, { width: TOTAL_W }, winnerPlaque]} testID={`board-row-${row.userId}-total`}>
        <Text maxFontSizeMultiplier={RESULT_BOX_TEXT_CAP}
          style={[
            winner ? styles.totalWinner : styles.total,
            { color: winner ? colors.accentText : colors.primary },
            num,
          ]}
        >
          {row.total}
        </Text>
      </View>

      {onOpenCard ? <CardChevron color={colors.onStrongWarm} testID={`board-row-${row.userId}-chevron`} /> : null}
    </CardRow>
  );
}

/** «▲ 1», «▼ 2», «–» for samme plass, ingenting før to hull. Trekanten er systemfontens, som i tegningen. */
function Movement({ movement, small }: { movement: number | null; small: string }) {
  const { colors } = useTheme();
  if (movement === null) return null;
  if (movement === 0) {
    return (
      <Text maxFontSizeMultiplier={RESULT_TEXT_CAP} style={[styles.same, { color: small }]} testID="board-movement">
        –
      </Text>
    );
  }
  const up = movement > 0;
  return (
    <Text maxFontSizeMultiplier={RESULT_TEXT_CAP}
      style={[styles.move, { color: up ? colors.scoreUnderFg : colors.scoreOver2Fg }]}
      testID="board-movement"
    >
      <Text style={styles.glyph}>{up ? '▲' : '▼'}</Text>
      {` ${Math.abs(movement)}`}
    </Text>
  );
}

function dotColor(colors: ThemeColors, tone: ScoreTone): string {
  const key = toneKey(tone);
  return key === 'under'
    ? colors.scoreUnderFg
    : key === 'over1'
      ? colors.dotOver
      : key === 'over2'
        ? colors.danger
        : colors.scoreUnsetFg;
}

/** «● under ● par ● over» til venstre og «Siste 5 hull» til høyre. */
function Legend({ colors }: { colors: ThemeColors }) {
  const ink = { color: colors.onStrongWarm };
  return (
    <View style={styles.legend} testID="board-legend">
      <View style={styles.legendItems}>
        <View style={styles.legendItem}>
          <View
            style={[
              styles.dot,
              { backgroundColor: colors.scoreUnderFg, boxShadow: `0 0 0 1px ${colors.onStrongWarm}` },
            ]}
          />
          <Text maxFontSizeMultiplier={RESULT_TEXT_CAP} style={[styles.legendText, ink]}>{BOARD_APP_TEXT.legendUnder}</Text>
        </View>
        <View style={styles.legendItem}>
          <View style={[styles.dot, { backgroundColor: colors.scoreUnsetFg }]} />
          <Text maxFontSizeMultiplier={RESULT_TEXT_CAP} style={[styles.legendText, ink]}>{BOARD_TEXT.tone.par}</Text>
        </View>
        <View style={styles.legendItem}>
          <View style={[styles.dot, { backgroundColor: colors.dotOver }]} />
          <Text maxFontSizeMultiplier={RESULT_TEXT_CAP} style={[styles.legendText, ink]}>{BOARD_APP_TEXT.legendOver}</Text>
        </View>
      </View>
      <Text maxFontSizeMultiplier={RESULT_TEXT_CAP} style={[styles.legendText, ink]}>{BOARD_TEXT.legendRecent}</Text>
    </View>
  );
}

/**
 * Stripa nederst: «Din runde» med plassen og avstanden til ledelsen, og
 * knappen til neste hull eller scorekortet. Skjermen legger den fast 20 pt
 * over bunnen (pluss sikker sone) og 12 pt fra sidene.
 */
export function BoardStrip({
  strip,
  finished,
  onAction,
  onLayout,
  bottom,
  textCap,
  inPage = false,
}: {
  strip: SoloBoardStrip;
  finished: boolean;
  onAction: () => void;
  onLayout?: (height: number) => void;
  bottom: number;
  /** Tak på tekstskaleringen under resultatets topp (#2756), ellers dekker stripa den. */
  textCap?: number;
  /** Stripa er for høy til å stå fast (`useFixedBar`) og ligger sist i siden. */
  inPage?: boolean;
}) {
  const { colors, scheme } = useTheme();
  const stacked = useStackedText();
  return (
    <View
      style={[
        styles.strip,
        {
          bottom,
          backgroundColor: colors.surface,
          borderColor: colors.border,
          boxShadow: boardStripShadow(scheme),
        },
        inPage ? styles.stripInPage : null,
      ]}
      onLayout={(event) => onLayout?.(event.nativeEvent.layout.height)}
      testID="board-strip"
    >
      <View style={[styles.stripText, stacked && styles.stripTextStacked]} testID="board-strip-text">
        <Text maxFontSizeMultiplier={textCap} style={[styles.stripKicker, { color: colors.accentText }]}>
          {strip.kicker}
        </Text>
        <Text
          maxFontSizeMultiplier={textCap}
          style={[styles.stripLine, { color: colors.text }, finished && styles.tabular]}
          // Med stor tekst går linja over flere, ellers sto det «2. plass · …» (#3044).
          numberOfLines={stacked ? undefined : 1}
        >
          {strip.text}
        </Text>
      </View>
      {strip.action ? (
        <Tap
          onPress={onAction}
          accessibilityRole="button"
          style={[styles.stripButton, { backgroundColor: colors.primary }]}
          testID="board-strip-action"
        >
          <Text maxFontSizeMultiplier={textCap} style={[styles.stripButtonText, { color: colors.onPrimary }]}>
            {strip.action.label}
          </Text>
        </Tap>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  // Flaten: 12 pt fra sidene, 10 pt luft og 6 mellom radene. Skjermen legger
  // de 8 øverste punktene over båndets hale.
  slab: { marginHorizontal: 12, borderRadius: 16, padding: 10, gap: 6 },
  head: { flexDirection: 'row', gap: 6, paddingHorizontal: 2 },
  headText: {
    ...interLine(12, 15),
    fontFamily: FONTS.sansSemiBold,
  },
  center: { textAlign: 'center' },
  grow: { flex: 1 },
  shrink: { flexShrink: 1, minWidth: 0 },
  gap: { ...interLine(15, 15), textAlign: 'center', fontFamily: FONTS.sans },
  row: { flexDirection: 'row', gap: 6, alignItems: 'stretch' },
  plaque: { borderRadius: 6 },
  cellCenter: { alignItems: 'center', justifyContent: 'center' },
  place: { ...fraunces(600, 18) },
  disc: { width: 28, height: 28, borderRadius: 14, alignItems: 'center', justifyContent: 'center' },
  discText: { ...fraunces(600, 15) },
  discWinner: { width: 30, height: 30, borderRadius: 15, alignItems: 'center', justifyContent: 'center' },
  discWinnerText: { ...fraunces(600, 16) },
  nameCell: { flex: 1, minWidth: 0, paddingVertical: 8, paddingHorizontal: 10 },
  nameTop: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 6 },
  // Ferdig: navnet midt i skiltet; vinneren med «VINNER» helt til høyre, og
  // likt-linja 3 pt under navnet.
  nameFinished: { justifyContent: 'center', gap: 3 },
  nameWinner: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 8 },
  // Med stor skrift står «Vinner» under navnet, som da har hele bredden.
  nameWinnerStacked: { flexDirection: 'column', justifyContent: 'center', alignItems: 'stretch', gap: 3 },
  nameLine: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  finishedLine: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 6 },
  winnerSide: { alignItems: 'flex-end', gap: 3 },
  winnerSideStacked: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', columnGap: 8 },
  name: { ...interLine(15, 19), fontFamily: FONTS.sansSemiBold },
  nameWinnerText: { ...fraunces(600, 18) },
  you: { ...interLine(12, 15), fontFamily: FONTS.sansSemiBold },
  winnerWord: {
    ...interLine(12, 15),
    fontFamily: FONTS.sansSemiBold,
  },
  note: { ...interLine(11, 14), fontFamily: FONTS.sans },
  move: { ...interLine(11, 14), fontFamily: FONTS.sansSemiBold },
  same: { ...interLine(11, 14), fontFamily: FONTS.sans },
  glyph: { fontFamily: FONTS.system, fontWeight: '600' },
  dotsLine: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 6, height: 13 },
  dotsLineStacked: { height: 'auto', minHeight: 13 },
  dots: { flexDirection: 'row', gap: 4, marginTop: 5 },
  dot: { width: 8, height: 8, borderRadius: 4 },
  // Tegningen laster bare Fraunces 500 og 600, så hull-tallet uten vekt
  // tegnes i 500-snittet.
  holes: { ...fraunces(500, 18) },
  total: { ...fraunces(600, 24) },
  totalWinner: { ...fraunces(600, 26) },
  tabular: { fontVariant: ['tabular-nums'] },
  legend: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    flexWrap: 'wrap',
    paddingTop: 4,
    paddingHorizontal: 4,
  },
  legendItems: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  legendItem: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  legendText: { ...interLine(11, 14), fontFamily: FONTS.sans },
  toggle: {
    marginTop: 10,
    marginHorizontal: 12,
    minHeight: TAP,
    paddingVertical: 8,
    borderRadius: 12,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  toggleText: { ...interLine(13, 16), fontFamily: FONTS.sansSemiBold, textAlign: 'center' },
  strip: {
    position: 'absolute',
    left: 12,
    right: 12,
    borderRadius: 16,
    borderWidth: 1,
    paddingVertical: 12,
    paddingHorizontal: 14,
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: 12,
  },
  stripInPage: { position: 'relative', left: 0, right: 0, bottom: 0, marginTop: 12, marginHorizontal: 12 },
  // Med stor skrift har teksten hele bredden, og knappen står under.
  stripText: { flexGrow: 1, flexShrink: 1, flexBasis: 120, minWidth: 120 },
  stripTextStacked: { flexShrink: 0, flexBasis: '100%' },
  stripKicker: {
    ...interLine(12, 15),
    fontFamily: FONTS.sansSemiBold,
  },
  stripLine: { ...fraunces(500, 18), marginTop: 2 + fraunces(500, 18).marginTop },
  stripButton: {
    minHeight: TAP,
    paddingVertical: 8,
    paddingHorizontal: 16,
    borderRadius: PILL,
    alignItems: 'center',
    justifyContent: 'center',
  },
  stripButtonText: { ...interLine(14, 17), fontFamily: FONTS.sansSemiBold, textAlign: 'center' },
});
