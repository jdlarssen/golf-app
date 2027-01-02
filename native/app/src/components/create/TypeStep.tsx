// native/app/src/components/create/TypeStep.tsx
// #2753: steg 1 — hva slags arrangement?
// #3097 tillegg 5: en kompakt liste i ett kort, ikke fire store fliser.
//
// Steget har ett valg, så det er en liste og ikke sammenfoldede linjer: ei rad per
// type med ikon, navn og én linje forklaring (`Nyttspill-1-arrangement`: Fraunces
// 17/600 og 12 dempet; tegningens 2 pt ramme og primarySoft går til den valgte
// raden). Valgt og ikke valgt rad har samme høyde, ramme og skriftstørrelse; bare
// bakgrunnen og merket til høyre skifter (hake mot pil, begge 18 pt).
// Et trykk velger raden og går rett til steg 2, som `handleIntentSelect` på nettet
// (#3097); «Neste» står for den som kommer tilbake hit. Tittelen står i rammen
// (`CreateGame`). Hvilke typer som vises, avgjør skjermen: «Solo / test» finnes
// ikke i appen.
//
// Kunne klubbene ikke hentes (#3192), står «Fikk ikke hentet klubbene» og «Prøv igjen»
// der «Klubb-turnering» ville stått.
import { Fragment } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { Tap } from '../Tap';
import { ARRANGEMENT_TILES, CLUB_TEXT, type AppIntent } from '../../lib/arrangementCopy';
import { useStackedText } from '../../lib/useStackedText';
import { fraunces, interLine, FONTS, useTheme } from '../../theme';
import { ChevronIcon, CupIcon, HakeIcon, KlubbIcon, KompisIcon, type IconProps } from '../icons/Icons';

const ICONS: Record<AppIntent, (props: IconProps) => React.JSX.Element> = {
  kompis: KompisIcon,
  klubb: KlubbIcon,
  cup: CupIcon,
};

export function TypeStep({
  intents,
  selected,
  onSelect,
  onRetryClubs = null,
}: {
  /** Typene arrangøren kan velge, i nettets rekkefølge. */
  intents: readonly AppIntent[];
  selected: AppIntent | null;
  onSelect: (intent: AppIntent) => void;
  /** Hentingen av klubbene feilet. Trykket henter dem på nytt. */
  onRetryClubs?: (() => void) | null;
}) {
  const { colors, ui } = useTheme();
  const stacked = useStackedText();

  return (
    <View testID="create-step-type">
      <View style={[styles.card, { backgroundColor: colors.surface, borderColor: colors.border }]}>
        {intents.map((intent, index) => {
          const active = intent === selected;
          const Icon = ICONS[intent];
          const icon = <Icon color={colors.primary} size={24} strokeWidth={1.6} />;
          const mark = active ? (
            <HakeIcon color={colors.primary} size={18} strokeWidth={2.2} testID={`create-type-${intent}-mark`} />
          ) : (
            <ChevronIcon direction="right" color={colors.primary} size={18} strokeWidth={2} testID={`create-type-${intent}-mark`} />
          );
          const tile = ARRANGEMENT_TILES[intent];
          return (
            <Fragment key={intent}>
              <Tap
                testID={`create-type-${intent}`}
                accessibilityRole="button"
                accessibilityState={{ selected: active }}
                accessibilityLabel={tile.label}
                onPress={() => onSelect(intent)}
                style={[
                  styles.row,
                  stacked && styles.rowStacked,
                  index > 0 && { borderTopWidth: 1, borderTopColor: colors.divider },
                  active && { backgroundColor: colors.primarySoft },
                ]}
              >
                {stacked ? (
                  <View style={styles.iconAndMark}>
                    {icon}
                    {mark}
                  </View>
                ) : (
                  icon
                )}
                <View style={[styles.text, stacked ? null : styles.textBeside]} testID={`create-type-${intent}-text`}>
                  <Text style={[styles.label, { color: colors.text }]}>{tile.label}</Text>
                  <Text style={[styles.description, { color: colors.muted }]}>{tile.description}</Text>
                </View>
                {stacked ? null : mark}
              </Tap>
              {onRetryClubs && intent === 'kompis' ? (
                <View style={[styles.row, styles.failed, { borderTopColor: colors.divider }, stacked && styles.stacked]}>
                  <Text style={[styles.failedText, { color: colors.muted }]} testID="create-clubs-failed">
                    {CLUB_TEXT.failed}
                  </Text>
                  <Tap onPress={onRetryClubs} style={styles.retry} testID="create-clubs-retry" accessibilityRole="button">
                    <Text style={ui.linkText}>{CLUB_TEXT.retry}</Text>
                  </Tap>
                </View>
              ) : null}
            </Fragment>
          );
        })}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  // Skjermen har 20 i sidemarg, tegningen 16 (som kortene på steg 2–4).
  card: { marginTop: 16, marginHorizontal: -4, borderWidth: 1, borderRadius: 12, overflow: 'hidden' },
  row: { minHeight: 64, flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 10, paddingHorizontal: 14 },
  failed: { borderTopWidth: 1 },
  // Med stor skrift står «Prøv igjen» under, så ordene ikke brytes.
  stacked: { flexDirection: 'column', alignItems: 'flex-start', gap: 0 },
  failedText: { ...interLine(15, 21, { multiline: true }), fontFamily: FONTS.sans, flexGrow: 1, flexShrink: 1 },
  retry: { minHeight: 44, justifyContent: 'center' },
  // Med stor skrift står ikonet og merket øverst, og teksten får hele bredden under (#3044).
  rowStacked: { flexDirection: 'column', alignItems: 'stretch', gap: 6 },
  iconAndMark: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  textBeside: { flex: 1 },
  text: { gap: 2 },
  label: fraunces(600, 17),
  description: { ...interLine(12, 16, { multiline: true }), fontFamily: FONTS.sans },
});
