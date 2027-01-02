// native/app/src/components/create/primitives.tsx
// Native N6a (#1854): de små byggeklossene de fire veiviser-stegene deler.
//
// Ingen av dem vet noe om golf. De finnes her fordi et skjema med fire steg
// ellers ville fått fire nesten like varianter av «rad man kan velge» — og
// fordi tap-flaten (44) og tema-fargene da måtte gjentas i hver av dem.
//
// Alle er tema-bevisste via `useTheme()`: dette er de første flatene i appen
// som bygges etter #1833, så ingenting her leser den statiske lys-paletten.
import type { ReactNode } from 'react';
import { StyleSheet, Text, View, type StyleProp, type ViewStyle } from 'react-native';
import { Tap } from '../Tap';
import { CTA_TEXT_CAP, FONTS, PILL, INTER_LINE, TAP, fraunces, interLine, useTheme, TITLE_TEXT_CAP } from '../../theme';
import { useStackedText } from '../../lib/useStackedText';
import { DesignSwitch, listSwitchOffColor } from '../DesignSwitch';

/** Luften mellom etiketten, feltet og det som står under i et {@link Field}. */
export const FIELD_GAP = 6;
/** Luften over et {@link Field}, fra feltet over. */
export const FIELD_SPACE = 12;

/**
 * #2928: hvordan en lenke i `ui.linkText` (Inter 15, 18,15 pt høy) blir en
 * trykkflate på 44 pt. Først en usynlig utvidelse over og under, som aldri går
 * lenger enn luften til en knapp eller tekst ved siden av (`roomAbove`,
 * `roomBelow`). Det som mangler, legges til som luft under teksten.
 */
export function linkTarget(
  roomAbove = Infinity,
  roomBelow = Infinity,
): { hitSlop: { top: number; bottom: number }; paddingBottom: number } {
  const need = TAP - 15 * INTER_LINE;
  const top = Math.min(roomAbove, Math.ceil(need / 2));
  const bottom = Math.min(roomBelow, Math.ceil(need - top));
  return { hitSlop: { top, bottom }, paddingBottom: Math.max(0, Math.ceil(need - top - bottom)) };
}

/** Etikett over et felt, med feltet under. */
export function Field({
  label,
  hint,
  children,
  testID,
  first = false,
}: {
  label: string;
  hint?: string;
  children: ReactNode;
  testID?: string;
  /** Øverst i et kort: ingen luft over, så kortets egen kant avgjør (#3097 tillegg 5). */
  first?: boolean;
}) {
  const { ui } = useTheme();
  return (
    <View style={[styles.field, first && styles.firstInCard]} testID={testID}>
      <Text style={[ui.label, first && styles.firstInCard]}>{label}</Text>
      {children}
      {hint ? <Text style={ui.muted}>{hint}</Text> : null}
    </View>
  );
}

/**
 * En rad man velger — format, bane, tee, spiller.
 *
 * `selected` tegner en skoggrønn ramme på lys grønn bunn, som veiviseren på
 * nettsiden (#2709). Gull er for vinnere. Rammen er 2 pt, og luften inni er
 * 1 pt mindre, så raden ikke flytter seg når den velges. `disabled` demper
 * raden uten å skjule den: en spiller som ikke får plass i formatet skal
 * fortsatt være synlig, ellers ser lista ut som om personen er borte.
 */
export function SelectRow({
  title,
  subtitle,
  selected = false,
  disabled = false,
  onPress,
  testID,
  right,
}: {
  title: string;
  subtitle?: string | null;
  selected?: boolean;
  disabled?: boolean;
  onPress?: () => void;
  testID: string;
  right?: ReactNode;
}) {
  const { colors, ui } = useTheme();
  return (
    <Tap
      testID={testID}
      accessibilityRole="button"
      accessibilityState={{ selected, disabled }}
      disabled={disabled || !onPress}
      onPress={onPress}
      style={[
        styles.row,
        selected
          ? { backgroundColor: colors.chosenFill, borderColor: colors.primary, ...styles.rowSelected }
          : { backgroundColor: colors.surface, borderColor: colors.border },
        disabled && styles.rowDisabled,
      ]}
    >
      <View style={styles.rowText}>
        <Text style={ui.body}>{title}</Text>
        {subtitle ? <Text style={ui.muted}>{subtitle}</Text> : null}
      </View>
      {right}
    </Tap>
  );
}

