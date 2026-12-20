// Native N4 (#1828): duell-visningen for hele matchplay-familien.
//
// Singles, fourball og alternate shot deler nøyaktig denne flaten: to sider, en
// løpende stilling, og en stripe som viser hvem som tok hvilket hull. Derfor én
// komponent og tre små oversettelser i skjermen, ikke tre nesten like kort.
//
// Ingen plassering og ingen pall — matchplay-familien har det ikke på web
// heller (`isMatchplayFamily`, types.ts:113). En duell har en vinner, ikke en
// rangering.
//
// #3113: på en avsluttet runde åpner et trykk på navnet til en side kortet til
// den siden (første spiller; navneraden på kortet bytter til makkeren), med pila
// etter navnet.
import type { ReactNode } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import type { TeamNames } from '../../../../../lib/games/teamNames';
import type { MatchplayHoleResult, MatchplayMatchResult } from '../../../../../lib/scoring/modes/types';
import {
  matchStanding,
  matchStandingLine,
  matchStrip,
  type StripCell,
  type StripOutcome,
} from '../../lib/leaderboardModel';
import { openRoundCardLabel } from '../../lib/roundCardCopy';
import { FONTS, TAP, useTheme, type ThemeColors } from '../../theme';
import { Tap } from '../Tap';
import { CardChevron, firstOf, type CardOwnerOf } from './CardRow';
import { plainBoardCard } from './Table';

export interface MatchSideInfo {
  sideNumber: 1 | 2;
  /** Én spiller i singles, to i fourball/alternate shot. */
  userIds: readonly string[];
}

export function MatchView({
  side1,
  side2,
  holes,
  holesUp,
  holesPlayed,
  result,
  nameOf,
  resultInSentence = false,
  onOpenCard,
  cardOwnerOf = firstOf,
  teamNames,
}: {
  side1: MatchSideInfo;
  side2: MatchSideInfo;
  holes: readonly { holeNumber: number; result: MatchplayHoleResult }[];
  holesUp: number;
  holesPlayed: number;
  result: MatchplayMatchResult | null;
  nameOf: (userId: string) => string;
  /** Setningen over står for resultatet (#2756): kortet sier bare hvem som møttes. */
  resultInSentence?: boolean;
  /** #3113: navnet til en side åpner kortet (avsluttet runde, deltaker). */
  onOpenCard?: (userId: string) => void;
  /** #3113: hvem kortet åpner (den første som fortsatt er med). */
  cardOwnerOf?: CardOwnerOf;
  /**
   * #2479: the sides' names (`game.teamNames`, keyed 1 and 2). A named side
   * stands as «Slicerne · Anna & Bjørn» on the row, like the team tables, and
   * as «Slicerne» in the sentences. Without a name nothing changes.
   */
  teamNames?: TeamNames;
}) {
  const { colors, ui } = useTheme();
  const side1Players = side1.userIds.map(nameOf).join(' & ');
  const side2Players = side2.userIds.map(nameOf).join(' & ');
  const side1Team = teamNames?.[1];
  const side2Team = teamNames?.[2];
  const side1Row = side1Team ? `${side1Team} · ${side1Players}` : side1Players;
  const side2Row = side2Team ? `${side2Team} · ${side2Players}` : side2Players;
  const side1Name = side1Team ?? side1Players;
  const side2Name = side2Team ?? side2Players;
  const standing = matchStanding({ holesUp, result });
  const line = matchStandingLine({ standing, holesPlayed, side1Name, side2Name });
  const strip = matchStrip(holes);
  // #3113: den første på hver side som fortsatt er med, eller `null` (ingen
  // knapp). Inne i knappen krymper navnet, så pila står rett etter det.
  const owner1 = onOpenCard ? cardOwnerOf(side1.userIds) : null;
  const owner2 = onOpenCard ? cardOwnerOf(side2.userIds) : null;

  return (
    <View testID="match-view">
      <View style={[ui.card, plainBoardCard]}>
        <View style={styles.sideRow}>
          <SideOpener side={side1} name={side1Row} owner={owner1} onOpenCard={onOpenCard} colors={colors}>
            <Text
              style={[ui.body, owner1 ? styles.sideNameInOpener : styles.sideName, standing.leader === 'side1' ? styles.leading : null]}
              testID="match-side1-name"
            >
              {side1Row}
            </Text>
          </SideOpener>
          <Text style={[ui.muted, styles.versus]}>mot</Text>
          <SideOpener side={side2} name={side2Row} owner={owner2} onOpenCard={onOpenCard} colors={colors}>
            <Text
              style={[
                ui.body,
                owner2 ? styles.sideNameInOpener : styles.sideName,
                styles.sideRight,
                standing.leader === 'side2' ? styles.leading : null,
              ]}
              testID="match-side2-name"
            >
              {side2Row}
            </Text>
          </SideOpener>
        </View>
        {resultInSentence ? null : (
          <>
            <Text style={[ui.value, ui.num]} testID="match-standing">
              {standing.label}
            </Text>
            <Text style={ui.muted} testID="match-standing-line">
              {line}
            </Text>
          </>
        )}
      </View>

      <Text style={ui.sectionTitle}>Hull for hull</Text>
      {strip.length === 0 ? (
        <Text style={ui.muted} testID="match-strip-empty">
          Stripen fylles etter hvert som hullene blir avgjort.
        </Text>
      ) : (
        // Et rutenett, ikke en sidelengs ScrollView (#1990): på en vanlig
        // iPhone fikk nøyaktig åtte ruter plass i bredden, og resten lå utenfor
        // skjermen uten noe hint om at det fantes mer. Ni per rad får plass
        // helt ned til den smaleste iPhonen.
        <View style={styles.strip} testID="match-strip">
          {stripRows(strip).map((row, index) => (
            <View key={index} style={styles.stripRow} testID={`match-strip-row-${index + 1}`}>
              {row.map((cell) => (
                <View
                  key={cell.holeNumber}
                  style={[
                    styles.cell,
                    { borderColor: colors.border, backgroundColor: cellFill(cell.outcome, colors) },
                  ]}
                  testID={`match-strip-${cell.holeNumber}`}
                >
                  <Text style={[ui.num, styles.cellHole, { color: cellHoleInk(cell.outcome, colors) }]}>
                    {cell.holeNumber}
                  </Text>
                  <Text
                    style={[
                      ui.num,
                      styles.cellOutcome,
                      { color: cellInk(cell.outcome, colors) },
                    ]}
                  >
                    {cell.outcome}
                  </Text>
                </View>
              ))}
            </View>
          ))}
        </View>
      )}
      <Text style={ui.muted}>
        W = {side1Name} tok hullet · L = {side2Name} tok hullet · T = delt
      </Text>
    </View>
  );
}

