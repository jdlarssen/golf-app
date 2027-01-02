// native/app/src/components/create/FormatStep.tsx
// Native N6a (#1854, #2753), #3097 PR 3: steg 2, «Hva skal dere spille?», som
// nettets steg 2 (`FormatGrid`, `FormatQuestions` og telleren i `GameWizard`).
//
// **Kompis-runden har et antall.** «Dere er − 4 + spillere» står øverst, og
// lista viser bare formatene som går opp med antallet: det første som passer
// som et stort kort («Anbefalt for 4 spillere»), tre til under, og resten bak
// «Se alle N som passer». Rekkefølgen er katalogens (`fetchFormatCatalog`),
// og delingen er nettets (`splitFormatsForCount`). «Usikker? To spørsmål» gir
// forslaget fra `recommendFormatForCount`, samme regel som på /spillformater.
//
// **Klubbturneringen har ikke antall.** Da står alle formatene som rader under
// «Vanligst» og «Flere muligheter», som på nettet.
//
// **Et valgt format blir én sammenfoldet linje** (`FoldLine`, som steg 3 og 4) i
// kortet «Spillform», og formatets eget oppsett (`setup`) står rett under, så
// «Neste» er i nærheten. Et trykk på linja åpner lista på stedet. Lista er
// kompakte rader (nettets rader, 60 pt), og «Usikker? To spørsmål» er en egen
// sammenfoldet linje over lista (#3097 tillegg 5).
//
// Feilet hentingen, vises den ærlige noten, aldri en tom liste. «Ingen formater
// er aktive» og «vi fikk ikke sjekket» er to forskjellige svar (#1832).
import { useState, type ReactNode } from 'react';
import { ActivityIndicator, StyleSheet, Text, View } from 'react-native';
import { resolveFormatContentKey } from '../../../../../lib/games/formatLabel';
import { knockoutFitsCount, playerCountChoices, type KnockoutPlayers } from '../../../../../lib/knockout/playerCounts';
import { KNOCKOUT_SIZES } from '../../../../../lib/knockout/setup';
import { formatPlayStyle } from '../../../../../lib/scoring/modes/types';
import {
  recommendFormatForCount,
  GOALS,
  LEVELS,
  type Goal,
  type Level,
} from '../../../../../lib/formats/recommendFormat';
import { splitFormatsForCount } from '../../../../../lib/wizard/formatRecommendation';
import { formatLineup, formatLineupText } from '../../../../../lib/wizard/formatLineup';
import {
  PLAYER_COUNT_MAX,
  PLAYER_COUNT_MIN,
  stepPlayerCount,
} from '../../../../../lib/wizard/playerCount';
import {
  FORMAT_CATALOG_FETCH_NOTE,
  type FormatCatalogEntry,
} from '../../data/formatCatalog';
import { APP_MODE_LABELS, isAppSupportedMode, type AppGameMode } from '../../lib/appFormats';
import { CREATE_ON_WEB_LABEL, CREATE_ON_WEB_PATH } from '../../lib/createGameCopy';
import {
  FORMAT_CARD_TEXT,
  FORMAT_GRID_TEXT,
  HELPER_TEXT,
  HELPER_WHY,
  lineupTranslator,
  metaLineText,
  PLAYER_COUNT_TEXT,
} from '../../lib/formatPickCopy';
import { formatGuideFor } from '../../lib/formatGuideCopy';
import { PLAYER_COUNT_CHOICE, wrongCountText } from '../../lib/knockoutSetupCopy';
import { FORMAT_LINE_TEXT, questionsValueText } from '../../lib/formatStepCopy';
import { CTA_TEXT_CAP, DISC_TEXT_CAP, FONTS, PILL, TITLE_TEXT_CAP, fraunces, interLine, TAP, useTheme } from '../../theme';
import { useStackedText } from '../../lib/useStackedText';
import { useWrappingRow } from '../LineText';
import { ChevronIcon } from '../icons/Icons';
import { Tap } from '../Tap';
import { WebLinkButton } from '../WebLinkButton';
import { FoldLine } from './FoldLine';
import { linkTarget } from './primitives';
import { LineupFigure } from './LineupFigure';
import { SettingsSheet } from './SettingsSheet';

