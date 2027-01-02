// Toppen fra designlerretet (#2255, #2256): tilbake-pila, et lite ord (12 pt,
// semibold, setningsstor bokstav) i midten og ingen skillelinje. Ordet sier hvor
// du er («Startbillett», «Profil», «Mitt scorekort»); sidens egen tittel står stort i innholdet
// (`PageTitle`). Én stil for alle: den delte `ui.kicker`.
//
// #2385 flyttet den hit fra `navigation.tsx`, så en skjerm kan sette ordet
// selv når det først er kjent etter lasting (scorekortet sier «Lagets
// scorekort · Lag 2» i lagformatene).
//
// #2385 («Felles topp»): toppen er designets egen rad (`KickerTopBar`) i
// stedet for iOS sin navigasjonslinje, gjennom native-stack sin
// `header`-opsjon. iOS 26 la linja 9 pt høyere enn designet og tegnet
// glassbobler rundt knappene. Designets rad: 8 pt luft over og på sidene,
// tilbake-pila og høyre-knappen i hver sin boks på 44 × 44, og ordet midt
// mellom dem; 52 pt i alt under sikker-sonen. Sveip tilbake er fortsatt
// systemets, fordi skjermen fortsatt ligger i den native stakken.
//
// Uten ord (`kickerHeader('', …)`) er raden bare pila: Profil har den til
// bunnmenyen kommer (eierens svar, #2385). Pila heter «Tilbake», eller det
// designet kaller den der det sier noe (`backLabel`: «Tilbake til profil» i
// rommene under profilen).
//
// Tavla (#2579) har sitt eget bånd på skogflaten (`boardHeader`): pila,
// pillen, spillnavnet, «Tavla» og formatlinja. Det er også navigatorens
// header, så pila står når skjermen kaster eller ikke har tegnet tavla.
// Lagtavla (PR 2) har sitt eget snitt av båndet: pillen midt på med fyll,
// dempet kicker og «Lagtavla» i Fraunces 28/500.
import type { NativeStackNavigationOptions } from '@react-navigation/native-stack';
import { useState, type ReactNode } from 'react';
import { StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { RemountOnTextScale } from './RemountOnTextScale';
import { Tap } from './Tap';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  FONTS,
  PILL,
  SUNLIGHT_THEME,
  TAP,
  ThemeScope,
  fraunces,
  interLine,
  useTheme,
  withAlpha,
  TITLE_TEXT_CAP,
} from '../theme';
import { fitTextCap } from '../lib/fitTextCap';
import { TilbakeIcon } from './icons/Icons';
import { RESULT_TEXT_CAP } from './leaderboard/resultTextCap';

/** Luften over raden (under sikker-sonen) og ut til kantene, som i designet. */
const BAR_INSET = 8;
/** Pila sin etikett når designet ikke sier noe annet. */
const BACK_LABEL = 'Tilbake';
/**
 * Sollys (`Hull-sollys`): raden er 56 pt, med 12 pt ut til høyre kant, og
 * pila er 22 pt med 2,4 pt strek.
 */
const SUNLIGHT_ROW = 48;
const SUNLIGHT_RIGHT = 12;

type TopOptions = {
  backLabel?: string;
  /** En linje under ordet (hullsiden: «format · bane»). */
  subtitle?: string;
  /** Gull er spillnavnet på hullsiden; ellers det dempede ordet. */
  tone?: 'muted' | 'gold';
  /** Hullsiden i sollys: svart og hvitt, større pil, ingen tittel. */
  sunlight?: boolean;
  /** Tak på tekstskaleringen i ordet og linja under (hullsiden). */
  textCap?: number;
  /** Et langt ord kortes på midten: slutten sier hvilken runde og ball det er (#3199). */
  keepEnd?: boolean;
  /** Fanens forside når bunnmenyen står (#3101): ingen pil, som nettets fanesider. */
  noBack?: boolean;
  /**
   * #3097: fremdriften i «Nytt spill», 0–1. Satt → stripen på 4 pt under
   * raden, 20 pt fra kantene, som nettets `WizardTopBar`.
   */
  progress?: number;
};

