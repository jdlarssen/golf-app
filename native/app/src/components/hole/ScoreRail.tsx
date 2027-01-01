// #2252: scoreskinna nederst på hullsiden i appen, motstykket til webbens
// `components/hole/ScoreRail.tsx` (#2251).
//
// Fem tall (par −1 til par +3) og «Annet», og hver knapp viser navnet på
// resultatet mot hullets par, aldri netto (#2635). Heller ikke poeng i
// stableford-familien: mens slagene føres, står bare brutto (#2735, eierens
// svar, snur #2635). Komponenten tegner bare. Hvem som er aktiv og hva et
// trykk skriver, bestemmer `useScoreRail` og hullsiden.
//
// Teksten er webbens (`holes.scoreRail.*` i messages/no.json). Appen har ikke
// i18n ennå, så den står her.
//
// Høyden på knappene og kantene er temaets (`hole.railButton`,
// `hole.borderW`), så sollys kan gjøre dem større uten at skinna vet om det.
//
// #2385 la skinna på designlerretet, identisk:
// - **Vanlig** (`Main`): et hvitt ark nederst med runde øvre hjørner, skygge og
//   et lite håndtak. Øverst navnet og «Får 1 slag» (#2635). Knappene
//   er 72 pt med tonens flate og farge og uten kant (birdie grønn, par nøytral,
//   bogey amber, dobbel og verre murstein), og før noen score står er par
//   foreslått med skogkant. «Annet» har «8+ eller stryk» under. Nederst
//   «Neste: fornavn». Designet tegner også putte-valget («Registrer
//   putter», og påslått raden «Putter 1 · 2 · 3+»), men putter er skjult
//   siden eierens «Skjul» 01.12.2026 (#3042 funn 1): `formatCapturesPutts`
//   svarer nei, så bryteren og raden vises aldri.
// - **Sollys** (`Hull-sollys`): bare knappene, 84 pt med svart kant under en
//   svart strek på 3, og bare navnet på resultatet. Par foreslås som svart
//   flate. Ingen overskrift og ingen nederste rad.
import { useEffect, useRef, useState } from 'react';
import { AccessibilityInfo, Animated, Easing, StyleSheet, Text, View } from 'react-native';
import { Tap } from '../Tap';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import type { StrokeTerm } from '../../../../../lib/scorecard/scoreRail';
import { MAX_PUTTS, MIN_PUTTS } from '../../../../../lib/scorecard/puttEntry';
import { scoreTone, type ScoreTone } from '../../../../../lib/scoring/scoreTone';
import { scoreToneColor } from '../../lib/scoreToneColor';
import { holeAndRoundStrokes, roundTotalPhrase } from '../../lib/groupStrokesCopy';
import { SHORT_LABELS, strokesOnHoleText, termText } from '../../lib/strokeTermText';
import { FONTS, PILL, fraunces, sheetShadowColor, TAP, useTheme, withAlpha, type ThemeColors } from '../../theme';
import { HOLE_TEXT_CAP } from './holeTextCap';

/** Ett tall på skinna, med resultatet regnet ut av kalleren. */
export type RailOption = {
  strokes: number;
  term: StrokeTerm;
};

/** Setet skinna taster for. */
export type RailActiveSeat = {
  seatId: string;
  name: string;
  /** Slagene setet får på hullet, `null` når motoren ikke kunne svare. */
  extraStrokes: number | null;
  /** #3042 K17: slagene setet får på hele runden. `null` = vises ikke. */
  roundStrokes?: number | null;
  /** #3174: slagene på et rundekort, ferdig som tekst. Utelatt på andre spill. */
  matchStrokes?: { text: string; label: string } | null;
  score: number | null;
  putts: number | null;
};

