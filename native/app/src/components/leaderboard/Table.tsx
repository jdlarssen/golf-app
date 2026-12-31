// Native N4 (#1828): tabell-primitivene leaderboard-visningene deler.
//
// Ingen ambisjon om et designsystem — akkurat nok til at ni formater ser ut
// som samme app. Tall står høyrestilt med `tabular-nums` slik at kolonnene
// linjerer seg, samme regel som på web.
//
// #1833: layout ligger i det statiske arket under, fargene kommer fra
// `useTheme()` — appens ene mønster for tema-avhengige stiler.
//
// #3113: på en avsluttet runde er en rad som er én spiller (eller ett lag) en
// knapp som åpner kortet (`cardTarget` + `onOpenCard`), med pila ytterst.
import { StyleSheet, Text, View } from 'react-native';
import { BOARD_TEXT } from '../../lib/boardCopy';
import { formatMessage } from '../../lib/kavalkadeCopy';
import { openRoundCardLabel } from '../../lib/roundCardCopy';
import { FONTS, TAP, useTheme } from '../../theme';
import { CARD_CHEVRON_W, CardChevron, CardRow } from './CardRow';
import { RESULT_BOX_TEXT_CAP, RESULT_TEXT_CAP } from './resultTextCap';

export interface LeaderColumn {
  key: string;
  label: string;
  /** Vekt i raden. Navne-/lagkolonnen får typisk 3, tallene 1. */
  flex?: number;
  /** Tall høyrestilles og får `tabular-nums`. */
  numeric?: boolean;
}

export interface LeaderRow {
  key: string;
  /** Én verdi per kolonne, i samme rekkefølge. */
  cells: (string | number)[];
  /** Framhever raden — brukt på lag/spiller på topp. */
  highlight?: boolean;
  /** #3113: kortet raden åpner etter runden, og navnet i hintet. */
  cardTarget?: { userId: string; name: string };
}

/**
 * Tabellen. Rekkefølgen på radene er kallerens ansvar: motoren har allerede
 * rangert dem, og en sortering til her ville vært en ny og konkurrerende regel.
 */
/**
 * Kortene på de enkle tavlene (Wolf, Skins, Nassau, matchplay) har 16-hjørner
 * som de tegnede tavlene, ikke `ui.card` sine 12 (#2709).
 */
export const plainBoardCard = { borderRadius: 16 } as const;

export function LeaderTable({
  columns,
  rows,
  testID,
  onOpenCard,
}: {
  columns: readonly LeaderColumn[];
  rows: readonly LeaderRow[];
  testID: string;
  /** #3113: radene med `cardTarget` åpner kortet. Bare på en avsluttet runde, for en deltaker. */
  onOpenCard?: (userId: string) => void;
}) {
  const { colors, ui } = useTheme();
  const opens = onOpenCard != null && rows.some((row) => row.cardTarget);
  const cellsOf = (row: LeaderRow) =>
    columns.map((column, index) => (
      <Text
        key={column.key}
        // Én testID per celle: en rad med tre 2-tall kan ellers ikke
        // skilles fra en rad med tre andre 2-tall.
        testID={`${testID}-row-${row.key}-${column.key}`}
        style={[
          ui.body,
          { flex: column.flex ?? 1 },
          column.numeric ? [ui.num, styles.numericCell] : null,
          row.highlight ? styles.highlight : null,
        ]}
        numberOfLines={1}
        maxFontSizeMultiplier={textCap(column)}
      >
        {row.cells[index] ?? '—'}
      </Text>
    ));
  return (
    <View style={[ui.card, plainBoardCard]} testID={testID}>
      <View style={[styles.row, { borderBottomColor: colors.border }]}>
        {columns.map((column) => (
          <Text
            key={column.key}
            maxFontSizeMultiplier={textCap(column)}
            style={[
              // Tabellhodet er appens kicker, ikke en egen variant (#2709).
              ui.kicker,
              { flex: column.flex ?? 1 },
              column.numeric ? styles.numericCell : null,
            ]}
          >
            {column.label}
          </Text>
        ))}
        {opens ? <View style={{ width: CARD_CHEVRON_W }} /> : null}
      </View>
      {rows.map((row) => {
        if (!opens) {
          return (
            <View
              key={row.key}
              style={[styles.row, { borderBottomColor: colors.border }]}
              testID={`${testID}-row-${row.key}`}
            >
              {cellsOf(row)}
            </View>
          );
        }
        const target = row.cardTarget;
        return (
          <CardRow
            key={row.key}
            onPress={target ? () => onOpenCard?.(target.userId) : undefined}
            hint={openRoundCardLabel(target?.name ?? '')}
            label={rowLabel(columns, row)}
            style={[styles.row, styles.cardRow, { borderBottomColor: colors.border }]}
            testID={`${testID}-row-${row.key}`}
          >
            {cellsOf(row)}
            {target ? (
              <CardChevron color={colors.muted} testID={`${testID}-row-${row.key}-chevron`} />
            ) : (
              <View style={{ width: CARD_CHEVRON_W }} />
            )}
          </CardRow>
        );
      })}
    </View>
  );
}

/** Tallkolonnene er smale; navnet har resten av bredden. */
function textCap(column: LeaderColumn): number {
  return (column.flex ?? 1) > 1 ? RESULT_TEXT_CAP : RESULT_BOX_TEXT_CAP;
}

/** Radens opplesning: «1. plass, Marte Lie, Poeng 12». */
function rowLabel(columns: readonly LeaderColumn[], row: LeaderRow): string {
  return columns
    .map((column, index) => {
      const cell = row.cells[index] ?? '—';
      if (column.key === 'rank') return formatMessage(BOARD_TEXT.srPlace, { rank: cell });
      return column.numeric ? `${column.label} ${cell}` : String(cell);
    })
    .join(', ');
}

/** Rolig tekst når det ikke er noe å vise ennå. Aldri en tom tabell. */
export function CalmNote({ text, testID }: { text: string; testID: string }) {
  const { ui } = useTheme();
  return (
    <View style={ui.banner} testID={testID}>
      <Text style={ui.body}>{text}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingVertical: 6,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  // #3113: en rad som åpner kortet, er et trykkmål på minst 44 pt.
  cardRow: { minHeight: TAP },
  numericCell: { textAlign: 'right' },
  // Egen familie, ikke `fontWeight`: expo-font registrerer ett snitt per
  // familie, så en vekt oppå Inter Regular gjør ingenting.
  // Halvfet som resten av appen, ikke fet (#2709).
  highlight: { fontFamily: FONTS.sansSemiBold },
});
