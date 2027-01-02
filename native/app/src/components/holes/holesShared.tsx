// #2255: bitene alle «Hull for hull»-visningene i appen deler — navnet slik
// webben skriver det, overskriften med formatlinja, hodet på hvert hull-kort,
// gullbrikka i hodet, raden med poeng og brutto, etikettene (12 pt, semibold), og
// gulltonen for den som utmerker seg. Ett hjem, så formatene ser like ut og en
// rettelse når alle (samme grep som webbens `LeaderboardChrome`).
import type { ReactNode } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { formatRevealName } from '../../../../../lib/names/formatRevealName';
import type { BundlePlayer } from '../../data/gameBundle';
import { HOLES_TEXT, holeNumberLabel, parSiChip } from '../../lib/holesCopy';
import { useStackedText } from '../../lib/useStackedText';
import { FONTS, fraunces, useTheme, TITLE_TEXT_CAP } from '../../theme';
import { RESULT_TEXT_CAP } from '../leaderboard/resultTextCap';

/**
 * Navnet slik webben skriver det: «Ola "Kompis" N.». Uten navn (en invitert
 * som aldri registrerte seg) blir det «(ukjent)», som webbens
 * `p.users.name ?? tCommon('unknownPlayer')`. Bare en id som ikke er med i
 * spillet får kallerens reserve.
 */
export function nameOf(players: readonly BundlePlayer[], userId: string, fallback: string): string {
  const player = players.find((p) => p.userId === userId);
  if (!player) return fallback;
  return formatRevealName(player.name ?? HOLES_TEXT.unknownPlayer, player.nickname);
}

/**
 * Gulltonen som på webben: kant på 40 % og en svak champagnetone på 6 %
 * (`border-accent/40 bg-accent/[0.06]`). `accent` er en sekssifret hex i
 * temaet, så alfaen legges på som to sifre til. `alpha` gir andre styrker.
 */
export const goldEdge = (accent: string, alpha = '66') => `${accent}${alpha}`;
export const goldWash = (accent: string, alpha = '0F') => `${accent}${alpha}`;

/**
 * Stilene for en rad med navnet til venstre og tallene til høyre, med stor skrift. Tallene
 * går samlet ned på neste linje, men bare når hele navnet og tallene ikke får plass ved
 * siden av hverandre. Begge er tomme med vanlig skrift.
 *
 * `useWrappingRow` gir navnet 70 % av bredden. Her står stjerna, plassen eller «Wolf» i samme
 * gruppe som navnet, og 70 % kan da bli for lite til et helt etternavn.
 */
export function useHolesRow() {
  const stacked = useStackedText();
  return { row: stacked ? holesStyles.wrap : null, name: stacked ? holesStyles.whole : null };
}

/** «Hull for hull» og formatlinja under. */
export function HolesTitle({ subtitle }: { subtitle: string }) {
  const { colors, ui } = useTheme();
  return (
    <View style={holesStyles.titleBlock}>
      <Text maxFontSizeMultiplier={TITLE_TEXT_CAP} accessibilityRole="header" style={[holesStyles.title, { color: colors.text }]}>
        {HOLES_TEXT.heading}
      </Text>
      <Text style={[ui.muted, holesStyles.center]}>{subtitle}</Text>
    </View>
  );
}

/**
 * Bunnteksten, som webbens `LeaderboardFooter`: «Vel spilt» når runden er
 * ferdig, ellers «Lykke til.», i webbens anførselstegn (`PullQuote`).
 */
export function HolesFooter({ finished }: { finished: boolean }) {
  const { colors } = useTheme();
  return (
    <Text style={[holesStyles.footer, { color: colors.muted }]} testID="hole-by-hole-footer">
      {`«${finished ? HOLES_TEXT.wellPlayed : HOLES_TEXT.goodLuck}»`}
    </Text>
  );
}

/**
 * Hodet på et hull-kort: «Hull 4», «Par 4 · SI 7», og det som står til høyre.
 * Uten par og indeks bare «Hull 4», som webbens Bingo Bango Bongo: poengene
 * der kommer ikke fra slagene, og motoren gir hullet verken par eller indeks.
 */
