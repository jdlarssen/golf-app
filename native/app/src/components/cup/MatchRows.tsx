// #3174 (tegning 6 og 7): radene for matcher på et rundekort, delt mellom
// «Matchene dine» på spillets side og cup-rommet. Få matcher står i hvert sitt
// kort. Mange matcher står som rader i ett kort, og resten foldes sammen.
import { useState, type ReactNode } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useStackedText } from '../../lib/useStackedText';
import { FONTS, TAP, fraunces, interLine, useTheme } from '../../theme';
import { ChevronIcon } from '../icons/Icons';
import { Tap } from '../Tap';

export type MatchRowProps = {
  /** «Best ball · hull 10–18». */
  what: string;
  /** Sidene: «Med Aksel mot Tuva / Even», eller lagene med «mot» i mellom. */
  who: ReactNode;
  /** Det samme som ren tekst, til skjermleseren. */
  whoSpoken: string;
  /** «Etter hull 12 · 1 poeng». Bare i kort. */
  sub?: string | null;
  right: string;
  /** Stillingen med lagnavn («Furu 1 opp») er tekst, ikke et tall. */
  rightIsText?: boolean;
  onOpen?: () => void;
  testID: string;
};

/** `card` = sitt eget kort. `row` = en rad i et kort, med strek over. */
export function MatchRow({ variant, ...row }: MatchRowProps & { variant: 'card' | 'row' }) {
  const { colors } = useTheme();
  const stacked = useStackedText();
  const card = variant === 'card';
  const frame = card
    ? [styles.card, styles.cardRow, { backgroundColor: colors.surface, borderColor: colors.border }]
    : [styles.row];
  const spoken = [row.what, row.whoSpoken, row.right, row.sub].filter(Boolean).join(', ');
  const body = (
    <View style={stacked ? styles.bodyStacked : styles.body}>
      <View style={stacked ? null : styles.text}>
        <Text style={[card ? styles.what : styles.whatRow, { color: colors.muted }]}>{row.what}</Text>
        <Text style={[card ? styles.who : styles.whoRow, { color: colors.text }]}>{row.who}</Text>
        {card && row.sub ? <Text style={[styles.sub, { color: colors.muted }]}>{row.sub}</Text> : null}
      </View>
      {row.right ? (
        <Text
          style={
            card && row.rightIsText
              ? [styles.status, stacked && styles.under, { color: colors.text }]
              : [styles.result, stacked && styles.under, { color: colors.primary }]
          }
          testID={`${row.testID}-result`}
        >
          {row.right}
        </Text>
      ) : null}
    </View>
  );
  if (!row.onOpen) {
    return (
      <View accessible accessibilityLabel={spoken} style={frame} testID={row.testID}>
        {body}
      </View>
    );
  }
  return (
    <Tap accessibilityRole="button" accessibilityLabel={spoken} onPress={row.onOpen} style={frame} testID={row.testID}>
      {body}
      <ChevronIcon direction="right" color={colors.primary} size={16} strokeWidth={2} />
    </Tap>
  );
}

/** Kortet radene står i, med strek mellom dem. */
export function RowCard({ children, testID }: { children: ReactNode[]; testID?: string }) {
  const { colors } = useTheme();
  return (
    <View style={[styles.card, { backgroundColor: colors.surface, borderColor: colors.border }]} testID={testID}>
      {children.map((child, i) => (
        <View key={i} style={i > 0 ? [styles.ruled, { borderTopColor: colors.border }] : null}>
          {child}
        </View>
      ))}
    </View>
  );
}

/** Én linje som åpner radene under: «10 ferdige · Vant 6 · likt 1 · tapte 3». */
export function FoldCard({
  title,
  sub,
  right,
  children,
  testID,
}: {
  title: string;
  sub?: string | null;
  right?: string | null;
  /** Bygges først når kortet åpnes: 27 rader skal ikke tegnes for ingenting. */
  children: () => ReactNode[];
  testID: string;
}) {
  const { colors } = useTheme();
  const [open, setOpen] = useState(false);
  const stacked = useStackedText();
  return (
    <View style={[styles.card, { backgroundColor: colors.surface, borderColor: colors.border }]}>
      <Tap
        accessibilityRole="button"
        accessibilityState={{ expanded: open }}
        accessibilityLabel={[title, sub, right].filter(Boolean).join(', ')}
        onPress={() => setOpen(!open)}
        style={styles.fold}
        testID={testID}
      >
        <View style={stacked ? styles.bodyStacked : styles.body}>
          <View style={stacked ? null : styles.text}>
            <Text style={[styles.foldTitle, { color: colors.text }]}>{title}</Text>
            {sub ? <Text style={[styles.whatRow, { color: colors.muted }]}>{sub}</Text> : null}
          </View>
          {right ? (
            <Text style={[styles.result, stacked && styles.under, { color: colors.primary }]}>{right}</Text>
          ) : null}
        </View>
        <ChevronIcon direction={open ? 'up' : 'down'} color={colors.primary} size={16} strokeWidth={2} />
      </Tap>
      {open
        ? children().map((child, i) => (
            <View key={i} style={[styles.ruled, { borderTopColor: colors.border }]}>
              {child}
            </View>
          ))
        : null}
    </View>
  );
}

export function MatchHeading({ children }: { children: string }) {
  const { colors } = useTheme();
  return (
    <Text accessibilityRole="header" style={[styles.heading, { color: colors.muted }]}>
      {children}
    </Text>
  );
}

const styles = StyleSheet.create({
  card: { borderWidth: 1, borderRadius: 14, overflow: 'hidden' },
  cardRow: { minHeight: 72, flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 9, paddingHorizontal: 12 },
  row: { minHeight: 56, flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 9, paddingHorizontal: 12 },
  ruled: { borderTopWidth: 1 },
  body: { flex: 1, minWidth: 0, flexDirection: 'row', alignItems: 'center', gap: 10 },
  // Med stor tekst står resultatet under navnene, og navnene får hele bredden.
  bodyStacked: { flex: 1, minWidth: 0, gap: 2 },
  under: { maxWidth: '100%', textAlign: 'left' },
  text: { flex: 1, minWidth: 0 },
  what: { ...interLine(12, 16, { multiline: true }), fontFamily: FONTS.sansSemiBold },
  whatRow: { ...interLine(13, 18, { multiline: true }), fontFamily: FONTS.sans },
  who: { ...fraunces(500, 15, 20, { multiline: true }) },
  whoRow: { ...interLine(14, 20, { multiline: true }), fontFamily: FONTS.sansSemiBold },
  sub: { ...interLine(12, 16, { multiline: true }), fontFamily: FONTS.sans },
  // Aldri mer enn halve raden, så navnene får plass.
  result: { ...fraunces(500, 18, 24), flexShrink: 1, maxWidth: '50%', textAlign: 'right' },
  status: { ...interLine(13, 18), fontFamily: FONTS.sansSemiBold, flexShrink: 1, maxWidth: '50%', textAlign: 'right' },
  fold: { minHeight: Math.max(56, TAP), flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 6, paddingHorizontal: 12 },
  foldTitle: { ...interLine(14, 20, { multiline: true }), fontFamily: FONTS.sansSemiBold },
  heading: { ...interLine(12, 16), fontFamily: FONTS.sansSemiBold, marginTop: 10, marginBottom: -2 },
});