export type ScoreRailProps = {
  /** `null` når alle har score: da krymper skinna til én linje. */
  active: RailActiveSeat | null;
  par: number;
  options: RailOption[];
  puttsTracking: boolean;
  /**
   * Formatet fanger putter og hullet er åpent: da står «Registrer putter»
   * (av) eller putte-chipsene (på) i nederste rad.
   */
  puttsAvailable: boolean;
  /** Fornavnet i «Neste: X →», eller `null` når ingen andre mangler score. */
  skipTo: string | null;
  /**
   * #3174: fornavnet som holder plassen til «Neste: X» når ingen andre mangler
   * score, så tallknappene står der de sto. Det er den aktive, som raden nettopp
   * viste. `null` når skinna bare har én å føre for: da har raden aldri vært der.
   */
  skipPlace: string | null;
  /** Talltegnet på «Annet» i sollys og underlinja ellers: «8+» og «8+ eller stryk». */
  otherTop: string;
  otherHint: string;
  onPick: (strokes: number) => void;
  onOther: () => void;
  onStep: (delta: 1 | -1) => void;
  onUndo: () => void;
  onSkip: () => void;
  onPutts: (putts: number) => void;
  /** Slår putte-føring på eller av for runden. */
  onPuttsToggle: () => void;
  /**
   * #2688: når alle har score på hullet står en tydelig knapp videre: «Neste
   * hull», og på siste hull «Lever scorekort». Veien dit var før bare å vite
   * at man kunne sveipe.
   */
  nextLabel: string;
  onNext: () => void;
  /** #3174: leveringen under «Neste hull · 1». Utelatt når knappen videre er leveringen. */
  deliver?: { label: string; onPress: () => void };
  /**
   * #2929: sollys går selv til neste hull. Mens det står en nedtelling, viser
   * skinna «Går til hull n …», en strek som fylles på `ms` og «Bli her».
   * `null` når siden ikke er på vei videre.
   */
  countdown: { hole: number; ms: number } | null;
  /** «Bli her»: stopper hoppet. */
  onStay: () => void;
};

/** Flaten bak en tone. */
function toneBg(tone: ScoreTone, colors: ThemeColors): string {
  switch (tone) {
    case 'under':
      return colors.scoreUnderBg;
    case 'over1':
      return colors.scoreOver1Bg;
    case 'over2':
      return colors.scoreOver2Bg;
    default:
      return colors.scoreParBg;
  }
}

const ALL_SCORED = 'Alle har score på hullet. Trykk på et navn for å rette.';
/** Ordrett webbens `holes.putts.fieldLabel` (låst i testen). */
export const PUTTS_LABEL = 'Putter';

/**
 * Designets chips (#2385): «1», «2» og «3+». «3+» velger 3 og åpner en stepper
 * som går fra 0 til 10, så også en chip-in (0 putter) kan føres.
 */
const CHIP_VALUES = [1, 2] as const;
const PLUS_START = 3;

function optionTermText(option: RailOption, par: number): string {
  return termText(option.term, option.strokes - par);
}

function shortTermText(option: RailOption, par: number): string {
  return SHORT_LABELS[option.term] ?? optionTermText(option, par);
}

/**
 * Linja til høyre for navnet (#2635, eierens valg C): «Får 1 slag», eller
 * «Mister 1 slag» når setet gir slag tilbake (plusshandicap). Ingenting uten
 * slag på hullet, eller når motoren ikke kan svare. Skjermleseren får hele
 * meningen.
 */
export function railStrokesLine(
  extraStrokes: number | null,
): { text: string; label: string } | null {
  return strokesOnHoleText(extraStrokes);
}

/**
 * #2929: varselet i den krympede skinna. Streken fylles på `ms`, så den viser
 * hvor lenge det er til siden går videre. Med redusert bevegelse står den
 * fylt fra start; teksten og ventetiden er de samme.
 */