export function HoleHeader({
  holeNumber,
  par,
  strokeIndex,
  right,
}: {
  holeNumber: number;
  right?: ReactNode;
} & ({ par: number; strokeIndex: number } | { par?: undefined; strokeIndex?: undefined })) {
  const { colors, ui } = useTheme();
  const wrap = useHolesRow();
  return (
    <View style={[holesStyles.holeHeader, wrap.row]}>
      <View style={[holesStyles.holeTitle, wrap.row]}>
        <Text maxFontSizeMultiplier={RESULT_TEXT_CAP} style={[holesStyles.holeNumber, ui.num, { color: colors.text }]}>
          {holeNumberLabel(holeNumber)}
        </Text>
        {par !== undefined && strokeIndex !== undefined ? (
          <Text maxFontSizeMultiplier={RESULT_TEXT_CAP} style={[holesStyles.small, ui.num, { color: colors.muted }]}>
            {parSiChip(par, strokeIndex)}
          </Text>
        ) : null}
      </View>
      {right ?? null}
    </View>
  );
}

/**
 * Gullbrikka til høyre i hull-hodet (Wolf: innsatsen, Nines: potten), som
 * webbens `rounded-full border-accent/40 bg-accent/[0.08]` med gull tekst.
 */
export function GoldChip({ text, testID }: { text: string; testID?: string }) {
  const { colors, ui } = useTheme();
  return (
    <View
      style={[holesStyles.chip, { borderColor: goldEdge(colors.accent), backgroundColor: goldWash(colors.accent, '14') }]}
      testID={testID}
    >
      <Text maxFontSizeMultiplier={RESULT_TEXT_CAP} style={[holesStyles.chipText, ui.num, { color: colors.accentText }]}>{text}</Text>
    </View>
  );
}

export const holesStyles = StyleSheet.create({
  page: { gap: 14 },
  titleBlock: { alignItems: 'center', gap: 2, paddingVertical: 4 },
  // Spillnavnet kan brekke.
  title: { ...fraunces(500, 28, undefined, { multiline: true }) },
  center: { textAlign: 'center' },
  small: { fontSize: 12, fontFamily: FONTS.sans },
  medium: { fontFamily: FONTS.sansMedium },
  shrink: { flexShrink: 1 },
  wrap: { flexWrap: 'wrap', rowGap: 4 },
  // Må ikke kunne krympe, se `useWrappingRow`. Et navn som er bredere enn raden, brytes mellom ordene.
  whole: { flexGrow: 1, flexShrink: 0, maxWidth: '100%' },
  holeHeader: { flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between', columnGap: 12 },
  holeTitle: { flexDirection: 'row', alignItems: 'baseline', gap: 8 },
  holeNumber: { ...fraunces(600, 16) },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
    borderWidth: 1,
    borderRadius: 12,
    paddingHorizontal: 10,
    paddingVertical: 6,
  },
  rowName: { flexDirection: 'row', alignItems: 'center', gap: 6, flexShrink: 1 },
  /**
   * En linje uten kant: navn til venstre, verdien til høyre (webbens `flex
   * items-center justify-between gap-3`). Round Robins spillere på en side,
   * Bingo Bango Bongos prestasjoner.
   */
  line: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12 },
  /** Stjerna er dekor (skjult for skjermleseren), 11 pt. Fargen settes der den brukes. */
  star: { fontSize: 11 },
  /** Til høyre også når den står alene på linja (`useHolesRow`). */
  rowRight: { flexDirection: 'row', alignItems: 'center', gap: 8, marginLeft: 'auto' },
  value: { ...fraunces(600, 18), minWidth: 24, textAlign: 'right' },
  /** «+5» foran scoren, i gull tekst (webbens `text-[12px] font-semibold`). */
  points: { fontSize: 12, fontFamily: FONTS.sansSemiBold },
  /** «brutto 5» ved siden av netto, dempet (webbens `text-[10.5px]`). */
  gross: { fontSize: 11, fontFamily: FONTS.sans },
  chip: { borderWidth: 1, borderRadius: 999, paddingHorizontal: 8, paddingVertical: 2 },
  chipText: { fontSize: 12, fontFamily: FONTS.sansSemiBold },
  /**
   * Etikett: «Stillingen» og «Vant hullet». Samme mål som Tørnys kicker
   * (12 pt, semibold, ingen sperring), som webbens `text-xs font-semibold`
   * (#2716, #2728).
   */
  kicker: { fontSize: 12, fontFamily: FONTS.sansSemiBold },
  /**
   * Liten etikett (webbens `text-xs font-semibold`): enheten «p» i solo og
   * «Venter» i Bingo Bango Bongo, og Round Robins «Delt» og «Venter».
   */
  caps: { fontSize: 12, fontFamily: FONTS.sansSemiBold },
  footer: { ...fraunces(500, 12), fontStyle: 'italic', textAlign: 'center', paddingVertical: 8 },
});