/** Kickeren inni kortet: 12 pt halvfet og dempet, som kickerne mellom kortene. */
function SubKicker({ children }: { children: string }) {
  const { colors } = useTheme();
  return <Text style={[styles.subKicker, { color: colors.muted }]}>{children}</Text>;
}

type KnockoutChoice = {
  choices: readonly KnockoutPlayers[];
  players: KnockoutPlayers;
  onPlayers: (players: KnockoutPlayers) => void;
  /** Hentingen av størrelsene feilet. Trykket henter dem på nytt. */
  onRetrySizes?: (() => void) | null;
};
const FOUR_ONLY: KnockoutChoice = { choices: playerCountChoices([]), players: 4, onPlayers: () => {} };

export function FormatStep({
  entries,
  failed,
  selected,
  onSelect,
  onRetry,
  beforeList,
  playerCount,
  onPlayerCount,
  teamSize,
  knockout = FOUR_ONLY,
  setup,
}: {
  /** `null` mens hentingen pågår. */
  entries: FormatCatalogEntry[] | null;
  failed: boolean;
  selected: AppGameMode | null;
  onSelect: (mode: AppGameMode) => void;
  onRetry: () => void;
  /** Over telleren og lista: klubbvalget i en klubbturnering (#2753). */
  beforeList?: ReactNode;
  /** Kompis-antallet, eller `null` (klubbturneringen har ikke teller). */
  playerCount: number | null;
  onPlayerCount: (count: number) => void;
  /** Lagstørrelsen formatet står på, for forklaringen bak «Reglene» (4BBB). */
  teamSize: number;
  /**
   * #3199: hvor mange et Sluttspill kan ha, og størrelsen arrangøren valgte. Med
   * bare fire å velge mellom står ikke spørsmålet.
   */
  knockout?: KnockoutChoice;
  /** Formatets eget oppsett, under det valgte formatet. */
  setup: ReactNode;
}) {
  const { colors, ui } = useTheme();
  const stacked = useStackedText();
  // Visningsvalg, som på nettet: et format som alt er valgt når steget
  // monteres (tilbake fra steg 3), står som én linje.
  const [folded, setFolded] = useState(selected !== null);
  const [prevSelected, setPrevSelected] = useState(selected);
  if (prevSelected !== selected) {
    setPrevSelected(selected);
    // Antallet tok bort formatet (skjermen nullstiller det): lista åpnes igjen.
    if (selected === null) setFolded(false);
  }
  // «Se alle» gjelder antallet den ble trykket på; et nytt antall er et nytt forslag.
  const [expandedFor, setExpandedFor] = useState<number | null>(null);
  const [level, setLevel] = useState<Level | null>(null);
  const [goal, setGoal] = useState<Goal | null>(null);
  const [rulesFor, setRulesFor] = useState<AppGameMode | null>(null);

  const withCount = playerCount !== null;
  const suggestion =
    withCount && level !== null && goal !== null
      ? recommendFormatForCount({ count: playerCount, level, goal })
      : null;
  const expanded = withCount && expandedFor === playerCount;
  const split = splitFormatsForCount(
    entries ?? [],
    playerCount ?? undefined,
    expanded ? undefined : (selected ?? undefined),
    suggestion?.mode,
    knockoutFitsCount(knockout.choices),
  );
  // Forslaget kan være skjult i katalogen; da står kortet som vanlig anbefaling.
  const shown = suggestion !== null && split.recommended?.slug === suggestion.mode ? suggestion : null;

  // Tekstene om semifinaler gjelder fire spillere.
  const knockoutPlayers = selected === 'mini_cup' ? knockout.players : playerCount;
  const isTwoRounds = (mode: AppGameMode) =>
    mode === 'mini_cup' && knockout.choices.some((choice) => choice !== 4 && choice === knockoutPlayers);
  const lineOf = (mode: AppGameMode) => (isTwoRounds(mode) ? PLAYER_COUNT_CHOICE.line : FORMAT_CARD_TEXT[mode].line);
  const pitchOf = (mode: AppGameMode) => (isTwoRounds(mode) ? PLAYER_COUNT_CHOICE.pitch : FORMAT_CARD_TEXT[mode].pitch);

  const choose = (mode: AppGameMode) => {
    onSelect(mode);
    setFolded(true);
  };
  // Formatet er valgt og lista er lukket: linja står som en verdi med én setning under.
  const chosen = folded && selected !== null;

  // Uten størrelsene står ikke Sluttspill i den åpne lista for åtte og seksten.
  const missingSize =
    !chosen && entries?.some(({ slug }) => slug === 'mini_cup')
      ? KNOCKOUT_SIZES.find((size) => size === playerCount && !knockout.choices.includes(size))
      : undefined;

  const rulesButton = (mode: AppGameMode, size: 'card' | 'row') => (
    <Tap
      testID={`create-format-rules-${mode}`}
      accessibilityRole="button"
      accessibilityLabel={FORMAT_GRID_TEXT.rulesAriaLabel(APP_MODE_LABELS[mode])}
      onPress={() => setRulesFor(mode)}
      style={[
        styles.pill,
        size === 'card' ? styles.pillCard : styles.pillRow,
        size === 'row' && stacked && styles.pillBelow,
        { borderColor: colors.border, backgroundColor: colors.surface },
      ]}
    >
      <Text style={[size === 'card' ? styles.pillCardText : styles.pillRowText, { color: colors.primary }]}>
        {FORMAT_GRID_TEXT.rules}
      </Text>
    </Tap>
  );

  const row = (entry: FormatCatalogEntry, divider: boolean) => {
    const active = entry.slug === selected;
    return (
      <View
        key={entry.slug}
        style={[
          styles.row,
          stacked && styles.below,
          divider && !active && { borderBottomWidth: 1, borderBottomColor: colors.divider },
          active && [styles.rowActive, { borderColor: colors.primary }],
        ]}
      >
        <Tap
          testID={`create-format-${entry.slug}`}
          accessibilityRole="radio"
          accessibilityState={{ selected: active, checked: active }}
          accessibilityLabel={`${entry.label}, ${lineOf(entry.slug)}`}
          onPress={() => choose(entry.slug)}
          style={[styles.rowTap, stacked ? null : styles.beside]}
        >
          <View style={styles.grow}>
            <Text style={[styles.rowName, { color: colors.text }]}>{entry.label}</Text>
            <Text style={[styles.rowLine, { color: colors.muted }]}>{lineOf(entry.slug)}</Text>
          </View>
          {active ? null : <ChevronIcon direction="right" color={colors.primary} size={18} strokeWidth={2} />}
        </Tap>
        {active ? rulesButton(entry.slug, 'row') : null}
      </View>
    );
  };

  const rowCard = (children: ReactNode) => (
    <View style={[styles.rowCard, { backgroundColor: colors.surface, borderColor: colors.border }]}>
      {children}
    </View>
  );

  const recommendedCard = (entry: FormatCatalogEntry, count: number) => {
    const active = entry.slug === selected;
    const shape = formatLineup(entry.slug, count);
    const lineup = formatLineupText(lineupTranslator, shape);
    let note: string | null = null;
    if (shown?.isFallback) {
      note = goal === 'team' ? FORMAT_GRID_TEXT.noTeamFormat(count) : FORMAT_GRID_TEXT.noStakesFormat(count);
    } else if (shown?.displaced && isAppSupportedMode(shown.displaced)) {
      // Antallet tok bort forslaget (best ball med 7). Et format appen ikke har,
      // har ikke noe navn her, og da står ikke linja.
      note = FORMAT_GRID_TEXT.notWithCount(APP_MODE_LABELS[shown.displaced], count);
    }
    const pitch = shown ? (HELPER_WHY[entry.slug] ?? pitchOf(entry.slug)) : pitchOf(entry.slug);
    return (
      <View
        testID="create-format-recommended"
        style={[styles.bigCard, { backgroundColor: colors.surface, borderColor: colors.primary }]}
      >
        {/* Navnet og linja til venstre, prikkfiguren til høyre (nettets kort). */}
        <View style={[styles.bigHead, stacked && styles.below]}>
          <View style={stacked ? null : styles.grow}>
            <Text maxFontSizeMultiplier={TITLE_TEXT_CAP} style={[styles.bigName, { color: colors.text }]} accessibilityLiveRegion="polite">
              {entry.label}
            </Text>
            <Text style={[styles.meta, { color: colors.muted }]} testID="create-format-recommended-meta">
              {metaLineText(formatPlayStyle(entry.slug), lineup)}
            </Text>
          </View>
          <LineupFigure lineup={shape} />
        </View>
        {note ? (
          <Text style={[styles.meta, { color: colors.muted }]} testID="create-format-recommended-note">
            {note}
          </Text>
        ) : null}
        <Text style={[styles.pitch, { color: colors.text }]}>{pitch}</Text>
        <View style={[styles.bigButtons, stacked && styles.below]}>
          <Tap
            testID={`create-format-${entry.slug}`}
            accessibilityRole="radio"
            accessibilityState={{ selected: active, checked: active }}
            onPress={() => choose(entry.slug)}
            style={[styles.chooseButton, stacked ? styles.chooseAir : styles.beside, { backgroundColor: colors.primary }]}
          >
            <Text maxFontSizeMultiplier={CTA_TEXT_CAP} style={[styles.chooseText, { color: colors.onPrimary }]}>
              {active ? FORMAT_GRID_TEXT.chosen : FORMAT_CARD_TEXT[entry.slug].choose}
            </Text>
          </Tap>
          {rulesButton(entry.slug, 'card')}
        </View>
      </View>
    );
  };

  const list = () => {
    if (entries === null) return null;
    const visible = withCount
      ? [...(split.recommended ? [split.recommended] : []), ...split.others, ...(expanded ? split.rest : [])]
      : split.rest;
    if (entries.length > 0 && visible.length === 0) {
      return (
        <Text style={[ui.muted, styles.empty]} testID="create-format-none-fit">
          {FORMAT_GRID_TEXT.emptyState}
        </Text>
      );
    }
    if (withCount && split.recommended) {
      const rows = visible.slice(1);
      const showLink = !expanded && split.rest.length > 0;
      return (
        <>
          <SubKicker>{shown ? HELPER_TEXT.resultKicker : FORMAT_GRID_TEXT.recommendedFor(playerCount)}</SubKicker>
          {recommendedCard(split.recommended, playerCount)}
          {split.others.length > 0 ? <SubKicker>{FORMAT_GRID_TEXT.others}</SubKicker> : null}
          {rows.length > 0 || showLink
            ? rowCard(
                <>
                  {rows.map((entry, i) => row(entry, showLink || i < rows.length - 1))}
                  {showLink ? (
                    <Tap
                      testID="create-format-see-all"
                      accessibilityRole="button"
                      onPress={() => setExpandedFor(playerCount)}
                      style={styles.seeAll}
                    >
                      <Text style={[styles.seeAllText, { color: colors.primary }]}>
                        {FORMAT_GRID_TEXT.seeAll(split.fittingCount)}
                      </Text>
                    </Tap>
                  ) : null}
                </>,
              )
            : null}
        </>
      );
    }
    const primary = visible.filter((e) => e.isPrimary);
    const secondary = visible.filter((e) => !e.isPrimary);
    const headers = primary.length > 0 && secondary.length > 0;
    return [
      { key: 'primary', label: FORMAT_GRID_TEXT.groupPrimary, items: primary },
      { key: 'secondary', label: FORMAT_GRID_TEXT.groupSecondary, items: secondary },
    ]
      .filter((group) => group.items.length > 0)
      .map((group) => (
        <View key={group.key} style={headers ? undefined : styles.groupTop}>
          {headers ? <SubKicker>{group.label}</SubKicker> : null}
          {rowCard(group.items.map((entry, i) => row(entry, i < group.items.length - 1)))}
        </View>
      ));
  };

  const guide = rulesFor ? formatGuideFor(resolveFormatContentKey(rulesFor, teamSize)) : null;

  return (
    <View testID="create-step-format">
      {beforeList}

      {failed ? (
        <View style={ui.banner}>
          <Text style={ui.error} testID="create-format-error">
            {FORMAT_CATALOG_FETCH_NOTE}
          </Text>
          {/* #2928: en ekte knapp. Den usynlige utvidelsen gir 44 pt i høyden
              uten å flytte noe; over står bare feilteksten. */}
          <Tap
            onPress={onRetry}
            hitSlop={linkTarget().hitSlop}
            testID="create-format-retry"
            accessibilityRole="button"
          >
            <Text style={ui.linkText}>Prøv igjen</Text>
          </Tap>
        </View>
      ) : null}

      {entries === null && !failed ? (
        <View style={ui.banner}>
          <ActivityIndicator color={colors.primary} testID="create-format-loading" />
          <Text style={ui.muted}>Henter formatene …</Text>
        </View>
      ) : null}

      {entries !== null && entries.length === 0 ? (
        <>
          <Text style={ui.body} testID="create-format-empty">
            Ingen formater er slått på akkurat nå. Opprett spillet på nettsiden.
          </Text>
          {/* #1891: uten knapp var dette veiviserens blindvei — ingen formater
              å velge, og ingen vei videre. Webbens `/opprett-spill` er den
              åpne veiviseren, ikke Sekretariatet. */}
          <WebLinkButton
            label={CREATE_ON_WEB_LABEL}
            path={CREATE_ON_WEB_PATH}
            testID="create-format-empty-link"
          />
        </>
      ) : null}

      {withCount ? <PlayerCount count={playerCount} onChange={onPlayerCount} /> : null}

      {entries !== null && entries.length > 0 ? (
        <View style={[ui.banner, styles.panel]} testID="create-format-card">
          {/* Spørsmålene hører til lista: de står bare mens lista står åpen. */}
          {withCount && !folded ? (
            <Questions level={level} goal={goal} onLevel={setLevel} onGoal={setGoal} />
          ) : null}
          <View testID={chosen ? 'create-format-chosen' : undefined}>
            <FoldLine
              label={FORMAT_LINE_TEXT.label}
              testID="create-format-change"
              valueTestID="create-format-value"
              valueText={selected !== null ? APP_MODE_LABELS[selected] : FORMAT_GRID_TEXT.legend}
              placeholder={selected === null}
              accessibilityLabel={
                selected !== null ? FORMAT_GRID_TEXT.changeAriaLabel(APP_MODE_LABELS[selected]) : undefined
              }
              lead={
                selected !== null ? (
                  <View
                    style={[styles.check, { backgroundColor: colors.primary }]}
                    accessible
                    accessibilityLabel={FORMAT_GRID_TEXT.chosen}
                  >
                    <Text maxFontSizeMultiplier={DISC_TEXT_CAP} style={[styles.checkGlyph, { color: colors.onPrimary }]}>✓</Text>
                  </View>
                ) : undefined
              }
              open={!folded}
              onToggle={() => setFolded((current) => !current)}
            >
              <View accessibilityRole="radiogroup" accessibilityLabel={FORMAT_GRID_TEXT.legend} style={styles.list}>
                {list()}
              </View>
            </FoldLine>
            {chosen && selected !== null ? (
              <Text style={[styles.rowLine, styles.chosenLine, { color: colors.muted }]}>
                {lineOf(selected)}
              </Text>
            ) : null}
          </View>
          {chosen && selected === 'mini_cup' && playerCount !== null && knockout.choices.length > 1 ? (
            <KnockoutPlayersChoice {...knockout} count={playerCount} />
          ) : null}
          {knockout.onRetrySizes && ((chosen && selected === 'mini_cup') || missingSize !== undefined) ? (
            <View style={ui.banner}>
              <Text style={ui.error} testID="create-knockout-sizes-failed">
                {missingSize === undefined ? PLAYER_COUNT_CHOICE.sizesFailed : PLAYER_COUNT_CHOICE.sizeFailed(missingSize)}
              </Text>
              <Tap
                onPress={knockout.onRetrySizes}
                hitSlop={linkTarget().hitSlop}
                testID="create-knockout-sizes-retry"
                accessibilityRole="button"
              >
                <Text style={ui.linkText}>Prøv igjen</Text>
              </Tap>
            </View>
          ) : null}
        </View>
      ) : null}

      {selected !== null ? setup : null}

      {rulesFor !== null && guide !== null ? (
        <SettingsSheet
          open
          title={APP_MODE_LABELS[rulesFor]}
          onClose={() => setRulesFor(null)}
          testID="create-format-rules-sheet"
        >
          <View style={styles.guide}>
            <Text style={ui.body}>{guide.summary}</Text>
            {[
              ...guide.points,
              ...(rulesFor === 'mini_cup' ? knockout.choices.flatMap((n) => (n === 4 ? [] : PLAYER_COUNT_CHOICE.rules[n])) : []),
            ].map((point) => (
              <View key={point} style={styles.point}>
                <View
                  style={[styles.dot, { backgroundColor: colors.primary }]}
                  accessibilityElementsHidden
                  importantForAccessibility="no-hide-descendants"
                />
                <Text style={[ui.body, styles.grow]}>{point}</Text>
              </View>
            ))}
          </View>
        </SettingsSheet>
      ) : null}
    </View>
  );
}

