// #3199: delene sidene for et helt sluttspill har felles. Målene er tegningenes.
import type { ReactNode } from 'react';
import { ActivityIndicator, StyleSheet, Text, View } from 'react-native';
import type { KnockoutListBall, KnockoutListRow, KnockoutListSide, MatchAt } from '../../../../../lib/knockout/listText';
import { spokenText } from '../../../../../lib/leaderboard/miniCupText';
import { KNOCKOUT_TEXT } from '../../lib/knockoutCopy';
import { MINI_CUP_TEXT } from '../../lib/miniCupCopy';
import { useStackedText } from '../../lib/useStackedText';
import { FONTS, PILL, fraunces, interLine, useTheme } from '../../theme';
import { Card, text, WORD_CAP } from '../cup/round/parts';
import { ChevronIcon } from '../icons/Icons';
import { Tap } from '../Tap';

/** Et tallpar som «10–18» deles ikke mellom to linjer. */
export const keepRanges = (words: string) => words.replace(/(\d)–(\d)/g, '$1\u2060–\u2060$2');

/** «Ball 2 · plass 5–8» og «kl. 09:30», og kortet med matchene i ballen. */
export function BallCard({
  ball,
  onOpen,
  onDecide,
  below,
}: {
  ball: KnockoutListBall;
  /** Viser matchen hull for hull. */
  onOpen?: (match: MatchAt) => void;
  onDecide?: (match: MatchAt) => void;
  /** Det som står under navnene i raden, i stedet for linja om hullene. */
  below?: (row: KnockoutListRow, index: number) => ReactNode;
}) {
  const { colors } = useTheme();
  const muted = { color: colors.muted };
  return (
    <View testID={`knockout-ball-${ball.key}`}>
      <View
        style={styles.ballHead}
        accessible
        accessibilityRole="header"
        accessibilityLabel={spokenText([ball.title, ball.time].filter(Boolean).join(' · '))}
      >
        <Text style={[styles.section, styles.shrink, muted]}>{keepRanges(ball.title)}</Text>
        {ball.time ? <Text style={[styles.section, muted]}>{ball.time}</Text> : null}
      </View>
      <Card>
        {ball.note ? (
          <View style={styles.match}>
            <Text style={[text.p13, muted]}>{ball.note}</Text>
          </View>
        ) : null}
        {ball.rows.map((row, i) => (
          <MatchRow key={row.key} row={row} ruled={i > 0 || ball.note !== null} onOpen={onOpen} onDecide={onDecide} below={below?.(row, i)} />
        ))}
      </Card>
    </View>
  );
}

function MatchRow({
  row,
  ruled,
  onOpen,
  onDecide,
  below,
}: {
  row: KnockoutListRow;
  ruled: boolean;
  onOpen?: (match: MatchAt) => void;
  onDecide?: (match: MatchAt) => void;
  below?: ReactNode;
}) {
  const { colors } = useTheme();
  const { decide, open } = row;
  const rule = ruled && { borderTopWidth: 1, borderTopColor: colors.divider };
  const words = (
    <>
      <Versus name={row.name} sides={row.sides} unknown={row.unknown} result={row.result} />
      {below ?? <Text style={[text.p13, { color: colors.muted }]}>{keepRanges(row.why)}</Text>}
    </>
  );
  const testID = `knockout-match-${row.key}`;
  if (below) return <View style={[styles.match, rule]} testID={testID}>{words}</View>;
  // To trykk ved siden av hverandre, ikke det ene inni det andre: skjermleseren når begge.
  return (
    <View style={rule}>
      {open && onOpen ? (
        <Tap
          accessibilityRole="button"
          accessibilityLabel={row.label}
          onPress={() => onOpen(open)}
          style={[styles.match, styles.tappable]}
          testID={testID}
        >
          <View style={[styles.grow, styles.words]}>{words}</View>
          <ChevronIcon direction="right" color={colors.primary} size={18} strokeWidth={2} />
        </Tap>
      ) : (
        <View accessible accessibilityLabel={row.label} style={styles.match} testID={testID}>
          {words}
        </View>
      )}
      {decide && onDecide ? (
        <Tap
          accessibilityRole="button"
          accessibilityLabel={decide.label}
          onPress={() => onDecide(decide)}
          style={styles.decide}
          testID={`knockout-decide-${row.key}`}
        >
          <View style={[styles.pill, { borderColor: colors.primary }]}>
            <Text style={[styles.pillText, { color: colors.primary }]} maxFontSizeMultiplier={WORD_CAP}>
              {decide.text}
            </Text>
          </View>
        </Tap>
      ) : null}
    </View>
  );
}