/**
 * Header-valgene for toppen. `title` er skjermens navn for systemet: iOS
 * bruker det på tilbake-knappen og i tilbake-menyen på neste skjerm med
 * native topp (tavla), og det kan være et annet enn ordet i toppen.
 * Høyre-knappene er skjermens egen `headerRight` (del-knappen på billetten,
 * sollys og pokalen på hullsiden), som skjermen setter med `setOptions`.
 */
export function kickerHeader(
  kicker: string,
  title: string,
  { backLabel = BACK_LABEL, subtitle, tone = 'muted', sunlight = false, textCap, progress, noBack = false, keepEnd = false }: TopOptions = {},
): NativeStackNavigationOptions {
  return {
    title,
    ...(noBack ? { gestureEnabled: false } : null),
    header: ({ back, navigation, options }) => {
      const bar = (
        <KickerTopBar
          kicker={kicker}
          subtitle={subtitle}
          tone={tone}
          sunlight={sunlight}
          backLabel={backLabel}
          textCap={textCap}
          keepEnd={keepEnd}
          onBack={back && !noBack ? () => navigation.goBack() : undefined}
          right={options.headerRight?.({ canGoBack: back != null })}
        />
      );
      return (
        <RemountOnTextScale>
          <ThemeScope theme={sunlight ? SUNLIGHT_THEME : null}>
            {progress === undefined ? bar : <ProgressTop progress={progress}>{bar}</ProgressTop>}
          </ThemeScope>
        </RemountOnTextScale>
      );
    },
  };
}

/** Raden med stripen under (#3097): sporet i `trackBg`, fremdriften i primærfargen. */
function ProgressTop({ progress, children }: { progress: number; children: ReactNode }) {
  const { colors } = useTheme();
  return (
    <View style={{ backgroundColor: colors.bg }}>
      {children}
      <View style={[styles.track, { backgroundColor: colors.trackBg }]} testID="kicker-top-bar-progress">
        <View
          testID="kicker-top-bar-progress-fill"
          style={[
            styles.progress,
            { backgroundColor: colors.primary, width: `${Math.round(Math.min(1, Math.max(0, progress)) * 100)}%` },
          ]}
        />
      </View>
    </View>
  );
}

/** Pillen i tavlas bånd: «Live · etter 7 hull» med prikk, eller sluttresultatet uten. */
export type BoardPill = { text: string; live: boolean };

/**
 * Hvilken tegning båndet følger: solotavla, eller lagtavla. Lagtavla live
 * (`Lagtavle-forslag`) tegner linja med 85 % krem og pillens tall uten faste
 * sifre; ferdig og best ball (`team`) har 80 % og faste sifre.
 */
export type BoardBandVariant = 'solo' | 'team' | 'team-live';

/**
 * Tavlas bånd (#2579, `Tavle-forslag`): skogflaten med pila og pillen øverst,
 * så spillnavnet, «Tavla» og formatlinja. Pillen står bare når tavla har tall;
 * uten den er båndet det samme, så pila er der i alle tilstander.
 */
export function boardHeader({
  pill,
  kicker,
  title,
  subtitle,
  variant = 'solo',
}: {
  pill?: BoardPill;
  /** Uten disse tre står bare raden her, og `ResultHero` tar resten (#2756). */
  kicker?: string;
  title?: string;
  subtitle?: string;
  variant?: BoardBandVariant;
}): NativeStackNavigationOptions {
  return {
    header: ({ back, navigation }) => (
      <RemountOnTextScale>
        {variant === 'solo' ? (
          <BoardTopBar
            pill={pill}
            kicker={kicker}
            title={title}
            subtitle={subtitle}
            onBack={back ? () => navigation.goBack() : undefined}
          />
        ) : (
          <TeamBoardTopBar
            pill={pill}
            kicker={kicker}
            title={title}
            subtitle={subtitle}
            live={variant === 'team-live'}
            onBack={back ? () => navigation.goBack() : undefined}
          />
        )}
      </RemountOnTextScale>
    ),
  };
}