/** «Antall spillere» (#3199). Telleren over kan stå på et annet tall, og da sier linja det. */
function KnockoutPlayersChoice({ choices, players, onPlayers, count }: Omit<KnockoutChoice, 'onRetrySizes'> & { count: number }) {
  const { colors } = useTheme();
  const wrong = wrongCountText(players, count);
  return (
    <View testID="create-knockout-players">
      <Text style={[styles.legend, styles.playersLegend, { color: colors.text }]}>{PLAYER_COUNT_CHOICE.label}</Text>
      <View style={styles.answers} accessibilityRole="radiogroup" accessibilityLabel={PLAYER_COUNT_CHOICE.label}>
        {choices.map((choice) => {
          const on = choice === players;
          return (
            <Tap
              key={choice}
              testID={`create-knockout-players-${choice}`}
              accessibilityRole="radio"
              accessibilityState={{ selected: on, checked: on }}
              onPress={() => onPlayers(choice)}
              style={[
                styles.playersPill,
                on
                  ? { backgroundColor: colors.chosenFill, borderColor: colors.primary, borderWidth: 1.5 }
                  : { backgroundColor: colors.bg, borderColor: colors.border },
              ]}
            >
              <Text style={[styles.playersText, on && styles.playersOn, { color: colors.text }]}>{choice}</Text>
            </Tap>
          );
        })}
      </View>
      {wrong ? (
        <Text style={[styles.playersHint, styles.playersOn, { color: colors.danger }]} accessibilityLiveRegion="polite" testID="create-knockout-wrong-count">
          {wrong}
        </Text>
      ) : null}
      <Text style={[styles.playersHint, { color: colors.muted }]}>{PLAYER_COUNT_CHOICE.hints[players]}</Text>
    </View>
  );
}

