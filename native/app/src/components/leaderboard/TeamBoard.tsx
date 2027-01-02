// #2579 PR 2: lagtavla, etter designlerretet (`Lagtavle-forslag` live,
// `Lagtavle-ferdig-forslag-lys`/`-natt` ferdig, `Lagtavle-bestball-forslag-*`
// best ball i første halvdel).
//
// Ett kort per lag: plassen, «Lag N» med navnelinja (lederen live har
// avatarene i stedet), prikkene og summen. Under kortene står låskortet
// (best ball) og «Ditt lag på hull N», og på den ferdige tavla «Utslag som ble
// brukt · ditt lag» (#2580). Alle tall og tekster kommer ferdige fra
// `teamBoardFor` (`lib/teamBoard.ts`); her tegnes de.
//
// Stripa nederst («Laget ditt») er en egen komponent fordi skjermen legger den
// fast over innholdet, utenfor rullingen, i full bredde.
//
// #3113: på en avsluttet runde åpner kortet til laget scorekortet
// (`onOpenCard`), med pila ytterst som tegn.
import { StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { Tap } from '../Tap';
import type { TeamHoleTone } from '../../../../../lib/leaderboard/teamLiveBoard';
import { BOARD_TEAM_TEXT } from '../../lib/boardCopy';
import { openRoundCardLabel } from '../../lib/roundCardCopy';
import { CardChevron, CardRow } from './CardRow';
import { Medal } from './Medal';
import type {
  TeamBoardModel,
  TeamBoardRow,
  TeamBoardStrip,
  TeamHoleCard,
  TeamTeeShotCard,
} from '../../lib/teamBoard';
import {
  PILL,
  FONTS,
  TAP,
  boardRing,
  browserBaseline,
  fraunces,
  interLine,
  teamLiveRing,
  useTheme,
  withAlpha,
  type ThemeColors,
} from '../../theme';
import { RESULT_BOX_TEXT_CAP, RESULT_TEXT_CAP } from './resultTextCap';
import { HatchBar, TavleLaasIcon } from '../icons/Icons';
import { LineText } from '../LineText';
import { useStackedText } from '../../lib/useStackedText';
import { useStripText } from './useStripText';

/** Plass-kolonnen i tegningen. */
const PLACE_W = 34;
const NARROW = 360;
const NBSP = '\u00A0';

/**
 * Stripas tekst i tegningen er ett 14 px-spenn: kickeren (12 px) står på en
 * Inter 14-linje (17 px, grunnlinja der 14-teksten har sin), og neste linje
 * er like høy som «2. plass» i Fraunces 18 (23 px, grunnlinja 18).
 */
const STRIP_KICKER = interLine(12, 17);
const STRIP_KICKER_DROP = browserBaseline('inter', 14, 17) - browserBaseline('inter', 12, 17);
const STRIP_LINE = fraunces(600, 18);
const LOCK_SUB = interLine(13, 13 * 1.35, { multiline: true });

export function TeamBoard({
  model,
  onOpenCard,
}: {
  model: TeamBoardModel;
  /** #3113: kortet åpner scorekortet. Bare på en avsluttet runde, for en deltaker. */
  onOpenCard?: (userId: string) => void;
}) {
  const { colors } = useTheme();
  return (
    <View testID="team-board">
      {model.halves ? (
        <View style={styles.halves} testID="team-board-halves">
          <Text style={[styles.halfText, { color: colors.muted }]}>{model.halves.shown}</Text>
          <View style={styles.hidden} testID="team-board-hidden">
            <TavleLaasIcon color={colors.muted} size={12} strokeWidth={2} />
            <Text style={[styles.halfText, styles.hiddenText, { color: colors.muted }]}>{model.halves.hidden}</Text>
          </View>
        </View>
      ) : null}

      <View style={[styles.cards, model.halves && styles.cardsUnderHalves]} testID="leaderboard-table">
        {model.rows.map((row) => (
          <TeamCard key={row.teamNumber} row={row} variant={model.variant} onOpenCard={onOpenCard} />
        ))}
      </View>

      {model.lock ? (
        <View
          style={[styles.card, styles.lock, { backgroundColor: colors.surface, borderColor: colors.border }]}
          testID="leaderboard-first-half-locked"
        >
          <View style={[styles.lockBadge, { backgroundColor: colors.trackBg }]}>
            <TavleLaasIcon color={colors.primary} size={16} strokeWidth={2} />
          </View>
          <View style={styles.shrink}>
            <Text style={[styles.lockHeading, { color: colors.text }]}>{model.lock.heading}</Text>
            <Text style={[styles.lockSub, { color: colors.muted }]}>{model.lock.sub}</Text>
          </View>
        </View>
      ) : null}

      {model.holeCard ? <HoleCard card={model.holeCard} /> : null}
      {model.teeShotCard ? <TeeShotCard card={model.teeShotCard} /> : null}
    </View>
  );
}

function TeamCard({
  row,
  variant,
  onOpenCard,
}: {
  row: TeamBoardRow;
  variant: TeamBoardModel['variant'];
  onOpenCard?: (userId: string) => void;
}) {
  const { colors, scheme } = useTheme();
  const finished = variant === 'finished';
  const winner = finished && row.leader;
  const fill = winner ? colors.leaderFill : row.you ? colors.youFill : colors.surface;
  const ring = row.leader
    ? winner
      ? `inset 0 0 0 1.5px ${boardRing(colors, scheme)}`
      : `inset 0 0 0 1px ${teamLiveRing(colors, scheme)}`
    : undefined;
  // Små tekster på ditt lag og vinneren er `text` i natt: `muted` er for svak
  // mot `youFill` og `leaderFill` der.
  const small = (row.you || winner) && scheme === 'dark' ? colors.text : colors.muted;
  // Bare `Lagtavle-forslag` (live) tegner tallene uten faste sifre.
  const num = variant === 'live' ? null : styles.tabular;
  const smallText = { color: small };
  const avatars = row.leader && !finished;
  const membersBeside = avatars && variant === 'first-half';
  const largeText = useStackedText();
  // På den smaleste telefonen tar delene under summen plassen fra lagnavnet, også med vanlig skrift.
  const stacked = useWindowDimensions().width < NARROW || largeText;
  // Lederen i best ball har medlemmene på samme linje, og de kortes av i stedet.
  const nameWraps = stacked || !membersBeside;
  const cardUserId = onOpenCard ? row.cardUserId : null;

  return (
    <CardRow
      onPress={cardUserId != null && onOpenCard ? () => onOpenCard(cardUserId) : undefined}
      hint={openRoundCardLabel(row.name)}
      label={row.a11y}
      style={[
        styles.card,
        styles.teamCard,
        winner && styles.winnerCard,
        {
          backgroundColor: fill,
          borderColor: row.you && !winner ? colors.youBorder : colors.border,
          boxShadow: ring,
        },
      ]}
      testID={`team-row-${row.teamNumber}`}
    >
      <View style={styles.placeCol}>
        {row.leader ? (
          <View
            style={[winner ? styles.discWinner : styles.disc, { backgroundColor: colors.accent }]}
            testID="board-leader-disc"
          >
            <Text maxFontSizeMultiplier={RESULT_BOX_TEXT_CAP}
              style={[
                winner ? styles.discWinnerText : styles.discText,
                // Blekket på skiva: skogblekket i lys, `onAccent` i natt (tegningen).
                { color: scheme === 'dark' ? colors.onAccent : colors.text },
                num,
              ]}
            >
              {row.place}
            </Text>
          </View>
        ) : row.medal ? (
          <Medal maxFontSizeMultiplier={RESULT_BOX_TEXT_CAP} rank={row.medal} size={32} label={row.place} labelStyle={[styles.discWinnerText, num]} />
        ) : (
          <Text maxFontSizeMultiplier={RESULT_BOX_TEXT_CAP} style={[styles.place, { color: colors.text }, num]}>{row.place}</Text>
        )}
      </View>

      <View style={styles.shrink}>
        {winner ? (
          <View style={styles.winnerName}>
            <Text maxFontSizeMultiplier={RESULT_TEXT_CAP} style={[styles.winnerWord, { color: colors.accentText }]}>{BOARD_TEAM_TEXT.winnerTeam}</Text>
            <View style={[styles.nameLine, nameWraps && styles.nameLineStacked]} testID="team-name-line">
              <Text maxFontSizeMultiplier={RESULT_TEXT_CAP} style={[styles.winnerTeam, nameWraps && styles.nameStacked, { color: colors.text }]}>{row.name}</Text>
              {row.you ? <YouTag colors={colors} /> : null}
            </View>
            <Text maxFontSizeMultiplier={RESULT_TEXT_CAP} style={[styles.members, styles.flush, smallText]}>{row.members}</Text>
          </View>
        ) : (
          <>
            <View style={[styles.nameLine, nameWraps && styles.nameLineStacked]} testID="team-name-line">
              <Text maxFontSizeMultiplier={RESULT_TEXT_CAP} style={[styles.name, nameWraps && styles.nameStacked, { color: colors.text }]}>{row.name}</Text>
              {avatars ? <Avatars initials={row.initials} fill={fill} colors={colors} /> : null}
              {/* Best ball: lederen har navnelinja på samme linje som avatarene, og under med stor skrift. */}
              {membersBeside && !stacked ? (
                <Text maxFontSizeMultiplier={RESULT_TEXT_CAP} style={[styles.members, styles.flush, styles.shrink, smallText]} numberOfLines={1}>
                  {row.members}
                </Text>
              ) : null}
              {row.you ? <YouTag colors={colors} /> : null}
            </View>
            {avatars && !(membersBeside && stacked) ? null : (
              <Text maxFontSizeMultiplier={RESULT_TEXT_CAP} style={[styles.members, smallText]} testID="team-members">
                {row.members}
              </Text>
            )}
            {row.note ? (
              <Text maxFontSizeMultiplier={RESULT_TEXT_CAP} style={[styles.note, smallText]} testID="board-tie-note">
                {row.note}
              </Text>
            ) : null}
            {row.dots ? (
              <Dots
                dots={row.dots}
                hatched={variant === 'first-half'}
                note={row.holesNote}
                movement={row.movement}
                small={small}
                colors={colors}
              />
            ) : null}
          </>
        )}
      </View>

      <View style={styles.totalCol}>
        <Text maxFontSizeMultiplier={RESULT_TEXT_CAP}
          testID={`team-row-${row.teamNumber}-total`}
          style={[
            winner ? styles.totalWinner : styles.total,
            { color: row.leader ? colors.accentText : colors.text },
            num,
          ]}
        >
          {row.total}
        </Text>
        <Text maxFontSizeMultiplier={RESULT_TEXT_CAP} style={[styles.under, stacked && styles.underStacked, smallText, num]} testID={`team-row-${row.teamNumber}-under`}>
          {stacked ? row.under.split(' · ').join('\n') : row.under}
        </Text>
      </View>

      {cardUserId != null ? (
        <CardChevron color={colors.muted} style={styles.chevron} testID={`team-row-${row.teamNumber}-chevron`} />
      ) : null}
    </CardRow>
  );
}

function YouTag({ colors }: { colors: ThemeColors }) {
  return (
    <Text maxFontSizeMultiplier={RESULT_TEXT_CAP} style={[styles.you, { color: colors.primary }]} testID="team-you">
      {BOARD_TEAM_TEXT.yourTeam}
    </Text>
  );
}

/**
 * Initialene, 5 pt over hverandre, med en ring i kortets farge rundt hver.
 * Fyllet er `youFill` som tegnet; leder ditt lag, er kortet selv `youFill`,
 * og da får avatarene kortflaten så de ikke forsvinner.
 */
function Avatars({ initials, fill, colors }: { initials: string[]; fill: string; colors: ThemeColors }) {
  const avatarFill = fill === colors.youFill ? colors.surface : colors.youFill;
  return (
    <View style={styles.avatars} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      {initials.map((text, index) => (
        <View
          key={index}
          style={[
            styles.avatar,
            index > 0 && styles.avatarOverlap,
            { backgroundColor: avatarFill, boxShadow: `0 0 0 2px ${fill}` },
          ]}
          testID="team-avatar"
        >
          <Text maxFontSizeMultiplier={RESULT_BOX_TEXT_CAP} style={[styles.avatarText, { color: colors.avatarInk }]}>{text}</Text>
        </View>
      ))}
    </View>
  );
}

/**
 * Prikkene for hullene: live de siste fem med «hull 11 · ▲ 1» etter, best
 * ball hull 1–9 (et uspilt hull er en ring) og den skraverte staven for resten.
 */
function Dots({
  dots,
  hatched,
  note,
  movement,
  small,
  colors,
}: {
  dots: TeamHoleTone[];
  hatched: boolean;
  note: string | null;
  movement: number | null;
  small: string;
  colors: ThemeColors;
}) {
  return (
    <View style={styles.dots} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      {dots.map((tone, index) =>
        tone === 'unset' ? (
          <View key={index} style={[styles.dot, styles.dotUnset, { borderColor: colors.scoreUnsetFg }]} testID="board-dot" />
        ) : (
          <View key={index} style={[styles.dot, { backgroundColor: dotColor(colors, tone) }]} testID="board-dot" />
        ),
      )}
      {hatched ? (
        <HatchBar track={colors.trackBg} hatch={colors.boardHatch} style={styles.hatch} testID="team-hatch" />
      ) : null}
      {note ? (
        <Text maxFontSizeMultiplier={RESULT_TEXT_CAP} style={[styles.holesNote, { color: small }]}>
          {note}
          {movement ? (
            <>
              {' · '}
              <Text style={styles.glyph}>{movement > 0 ? '▲' : '▼'}</Text>
              {` ${Math.abs(movement)}`}
            </>
          ) : null}
        </Text>
      ) : null}
    </View>
  );
}

function dotColor(colors: ThemeColors, tone: Exclude<TeamHoleTone, 'unset'>): string {
  return tone === 'under'
    ? colors.formUp
    : tone === 'over1'
      ? colors.dotOver
      : tone === 'over2'
        ? colors.danger
        : colors.scoreUnsetFg;
}

/** «Ditt lag på hull 8» med det som skjedde der. */
function HoleCard({ card }: { card: TeamHoleCard }) {
  const { colors } = useTheme();
  return (
    <View
      style={[styles.card, styles.holeCard, { backgroundColor: colors.surface, borderColor: colors.border }]}
      testID="team-hole-card"
    >
      <Text style={[styles.holeHeading, { color: colors.muted }]}>{card.heading}</Text>
      <Text style={[styles.holeText, { color: colors.text }]}>
        {card.lead ? (
          <>
            {card.lead.before}
            <Text style={styles.bold}>{card.lead.names}</Text>
            {card.lead.after}
            {' · '}
          </>
        ) : null}
        {card.score}
      </Text>
    </View>
  );
}

/**
 * #2580: «Utslag som ble brukt · ditt lag» (`Lagtavle-ferdig-forslag`), mellom
 * lagkortene og sideturneringen. En spiller under minimum står med tallet og
 * «minst N» i `warningText` (ikke tegnet: tegningen viser et lag der alle nådde
 * minimum).
 */
function TeeShotCard({ card }: { card: TeamTeeShotCard }) {
  const { colors } = useTheme();
  const stacked = useStackedText();
  return (
    <View
      style={[styles.card, styles.teeShotCard, { backgroundColor: colors.surface, borderColor: colors.border }]}
      testID="team-tee-shot-card"
    >
      <View style={[styles.teeShotHead, stacked && styles.teeShotHeadStacked]} testID="team-tee-shot-head">
        <Text style={[styles.holeHeading, !stacked && styles.shrink, { color: colors.muted }]} accessibilityRole="header">
          {card.heading}
        </Text>
        <LineText style={[styles.teeShotMinimum, { color: colors.muted }]}>{card.minimum}</LineText>
      </View>
      <View style={[styles.teeShotGrid, stacked && styles.teeShotStacked]} testID="team-tee-shot-players">
        {card.players.map((player) => (
          <View key={player.userId} style={stacked ? null : styles.teeShotCell} accessible accessibilityLabel={player.a11y}>
            <Text
              style={[styles.teeShotCount, { color: player.short ? colors.warningText : colors.text }]}
              testID={player.short ? 'tee-shot-count-short' : 'tee-shot-count'}
            >
              {player.count}
              {player.short ? <Text style={styles.teeShotShort}>{` ${player.short}`}</Text> : null}
            </Text>
            <LineText style={[styles.teeShotName, { color: colors.muted }]}>{player.name}</LineText>
          </View>
        ))}
      </View>
    </View>
  );
}

/** Mellomrommet ved et tall, og etter «·»: «9 slag bak Lag 2» brytes aldri så tallet står alene. */
const NUMBER_GAP = /([\d·]) | (?=\d)/g;

/**
 * Stripa nederst i full bredde: «Laget ditt» med plassen stort og avstanden
 * eller hullene etter, og knappen. Skjermen legger den fast mot bunnen;
 * `bottomInset` er den sikre sonen under de 20 pt tegningen har.
 */
export function TeamStrip({
  strip,
  tabular,
  bottomInset,
  onAction,
  onLayout,
  textCap,
  inPage = false,
}: {
  strip: TeamBoardStrip;
  /** Faste sifre, som i den ferdige tavla og best ball (ikke `Lagtavle-forslag`). */
  tabular: boolean;
  bottomInset: number;
  onAction: () => void;
  onLayout?: (height: number) => void;
  /** Tak på tekstskaleringen under resultatets topp (#2756), ellers dekker stripa den. */
  textCap?: number;
  /** Stripa er for høy til å stå fast (`useFixedBar`) og ligger sist i siden. */
  inPage?: boolean;
}) {
  const { colors } = useTheme();
  const ink = colors.onStrongWarm;
  const text = useStripText(textCap);
  const detail = strip.detail ? ` · ${strip.detail.replace(/\u00A0/g, ' ')}` : null;
  const breaks = detail !== null && text.breaks(detail, { inset: 32, gap: 10, button: strip.action?.label ?? null });
  return (
    <View
      style={[styles.strip, { backgroundColor: colors.surfaceStrong, paddingBottom: 20 + bottomInset }, inPage ? styles.stripInPage : null]}
      onLayout={(event) => onLayout?.(event.nativeEvent.layout.height)}
      testID="board-strip"
    >
      <View style={[styles.stripText, text.style]} testID="board-strip-text">
        <Text maxFontSizeMultiplier={textCap} style={[styles.stripKicker, { color: withAlpha(ink, 0.8) }]}>
          {strip.kicker}
        </Text>
        {/* «Delt 3. plass · 9 slag bak Lag 2» får ikke plass ved knappen på
            390 pt: da bryter linja heller enn å kutte avstanden, og avstanden
            flytter samlet ned (harde mellomrom), aldri «Lag» uten tallet. Med
            stor skrift kan den være bredere enn plassen, og brytes mellom ordene. */}
        <Text maxFontSizeMultiplier={textCap} style={[styles.stripLine, { color: ink }, tabular && styles.tabular]}>
          <Text style={styles.stripPlace}>{strip.place}</Text>
          {detail === null ? null : breaks ? detail.replace(NUMBER_GAP, `$1${NBSP}`) : `${NBSP}· ${detail.slice(3).replace(/ /g, NBSP)}`}
        </Text>
      </View>
      {strip.action ? (
        <Tap
          onPress={onAction}
          accessibilityRole="button"
          style={[styles.stripButton, { backgroundColor: ink }]}
          testID="board-strip-action"
        >
          <Text maxFontSizeMultiplier={textCap} style={[styles.stripButtonText, { color: colors.surfaceStrong }]}>
            {strip.action.label}
          </Text>
        </Tap>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  shrink: { flex: 1, minWidth: 0 },
  tabular: { fontVariant: ['tabular-nums'] },
  bold: { fontFamily: FONTS.sansSemiBold },
  // «HULL 1–9» og «HULL 10–18 ER SKJULT»: 16 pt fra sidene, 8 pt over kortene.
  halves: {
    marginTop: 12,
    marginHorizontal: 16,
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: 8,
  },
  // Med stor skrift går teksten ved låsen over to linjer; «Hull 1–9» står.
  hidden: { flexShrink: 1, flexDirection: 'row', alignItems: 'center', gap: 5 },
  hiddenText: { flexShrink: 1 },
  halfText: {
    ...interLine(12, 15),
    fontFamily: FONTS.sansSemiBold,
  },
  cards: { marginTop: 12, marginHorizontal: 12, gap: 8 },
  cardsUnderHalves: { marginTop: 8 },
  card: { borderRadius: 16, borderWidth: 1 },
  teamCard: {
    paddingVertical: 10,
    paddingHorizontal: 12,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  winnerCard: { paddingVertical: 12 },
  placeCol: { width: PLACE_W },
  place: { ...fraunces(600, 18), textAlign: 'center' },
  disc: { width: 30, height: 30, borderRadius: 15, alignItems: 'center', justifyContent: 'center' },
  discText: { ...fraunces(600, 15) },
  discWinner: { width: 32, height: 32, borderRadius: 16, alignItems: 'center', justifyContent: 'center' },
  discWinnerText: { ...fraunces(600, 16) },
  nameLine: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  name: { ...interLine(15, 19), fontFamily: FONTS.sansSemiBold },
  // «Ditt lag» går ned når lagnavnet tar linja. Med stor skrift står delene under summen på hver sin.
  nameLineStacked: { flexWrap: 'wrap', rowGap: 2 },
  nameStacked: { flexShrink: 1 },
  underStacked: { textAlign: 'right' },
  you: {
    ...interLine(12, 15),
    fontFamily: FONTS.sansSemiBold,
  },
  members: { ...interLine(12, 15), fontFamily: FONTS.sans, marginTop: 2 + interLine(12, 15).marginTop },
  flush: { marginTop: interLine(12, 15).marginTop },
  note: { ...interLine(11, 14), fontFamily: FONTS.sans, marginTop: 3 + interLine(11, 14).marginTop },
  // Vinneren: «VINNERLAGET», lagnavnet og navnelinja med 3 pt mellom.
  winnerName: { gap: 3 },
  winnerWord: {
    ...interLine(12, 15),
    fontFamily: FONTS.sansSemiBold,
  },
  winnerTeam: { ...fraunces(600, 18) },
  avatars: { flexDirection: 'row' },
  avatar: { width: 22, height: 22, borderRadius: 11, alignItems: 'center', justifyContent: 'center' },
  avatarOverlap: { marginLeft: -5 },
  avatarText: { ...interLine(9, 11), fontFamily: FONTS.sansSemiBold },
  dots: { flexDirection: 'row', alignItems: 'center', gap: 4, marginTop: 6 },
  dot: { width: 9, height: 9, borderRadius: 4.5 },
  dotUnset: { borderWidth: 1.5 },
  hatch: { flexGrow: 1, minWidth: 40, height: 9, marginLeft: 4 },
  holesNote: { ...interLine(11, 14), fontFamily: FONTS.sans, marginLeft: 4 },
  glyph: { fontFamily: FONTS.system, fontWeight: '600' },
  totalCol: { alignItems: 'flex-end' },
  // #3113: pila ytterst på kortet som åpner scorekortet, 6 pt fra summen.
  chevron: { marginLeft: -4 },
  total: { ...fraunces(600, 24) },
  totalWinner: { ...fraunces(600, 28) },
  under: { ...interLine(11, 14), fontFamily: FONTS.sans },
  // Kortene under lagene: 16 pt fra sidene, 12 over.
  lock: {
    marginTop: 12,
    marginHorizontal: 16,
    paddingVertical: 12,
    paddingHorizontal: 14,
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 12,
  },
  lockBadge: { width: 36, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center' },
  lockHeading: { ...fraunces(600, 17) },
  // Underteksten bryter over to linjer, med tegningens linjehøyde 1,35.
  lockSub: {
    ...LOCK_SUB,
    fontFamily: FONTS.sans,
    marginTop: 2 + LOCK_SUB.marginTop,
  },
  holeCard: { marginTop: 12, marginHorizontal: 16, paddingVertical: 12, paddingHorizontal: 14 },
  teeShotCard: { marginTop: 12, marginHorizontal: 16, paddingVertical: 12, paddingHorizontal: 14, gap: 8 },
  teeShotHead: { flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between', gap: 12 },
  teeShotMinimum: { ...interLine(12, 15), fontFamily: FONTS.sans },
  teeShotGrid: { flexDirection: 'row', gap: 8 },
  // Med stor skrift står spillerne under hverandre, og hvert navn har hele bredden.
  teeShotStacked: { flexDirection: 'column' },
  teeShotHeadStacked: { flexDirection: 'column', alignItems: 'stretch', gap: 2 },
  teeShotCell: { flex: 1, minWidth: 0, gap: 1 },
  teeShotCount: { ...fraunces(600, 22), fontVariant: ['tabular-nums'] },
  teeShotShort: { fontFamily: FONTS.sans, fontSize: 12 },
  teeShotName: { ...interLine(12, 15), fontFamily: FONTS.sans },
  holeHeading: {
    ...interLine(12, 15),
    fontFamily: FONTS.sansSemiBold,
  },
  holeText: { ...interLine(14, 17), fontFamily: FONTS.sans, marginTop: 6 + interLine(14, 17).marginTop },
  strip: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    paddingTop: 12,
    paddingHorizontal: 16,
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
  },
  stripInPage: { position: 'relative', marginTop: 12 },
  // Med stor skrift: `useStripText`.
  stripText: { flexGrow: 1, flexShrink: 1, flexBasis: 120, minWidth: 120 },
  stripKicker: {
    ...STRIP_KICKER,
    marginTop: STRIP_KICKER.marginTop + STRIP_KICKER_DROP,
    marginBottom: STRIP_KICKER.marginBottom - STRIP_KICKER_DROP,
    fontFamily: FONTS.sansSemiBold,
  },
  // Linja får linjeboksen til det store tallet (Fraunces 18); resten står i Inter 14.
  stripLine: {
    fontSize: 14,
    fontFamily: FONTS.sans,
    marginTop: STRIP_LINE.marginTop,
    marginBottom: STRIP_LINE.marginBottom,
  },
  stripPlace: { fontFamily: STRIP_LINE.fontFamily, fontSize: 18 },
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