/**
 * Lagtavlas bånd (`Lagtavle-forslag`, `Lagtavle-ferdig-forslag-*`,
 * `Lagtavle-bestball-forslag-*`): 8 pt luft rundt raden og 16 pt under
 * linja (ingen tavleflate går opp i båndet her), pillen midt mellom pila og
 * like mye luft til høyre, og alt i den varme kremen.
 */
function TeamBoardTopBar({
  pill,
  kicker,
  title,
  subtitle,
  live,
  onBack,
}: {
  pill?: BoardPill;
  kicker?: string;
  title?: string;
  subtitle?: string;
  live: boolean;
  onBack?: () => void;
}) {
  const { colors, ui } = useTheme();
  const insets = useSafeAreaInsets();
  const ink = colors.onStrongWarm;
  return (
    <View
      style={[
        styles.teamBoard,
        { paddingTop: insets.top + BAR_INSET, backgroundColor: colors.surfaceStrong },
        title ? null : styles.rowOnly,
      ]}
      testID="board-top-bar"
    >
      <View style={styles.boardRow}>
        <View style={styles.side}>
          {onBack ? <BareBack label={BACK_LABEL} large={false} color={ink} onPress={onBack} /> : null}
        </View>
        {pill ? (
          <View style={[styles.teamPill, { backgroundColor: withAlpha(ink, 0.14) }]} testID="board-pill">
            {pill.live ? (
              <View style={[styles.teamPillDot, { backgroundColor: colors.live }]} testID="board-pill-dot" />
            ) : null}
            <Text
              maxFontSizeMultiplier={title ? undefined : RESULT_TEXT_CAP}
              style={[styles.teamPillText, { color: ink }, !live && ui.num]}
            >
              {pill.text}
            </Text>
          </View>
        ) : null}
        <View style={styles.side} />
      </View>
      {title ? (
        <View
          style={styles.teamTitle}
          accessible
          accessibilityRole="header"
          accessibilityLabel={[kicker, title, subtitle].filter(Boolean).join(', ')}
        >
          <Text numberOfLines={1} ellipsizeMode="tail" style={[styles.teamKicker, { color: withAlpha(ink, 0.8) }]}>
            {kicker}
          </Text>
          <Text maxFontSizeMultiplier={TITLE_TEXT_CAP} style={[styles.teamHeading, { color: ink }]}>{title}</Text>
          <Text style={[styles.teamSubtitle, { color: withAlpha(ink, live ? 0.85 : 0.8) }]}>{subtitle}</Text>
        </View>
      ) : null}
    </View>
  );
}

/**
 * Båndet. Bunnluften er 12 og ikke tegningens 20: tavleflaten går 8 pt opp i
 * båndet, og skjermen tegner de 8 siste i båndfargen bak flatens øvre kant.
 */