/** «Dere er − 4 + spillere» (nettets `PlayerCountPicker`). */
function PlayerCount({ count, onChange }: { count: number; onChange: (count: number) => void }) {
  const { colors } = useTheme();
  const wrap = useWrappingRow();
  const round = (delta: -1 | 1) => {
    const disabled = delta < 0 ? count <= PLAYER_COUNT_MIN : count >= PLAYER_COUNT_MAX;
    return (
      <Tap
        testID={delta < 0 ? 'create-count-less' : 'create-count-more'}
        accessibilityRole="button"
        accessibilityLabel={delta < 0 ? PLAYER_COUNT_TEXT.lessAriaLabel : PLAYER_COUNT_TEXT.moreAriaLabel}
        accessibilityState={{ disabled }}
        disabled={disabled}
        onPress={() => onChange(stepPlayerCount(count, delta))}
        style={[
          styles.round,
          { borderColor: colors.border, backgroundColor: colors.surface },
          disabled && styles.dimmed,
        ]}
      >
        <Text maxFontSizeMultiplier={DISC_TEXT_CAP} style={[styles.roundGlyph, { color: colors.text }]}>{delta < 0 ? '−' : '+'}</Text>
      </Tap>
    );
  };
  return (
    <View style={[styles.count, wrap.row]} accessibilityLabel={PLAYER_COUNT_TEXT.legend} testID="create-count">
      <Text style={[styles.countWord, { color: colors.muted }]}>{PLAYER_COUNT_TEXT.prefix}</Text>
      <View style={styles.stepper}>
        {round(-1)}
        <Text
          style={[styles.countValue, { color: colors.text }]}
          accessibilityLabel={PLAYER_COUNT_TEXT.countAriaLabel(count)}
          accessibilityLiveRegion="polite"
          testID="create-count-value"
        >
          {count}
        </Text>
        {round(1)}
      </View>
      <Text
        style={[styles.countWord, { color: colors.muted }]}
        accessibilityElementsHidden
        importantForAccessibility="no"
      >
        {PLAYER_COUNT_TEXT.suffix(count)}
      </Text>
    </View>
  );
}