function Countdown({
  countdown,
  onStay,
}: {
  countdown: { hole: number; ms: number };
  onStay: () => void;
}) {
  const { colors, hole } = useTheme();
  const [reduceMotion, setReduceMotion] = useState(false);
  const [progress] = useState(() => new Animated.Value(0));
  useEffect(() => {
    let alive = true;
    void AccessibilityInfo.isReduceMotionEnabled()
      .then((value) => {
        if (alive) setReduceMotion(value);
      })
      .catch(() => undefined);
    const sub = AccessibilityInfo.addEventListener('reduceMotionChanged', setReduceMotion);
    return () => {
      alive = false;
      sub.remove();
    };
  }, []);
  useEffect(() => {
    if (reduceMotion) {
      progress.setValue(1);
      return;
    }
    progress.setValue(0);
    const run = Animated.timing(progress, {
      toValue: 1,
      duration: countdown.ms,
      easing: Easing.linear,
      useNativeDriver: false,
    });
    run.start();
    return () => run.stop();
  }, [reduceMotion, countdown.ms, progress]);
  const width = progress.interpolate({ inputRange: [0, 1], outputRange: ['0%', '100%'] });

  return (
    <View style={styles.countdown}>
      <Text
        maxFontSizeMultiplier={HOLE_TEXT_CAP}
        style={[styles.countdownText, { color: colors.text }]}
        testID="score-rail-countdown-text"
      >
        {`Går til hull ${countdown.hole} …`}
      </Text>
      <View
        style={[styles.countdownTrack, { backgroundColor: withAlpha(colors.text, 0.15) }]}
        accessibilityElementsHidden
        importantForAccessibility="no-hide-descendants"
      >
        <Animated.View
          style={[styles.countdownBar, { width, backgroundColor: colors.primary }]}
          testID="score-rail-countdown-bar"
        />
      </View>
      <Tap
        style={[
          styles.stay,
          { borderWidth: hole.borderW, borderColor: colors.text, backgroundColor: colors.bg },
        ]}
        onPress={onStay}
        accessibilityRole="button"
        testID="score-rail-stay"
      >
        <Text maxFontSizeMultiplier={HOLE_TEXT_CAP} style={[styles.stayText, { color: colors.text }]}>
          Bli her
        </Text>
      </Tap>
    </View>
  );
}