function BoardTopBar({
  pill,
  kicker,
  title,
  subtitle,
  onBack,
}: {
  pill?: BoardPill;
  kicker?: string;
  title?: string;
  subtitle?: string;
  onBack?: () => void;
}) {
  const { colors, ui } = useTheme();
  const insets = useSafeAreaInsets();
  return (
    <View
      style={[
        styles.board,
        { paddingTop: insets.top + BAR_INSET, backgroundColor: colors.surfaceStrong },
        title ? null : styles.rowOnly,
      ]}
      testID="board-top-bar"
    >
      <View style={styles.boardRow}>
        <View style={styles.side}>
          {onBack ? (
            <BareBack label={BACK_LABEL} large={false} color={colors.onStrong} onPress={onBack} />
          ) : null}
        </View>
        {pill ? (
          <View
            style={[styles.pill, { borderColor: withAlpha(colors.onStrong, 0.35) }]}
            testID="board-pill"
          >
            {pill.live ? (
              <View style={[styles.pillDot, { backgroundColor: colors.live }]} testID="board-pill-dot" />
            ) : null}
            <Text
              maxFontSizeMultiplier={title ? undefined : RESULT_TEXT_CAP}
              style={[styles.pillText, { color: colors.onStrong }, !pill.live && ui.num]}
            >
              {pill.text}
            </Text>
          </View>
        ) : null}
      </View>
      {title ? (
        <View
          style={styles.boardTitle}
          accessible
          accessibilityRole="header"
          accessibilityLabel={[kicker, title, subtitle].filter(Boolean).join(', ')}
        >
          <Text numberOfLines={1} ellipsizeMode="tail" style={[styles.boardKicker, { color: colors.accent }]}>
            {kicker}
          </Text>
          <Text maxFontSizeMultiplier={TITLE_TEXT_CAP} style={[styles.boardHeading, { color: colors.onStrong }]}>{title}</Text>
          <Text style={[styles.boardSubtitle, { color: withAlpha(colors.onStrong, 0.85) }]}>{subtitle}</Text>
        </View>
      ) : null}
    </View>
  );
}

/**
 * Raden: tilbake-pila til venstre, ordet i midten og høyre-knappene. Venstre
 * side er alltid like bred som høyre (minst 44 pt), så ordet står midt på
 * skjermen også når høyre side har to knapper.
 */
function KickerTopBar({
  kicker,
  subtitle,
  tone,
  sunlight,
  backLabel,
  textCap,
  keepEnd,
  onBack,
  right,
}: {
  kicker: string;
  subtitle?: string;
  tone: 'muted' | 'gold';
  sunlight: boolean;
  backLabel: string;
  textCap?: number;
  keepEnd: boolean;
  onBack?: () => void;
  right?: ReactNode;
}) {
  const { colors, ui } = useTheme();
  const insets = useSafeAreaInsets();
  const [rightWidth, setRightWidth] = useState<number>(TAP);
  const side = Math.max(TAP, rightWidth);
  const room = useWindowDimensions().width - 2 * (BAR_INSET + side);
  const kickerCap = Math.min(textCap ?? Infinity, fitTextCap(kicker, ui.kicker.fontSize, room));
  const ink = tone === 'gold' ? colors.accentText : colors.muted;
  return (
    <View
      style={[
        styles.bar,
        { paddingTop: insets.top + BAR_INSET, backgroundColor: colors.bg },
        sunlight && [styles.barSunlight, { minHeight: insets.top + BAR_INSET + SUNLIGHT_ROW }],
      ]}
      testID="kicker-top-bar"
    >
      <View style={[styles.side, { width: side }]}>
        {onBack ? <BareBack label={backLabel} large={sunlight} onPress={onBack} /> : null}
      </View>
      {/* Et langt ord (et spillnavn, #2392) kuttes med «…» på én linje i
          stedet for å bryte toppen over to; skjermleseren får hele. */}
      {kicker ? (
        <View
          style={styles.title}
          accessible
          accessibilityRole="header"
          accessibilityLabel={[kicker, subtitle].filter(Boolean).join(', ')}
        >
          <Text
            numberOfLines={1}
            ellipsizeMode={keepEnd ? 'middle' : 'tail'}
            maxFontSizeMultiplier={kickerCap}
            style={[ui.kicker, styles.center, { color: ink }]}
          >
            {kicker}
          </Text>
          {subtitle ? (
            <Text
              numberOfLines={1}
              ellipsizeMode="tail"
              maxFontSizeMultiplier={textCap}
              style={[styles.subtitle, styles.center, { color: colors.muted }]}
            >
              {subtitle}
            </Text>
          ) : null}
        </View>
      ) : (
        <View style={styles.title} />
      )}
      <View
        style={[styles.side, styles.right]}
        onLayout={(e) => setRightWidth(e.nativeEvent.layout.width)}
        testID="kicker-top-bar-right"
      >
        {right}
      </View>
    </View>
  );
}