export interface ChipOption<T extends string | number> {
  value: T;
  label: string;
  testID: string;
  /**
   * Valget finnes, men kan ikke tas her (#1859: et tee-sett banen ikke rater).
   *
   * Dempet og synlig, ikke borte — som `SelectRow.disabled`. Forsvant chipen,
   * ville arrangøren lurt på om appen mangler juniortee i det hele tatt; står
   * den grå, sier raden hva banen har.
   */
  disabled?: boolean;
  /** Foran teksten: fargeprikken på en tee-brikke (#2757). */
  leading?: ReactNode;
}

function isChosen<T>(value: T | null | readonly T[], option: T): boolean {
  return Array.isArray(value) ? (value as readonly T[]).includes(option) : value === option;
}

/**
 * Et lite valg på én linje — brutto/netto, live/til slutt, lag 1–4.
 *
 * Ikke en `Picker`: alternativene er få og korte, og en rad med chips er ett
 * tapp mot pickerens tre. Chipsene bryter til neste linje når de ikke får
 * plass, så lange etiketter aldri havner utenfor skjermen.
 */
export function Chips<T extends string | number>({
  options,
  value,
  onChange,
  testID,
  style,
}: {
  options: readonly ChipOption<T>[];
  /** Ett valg, eller flere når brikkene er et flervalg (tee-ene på «Ny bane», #2757). */
  value: T | null | readonly T[];
  onChange: (value: T) => void;
  testID?: string;
  /** Luft rundt raden der den ikke står i et `Field` (spillerlista, #2716). */
  style?: StyleProp<ViewStyle>;
}) {
  const { colors, ui } = useTheme();
  return (
    <View style={[styles.chips, style]} testID={testID}>
      {options.map((option) => {
        const active = isChosen(value, option.value);
        const disabled = option.disabled === true;
        return (
          <Tap
            key={option.testID}
            testID={option.testID}
            accessibilityRole="button"
            accessibilityState={{ selected: active, disabled }}
            disabled={disabled}
            onPress={() => onChange(option.value)}
            style={[
              styles.chip,
              active
                ? { backgroundColor: colors.chosenFill, borderColor: colors.primary, ...styles.chipSelected }
                : { backgroundColor: colors.bg, borderColor: colors.border },
              disabled && styles.chipDisabled,
            ]}
          >
            {option.leading}
            {/* Samme størrelse valgt og ikke valgt (#3097 tillegg 5): bare farge og vekt skifter. */}
            <Text
              style={[
                ui.muted,
                { color: active ? colors.text : colors.muted, fontFamily: active ? FONTS.sansSemiBold : FONTS.sans },
              ]}
            >
              {option.label}
            </Text>
          </Tap>
        );
      })}
    </View>
  );
}

export interface ChoiceCardOption<T extends string | number> {
  value: T;
  title: string;
  hint?: string;
  testID: string;
  /**
   * #3097: kortet kan ikke velges, og dette er grunnen («trenger 6»). Den står
   * i stedet for `hint`, og kortet er stiplet og dempet, som nettets
   * `unavailable` (#2453).
   */
  reason?: string | null;
}

/**
 * Valg som kort med tittel og en linje under (#2753 D3): lagstørrelse,
 * shamble-varianten og tellemåten, som nettets ChoiceCard og artboardene
 * `Nyttspill-2-texas`, `-shamble` og `-patsome`. Hver celle er en brøkdel av
 * rutenettet med halve mellomrommet som luft, så kortene er like brede også
 * når en rad ikke er full. Valgt kort har 2 pt skoggrønn ramme på lys grønn
 * bunn, som `SelectRow`.
 */