export function ScoreRail({
  active,
  par,
  options,
  puttsTracking,
  puttsAvailable,
  skipTo,
  skipPlace,
  otherTop,
  otherHint,
  onPick,
  onOther,
  onStep,
  onUndo,
  onSkip,
  onPutts,
  onPuttsToggle,
  nextLabel,
  onNext,
  deliver,
  countdown,
  onStay,
}: ScoreRailProps) {
  const { colors, hole, scheme, ui } = useTheme();
  const insets = useSafeAreaInsets();

  // Skjermleseren får høre hvor skinna gikk etter hvert trykk, som webbens
  // live-region. Ikke ved første visning: da leser den overskriften selv.
  const announcement = active ? `Neste: ${active.name}` : ALL_SCORED;
  const lastAnnouncement = useRef(announcement);
  useEffect(() => {
    if (lastAnnouncement.current === announcement) return;
    lastAnnouncement.current = announcement;
    AccessibilityInfo.announceForAccessibility(announcement);
  }, [announcement]);

  // Sollys (`selectedFill`): hvite knapper med svart kant under en svart strek.
  const sunlight = hole.selectedFill;
  // #1954 D3: skinna står i bunnen av skjermen (`railDock` i Hole). Luften fra
  // designet (22 pt i Main, 24 i sollys) står over systemlinja, som bunnluften
  // på de andre skjermene: med tre knapper på Android havnet putter-raden ellers
  // bak navigasjonslinja, og på iPhone inni hjemindikatoren.
  const section = sunlight
    ? [
        styles.sectionSun,
        { borderTopColor: colors.border, backgroundColor: colors.bg, paddingBottom: SUN_BOTTOM + insets.bottom },
      ]
    : [
        styles.sheet,
        {
          backgroundColor: colors.surface,
          shadowColor: sheetShadowColor(scheme),
          paddingBottom: SHEET_BOTTOM + insets.bottom,
        },
      ];
  // Arket har et lite håndtak øverst, som designet.
  const handle = sunlight ? null : (
    <View style={[styles.handle, { backgroundColor: colors.border }]} />
  );

  if (!active) {
    return (
      <View style={section} testID="score-rail">
        {handle}
        {countdown ? (
          <Countdown countdown={countdown} onStay={onStay} />
        ) : (
          <Text maxFontSizeMultiplier={HOLE_TEXT_CAP} style={[styles.allScored, { color: colors.muted }]} testID="score-rail-all-scored">
            {ALL_SCORED}
          </Text>
        )}
        <Tap
          style={[styles.nextHole, { backgroundColor: colors.primary }]}
          onPress={onNext}
          accessibilityRole="button"
          testID="score-rail-next-hole"
        >
          <Text maxFontSizeMultiplier={HOLE_TEXT_CAP} style={[styles.nextHoleText, { color: colors.onPrimary }]}>{nextLabel}</Text>
        </Tap>
        {deliver ? (
          <Tap style={ui.buttonSecondary} onPress={deliver.onPress} accessibilityRole="button" testID="score-rail-deliver">
            <Text maxFontSizeMultiplier={HOLE_TEXT_CAP} style={ui.buttonSecondaryText}>{deliver.label}</Text>
          </Tap>
        ) : null}
      </View>
    );
  }

  const labelText = (option: RailOption): string =>
    `Sett ${option.strokes} slag for ${active.name}: ${optionTermText(option, par)}`;

  const stepFrame = [
    styles.step,
    { borderWidth: hole.borderW, borderColor: colors.border, backgroundColor: colors.surface },
  ];
  // #3042 K17: «Får 1 slag · 12 på runden», eller summen alene på et hull uten.
  const holeStrokes =
    active.matchStrokes === undefined ? railStrokesLine(active.extraStrokes) : active.matchStrokes;
  const roundStrokes = active.roundStrokes ?? null;
  const strokesText = holeAndRoundStrokes(holeStrokes?.text ?? null, roundStrokes);
  const strokesSpoken = [
    holeStrokes?.label,
    roundStrokes ? roundTotalPhrase(roundStrokes, false) : null,
  ]
    .filter(Boolean)
    .join(', ');

  return (
    <View style={section} testID="score-rail">
      {handle}
      {sunlight ? null : (
        <View style={styles.header}>
          <Text maxFontSizeMultiplier={HOLE_TEXT_CAP}
            style={[styles.heading, { color: colors.text }]}
            numberOfLines={1}
            accessibilityRole="header"
            testID="score-rail-heading"
          >
            {active.name}
          </Text>
          {strokesText ? (
            <Text maxFontSizeMultiplier={HOLE_TEXT_CAP}
              style={[styles.headingNote, { color: colors.muted }]}
              accessibilityLabel={strokesSpoken}
              testID="score-rail-strokes"
            >
              {strokesText}
            </Text>
          ) : null}
        </View>
      )}

      <View style={[styles.grid, { gap: sunlight ? 10 : 8 }]}>
        {options.map((option) => {
          const selected = active.score === option.strokes;
          // Før noen score står, er par forslaget (designet): skogkant på
          // nøytral flate, eller fylt svart i sollys.
          const suggested = !selected && active.score == null && option.term === 'par';
          const tone = scoreTone(option.strokes, par);
          const fill = selected
            ? colors.primary
            : sunlight
              ? suggested
                ? colors.text
                : colors.bg
              : toneBg(tone, colors);
          const ink = selected
            ? colors.onPrimary
            : suggested && sunlight
              ? colors.bg
              : sunlight || tone === 'par'
                ? colors.text
                : scoreToneColor(tone, colors);
          // Tonede knapper har ingen kant i designet. Valgt eller foreslått par
          // har skogkant på 2; i sollys har alle svart kant, unntatt den fylte.
          const frame = sunlight
            ? { borderWidth: suggested || selected ? 0 : hole.borderW, borderColor: colors.text }
            : selected || suggested
              ? { borderWidth: 2, borderColor: colors.primary }
              : { borderWidth: 0 };
          return (
            <Tap
              key={option.strokes}
              onPress={() => onPick(option.strokes)}
              style={[styles.option, { minHeight: hole.railButton, backgroundColor: fill }, frame]}
              testID={`rail-option-${option.strokes}`}
              accessibilityRole="button"
              accessibilityState={{ selected }}
              accessibilityLabel={labelText(option)}
            >
              <Text maxFontSizeMultiplier={HOLE_TEXT_CAP}
                style={[
                  fraunces(600, hole.railNumber, hole.railNumber),
                  { color: ink },
                ]}
              >
                {option.strokes}
              </Text>
              <Text maxFontSizeMultiplier={HOLE_TEXT_CAP}
                style={[
                  styles.optionDetail,
                  {
                    color: ink,
                    fontSize: hole.railLabel,
                    fontFamily: sunlight ? FONTS.sansBold : FONTS.sansSemiBold,
                  },
                ]}
                numberOfLines={1}
                adjustsFontSizeToFit
                minimumFontScale={0.8}
                testID={`rail-option-${option.strokes}-detail`}
              >
                {shortTermText(option, par)}
              </Text>
            </Tap>
          );
        })}
        <Tap
          onPress={onOther}
          style={[
            styles.option,
            {
              minHeight: hole.railButton,
              borderWidth: hole.borderW,
              borderColor: sunlight ? colors.text : colors.border,
              backgroundColor: sunlight ? colors.bg : colors.surface,
            },
          ]}
          testID="rail-other"
          accessibilityRole="button"
          accessibilityLabel={`Velg en annen score for ${active.name}`}
        >
          {sunlight ? (
            <>
              <Text maxFontSizeMultiplier={HOLE_TEXT_CAP} style={[styles.otherTop, { color: colors.text }]}>{otherTop}</Text>
              <Text maxFontSizeMultiplier={HOLE_TEXT_CAP} style={[styles.otherLabelSun, { color: colors.text }]}>Annet</Text>
            </>
          ) : (
            <>
              <Text maxFontSizeMultiplier={HOLE_TEXT_CAP} style={[styles.otherText, { color: colors.text }]}>Annet</Text>
              <Text maxFontSizeMultiplier={HOLE_TEXT_CAP} style={[styles.otherHint, { color: colors.muted }]} testID="rail-other-hint">
                {otherHint}
              </Text>
            </>
          )}
        </Tap>
      </View>

      {active.score != null ? (
        <View style={styles.correctRow}>
          <Tap
            onPress={() => onStep(-1)}
            style={stepFrame}
            testID="rail-step-down"
            accessibilityRole="button"
            accessibilityLabel={`-1 for ${active.name}`}
          >
            <Text maxFontSizeMultiplier={HOLE_TEXT_CAP} style={[styles.stepText, { color: colors.text }]}>−</Text>
          </Tap>
          <Tap
            onPress={() => onStep(1)}
            style={stepFrame}
            testID="rail-step-up"
            accessibilityRole="button"
            accessibilityLabel={`+1 for ${active.name}`}
          >
            <Text maxFontSizeMultiplier={HOLE_TEXT_CAP} style={[styles.stepText, { color: colors.text }]}>+</Text>
          </Tap>
          <Tap
            onPress={onUndo}
            style={[styles.linkButton, styles.undo]}
            testID="rail-undo"
            accessibilityRole="button"
            accessibilityLabel={`Nullstill scoren for ${active.name}`}
          >
            <Text maxFontSizeMultiplier={HOLE_TEXT_CAP} style={[styles.undoText, { color: colors.muted }]}>Angre</Text>
          </Tap>
        </View>
      ) : null}

      {/* Sollys har ingen nederste rad (Hull-sollys). */}
      {!sunlight && (puttsAvailable || skipTo != null || skipPlace != null) ? (
        <View style={styles.bottomRow}>
          {puttsTracking ? (
            <View style={styles.puttsRow} testID="rail-putts">
              {/* «Putter» slår føringen av igjen. Chipene har navnet i
                  etiketten sin. */}
              <Tap
                onPress={onPuttsToggle}
                style={styles.puttsToggle}
                testID="rail-putts-toggle"
                accessibilityRole="switch"
                accessibilityState={{ checked: true }}
                accessibilityLabel="Registrer putter"
              >
                <Text maxFontSizeMultiplier={HOLE_TEXT_CAP} style={[styles.puttsLabel, { color: colors.muted }]}>{PUTTS_LABEL}</Text>
              </Tap>
              {/* key: «5+»-stepperen skal ikke følge skinna til neste spiller. */}
              <PuttsChips
                key={active.seatId}
                value={active.putts}
                name={active.name}
                onSelect={onPutts}
              />
            </View>
          ) : puttsAvailable ? (
            <Tap
              onPress={onPuttsToggle}
              style={styles.linkButton}
              testID="rail-putts-toggle"
              accessibilityRole="switch"
              accessibilityState={{ checked: false }}
              accessibilityLabel="Registrer putter"
            >
              <Text maxFontSizeMultiplier={HOLE_TEXT_CAP} style={[styles.linkText, { color: colors.primary }]}>Registrer putter</Text>
            </Tap>
          ) : null}
          {skipTo != null ? (
            <Tap
              onPress={onSkip}
              style={[styles.linkButton, styles.skip]}
              testID="score-rail-skip"
              accessibilityRole="button"
              accessibilityLabel={`Hopp over, gå til ${skipTo}`}
            >
              <Text maxFontSizeMultiplier={HOLE_TEXT_CAP} style={[styles.linkText, { color: colors.primary }]}>{`Neste: ${skipTo}`}</Text>
            </Tap>
          ) : skipPlace != null ? (
            <View
              style={[styles.linkButton, styles.skip, styles.placeOnly]}
              pointerEvents="none"
              accessibilityElementsHidden
              importantForAccessibility="no-hide-descendants"
              testID="score-rail-skip-place"
            >
              <Text maxFontSizeMultiplier={HOLE_TEXT_CAP} style={styles.linkText}>{`Neste: ${skipPlace}`}</Text>
            </View>
          ) : null}
        </View>
      ) : null}
    </View>
  );
}