// Tak på den største teksten, så «Åttedelsfinale:» og «åttedelsfinalen» får plass på én
// linje på en 375-telefon.
const MATCH_NAME_CAP = 2.8;
export const MATCH_TITLE_CAP = 2.4;

/** «Finale: Anna mot Eva», med resultatet til høyre. */
export function Versus({
  name,
  sides,
  unknown = null,
  result = null,
}: {
  name?: string;
  sides: readonly [KnockoutListSide, KnockoutListSide] | null;
  unknown?: string | null;
  result?: string | null;
}) {
  const { colors } = useTheme();
  // Med stor tekst går resultatet ned på egen linje, som på tavla.
  const stacked = useStackedText();
  const muted = { color: colors.muted };
  const side = (s: KnockoutListSide) => <Text style={s.won ? styles.won : null}>{s.name}</Text>;
  return (
    <View style={[styles.versus, stacked && styles.versusStacked]}>
      <Text style={[styles.who, stacked ? null : styles.grow, { color: colors.text }]} maxFontSizeMultiplier={MATCH_NAME_CAP}>
        {name ? <Text style={muted}>{`${name} `}</Text> : null}
        {sides ? (
          <>
            {side(sides[0])}
            <Text style={[styles.against, muted]}>{` ${MINI_CUP_TEXT.versusWord} `}</Text>
            {side(sides[1])}
          </>
        ) : (
          <Text style={muted}>{unknown}</Text>
        )}
      </Text>
      {result ? <Text style={[styles.result, { color: colors.primary }]}>{result}</Text> : null}
    </View>
  );
}

/** «Bane … Bjørkli ›»: ett valg på én linje. */
export function ValueRow({
  label,
  value,
  empty = '',
  ruled = false,
  expanded,
  disabled = false,
  onPress,
  testID,
}: {
  label: string;
  value: string | null;
  /** Når ingenting er valgt. */
  empty?: string;
  ruled?: boolean;
  /** Raden åpner noe rett under seg. */
  expanded?: boolean;
  disabled?: boolean;
  onPress: () => void;
  testID: string;
}) {
  const { colors } = useTheme();
  return (
    <Tap
      accessibilityRole="button"
      accessibilityLabel={`${label}, ${value ?? empty}`}
      accessibilityState={{ expanded, disabled }}
      disabled={disabled}
      onPress={onPress}
      style={[styles.valueRow, ruled && { borderTopWidth: 1, borderTopColor: colors.divider }]}
      testID={testID}
    >
      <View style={styles.valueWords} testID={`${testID}-words`}>
        <Text style={[text.p14, { color: colors.muted }]}>{label}</Text>
        <Text style={[value ? text.b14 : text.p14, styles.value, { color: value ? colors.text : colors.muted }]}>
          {value ?? empty}
        </Text>
      </View>
      {disabled ? null : (
        <ChevronIcon direction={expanded ? 'down' : 'right'} color={colors.primary} size={18} strokeWidth={2} />
      )}
    </Tap>
  );
}