/** Tilbake-pila uten bakgrunn, midt i 44 pt å treffe på. På skogflaten er den lys. */
function BareBack({
  label,
  large,
  color,
  onPress,
}: {
  label: string;
  large: boolean;
  color?: string;
  onPress: () => void;
}) {
  const { colors } = useTheme();
  return (
    <Tap
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={label}
      style={styles.back}
      testID="header-back"
    >
      <TilbakeIcon color={color ?? colors.text} size={large ? 22 : 20} strokeWidth={large ? 2.4 : 2} />
    </Tap>
  );
}

const styles = StyleSheet.create({
  bar: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: BAR_INSET },
  barSunlight: { paddingRight: SUNLIGHT_RIGHT },
  side: { minWidth: TAP, height: TAP, justifyContent: 'center' },
  right: { flexDirection: 'row', alignItems: 'center', justifyContent: 'flex-end' },
  back: { width: TAP, height: TAP, alignItems: 'center', justifyContent: 'center' },
  // `Nyttspill-*`: 4 pt høy, 4 pt under raden, 20 pt fra kantene.
  track: { height: 4, marginTop: 4, marginHorizontal: 20, borderRadius: 999, overflow: 'hidden' },
  progress: { height: 4, borderRadius: 999 },
  title: { flex: 1, alignItems: 'center' },
  center: { textAlign: 'center' },
  subtitle: { fontSize: 12, fontFamily: FONTS.sans, marginTop: 2 },
  // Tavlas bånd (`Tavle-forslag`): 8 pt luft rundt raden, 4 pt ned til
  // tittelblokka, og tekstene med nettleserens `normal` linjehøyde.
  board: { paddingHorizontal: BAR_INSET, paddingBottom: 12, gap: 4 },
  // Bare raden: `ResultHero` fortsetter rett under, på samme flate.
  rowOnly: { paddingBottom: 0 },
  boardRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  pill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingVertical: 6,
    paddingHorizontal: 12,
    borderRadius: PILL,
    borderWidth: 1,
    marginRight: 8,
    flexShrink: 1,
  },
  pillDot: { width: 8, height: 8, borderRadius: 4 },
  pillText: {
    ...interLine(12, 15),
    fontFamily: FONTS.sansSemiBold,
    flexShrink: 1,
  },
  boardTitle: { paddingHorizontal: 12 },
  boardKicker: {
    ...interLine(12, 15),
    fontFamily: FONTS.sansSemiBold,
  },
  boardHeading: { ...fraunces(600, 40, 42), marginTop: 4 + fraunces(600, 40, 42).marginTop },
  boardSubtitle: { ...interLine(13, 16), fontFamily: FONTS.sans, marginTop: 2 + interLine(13, 16).marginTop },
  // Lagtavla: pillen 24 pt høy med 10 pt luft, prikken 6 pt; kicker og linje
  // uten luft mellom seg, som i tegningene.
  teamBoard: { paddingHorizontal: BAR_INSET, paddingBottom: 16, gap: 4 },
  teamPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    minHeight: 24,
    paddingVertical: 4,
    paddingHorizontal: 10,
    borderRadius: PILL,
    flexShrink: 1,
  },
  teamPillDot: { width: 6, height: 6, borderRadius: 3 },
  teamPillText: {
    ...interLine(12, 15),
    fontFamily: FONTS.sansSemiBold,
    flexShrink: 1,
  },
  teamTitle: { paddingHorizontal: 12 },
  teamKicker: {
    ...interLine(12, 15),
    fontFamily: FONTS.sansSemiBold,
  },
  teamHeading: { ...fraunces(500, 28) },
  teamSubtitle: { ...interLine(13, 16), fontFamily: FONTS.sans },
});