/**
 * Putter med ett trykk, som designet: «1» og «2» som chips, og «3+» velger 3
 * og åpner en liten stepper for 0..10. Står det 0 eller 3 og mer, står
 * stepperen fremme.
 */
function PuttsChips({
  value,
  name,
  onSelect,
}: {
  value: number | null;
  name: string;
  onSelect: (putts: number) => void;
}) {
  const { colors, hole } = useTheme();
  const outsideChips = value != null && (value < CHIP_VALUES[0] || value >= PLUS_START);
  const [plusOpen, setPlusOpen] = useState(outsideChips);
  const showStepper = plusOpen || outsideChips;
  const stepperValue = value ?? PLUS_START;

  // Designets chips: fylt skog når de er valgt, ellers hvite med tynn kant.
  const chip = (selected: boolean) => [
    styles.chip,
    selected
      ? { backgroundColor: colors.primary, borderWidth: 0 }
      : { backgroundColor: colors.surface, borderColor: colors.border, borderWidth: hole.borderW },
  ];
  const chipText = (selected: boolean) => [
    styles.chipText,
    { color: selected ? colors.onPrimary : colors.text },
  ];

  return (
    <View style={styles.chips}>
      {CHIP_VALUES.map((n) => (
        <Tap
          key={n}
          onPress={() => {
            setPlusOpen(false);
            onSelect(n);
          }}
          style={chip(value === n)}
          testID={`rail-putts-${n}`}
          accessibilityRole="button"
          accessibilityState={{ selected: value === n }}
          accessibilityLabel={`${n} ${n === 1 ? 'putt' : 'putter'} på ${name}`}
        >
          <Text maxFontSizeMultiplier={HOLE_TEXT_CAP} style={chipText(value === n)}>{n}</Text>
        </Tap>
      ))}
      {!showStepper ? (
        <Tap
          onPress={() => {
            setPlusOpen(true);
            onSelect(PLUS_START);
          }}
          style={chip(false)}
          testID="rail-putts-plus"
          accessibilityRole="button"
          accessibilityLabel={`Tre eller flere putter på ${name}`}
        >
          <Text maxFontSizeMultiplier={HOLE_TEXT_CAP} style={chipText(false)}>{`${PLUS_START}+`}</Text>
        </Tap>
      ) : (
        <View
          style={[
            styles.chipStepper,
            { borderColor: colors.border, borderWidth: hole.borderW, backgroundColor: colors.surface },
          ]}
          testID="rail-putts-stepper"
        >
          <Tap
            onPress={() => onSelect(Math.max(MIN_PUTTS, stepperValue - 1))}
            disabled={stepperValue <= MIN_PUTTS}
            style={[styles.chipStep, stepperValue <= MIN_PUTTS && styles.dimmed]}
            testID="rail-putts-minus"
            accessibilityRole="button"
            accessibilityLabel={`Færre putter på ${name}`}
          >
            <Text maxFontSizeMultiplier={HOLE_TEXT_CAP} style={chipText(false)}>−</Text>
          </Tap>
          <Text maxFontSizeMultiplier={HOLE_TEXT_CAP} style={chipText(false)} accessibilityLabel={`${stepperValue} putter`}>
            {stepperValue}
          </Text>
          <Tap
            onPress={() => onSelect(Math.min(MAX_PUTTS, stepperValue + 1))}
            disabled={stepperValue >= MAX_PUTTS}
            style={[styles.chipStep, stepperValue >= MAX_PUTTS && styles.dimmed]}
            testID="rail-putts-more"
            accessibilityRole="button"
            accessibilityLabel={`Flere putter på ${name}`}
          >
            <Text maxFontSizeMultiplier={HOLE_TEXT_CAP} style={chipText(false)}>+</Text>
          </Tap>
        </View>
      )}
    </View>
  );
}