/**
 * «Usikker? To spørsmål» (nettets `FormatQuestions`) som en sammenfoldet linje
 * over lista. Verdien er svarene; et trykk åpner de to spørsmålene. Svarene er
 * bare visning.
 */
function Questions({
  level,
  goal,
  onLevel,
  onGoal,
}: {
  level: Level | null;
  goal: Goal | null;
  onLevel: (level: Level) => void;
  onGoal: (goal: Goal) => void;
}) {
  const [open, setOpen] = useState(false);
  return (
    <View testID="create-format-questions">
      <FoldLine
        label={FORMAT_GRID_TEXT.questionsKicker}
        testID="create-format-questions-line"
        valueTestID="create-format-questions-value"
        valueText={questionsValueText(level, goal)}
        placeholder={level === null && goal === null}
        open={open}
        onToggle={() => setOpen((current) => !current)}
      >
        <View style={styles.questions}>
          <Answers
            legend={HELPER_TEXT.levelLegend}
            options={LEVELS}
            labels={HELPER_TEXT.levels}
            value={level}
            onChange={onLevel}
            testIdPrefix="create-format-level"
          />
          <Answers
            legend={HELPER_TEXT.goalLegend}
            options={GOALS}
            labels={HELPER_TEXT.goals}
            value={goal}
            onChange={onGoal}
            testIdPrefix="create-format-goal"
          />
        </View>
      </FoldLine>
    </View>
  );
}

