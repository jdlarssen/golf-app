// #3174 (forslag E): runden hull for hull nedover. Nabohull med samme spill deler én rad,
// spill på de samme hullene står ved siden av hverandre, og en match over hele runden har
// sin egen linje øverst. Hva som havner hvor, regnes i `lib/cup/roundLayout.ts`.
//
// Med stor tekst, eller flere enn fire spill på samme hull, er kolonnene for smale. Da
// står det samme som en liste, én rad for hvert strekk.
import { StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { isTeamBallKind, type DraftGame, type DraftKind, type DraftPart } from '../../../../../../lib/cup/roundDraft';
import { layoutRound } from '../../../../../../lib/cup/roundLayout';
import { useStackedText } from '../../../lib/useStackedText';
import { KIND_TEXT, ROUND_TEXT, holesLabel, partLines, pointCount, rangeText } from '../../../lib/roundSetupCopy';
import { FONTS, fraunces, interLine, useTheme } from '../../../theme';
import { Tap } from '../../Tap';
import { Card, DoorRow, text } from './parts';

const MAX_COLUMNS = 4;
const AXIS = 48;
const AXIS_GAP = 6;
/** Fra denne høyden har blokka plass til tre linjer. */
const TALL = 70;

/** Ett hull er 48 høyt, så blokka blir 44 med luft over og under. Hvert hull til gir 5. */
const rowHeight = (holes: number) => 48 + (holes - 1) * 5;

/** Lagball har hvit flate og gullkant, så den skiller seg fra egen ball (tegningen). Kanten er grønn mens spillet er nytt. */
function useBlockTone(kind: DraftKind, fresh: boolean) {
  const { colors } = useTheme();
  return isTeamBallKind(kind)
    ? { backgroundColor: colors.surface, borderColor: fresh ? colors.primary : colors.accentText, borderWidth: 1.5 }
    : // 0, not left out: the block clips itself, and Android hides the text when a border is removed (see `androidClip`).
      { backgroundColor: colors.chosenFill, borderWidth: 0 };
}

/** Navnet på spillet, med «· lagball» der det er plass. */
function BlockName({ kind, style }: { kind: DraftKind; style?: object }) {
  const { colors } = useTheme();
  return (
    <Text style={[styles.name, style, { color: colors.text }]} numberOfLines={1}>
      {KIND_TEXT[kind].name}
      {isTeamBallKind(kind) ? <Text style={styles.tag}>{` ${ROUND_TEXT.teamBallTag}`}</Text> : null}
    </Text>
  );
}

const blockLabel = (game: DraftGame, part: DraftPart) => {
  const lines = partLines(game.kind, part.winPoints);
  const name = isTeamBallKind(game.kind)
    ? `${KIND_TEXT[game.kind].name}, ${ROUND_TEXT.teamBall.toLowerCase()}`
    : KIND_TEXT[game.kind].name;
  return `${name}, ${holesLabel(part.holes)}, ${lines.matches}, ${lines.points}`;
};

export function RoundCalendar({
  games,
  fresh,
  onOpen,
}: {
  games: readonly DraftGame[];
  /** Spillet du nettopp la til eller endret: det får en ramme. */
  fresh: string | null;
  onOpen: (gameId: string) => void;
}) {
  const stacked = useStackedText();
  const layout = layoutRound(games);
  if (stacked || layout.columns > MAX_COLUMNS) return <RoundList games={games} onOpen={onOpen} />;
  return (
    <View testID="round-calendar">
      {layout.banners.map((id) => {
        const game = games.find((g) => g.id === id)!;
        return <Banner key={id} game={game} fresh={fresh === id} onPress={() => onOpen(id)} />;
      })}
      <Grid games={games} layout={layout} fresh={fresh} onOpen={onOpen} />
    </View>
  );
}

/** Rammen ligger oppå blokka, så teksten ikke flytter seg. */
function FreshRing() {
  const { colors } = useTheme();
  return <View pointerEvents="none" style={[styles.ring, { borderColor: colors.primary }]} />;
}

function Banner({ game, fresh, onPress }: { game: DraftGame; fresh: boolean; onPress: () => void }) {
  const { colors } = useTheme();
  const tone = useBlockTone(game.kind, fresh);
  const [part] = game.parts;
  return (
    <Tap
      accessibilityRole="button"
      accessibilityLabel={blockLabel(game, part)}
      onPress={onPress}
      style={[styles.banner, tone]}
      testID={`round-banner-${game.id}`}
    >
      {fresh && !isTeamBallKind(game.kind) ? <FreshRing /> : null}
      <BlockName kind={game.kind} style={styles.grow} />
      <Text style={[text.p12, { color: colors.text }]}>{ROUND_TEXT.wholeRound}</Text>
      <Text style={[text.p12, { color: colors.text }]}>{partLines(game.kind, part.winPoints).points}</Text>
    </Tap>
  );
}

function Grid({
  games,
  layout,
  fresh,
  onOpen,
}: {
  games: readonly DraftGame[];
  layout: ReturnType<typeof layoutRound>;
  fresh: string | null;
  onOpen: (gameId: string) => void;
}) {
  const { colors } = useTheme();
  const scale = Math.max(1, useWindowDimensions().fontScale);
  const heights = layout.rows.map(({ from, to }) => Math.round(rowHeight(to - from + 1) * scale));
  const tops = heights.map((_, i) => heights.slice(0, i).reduce((sum, h) => sum + h, 0));
  const total = heights.reduce((sum, h) => sum + h, 0);
  const width = 100 / layout.columns;
  const narrow = layout.columns > 2;
  return (
    <View style={{ height: total }}>
      {layout.rows.map((holes, i) => (
        <View key={holes.from} style={[styles.rule, { top: tops[i], borderTopColor: colors.border }]}>
          <Text
            style={[styles.axis, { color: colors.muted, top: holes.from === holes.to ? 13 : 8 }]}
            numberOfLines={1}
            adjustsFontSizeToFit
          >
            {rangeText(holes)}
          </Text>
        </View>
      ))}
      <View style={styles.field}>
        {layout.blocks.map((block) => {
          const game = games.find((g) => g.id === block.gameId)!;
          const part = game.parts[block.partIndex];
          const height = heights.slice(block.row, block.row + block.rowSpan).reduce((sum, h) => sum + h, 0);
          return (
            <View
              key={`${block.gameId}-${part.holes.from}`}
              style={[styles.cell, { left: `${block.column * width}%`, width: `${width}%`, top: tops[block.row], height }]}
            >
              <Block
                game={game}
                part={part}
                fresh={fresh === game.id}
                narrow={narrow}
                height={height / scale}
                onPress={() => onOpen(game.id)}
              />
            </View>
          );
        })}
      </View>
    </View>
  );
}

function Block({
  game,
  part,
  fresh,
  narrow,
  height,
  onPress,
}: {
  game: DraftGame;
  part: DraftPart;
  fresh: boolean;
  narrow: boolean;
  height: number;
  onPress: () => void;
}) {
  const tone = useBlockTone(game.kind, fresh);
  return (
    <Tap
      accessibilityRole="button"
      accessibilityLabel={blockLabel(game, part)}
      onPress={onPress}
      style={[styles.block, tone, narrow && styles.blockNarrow, height >= TALL ? styles.blockTall : null]}
      testID={`round-block-${game.id}-${part.holes.from}`}
    >
      {fresh && !isTeamBallKind(game.kind) ? <FreshRing /> : null}
      <BlockText game={game} part={part} narrow={narrow} height={height} />
    </Tap>
  );
}

function BlockText({ game, part, narrow, height }: { game: DraftGame; part: DraftPart; narrow: boolean; height: number }) {
  const { colors } = useTheme();
  const { matches, points } = partLines(game.kind, part.winPoints);
  const small = [text.p12, { color: colors.text }];
  const { name } = KIND_TEXT[game.kind];
  if (narrow) {
    return (
      <>
        <Text style={[styles.nameNarrow, { color: colors.text }]} numberOfLines={1} adjustsFontSizeToFit>
          {name}
        </Text>
        <Text style={small} numberOfLines={1}>
          {pointCount(part.winPoints)}
        </Text>
        {height > 60 ? (
          <Text style={small} numberOfLines={1}>
            {matches}
          </Text>
        ) : null}
      </>
    );
  }
  return (
    <>
      <BlockName kind={game.kind} />
      {height < TALL ? (
        <Text style={small} numberOfLines={1}>{`${matches}, ${points}`}</Text>
      ) : (
        <>
          <Text style={small}>{matches}</Text>
          <Text style={small}>{points}</Text>
        </>
      )}
    </>
  );
}

function RoundList({ games, onOpen }: { games: readonly DraftGame[]; onOpen: (gameId: string) => void }) {
  const rows = games
    .flatMap((game) => game.parts.map((part) => ({ game, part })))
    .sort((a, b) => a.part.holes.from - b.part.holes.from || b.part.holes.to - a.part.holes.to);
  return (
    <Card>
      <View testID="round-list">
        {rows.map(({ game, part }, i) => {
          const { matches, points } = partLines(game.kind, part.winPoints);
          return (
            <DoorRow
              key={`${game.id}-${part.holes.from}`}
              title={[holesLabel(part.holes), KIND_TEXT[game.kind].name, isTeamBallKind(game.kind) ? ROUND_TEXT.teamBall.toLowerCase() : null].filter(Boolean).join(' · ')}
              sub={`${matches}, ${points}`}
              ruled={i > 0}
              onPress={() => onOpen(game.id)}
              testID={`round-block-${game.id}-${part.holes.from}`}
            />
          );
        })}
      </View>
    </Card>
  );
}

const styles = StyleSheet.create({
  grow: { flex: 1, minWidth: 0 },
  banner: {
    minHeight: 44,
    borderRadius: 10,
    paddingVertical: 4,
    paddingHorizontal: 9,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginLeft: AXIS + AXIS_GAP + 1.5,
    marginRight: 1.5,
    marginBottom: 6,
  },
  rule: { position: 'absolute', left: 0, right: 0, borderTopWidth: 1 },
  axis: {
    ...fraunces(500, 15, 20),
    position: 'absolute',
    left: 0,
    width: AXIS - 4,
    textAlign: 'right',
  },
  field: { position: 'absolute', left: AXIS + AXIS_GAP, right: 0, top: 0, bottom: 0 },
  cell: { position: 'absolute', paddingVertical: 2, paddingHorizontal: 1.5 },
  block: { flex: 1, borderRadius: 10, paddingVertical: 2, paddingHorizontal: 9, justifyContent: 'center', overflow: 'hidden' },
  blockTall: { justifyContent: 'flex-start', paddingTop: 8 },
  blockNarrow: { paddingLeft: 7, paddingRight: 2 },
  ring: { ...StyleSheet.absoluteFill, borderWidth: 2, borderRadius: 10 },
  name: { ...interLine(14, 18), fontFamily: FONTS.sansSemiBold },
  tag: { ...interLine(12, 18), fontFamily: FONTS.sans },
  nameNarrow: { ...interLine(13, 17), fontFamily: FONTS.sansSemiBold },
});