/**
 * Navnet til en side. Har siden en å åpne kortet til (`owner`: den første som
 * fortsatt er med), er navnet en knapp med pila etter seg; ellers bare navnet.
 */
function SideOpener({
  side,
  name,
  owner,
  onOpenCard,
  colors,
  children,
}: {
  side: MatchSideInfo;
  name: string;
  owner: string | null;
  onOpenCard?: (userId: string) => void;
  colors: ThemeColors;
  children: ReactNode;
}) {
  if (!onOpenCard || owner == null) return children;
  return (
    <Tap
      onPress={() => onOpenCard(owner)}
      accessibilityRole="button"
      accessibilityLabel={name}
      accessibilityHint={openRoundCardLabel(name)}
      style={[styles.sideOpen, side.sideNumber === 2 && styles.sideOpenRight]}
      testID={`match-side${side.sideNumber}-open`}
    >
      {children}
      <CardChevron color={colors.muted} testID={`match-side${side.sideNumber}-chevron`} />
    </Tap>
  );
}

/** Ni ruter per rad, i hull-rekkefølge. Et 9-hullsspill blir én rad. */
const CELLS_PER_ROW = 9;

function stripRows(strip: readonly StripCell[]): StripCell[][] {
  const rows: StripCell[][] = [];
  for (let start = 0; start < strip.length; start += CELLS_PER_ROW) {
    rows.push(strip.slice(start, start + CELLS_PER_ROW));
  }
  return rows;
}

/** Et uspilt hull er bare en ramme på bakgrunnen, som webbens tomme ruter. */
export function cellFill(outcome: StripOutcome, colors: ThemeColors): string {
  if (outcome === 'W') return colors.accent;
  if (outcome === 'L') return colors.surface;
  return colors.bg;
}

/**
 * K8-7 (#3042): hullnummeret over utfallet. `muted` på den gull-fylte flisen
 * (vunnet hull) var 1,62:1 i mørk drakt (`#9A9180` på `#D4B870`) og 4,56:1 i
 * lys. Vunne hull bruker blekket som står på gull, 8,70:1 mørkt og 4,92:1 lyst.
 * De andre flisene er `surface` og `bg`, der `muted` holder 4,8:1 eller mer
 * i begge draktene.
 */
export function cellHoleInk(outcome: StripOutcome, colors: ThemeColors): string {
  return outcome === 'W' ? colors.onAccent : colors.muted;
}

function cellInk(outcome: StripOutcome, colors: ThemeColors): string {
  // Vunne hull er gull-fylte, og blekket på gull er mørkt i begge palettene.
  if (outcome === 'W') return colors.onAccent;
  if (outcome === '—') return colors.muted;
  return colors.text;
}

const styles = StyleSheet.create({
  sideRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  // #1842: without a flex basis the two names kept their intrinsic width, so a
  // long pair label ("Test Spiller & Bjørn Bunkersen") ran past the card and the
  // opponent was clipped on the right. `flex: 1` lets both names shrink and wrap
  // over several lines; no `numberOfLines`, because the whole name must stay
  // readable. Note that flexBasis 0% splits the row 50/50, so «mot» sits mid-row
  // even when one side's name is much shorter — accepted.
  sideName: { flex: 1 },
  // «mot» is the only fixed part of the row: never squeezed out between two long
  // names.
  versus: { flexShrink: 0 },
  sideRight: { textAlign: 'right' },
  sideNameInOpener: { flexShrink: 1 },
  // #3113: navnet som åpner kortet, er et trykkmål på minst 44 pt, og navnet
  // kan fortsatt bryte over flere linjer.
  sideOpen: { flex: 1, minHeight: TAP, flexDirection: 'row', alignItems: 'center', gap: 4 },
  sideOpenRight: { justifyContent: 'flex-end' },
  // Egen familie, ikke `fontWeight` — expo-font velger snitt på familienavn.
  leading: { fontFamily: FONTS.sansSemiBold },
  strip: { gap: 4, paddingVertical: 8 },
  stripRow: { flexDirection: 'row', gap: 4 },
  // `flex: 1`, ikke en fast bredde: ni ruter deler radens bredde likt på alle
  // skjermer. På iPhone SE (320 pt) blir hver rute ca. 27 pt, nok til «18» og
  // én fet bokstav. Rutene kan ikke trykkes på, så 44 pt-kravet gjelder ikke.
  cell: {
    flex: 1,
    paddingVertical: 6,
    borderRadius: 8,
    borderWidth: 1,
    alignItems: 'center',
  },
  cellHole: { fontSize: 11 },
  cellOutcome: { fontSize: 15, fontFamily: FONTS.sansSemiBold },
});