function Answers<T extends string>({
  legend,
  options,
  labels,
  value,
  onChange,
  testIdPrefix,
}: {
  legend: string;
  options: readonly T[];
  labels: Record<T, string>;
  value: T | null;
  onChange: (value: T) => void;
  testIdPrefix: string;
}) {
  const { colors } = useTheme();
  const stacked = useStackedText();
  return (
    <View style={styles.answersBlock}>
      <Text style={[styles.legend, { color: colors.text }]}>{legend}</Text>
      <View style={[styles.answers, stacked && styles.below]} accessibilityRole="radiogroup" accessibilityLabel={legend}>
        {options.map((option) => {
          const active = option === value;
          return (
            <Tap
              key={option}
              testID={`${testIdPrefix}-${option}`}
              accessibilityRole="radio"
              accessibilityState={{ selected: active, checked: active }}
              onPress={() => onChange(option)}
              style={[
                styles.answer,
                stacked ? null : styles.beside,
                active
                  ? { backgroundColor: colors.primarySoft, borderColor: colors.primary }
                  : { backgroundColor: colors.bg, borderColor: colors.border },
              ]}
            >
              {/* Samme størrelse valgt og ikke valgt: bare farge og vekt skifter. */}
              <Text
                maxFontSizeMultiplier={CTA_TEXT_CAP}
                numberOfLines={stacked ? undefined : 1}
                adjustsFontSizeToFit={!stacked}
                minimumFontScale={stacked ? undefined : 0.85}
                style={[
                  styles.answerText,
                  stacked && styles.answerWraps,
                  { color: colors.text, fontFamily: active ? FONTS.sansSemiBold : FONTS.sansMedium },
                ]}
              >
                {labels[option]}
              </Text>
            </Tap>
          );
        })}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  grow: { flex: 1, minWidth: 0 },
  // Med vanlig skrift deler knappen raden med «Reglene». Med stor skrift står de under hverandre:
  // på en rad tok «Reglene» hele bredden (#3044).
  beside: { flex: 1 },
  below: { flexDirection: 'column', alignItems: 'stretch' },
  dimmed: { opacity: 0.4 },
  empty: { marginTop: 4 },
  groupTop: { marginTop: 4 },
  // Samme kort som steg 3 og 4: 16 fra kanten (trinnet har 20), 14 inni, 14 mellom linjene.
  panel: { marginTop: 12, marginHorizontal: -4, gap: 14 },
  // Innholdet i den åpne linja: åtte mellom delene, som `FoldLine`s innhold ellers.
  list: { gap: 8 },
  subKicker: { ...interLine(12, 16), fontFamily: FONTS.sansSemiBold, marginTop: 4 },
  // Telleren: 10 pt over, «Dere er» og ordet i 14 pt dempet, tallet i Fraunces 24.
  count: { flexDirection: 'row', alignItems: 'center', gap: 10, marginTop: 10 },
  stepper: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  countWord: { ...interLine(14, 17), fontFamily: FONTS.sans },
  countValue: { ...fraunces(600, 24), minWidth: 20, textAlign: 'center', fontVariant: ['tabular-nums'] },
  round: { width: TAP, height: TAP, borderRadius: 999, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
  roundGlyph: { ...interLine(20, 22), fontFamily: FONTS.sans },
  // Det anbefalte formatet, øverst i lista: 2 pt ramme, 14 i hjørnene, 12 inni og 8 mellom.
  bigCard: { borderWidth: 2, borderRadius: 14, padding: 12, gap: 8 },
  bigHead: { flexDirection: 'row', alignItems: 'flex-start', justifyContent: 'space-between', gap: 12 },
  bigName: { ...fraunces(600, 22, 27, { multiline: true }) },
  meta: { ...interLine(13, 17, { multiline: true }), fontFamily: FONTS.sans, marginTop: 2 },
  pitch: { ...interLine(14, 20, { multiline: true }), fontFamily: FONTS.sans },
  bigButtons: { flexDirection: 'row', gap: 8 },
  chooseButton: { minHeight: TAP, paddingVertical: 8, borderRadius: PILL, alignItems: 'center', justifyContent: 'center' },
  chooseAir: { paddingHorizontal: 16 },
  chooseText: { ...interLine(15, 18), fontFamily: FONTS.sansSemiBold, textAlign: 'center' },
  pill: { borderWidth: 1, borderRadius: PILL, alignItems: 'center', justifyContent: 'center' },
  pillCard: { minHeight: TAP, paddingVertical: 8, paddingHorizontal: 16 },
  pillCardText: { ...interLine(14, 17), fontFamily: FONTS.sansSemiBold, textAlign: 'center' },
  pillRow: { minHeight: TAP, paddingVertical: 8, paddingHorizontal: 14 },
  pillBelow: { alignSelf: 'flex-start', marginLeft: 14, marginBottom: 10 },
  pillRowText: { ...interLine(13, 16), fontFamily: FONTS.sansSemiBold },
  // Lista: ett kort med rader på 60 pt, 12 i hjørnene (kortet rundt har 16).
  rowCard: { borderWidth: 1, borderRadius: 12, overflow: 'hidden' },
  row: { minHeight: 60, flexDirection: 'row', alignItems: 'center' },
  // Den valgte raden: 2 pt skoggrønn ramme med runde hjørner, på kortets farge.
  rowActive: { borderWidth: 2, borderRadius: 12, paddingRight: 12 },
  rowTap: { minHeight: 60, flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 10, paddingHorizontal: 14 },
  rowName: { ...interLine(15, 18), fontFamily: FONTS.sansSemiBold },
  rowLine: { ...interLine(12, 15, { multiline: true }), fontFamily: FONTS.sans },
  // Setningen under den lukkede linja, i linje med verdien (14 inni feltet).
  chosenLine: { marginTop: 6, paddingHorizontal: 2 },
  seeAll: { minHeight: 52, alignItems: 'center', justifyContent: 'center' },
  seeAllText: { ...interLine(14, 17), fontFamily: FONTS.sansSemiBold },
  // Spørsmålene i den åpne linja: ti mellom dem.
  questions: { gap: 10 },
  answersBlock: { gap: 8 },
  legend: { ...interLine(14, 17), fontFamily: FONTS.sansSemiBold },
  answers: { flexDirection: 'row', gap: 8 },
  // Pillene som `SegmentedControl`: 44 høye, 1 pt ramme valgt og ikke valgt.
  answer: { minHeight: TAP, paddingVertical: 8, borderRadius: PILL, borderWidth: 1, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 6 },
  answerText: { ...interLine(15, 18) },
  answerWraps: { textAlign: 'center' },
  playersLegend: { marginBottom: 6 },
  playersPill: { flex: 1, minHeight: 48, borderRadius: PILL, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
  playersText: { ...interLine(16, 20), fontFamily: FONTS.sansMedium, fontVariant: ['tabular-nums'], textAlign: 'center' },
  playersOn: { fontFamily: FONTS.sansSemiBold },
  playersHint: { ...interLine(13, 18, { multiline: true }), fontFamily: FONTS.sans, marginTop: 6 },
  // ✓ i en sirkel på 24, foran navnet på den lukkede linja.
  check: { width: 24, height: 24, borderRadius: 999, alignItems: 'center', justifyContent: 'center' },
  checkGlyph: { ...interLine(13, 16), fontFamily: FONTS.sansSemiBold },
  guide: { gap: 8, paddingBottom: 8 },
  point: { flexDirection: 'row', alignItems: 'flex-start', gap: 10 },
  dot: { width: 6, height: 6, borderRadius: 3, marginTop: 9 },
});
