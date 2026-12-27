// #2638 Del 2: sesongtabellen på ligasiden (tegning 3).
//
// Tabellen regnes på serveren (`computeLeagueStandings` via
// `GET /api/liga/[id]`); appen regner den aldri selv. Tallene skrives med den
// delte regelen i `lib/league/standingsFormat.ts`, som nettets tabell også
// bruker: poeng i stableford, slag mot par i slagspill.
//
// Tegningens rad: plass, spiller, sesongverdien og én kolonne per runde som
// har åpnet («–» for ikke spilt). Lederen har gull plass og gull tall, og din
// egen rad er grønn. Fra fire runder er det ikke plass i bredden: da ruller
// rundene til siden, mens plass, navn og sum står stille (#3042), som i tabellen
// på nettsiden. Da tegnes tabellen i tre lag med de samme faste høydene:
//   1. bunnlaget står: bakgrunnen på din rad, plass, navn, sum og overskriftene
//   2. rundelaget ruller: «R1», «R2» …, prikken og rundetallene
//   3. streklaget står: skillelinjene og rammen rundt din rad, over rundene
// Skjermleseren får hele raden på navnet, med kortene som handlinger.
//
// #1378: den åpne runden er markert bare med en prikk foran rundens navn, uten
// farge i kolonnen. De som ikke er rangert, står under egne overskrifter med
// tom plass-celle, uten demping og uten forklaringstekst.
//
// #2815: et resultat med et kort bak seg (`gameId` fra serveren) kan trykkes
// på og åpner kortet. Straff og «–» har ikke noe kort. Cellen er 36 bred og
// 48 høy; trykkflaten strekker seg 4 til hver side, så den er minst 44.
//
// #2878: navnet til en annen spiller kan trykkes på og åpner et lite ark med
// personen (`onOpenPerson`). Trykkflaten fyller navnekolonnen i full radhøyde,
// så den er minst 48 høy; teksten flytter seg ikke. Din egen rad er tekst.
import type { ComponentProps } from 'react';
import { StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { EdgeFadeScrollView } from '../EdgeFadeScrollView';
import { RESULT_TEXT_CAP } from '../leaderboard/resultTextCap';
import { Tap } from '../Tap';
import type { AppLeagueView } from '../../../../../lib/league/appLeagueView';
import {
  FIT_ROUNDS,
  formatRoundCell,
  formatSeasonValue,
  roundCellValue,
  splitStandings,
  tableRounds,
  type FormatDecimal,
} from '../../../../../lib/league/standingsFormat';
import {
  LEAGUE_TEXT,
  isPointsBased,
  openCardLabel,
  openPersonLabel,
  participantLabel,
  tableCaption,
  valueHeader,
} from '../../lib/leagueCopy';
import { standingsRowText } from '../../lib/standingsRowText';
import { FONTS, fraunces, interLine, useTheme } from '../../theme';

/** Appens desimaltegn: komma. */
const comma: FormatDecimal = (value, decimals) => value.toFixed(decimals).replace('.', ',');

/** Tegningens kolonner: plass 30, sesongverdi 54, runde 36, 4 mellom. */
const RANK_W = 30;
const SUM_W = 54;
const ROUND_W = 36;
const GAP = 4;
/** Navnekolonnen når rundene ruller. */
const NAME_W_SCROLL = 110;
/** Radhøyden når tabellen er delt i lag. */
const ROW_H = 48;
/** Din rad: 6 fra kortkanten, 12 i hjørnene, 1 pt ramme. */
const YOU_INSET = 6;
const YOU_RADIUS = 12;
/** Luft i rullefeltet, så første og siste runde beholder trykkflaten på 44. */
const SCROLL_PAD = 4;
/** Rundelaget begynner rett etter summen, og slutter på innsiden av rammen. */
const SCROLL_LEFT = 10 + RANK_W + GAP + NAME_W_SCROLL + GAP + SUM_W + GAP - SCROLL_PAD;
const SCROLL_RIGHT = YOU_INSET + 1;
/** #2815: trykkflaten til en runde-celle, 36 + 2 × 4 = 44 bred. */
const CELL_HIT_SLOP = { left: 4, right: 4 };

type Row = AppLeagueView['standings'][number];
type Entry = { kind: 'group'; key: string; label: string } | { kind: 'row'; row: Row };
type OpenCard = (card: { gameId: string; userId: string }) => void;

/** Det cellene i én rad viser, skrevet én gang for begge oppbygninger. */
type RowCells = {
  userId: string;
  name: string;
  rank: number | null;
  ranked: boolean;
  value: string;
  /** `text` er null når runden ikke er spilt; `openCard` finnes når cellen har et kort bak seg. */
  rounds: { id: string; label: string; text: string | null; openCard: (() => void) | null }[];
};

/** Skjult for skjermleseren: raden leses fra navnet. */
const UNREAD = {
  accessibilityElementsHidden: true,
  importantForAccessibility: 'no-hide-descendants',
} as const;

export function StandingsTable({
  view,
  now,
  onOpenCard,
  onOpenPerson,
}: {
  view: AppLeagueView;
  now: Date;
  /** #2815: et trykk på et resultat med et kort bak seg. Uten den kan ingen celle trykkes på. */
  onOpenCard?: OpenCard;
  /** #2878: et trykk på navnet til en annen spiller. Uten den er alle navn tekst. */
  onOpenPerson?: (userId: string) => void;
}) {
  const { colors } = useTheme();
  const { league, participants, standings, me } = view;
  const { shown: rounds, openRoundId } = tableRounds(view.rounds, now.getTime());
  const pointsBased = isPointsBased(league.format);
  const byId = new Map(participants.map((p) => [p.userId, p]));
  const { ranked, notRanked, notRankedYet } = splitStandings(standings);
  const entries: Entry[] = [
    ...ranked.map((row): Entry => ({ kind: 'row', row })),
    ...(notRanked.length > 0
      ? [{ kind: 'group', key: 'notRanked', label: LEAGUE_TEXT.groupNotRanked } as Entry]
      : []),
    ...notRanked.map((row): Entry => ({ kind: 'row', row })),
    ...(notRankedYet.length > 0
      ? [{ kind: 'group', key: 'notRankedYet', label: LEAGUE_TEXT.groupNotRankedYet } as Entry]
      : []),
    ...notRankedYet.map((row): Entry => ({ kind: 'row', row })),
  ];

  const card = { backgroundColor: colors.surface, borderColor: colors.border };
  if (standings.length === 0) {
    return (
      <View style={[styles.card, card]} testID="league-standings">
        <Text style={[styles.empty, { color: colors.muted }]} testID="league-standings-empty">
          {LEAGUE_TEXT.standingsEmpty}
        </Text>
      </View>
    );
  }

  const cellsOf = (row: Row): RowCells => ({
    userId: row.userId,
    name: participantLabel(byId.get(row.userId), participants),
    rank: row.rank,
    ranked: row.ranked,
    value: formatSeasonValue(row.value, league.standingsModel, pointsBased, comma),
    rounds: rounds.map((r) => {
      const cell = row.perRound.find((c) => c.roundId === r.id);
      const raw = roundCellValue(cell, league.standingsModel);
      // En server fra før #2815 sender ikke `gameId`: da kan ingen celle trykkes på.
      const gameId = raw !== null && !cell?.penalised ? cell?.gameId : null;
      return {
        id: r.id,
        label: r.label,
        text: raw === null ? null : formatRoundCell(raw, league.standingsModel, pointsBased, comma),
        openCard: gameId && onOpenCard ? () => onOpenCard({ gameId, userId: row.userId }) : null,
      };
    }),
  });
  const table: TableProps = {
    entries,
    cellsOf,
    meId: me.userId,
    rounds,
    openRoundId,
    valueLabel: valueHeader(league.standingsModel, league.bestN),
    onOpenPerson,
  };

  return (
    <View style={[styles.card, card]} testID="league-standings">
      <Text style={[styles.caption, { color: colors.muted }]} testID="league-standings-caption">
        {tableCaption(league)}
      </Text>
      {rounds.length > FIT_ROUNDS ? <LayeredTable {...table} /> : <FlatTable {...table} />}
    </View>
  );
}

type TableProps = {
  entries: Entry[];
  cellsOf: (row: Row) => RowCells;
  meId: string;
  rounds: AppLeagueView['rounds'];
  openRoundId: string | null;
  valueLabel: string;
  onOpenPerson?: (userId: string) => void;
};

/**
 * Ingen strek over en overskrift (den tegner sin egen avstand), under siste rad,
 * eller over din egen rad: den grønne rammen er streken.
 */
function hasLineBelow(entries: Entry[], index: number, meId: string): boolean {
  const next = entries[index + 1];
  return next?.kind === 'row' && next.row.userId !== meId;
}

/** Alt får plass i bredden: vanlige rader. */
function FlatTable({ entries, cellsOf, meId, rounds, openRoundId, valueLabel, onOpenPerson }: TableProps) {
  const { colors } = useTheme();
  return (
    <View>
      <View style={[styles.row, styles.headRow, styles.stretch]}>
        <FixedHeads nameStyle={styles.nameFlex} valueLabel={valueLabel} />
        {rounds.map((r) => (
          <RoundHead key={r.id} sequence={r.sequence} open={r.id === openRoundId} />
        ))}
      </View>
      {entries.map((entry, index) => {
        if (entry.kind === 'group') {
          return (
            <View key={`group-${entry.key}`} style={styles.group} testID={`league-standings-group-${entry.key}`}>
              <Text style={[styles.head, { color: colors.muted }]}>{entry.label}</Text>
            </View>
          );
        }
        const cells = cellsOf(entry.row);
        const { userId, name } = cells;
        const you = userId === meId;
        return (
          <View
            key={userId}
            style={[
              styles.row,
              styles.bodyRow,
              styles.stretch,
              you
                ? [styles.youRow, { backgroundColor: colors.youFill, borderColor: colors.youBorder }]
                : hasLineBelow(entries, index, meId)
                  ? { borderBottomWidth: 1, borderBottomColor: colors.border }
                  : null,
            ]}
            testID={you ? 'league-standings-you' : `league-standings-row-${userId}`}
          >
            <RankCell cells={cells} />
            {onOpenPerson && !you ? (
              <Tap
                onPress={() => onOpenPerson(userId)}
                accessibilityRole="button"
                accessibilityLabel={openPersonLabel(name)}
                style={[styles.nameHit, styles.nameFlex]}
                testID={`league-standings-person-${userId}`}
              >
                <NameText name={name} />
              </Tap>
            ) : (
              <NameText name={name} style={[styles.centered, styles.nameFlex]} />
            )}
            <SumCell cells={cells} />
            {cells.rounds.map((round) => (
              <RoundCell key={round.id} userId={userId} name={name} round={round} />
            ))}
          </View>
        );
      })}
    </View>
  );
}

/**
 * Høyden på overskriftsraden og gruppeoverskriftene, og toppen av hver rad målt
 * fra tabellens topp. Alle tre lagene leser denne lista, så radene står på linje.
 */
function layout(entries: Entry[], textScale: number) {
  const headHeight = 30 * textScale;
  const groupHeight = 20 + 15 * textScale;
  const tops: number[] = [];
  let top = headHeight;
  for (const entry of entries) {
    tops.push(top);
    top += entry.kind === 'group' ? groupHeight : ROW_H;
  }
  return { headHeight, groupHeight, tops };
}

/** Flere runder enn det er plass til: bare rundene ruller. */
function LayeredTable({ entries, cellsOf, meId, rounds, openRoundId, valueLabel, onOpenPerson }: TableProps) {
  const { colors } = useTheme();
  const { fontScale } = useWindowDimensions();
  const textScale = Math.min(Math.max(fontScale, 1), RESULT_TEXT_CAP);
  const { headHeight, groupHeight, tops } = layout(entries, textScale);
  const nameStyle = { width: NAME_W_SCROLL };
  const cap = RESULT_TEXT_CAP;
  const youIndex = entries.findIndex((entry) => entry.kind === 'row' && entry.row.userId === meId);

  const fixed = (
    <View>
      <View style={[styles.row, styles.stretch, { height: headHeight }]}>
        <FixedHeads nameStyle={nameStyle} valueLabel={valueLabel} cap={cap} />
      </View>
      {entries.map((entry) => {
        if (entry.kind === 'group') {
          return (
            <View
              key={`group-${entry.key}`}
              style={[styles.group, { height: groupHeight }]}
              testID={`league-standings-group-${entry.key}`}
            >
              <Text style={[styles.head, { color: colors.muted }]} numberOfLines={1} maxFontSizeMultiplier={cap}>
                {entry.label}
              </Text>
            </View>
          );
        }
        const cells = cellsOf(entry.row);
        const { userId, name } = cells;
        const you = userId === meId;
        const cards = cells.rounds.filter((round) => round.openCard !== null);
        const read = {
          accessibilityLabel: standingsRowText({
            rank: cells.ranked ? cells.rank : null,
            name,
            valueLabel,
            value: cells.value,
            rounds: cells.rounds.map(({ label, text }) => ({ label, value: text })),
          }),
          accessibilityActions: cards.map(({ id, label }) => ({ name: `card-${id}`, label: openCardLabel(name, label) })),
          onAccessibilityAction: (event: { nativeEvent: { actionName: string } }) =>
            cards.find(({ id }) => event.nativeEvent.actionName === `card-${id}`)?.openCard?.(),
        };
        return (
          <View
            key={userId}
            style={[styles.row, styles.stretch, styles.fixedRow, you && [styles.youFill, { backgroundColor: colors.youFill }]]}
            testID={you ? 'league-standings-you' : `league-standings-row-${userId}`}
          >
            <View {...UNREAD} style={styles.centered}>
              <RankCell cells={cells} cap={cap} />
            </View>
            {onOpenPerson && !you ? (
              <Tap
                {...read}
                onPress={() => onOpenPerson(userId)}
                accessibilityRole="button"
                style={[styles.nameHit, nameStyle]}
                testID={`league-standings-person-${userId}`}
              >
                <NameText name={name} cap={cap} />
              </Tap>
            ) : (
              <View {...read} accessible style={[styles.nameHit, nameStyle]}>
                <NameText name={name} cap={cap} />
              </View>
            )}
            <View {...UNREAD} style={styles.centered}>
              <SumCell cells={cells} cap={cap} />
            </View>
          </View>
        );
      })}
    </View>
  );

  const scrolling = (
    <EdgeFadeScrollView
      style={styles.rounds}
      contentContainerStyle={styles.roundsContent}
      showsHorizontalScrollIndicator={false}
      fadeColor={colors.surface}
      fadeBand={
        youIndex < 0
          ? undefined
          : { top: tops[youIndex] + 1, height: ROW_H - 2, color: colors.youFill, radius: YOU_RADIUS - 1 }
      }
      testID="league-standings-scroll"
    >
      <View {...UNREAD}>
        <View style={[styles.roundRow, { height: headHeight }]}>
          {rounds.map((r) => (
            <RoundHead key={r.id} sequence={r.sequence} open={r.id === openRoundId} cap={cap} />
          ))}
        </View>
        {entries.map((entry) => {
          if (entry.kind === 'group') return <View key={`group-${entry.key}`} style={{ height: groupHeight }} />;
          const { userId, name, rounds: cells } = cellsOf(entry.row);
          return (
            <View key={userId} style={[styles.roundRow, styles.fixedRow]}>
              {cells.map((round) => (
                <RoundCell key={round.id} userId={userId} name={name} round={round} cap={cap} />
              ))}
            </View>
          );
        })}
      </View>
    </EdgeFadeScrollView>
  );

  return (
    <View>
      {fixed}
      {scrolling}
      <View style={StyleSheet.absoluteFill} pointerEvents="none">
        {entries.map((entry, index) => {
          if (entry.kind === 'group') return null;
          if (index === youIndex) {
            return <View key="you" style={[styles.youFrame, { top: tops[index], borderColor: colors.youBorder }]} />;
          }
          return hasLineBelow(entries, index, meId) ? (
            <View
              key={entry.row.userId}
              style={[styles.line, { top: tops[index] + ROW_H - 1, backgroundColor: colors.border }]}
            />
          ) : null;
        })}
      </View>
    </View>
  );
}

/**
 * `cap`: taket på tekstskalaen når radene har fast høyde. Uten det skalerer
 * teksten fritt, og raden vokser med den.
 */
type Cap = { cap?: number };

/** Ett tall eller «R3» på én linje, som krymper heller enn å bli kuttet når høyden er fast. */
const oneLine = (cap: number | undefined, minimumFontScale = 0.7) =>
  cap === undefined ? {} : { maxFontSizeMultiplier: cap, numberOfLines: 1, adjustsFontSizeToFit: true, minimumFontScale };

type TextStyleProp = ComponentProps<typeof Text>['style'];

function FixedHeads({ nameStyle, valueLabel, cap }: { nameStyle: TextStyleProp; valueLabel: string } & Cap) {
  const { colors } = useTheme();
  const color = { color: colors.muted };
  return (
    <>
      <Text style={[styles.head, styles.rank, styles.centered, color]} maxFontSizeMultiplier={cap}>
        {LEAGUE_TEXT.colRank}
      </Text>
      <Text style={[styles.head, styles.centered, nameStyle, color]} maxFontSizeMultiplier={cap}>
        {LEAGUE_TEXT.colPlayer}
      </Text>
      <Text style={[styles.head, styles.sumCol, styles.right, styles.centered, color]} maxFontSizeMultiplier={cap}>
        {valueLabel}
      </Text>
    </>
  );
}

function RoundHead({ sequence, open, cap }: { sequence: number; open: boolean } & Cap) {
  const { colors } = useTheme();
  return (
    <View style={[styles.roundCol, styles.roundHead]} testID={open ? 'league-standings-open-col' : undefined}>
      {open ? <View style={[styles.dot, { backgroundColor: colors.live }]} /> : null}
      <Text style={[styles.head, cap === undefined ? null : styles.shrink, { color: colors.muted }]} {...oneLine(cap)}>
        R{sequence}
      </Text>
    </View>
  );
}

function RankCell({ cells, cap }: { cells: RowCells } & Cap) {
  const { colors } = useTheme();
  return (
    <View style={[styles.rank, styles.centered]}>
      {cells.rank === 1 ? (
        <View style={[styles.gold, { backgroundColor: colors.accent }]}>
          <Text style={[styles.goldText, { color: colors.onAccent }]} maxFontSizeMultiplier={cap}>
            1
          </Text>
        </View>
      ) : (
        // Med stor skrift er «20» bredere enn kolonnen. Tre sifre må krympe mer enn de andre tallene.
        <Text style={[styles.rankText, { color: colors.text }]} {...oneLine(cap, 0.5)}>
          {cells.ranked && cells.rank !== null ? cells.rank : ''}
        </Text>
      )}
    </View>
  );
}

function NameText({ name, style, cap }: { name: string; style?: TextStyleProp } & Cap) {
  const { colors } = useTheme();
  return (
    <Text style={[styles.name, style, { color: colors.text }]} numberOfLines={1} maxFontSizeMultiplier={cap}>
      {name}
    </Text>
  );
}

function SumCell({ cells, cap }: { cells: RowCells } & Cap) {
  const { colors } = useTheme();
  const color = cells.rank === 1 ? colors.accentText : cells.ranked ? colors.text : colors.muted;
  return (
    <Text
      style={[styles.sum, styles.sumCol, styles.centered, { color }]}
      testID={`league-standings-value-${cells.userId}`}
      {...oneLine(cap)}
    >
      {cells.value}
    </Text>
  );
}

function RoundCell({
  userId,
  name,
  round,
  cap,
}: { userId: string; name: string; round: RowCells['rounds'][number] } & Cap) {
  const { colors } = useTheme();
  const text = (
    <Text style={[styles.cell, { color: round.text === null ? colors.scoreUnsetFg : colors.text }]} {...oneLine(cap)}>
      {round.text ?? '–'}
    </Text>
  );
  if (!round.openCard) return <View style={[styles.roundCol, styles.roundCell]}>{text}</View>;
  return (
    <Tap
      onPress={round.openCard}
      hitSlop={CELL_HIT_SLOP}
      accessibilityRole="button"
      accessibilityLabel={openCardLabel(name, round.label)}
      style={[styles.roundCol, styles.roundCell]}
      testID={`league-standings-card-${userId}-${round.id}`}
    >
      {text}
    </Tap>
  );
}

const styles = StyleSheet.create({
  // `.card.tbl`: 16 fra kanten, 6 under radene.
  card: { marginHorizontal: 16, borderRadius: 16, borderWidth: 1, paddingBottom: 6, overflow: 'hidden' },
  caption: { ...interLine(12, 16), fontFamily: FONTS.sans, paddingTop: 12, paddingBottom: 4, paddingHorizontal: 16 },
  empty: { ...interLine(14, 20), fontFamily: FONTS.sans, textAlign: 'center', padding: 16 },
  // `.trow`: rutenettet 30 · 1fr · 54 · 36 per runde, 4 mellom, 10 inn.
  row: { flexDirection: 'row', alignItems: 'center', gap: GAP, paddingHorizontal: 10 },
  headRow: { minHeight: 30 },
  bodyRow: { minHeight: 48 },
  // `.trow.you`: 6 fra kortkanten, 4 inn, 12 i hjørnene, 1 pt grønn ramme.
  youRow: { marginHorizontal: YOU_INSET, paddingHorizontal: 3, borderRadius: YOU_RADIUS, borderWidth: 1 },
  // De tre lagene: din rad har bakgrunnen i bunnlaget og rammen i streklaget.
  fixedRow: { height: ROW_H },
  youFill: { marginHorizontal: YOU_INSET, paddingHorizontal: 4, borderRadius: YOU_RADIUS },
  youFrame: {
    position: 'absolute',
    left: YOU_INSET,
    right: YOU_INSET,
    height: ROW_H,
    borderRadius: YOU_RADIUS,
    borderWidth: 1,
  },
  line: { position: 'absolute', left: 0, right: 0, height: 1 },
  rounds: { position: 'absolute', left: SCROLL_LEFT, right: SCROLL_RIGHT, top: 0, bottom: 0 },
  roundsContent: { paddingHorizontal: SCROLL_PAD },
  roundRow: { flexDirection: 'row', gap: GAP },
  shrink: { flexShrink: 1 },
  head: {
    ...interLine(12, 15),
    fontFamily: FONTS.sansSemiBold,
  },
  right: { textAlign: 'right' },
  // `align-items: stretch` i tegningen: rundekolonnene fyller hele radhøyden.
  stretch: { alignItems: 'stretch' },
  centered: { alignSelf: 'center' },
  rank: { width: RANK_W, alignItems: 'center' },
  rankText: { ...fraunces(600, 18, 22), textAlign: 'center' },
  gold: { width: 28, height: 28, borderRadius: 14, alignItems: 'center', justifyContent: 'center' },
  goldText: { ...fraunces(600, 14, 22) },
  nameFlex: { flex: 1, minWidth: 0 },
  // #2878: trykkflaten fyller navnekolonnen i full radhøyde (minst 48).
  nameHit: { alignSelf: 'stretch', justifyContent: 'center' },
  name: { ...interLine(15, 20), fontFamily: FONTS.sansSemiBold },
  sumCol: { width: SUM_W },
  sum: { ...fraunces(600, 18, 22), textAlign: 'right', fontVariant: ['tabular-nums'] },
  roundCol: { width: ROUND_W },
  // `.rhead`: 4 inn fra høyre, prikk 5 foran «R3».
  roundHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'flex-end', gap: 3, paddingRight: 4 },
  dot: { width: 5, height: 5, borderRadius: 2.5 },
  roundCell: { justifyContent: 'center', alignItems: 'flex-end', paddingRight: 4 },
  cell: { ...interLine(13, 18), fontFamily: FONTS.sans, textAlign: 'right', fontVariant: ['tabular-nums'] },
  // Gruppeoverskriften: 14 over, 6 under, 16 inn.
  group: { paddingTop: 14, paddingBottom: 6, paddingHorizontal: 16 },
});
