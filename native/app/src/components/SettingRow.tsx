// native/app/src/components/SettingRow.tsx
// Native #1906: raden og rammen profil-rommet er bygget av.
//
// Portert fra webbens `components/ui/SettingRow.tsx` med samme semantikk, så
// en spiller som har brukt `/profile` kjenner igjen listen: én linje per ting,
// en dempet underlinje når raden trenger å forklare seg, og en pil BARE når det
// finnes et rom bak raden. #2256: utseendet følger designlerretet for profilen
// (eierens retning 29.09): etiketten i Inter, raden 52 pt høy, og pila «→» i
// skoggrønt.
//
// **Pila er et løfte, ikke pynt.** «Slett konto» fører videre til en egen
// skjerm og får den; «Logg ut» skjer der og da og får den ikke. Blander man
// dem, slutter pila å bety noe. Den tegnes som tekst-glyfen «→» med vilje:
// ikonspråket (#1879) er ikke bygget ennå, og et løst SVG eller et helt
// ikonbibliotek for én pil ville forskuttert det valget.
//
// **Separatorene tegnes av lista, ikke av radene.** Utvikler-seksjonens
// Sync-lab-rad finnes bare i staging-bygg, og en rad som selv gjetter «er jeg
// først?» ville etterlatt en strek som svever over ingenting den dagen raden
// over forsvant. `Children.toArray` kaster dessuten bort `null` og `false`, så
// en `{vilkår && <SettingRow …/>}` teller ikke som en rad når vilkåret er
// usant — nøyaktig det `first:border-t-0` gjør på web.
//
// **Ingen egen testfil.** Primitiven har ingen logikk å teste isolert; den
// dekkes av Profil-skjermens ene render-test (Type C — maks én render-test per
// komponent, `docs/test-discipline.md`). Det er et valg, ikke en glipp.
import { Children, Fragment, type ReactNode } from 'react';
import { StyleSheet, Text, View, type StyleProp, type ViewStyle } from 'react-native';
import { Tap } from './Tap';
import { FONTS, useTheme } from '../theme';
import { ChevronIcon, PilUtIcon } from './icons/Icons';

type Tone = 'default' | 'danger';

interface SettingRowProps {
  label: string;
  /** Dempet andrelinje. Utelat den for en rad på én linje. */
  sublabel?: string;
  /** `danger` farger etiketten rød — for rader som fjerner noe for godt. */
  tone?: Tone;
  onPress: () => void;
  /** Pila «→» — kun på rader som navigerer videre. */
  chevron?: boolean;
  /**
   * Pila ut av appen (#3019, «Kontakt oss» åpner e-postappen): raden fører
   * ut av Tørny, ikke til et rom bak den.
   */
  external?: boolean;
  /**
   * Raden er ett av flere valg (#2256, temavalget). `true` tegner «✓» og sier
   * «valgt» til skjermleseren; utelatt betyr at raden ikke er et valg.
   */
  selected?: boolean;
  /** 14 pt inn fra kanten i stedet for 16, som radene på «Varsler» (Profil v2). */
  dense?: boolean;
  disabled?: boolean;
  testID?: string;
}

/**
 * Én tappbar rad i en innstillings-liste. Pakk en gruppe i {@link SettingList}.
 */
export function SettingRow({
  label,
  sublabel,
  tone = 'default',
  onPress,
  chevron = false,
  external = false,
  selected,
  dense = false,
  disabled = false,
  testID,
}: SettingRowProps): React.JSX.Element {
  const { colors } = useTheme();
  // Dempingen er hele det synlige signalet om at raden ikke svarer akkurat nå
  // — en rad som ser trykkbar ut og ikke er det, leses som at appen henger.
  const labelColor = disabled
    ? colors.muted
    : tone === 'danger'
      ? colors.danger
      : colors.text;
  // Chevronen er skoggrønn som i designet, og følger tonen på en rød rad, dempet:
  // der skal den ikke rope like høyt som etiketten (webbens `text-danger-deep/70`).
  const chevronColor = tone === 'danger' ? colors.danger : colors.primary;

  return (
    <Tap
      accessibilityRole="button"
      // Et valg leses som etiketten (og underlinja) pluss «valgt», ikke som
      // «Lys hake».
      accessibilityLabel={
        selected === undefined ? undefined : [label, sublabel].filter(Boolean).join(', ')
      }
      accessibilityState={selected === undefined ? { disabled } : { disabled, selected }}
      disabled={disabled}
      onPress={onPress}
      testID={testID}
      style={[styles.row, dense ? styles.rowDense : null]}
    >
      <View style={styles.texts}>
        <Text style={[styles.label, { color: labelColor }]}>{label}</Text>
        {sublabel ? (
          <Text style={[styles.sublabel, { color: colors.muted }]}>{sublabel}</Text>
        ) : null}
      </View>
      {selected ? (
        <Text style={[styles.check, { color: colors.primary }]} testID={testID ? `${testID}-check` : undefined}>
          ✓
        </Text>
      ) : null}
      {chevron ? (
        <View style={tone === 'danger' ? styles.chevronDim : null}>
          <ChevronIcon direction="right" color={chevronColor} size={16} strokeWidth={2} />
        </View>
      ) : null}
      {external ? <PilUtIcon color={colors.primary} size={16} strokeWidth={2} /> : null}
    </Tap>
  );
}

/**
 * Den avrundede rammen rundt en gruppe {@link SettingRow}-er, med streker
 * mellom radene — ingen over den første, ingen under den siste.
 */
export function SettingList({
  children,
  testID,
  style,
}: {
  children: ReactNode;
  testID?: string;
  /** Til avstanden over lista når skjermen setter den selv. */
  style?: StyleProp<ViewStyle>;
}): React.JSX.Element {
  const { colors } = useTheme();
  const rows = Children.toArray(children);

  return (
    <View
      testID={testID}
      style={[
        styles.list,
        { backgroundColor: colors.surface, borderColor: colors.border },
        style,
      ]}
    >
      {rows.map((row, index) => (
        // Rekkefølgen er statisk innenfor én render, så indeksen er en stabil
        // nøkkel her. `Children.toArray` har alt gitt selve raden sin egen.
        <Fragment key={index}>
          {index > 0 ? (
            <View style={[styles.separator, { backgroundColor: colors.divider }]} />
          ) : null}
          {row}
        </Fragment>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  list: {
    borderRadius: 16,
    borderWidth: 1,
    // Klipper trykk-markeringen på første og siste rad til de runde hjørnene.
    overflow: 'hidden',
    marginTop: 8,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
    // Gulvet, ikke målet: en rad med underlinje blir høyere enn dette. 52 er
    // designets radhøyde; trykkflaten er uansett over `TAP`.
    minHeight: 52,
    paddingHorizontal: 16,
    paddingVertical: 10,
  },
  rowDense: { paddingHorizontal: 14 },
  texts: { flexShrink: 1, gap: 2 },
  label: { fontSize: 15, fontFamily: FONTS.sans },
  // Ett hakk under etiketten, så raden leses som én ting og ikke som to.
  sublabel: { fontSize: 12, fontFamily: FONTS.sans },
  chevronDim: { opacity: 0.7 },
  check: { fontSize: 18, fontFamily: FONTS.sansSemiBold },
  // Designet: 1 pt i den varme skillefargen (Profil v2).
  separator: { height: 1 },
});