/** Hovedknappen nederst: grå til siden er klar, som i tegningene. */
export function SubmitButton({
  label,
  isReady,
  busy,
  onPress,
  testID,
}: {
  label: string;
  isReady: boolean;
  busy: boolean;
  onPress: () => void;
  testID: string;
}) {
  const { colors } = useTheme();
  const disabled = !isReady || busy;
  return (
    <Tap
      accessibilityRole="button"
      accessibilityState={{ disabled, busy }}
      disabled={disabled}
      onPress={onPress}
      style={[styles.button, { backgroundColor: isReady ? colors.primary : colors.border }, busy && styles.busy]}
      testID={testID}
    >
      <Text style={[styles.buttonText, { color: isReady ? colors.onPrimary : colors.muted }]} maxFontSizeMultiplier={WORD_CAP}>
        {label}
      </Text>
    </Tap>
  );
}

/** Mens sluttspillet hentes, og når det ikke lot seg hente. */
export function KnockoutLoading({ failure, onRetry }: { failure: string | null; onRetry: () => void }) {
  const { colors, ui } = useTheme();
  if (failure === null) {
    return (
      <View style={ui.centered} testID="knockout-loading">
        <ActivityIndicator color={colors.primary} />
        <Text style={ui.muted}>{KNOCKOUT_TEXT.loading}</Text>
      </View>
    );
  }
  return (
    <View style={ui.centered} testID="knockout-error">
      <Text style={ui.body}>{failure}</Text>
      <Tap style={ui.buttonSecondary} onPress={onRetry} accessibilityRole="button" testID="knockout-retry">
        <Text style={ui.buttonSecondaryText}>{KNOCKOUT_TEXT.retry}</Text>
      </Tap>
    </View>
  );
}

const styles = StyleSheet.create({
  ballHead: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', columnGap: 12, marginTop: 18, marginBottom: 6 },
  section: { ...interLine(12, 16, { multiline: true }), fontFamily: FONTS.sansSemiBold },
  shrink: { flexShrink: 1 },
  match: { minHeight: 56, paddingVertical: 8, paddingHorizontal: 12, gap: 2, justifyContent: 'center' },
  tappable: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  grow: { flex: 1, minWidth: 0 },
  words: { gap: 2 },
  // Trykkflaten er 44 høy; det som synes, er 32.
  decide: { alignSelf: 'flex-start', minHeight: 44, marginTop: -6, marginBottom: 4, paddingHorizontal: 12, justifyContent: 'center' },
  pill: { minHeight: 32, borderWidth: 1.5, borderRadius: 999, paddingHorizontal: 14, paddingVertical: 4, justifyContent: 'center' },
  pillText: { ...interLine(13, 20, { multiline: true }), fontFamily: FONTS.sansSemiBold },
  versus: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  versusStacked: { flexDirection: 'column', alignItems: 'flex-start', gap: 2 },
  who: { ...interLine(15, 20, { multiline: true }), fontFamily: FONTS.sans },
  won: { fontFamily: FONTS.sansSemiBold },
  against: { fontSize: 12 },
  result: { ...fraunces(500, 17, 24) },
  button: {
    minHeight: 48,
    borderRadius: PILL,
    paddingHorizontal: 16,
    paddingVertical: 8,
    alignItems: 'center',
    justifyContent: 'center',
  },
  buttonText: { ...interLine(16, 20, { multiline: true }), fontFamily: FONTS.sansSemiBold, textAlign: 'center' },
  busy: { opacity: 0.45 },
  valueRow: { minHeight: 48, paddingVertical: 8, paddingHorizontal: 12, flexDirection: 'row', alignItems: 'center', gap: 10 },
  valueWords: { flex: 1, minWidth: 0, flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', alignContent: 'center', columnGap: 10 },
  // Får ikke svaret plass ved siden av, går det ned på neste linje. Krymper det, blir det én bokstav per linje på største skrift.
  value: { flexGrow: 1, flexShrink: 0, maxWidth: '100%', textAlign: 'right' },
});