/** Luften under arket i `Main` og under sollys-seksjonen i `Hull-sollys`, over systemlinja. */
const SHEET_BOTTOM = 22;
const SUN_BOTTOM = 24;

const styles = StyleSheet.create({
  // `Main`: arket med runde øvre hjørner, skygge og 10/16/22 luft, 12 mellom.
  // Bunnluften settes i komponenten (SHEET_BOTTOM + systemlinja).
  sheet: {
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    paddingTop: 10,
    paddingHorizontal: 16,
    gap: 12,
    // Skyggefargen settes i komponenten: svart i klubbhus-natt (#2700).
    shadowOffset: { width: 0, height: -8 },
    shadowOpacity: 0.08,
    shadowRadius: 12,
  },
  // `Hull-sollys`: svart strek på 3 over knappene, 12/12/24 luft (bunnen:
  // SUN_BOTTOM + systemlinja, i komponenten).
  sectionSun: {
    borderTopWidth: 3,
    paddingTop: 12,
    paddingHorizontal: 12,
    gap: 10,
  },
  handle: { width: 40, height: 4, borderRadius: 2, alignSelf: 'center' },
  // #3042 K17: slaglinja går på egen linje når navnet og den ikke får plass.
  header: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'baseline', justifyContent: 'space-between', gap: 8 },
  heading: { ...fraunces(500, 20), flexShrink: 1 },
  headingNote: { fontSize: 12, fontFamily: FONTS.sans, flexShrink: 1, marginLeft: 'auto', textAlign: 'right' },
  linkButton: { minHeight: TAP, justifyContent: 'center' },
  linkText: { fontSize: 12, fontFamily: FONTS.sansSemiBold },
  bottomRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    justifyContent: 'space-between',
    columnGap: 8,
  },
  skip: { marginLeft: 'auto', alignItems: 'flex-end' },
  placeOnly: { opacity: 0 },
  grid: { flexDirection: 'row', flexWrap: 'wrap' },
  // Tre i bredden: 30 % + vekst fyller raden med to mellomrom.
  option: {
    flexBasis: '30%',
    flexGrow: 1,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 2,
    paddingHorizontal: 4,
  },
  optionDetail: {},
  otherText: { ...fraunces(500, 22, 22) },
  otherHint: { fontSize: 11, fontFamily: FONTS.sans },
  otherTop: { ...fraunces(600, 28, 28) },
  otherLabelSun: { fontSize: 13, fontFamily: FONTS.sansBold },
  correctRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  step: {
    width: TAP,
    height: TAP,
    borderRadius: 11,
    alignItems: 'center',
    justifyContent: 'center',
  },
  stepText: { fontSize: 20, fontFamily: FONTS.sansSemiBold },
  undo: { marginLeft: 'auto' },
  undoText: { fontSize: 14, fontFamily: FONTS.sansSemiBold, textDecorationLine: 'underline' },
  puttsRow: { flexDirection: 'row', alignItems: 'center', gap: 6, flexShrink: 1 },
  puttsToggle: { minHeight: TAP, justifyContent: 'center' },
  puttsLabel: { fontSize: 12, fontFamily: FONTS.sans },
  chips: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 6, flexShrink: 1 },
  chip: {
    minHeight: TAP,
    minWidth: TAP,
    borderRadius: TAP / 2,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 6,
  },
  chipText: { fontSize: 14, fontFamily: FONTS.sansSemiBold },
  chipStepper: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    borderRadius: TAP / 2,
    paddingHorizontal: 2,
  },
  chipStep: { width: TAP, height: TAP, alignItems: 'center', justifyContent: 'center' },
  dimmed: { opacity: 0.4 },
  allScored: { fontSize: 14, fontFamily: FONTS.sans, textAlign: 'center', paddingVertical: 8 },
  nextHole: { minHeight: 52, borderRadius: PILL, alignItems: 'center', justifyContent: 'center', marginTop: 4 },
  nextHoleText: { fontSize: 16, fontFamily: FONTS.sansSemiBold, textAlign: 'center' },
  countdown: { gap: 8 },
  countdownText: { fontSize: 16, fontFamily: FONTS.sansSemiBold, textAlign: 'center', paddingTop: 4 },
  countdownTrack: { height: 4, borderRadius: 2, overflow: 'hidden' },
  countdownBar: { height: 4, borderRadius: 2 },
  stay: { minHeight: 52, borderRadius: PILL, alignItems: 'center', justifyContent: 'center' },
  stayText: { fontSize: 16, fontFamily: FONTS.sansSemiBold, textAlign: 'center' },
});