export function ChoiceCards<T extends string | number>({
  options,
  value,
  onChange,
  columns,
  minHeight,
  titleSize = 17,
  centered = false,
  bleed = 0,
  paddingX = 12,
  testID,
  accessibilityLabel,
  wrapTitle = false,
  stretch = false,
}: {
  options: readonly ChoiceCardOption<T>[];
  value: T;
  onChange: (value: T) => void;
  columns: number;
  minHeight: number;
  /** Fraunces-størrelsen på tittelen: 15 på lagstørrelsen, 17 ellers. */
  titleSize?: 15 | 17;
  /** Tallkortene (antall som teller) står midtstilt. */
  centered?: boolean;
  /** Hvor langt rutenettet går ut over feltets kant (lagstørrelsen: 4). */
  bleed?: number;
  /**
   * Luften på sidene inne i kortet: 12, og 10 på lagstørrelsen, der
   * «Tremannslag» ellers brekker midt i ordet (artboardet `Nyttspill-2-texas`).
   */
  paddingX?: 10 | 12;
  testID?: string;
  /** Gruppens navn for skjermleseren, som webbens `aria-label` på valgkortene (#2755). */
  accessibilityLabel?: string;
  /**
   * Tittelen får brekke over to linjer i stedet for å krympe (`Nyttspill-2-nassau`:
   * «Med handicap (netto)» står i 17 pt og brekker, som i nettleseren).
   */
  wrapTitle?: boolean;
  /** Kortene i samme rad blir like høye som det høyeste, som rutenettet i tegningen (scoring-kortet). */
  stretch?: boolean;
}) {
  const { colors } = useTheme();
  // Med stor skrift ett kort per linje: i to og tre kolonner ble ordene delt midt i (#3044).
  const stacked = useStackedText();
  const perRow = stacked ? 1 : columns;
  const wraps = wrapTitle || stacked;
  const gap = 8;
  return (
    <View
      testID={testID}
      accessibilityRole={accessibilityLabel ? 'radiogroup' : undefined}
      accessibilityLabel={accessibilityLabel}
      style={[styles.cards, { marginHorizontal: -bleed - gap / 2, rowGap: gap }]}
    >
      {options.map((option) => {
        const active = option.value === value;
        const unavailable = option.reason != null;
        return (
          <View key={option.testID} style={{ width: `${100 / perRow}%`, paddingHorizontal: gap / 2 }}>
            <Tap
              testID={option.testID}
              accessibilityRole="button"
              accessibilityState={{ selected: active, disabled: unavailable }}
              accessibilityHint={option.reason ?? undefined}
              disabled={unavailable}
              onPress={() => onChange(option.value)}
              style={[
                styles.card,
                { minHeight, paddingHorizontal: paddingX, alignItems: centered ? 'center' : 'flex-start' },
                stretch && styles.cardStretch,
                unavailable
                  ? { backgroundColor: 'transparent', borderColor: colors.border, borderWidth: 1, borderStyle: 'dashed' }
                  : active
                    ? { backgroundColor: colors.chosenFill, borderColor: colors.primary, borderWidth: 2 }
                    : { backgroundColor: colors.surface, borderColor: colors.border, borderWidth: 1 },
              ]}
            >
              {/* Én linje: et ord som «Tremannslag» skal aldri deles. iOS tegner
                  Fraunces litt bredere enn nettleseren, så tittelen krymper
                  heller litt når den ellers ikke får plass. */}
              <Text
                maxFontSizeMultiplier={TITLE_TEXT_CAP}
                numberOfLines={wraps ? undefined : 1}
                adjustsFontSizeToFit={!wraps}
                minimumFontScale={wraps ? undefined : 0.85}
                style={[
                  // Nettet: 14 i stedet for 15 på et grått kort i tre-i-bredden.
                  fraunces(600, unavailable && titleSize === 15 ? 14 : titleSize),
                  { color: unavailable ? colors.muted : colors.text },
                ]}
              >
                {option.title}
              </Text>
              {option.reason ?? option.hint ? (
                <Text
                  testID={unavailable ? `${option.testID}-reason` : undefined}
                  style={[styles.cardHint, { color: colors.muted }, centered && styles.centeredText]}
                >
                  {option.reason ?? option.hint}
                </Text>
              ) : null}
            </Tap>
          </View>
        );
      })}
    </View>
  );
}

/** Av/på med forklaring under — sideturnering, makker-godkjenning. */
export function ToggleRow({
  label,
  hint,
  value,
  onChange,
  testID,
  first = false,
  disabled = false,
}: {
  label: string;
  hint?: string;
  value: boolean;
  onChange: (value: boolean) => void;
  testID: string;
  disabled?: boolean;
  /** Øverst i et kort: ingen luft over (se `Field`). */
  first?: boolean;
}) {
  const { colors, scheme, ui } = useTheme();
  return (
    <View style={[styles.field, first && styles.firstInCard]}>
      <View style={styles.toggleRow}>
        <Text style={[ui.body, styles.toggleLabel]}>{label}</Text>
        {/* Tørnys egen bryter, som i innstillingene (#2709). */}
        <DesignSwitch
          testID={testID}
          value={value}
          disabled={disabled}
          onValueChange={onChange}
          label={label}
          onColor={colors.primary}
          offColor={listSwitchOffColor(colors, scheme)}
        />
      </View>
      {hint ? <Text style={ui.muted}>{hint}</Text> : null}
    </View>
  );
}

/**
 * Et lite merke i en rad (#3097): «Gjest» på en gjest, «Ikke plass» på en
 * adresse formatet ikke har plass til. Nettets `MiniChip` i nøytral tone,
 * 12 pt halvfet som de andre små etikettene (DESIGN.md).
 */
export function MiniChip({ children, testID }: { children: string; testID?: string }) {
  const { colors } = useTheme();
  return (
    <View style={[styles.miniChip, { backgroundColor: colors.surface2 }]} testID={testID}>
      <Text maxFontSizeMultiplier={CTA_TEXT_CAP} style={[styles.miniChipText, { color: colors.muted }]}>{children}</Text>
    </View>
  );
}

/** Rolig merknad — ikke en feil, men noe arrangøren bør se før publisering. */
export function Note({ children, testID }: { children: string; testID: string }) {
  const { ui } = useTheme();
  return (
    <View style={ui.banner}>
      <Text style={ui.muted} testID={testID}>
        {children}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  field: { gap: FIELD_GAP, marginTop: FIELD_SPACE },
  firstInCard: { marginTop: 0 },
  miniChip: { borderRadius: 999, paddingHorizontal: 8, paddingVertical: 2 },
  miniChipText: { ...interLine(12, 16), fontFamily: FONTS.sansSemiBold },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    minHeight: TAP + 12,
    // 16 som listene ellers i appen (#2709).
    borderRadius: 16,
    borderWidth: 1,
    paddingHorizontal: 14,
    paddingVertical: 10,
    marginTop: 8,
  },
  rowSelected: { borderWidth: 2, paddingHorizontal: 13, paddingVertical: 9 },
  rowText: { flex: 1, gap: 2 },
  rowDisabled: { opacity: 0.4 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  cards: { flexDirection: 'row', flexWrap: 'wrap' },
  centeredText: { textAlign: 'center' },
  cardStretch: { flexGrow: 1 },
  card: {
    borderRadius: 14,
    paddingVertical: 10,
    justifyContent: 'center',
  },
  cardHint: { ...interLine(12, 15), fontFamily: FONTS.sans, marginTop: 2 + interLine(12, 15).marginTop },
  chipDisabled: { opacity: 0.4 },
  chip: {
    minHeight: TAP,
    borderRadius: PILL,
    borderWidth: 1,
    paddingHorizontal: 16,
    flexDirection: 'row',
    gap: 8,
    alignItems: 'center',
    justifyContent: 'center',
  },
  chipSelected: { borderWidth: 2, paddingHorizontal: 15 },
  toggleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    minHeight: TAP,
    gap: 12,
  },
  toggleLabel: { flex: 1 },
});
