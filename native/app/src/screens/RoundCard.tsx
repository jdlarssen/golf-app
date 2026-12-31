// #3113: kortet til hver spiller i en avsluttet runde — fra «Scorekort» på
// rundesiden og fra raden på tavla.
//
// Øverst en rad med navn (ditt eget kort først), og under det valgte kortet,
// bare til lesing. Kortet er tegnet som Vinterliga-kortet (`ReadOnlyCard`), og
// tallene er regnet som spillerens eget kort (`playerCardFor`), så kortet til
// Kari sier det samme som Kari så på sitt eget.
//
// Slagene er de lokale, seedet fra serveren når skjermen åpnes, som «Hull for
// hull». Etter at runden er avsluttet gir RLS deltakerne og admin alle slag i
// spillet, så appen leser med seerens egen sesjon. Porten (`roundCardBlock`) er
// den samme som rundesiden og tavla spør. En admin som ikke spiller (#3042
// K16-4), ser et hjul til adminsvaret er kjent, og så kortene.
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { ActivityIndicator, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { gridAtPlayingHandicap, playingHandicapAt } from '../../../../lib/scorecard/netPercent';
import { showsNetTotal } from '../../../../lib/scorecard/netTotal';
import { GameLoadFailed } from '../components/GameLoadFailed';
import { kickerHeader } from '../components/KickerHeader';
import { NetPercentSlider } from '../components/scorecard/NetPercentSlider';
import { ReadOnlyCard } from '../components/scorecard/ReadOnlyCard';
import { Tap } from '../components/Tap';
import { seedGameScores } from '../data/seedScores';
import { effectiveTee } from '../lib/effectiveTee';
import { NET_PERCENT_TEXT, netLabel } from '../lib/netPercentCopy';
import { playerCardFor, type CardNetPercent, type PlayerCard } from '../lib/playerCard';
import {
  roundCardAwaitsAdmin,
  roundCardBlock,
  roundCardChoices,
  roundCardStart,
  type RoundCardBlock,
  type RoundCardChoice,
} from '../lib/roundCardChoices';
import { ROUND_CARD_TEXT, roundCardHeading, roundCardResultLine, roundCardSubtitle } from '../lib/roundCardCopy';
import { SEED_FAILED_TEXT } from '../lib/seedCopy';
import { scoresGameId } from '../lib/segmentRound';
import { useGameBundle, useLocalScores, useTeamScores } from '../lib/useGameData';
import { useIsAdmin } from '../lib/useIsAdmin';
import type { ScreenProps } from '../navigation';
import { useSession } from '../session';
import { FONTS, TAP, interLine, useTheme } from '../theme';
import { LineText } from '../components/LineText';

const BLOCK_TEXT: Record<RoundCardBlock, string> = {
  'not-finished': ROUND_CARD_TEXT.notFinished,
  'not-player': ROUND_CARD_TEXT.notPlayer,
  unsupported: ROUND_CARD_TEXT.unsupported,
};

export function RoundCard({ route, navigation }: ScreenProps<'RoundCard'>) {
  const { colors, ui } = useTheme();
  const insets = useSafeAreaInsets();
  const { userId } = useSession();
  const { gameId, userId: openedFor } = route.params;
  const { bundle, loading, refresh, notFound } = useGameBundle(gameId);
  const scoresId = bundle ? scoresGameId(bundle.game) : gameId;
  const { scores: localScores, reload } = useLocalScores(scoresId);
  // #2067: hullene en trukket kaptein førte, teller for laget, som på eget kort.
  const scores = useTeamScores(localScores, bundle);
  // Står du ikke i spillet, avgjør adminsvaret om kortene vises. Til det er
  // kjent står hjulet, så «Bare spillerne …» aldri blinker for en admin.
  const awaitsAdmin = bundle != null && roundCardAwaitsAdmin(bundle, userId);
  const isAdmin = useIsAdmin(userId, awaitsAdmin);
  // Et bytte i navneraden er lokalt: ingen ny skjerm, så tilbake går rett ut.
  const [chosen, setChosen] = useState<string | null>(null);
  // Hentingen av slagene, som «Hull for hull»: et hjul mens den pågår og ingen
  // slag ligger på telefonen, og en linje når den feilet.
  const [seed, setSeed] = useState<'loading' | 'done' | 'failed'>('loading');
  // #3042 K16-5 (tillegg 2): bryteren for nettoprosent. Skjult som standard;
  // `null` = rundens prosent. Valget står når raden skjules og når en annen
  // brikke velges, men skjermen åpner alltid på rundens prosent.
  const [netOpen, setNetOpen] = useState(false);
  const [netPercent, setNetPercent] = useState<number | null>(null);
  useEffect(() => {
    void seedGameScores(scoresId)
      .then(
        () => 'done' as const,
        () => 'failed' as const,
      )
      .then(async (result) => {
        await reload();
        setSeed(result);
      });
  }, [scoresId, reload]);

  const gameName = bundle?.game.name ?? null;
  useLayoutEffect(() => {
    if (gameName) navigation.setOptions(kickerHeader(gameName, ROUND_CARD_TEXT.screenTitle));
  }, [navigation, gameName]);

  if (!bundle || (seed === 'loading' && scores.length === 0) || (awaitsAdmin && isAdmin === null)) {
    return (
      <View style={ui.centered} testID="round-card-loading">
        {loading || bundle ? (
          <ActivityIndicator color={colors.primary} testID="round-card-spinner" />
        ) : (
          <GameLoadFailed notFound={notFound} onRetry={() => void refresh()} />
        )}
      </View>
    );
  }

  const block = roundCardBlock(bundle, userId, { isAdmin });
  if (block) {
    return (
      <View style={ui.centered} testID="round-card-closed">
        <Text style={ui.muted}>{BLOCK_TEXT[block]}</Text>
      </View>
    );
  }

  const choices = roundCardChoices(bundle, userId);
  const selected =
    choices.find((choice) => choice.ownerId === chosen) ??
    choices.find((choice) => choice.ownerId === roundCardStart(choices, openedFor, userId)) ??
    null;
  const card = selected ? playerCardFor({ bundle, scores, ownerId: selected.ownerId }) : null;
  const points = card?.valueRows.includes('points') ?? false;
  const net = card ? cardAtPercent(card, netPercent) : null;

  return (
    <ScrollView
      style={{ backgroundColor: colors.bg }}
      contentContainerStyle={[styles.scroll, { paddingBottom: 32 + insets.bottom }]}
      testID="round-card-screen"
    >
      {seed === 'failed' ? (
        <Text style={[ui.muted, styles.seedFailed]} testID="round-card-seed-failed">
          {SEED_FAILED_TEXT}
        </Text>
      ) : null}

      <ChoiceRow choices={choices} selectedId={selected?.ownerId ?? null} onChoose={setChosen} />

      {selected && card ? (
        <ReadOnlyCard
          heading={roundCardHeading(selected.name)}
          // #3105: teen til kortets eier, som tallene under er regnet fra.
          subtitle={roundCardSubtitle(bundle.courseName, effectiveTee(bundle, card.owner.player).name)}
          // Resultatlinja er rundens, uansett hva bryteren står på.
          resultLine={roundCardResultLine({ totals: card.grid.totals, points, handicapPart: card.handicapPart })}
          grid={net?.grid ?? card.grid}
          rows={['strokes', ...card.valueRows]}
          showNet={showsNetTotal({ revealActive: card.revealActive }) && card.valueRows.length > 0}
          showPoints={points}
          showVsPar
          strokeDots
          net={
            net
              ? {
                  label: netLabel(net.percent, net.roundPercent),
                  open: netOpen,
                  onToggle: () => setNetOpen((open) => !open),
                  panel: (
                    <NetPanel
                      percent={net.percent}
                      roundPercent={net.roundPercent}
                      onChange={setNetPercent}
                      onBack={() => setNetPercent(null)}
                    />
                  ),
                }
              : null
          }
          showStats
          testID="round-card"
        />
      ) : null}
    </ScrollView>
  );
}

/**
 * Kortet på prosenten bryteren står på. På rundens prosent er det kortet som
 * det er, med de frosne tallene; ellers regnes slagene per hull fra det fulle
 * banehandicapet (`lib/scorecard/netPercent.ts`). `null` uten bryter.
 */
function cardAtPercent(card: PlayerCard, chosen: number | null) {
  const source: CardNetPercent | null = card.netPercent;
  if (!source) return null;
  const percent = chosen ?? source.roundPercent;
  const grid =
    percent === source.roundPercent
      ? card.grid
      : gridAtPlayingHandicap({
          rows: source.rows,
          playingHandicap: playingHandicapAt({
            percent,
            rawCourseHandicap: source.rawCourseHandicap,
            fullCourseHandicap: source.fullCourseHandicap,
            maxStrokes: source.maxStrokes,
          }),
          pointsFn: source.pointsFn,
        });
  return { percent, roundPercent: source.roundPercent, grid };
}

/** Raden under summene: bryteren, prosenten og veien tilbake til rundens. */
function NetPanel({
  percent,
  roundPercent,
  onChange,
  onBack,
}: {
  percent: number;
  roundPercent: number;
  onChange: (percent: number) => void;
  onBack: () => void;
}) {
  const { colors, ui } = useTheme();
  const atRound = percent === roundPercent;
  return (
    <View style={styles.netPanel}>
      <View style={styles.netRow}>
        <View style={styles.netSlider}>
          <NetPercentSlider value={percent} onChange={onChange} testID="net-percent-slider" />
        </View>
        <Text style={[styles.netValue, ui.num, { color: colors.text }]} testID="net-percent-value">
          {percent} %
        </Text>
      </View>
      <Tap
        onPress={onBack}
        disabled={atRound}
        accessibilityRole="button"
        accessibilityState={{ disabled: atRound }}
        style={[styles.netBack, atRound && styles.netBackDisabled]}
        testID="net-percent-back"
      >
        <Text style={[styles.netBackText, { color: colors.primary }]}>{NET_PERCENT_TEXT.back}</Text>
      </Tap>
    </View>
  );
}

/** Luften foran første brikke (`choices`-paddingen). */
const CHOICES_INSET = 20;

/**
 * Navneraden: én linje som ruller sidelengs, med brikker på 44 pt (skissen).
 * `flexGrow: 0`: en vannrett rulle i en voksende rulle tar ellers resten av
 * høyden (#2759). Åpnet tavla kortet til en som står langt ut i raden, ruller
 * raden dit når den tegnes første gang, så den valgte brikken synes.
 */
function ChoiceRow({
  choices,
  selectedId,
  onChoose,
}: {
  choices: readonly RoundCardChoice[];
  selectedId: string | null;
  onChoose: (ownerId: string) => void;
}) {
  const { colors } = useTheme();
  const scrollRef = useRef<ScrollView>(null);
  const placed = useRef(false);
  return (
    <ScrollView
      ref={scrollRef}
      horizontal
      showsHorizontalScrollIndicator={false}
      style={styles.choiceRow}
      contentContainerStyle={styles.choices}
      accessibilityLabel={ROUND_CARD_TEXT.choices}
      testID="round-card-choices"
    >
      {choices.map((choice, index) => {
        const isSelected = choice.ownerId === selectedId;
        return (
          <Tap
            key={choice.ownerId}
            onPress={() => onChoose(choice.ownerId)}
            onLayout={
              isSelected
                ? (event) => {
                    if (placed.current) return;
                    placed.current = true;
                    const { x } = event.nativeEvent.layout;
                    if (index > 0) scrollRef.current?.scrollTo({ x: Math.max(0, x - CHOICES_INSET), animated: false });
                  }
                : undefined
            }
            accessibilityRole="button"
            accessibilityState={{ selected: isSelected }}
            style={[
              styles.chip,
              isSelected
                ? { borderColor: colors.primary, backgroundColor: colors.primarySoft }
                : { borderColor: colors.border, backgroundColor: colors.surface },
            ]}
            testID={`round-card-choice-${choice.ownerId}`}
          >
            <LineText
              style={[styles.chipText, { color: colors.text }, isSelected && styles.chipTextSelected]}
            >
              {choice.label}
            </LineText>
          </Tap>
        );
      })}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  scroll: { flexGrow: 1, paddingTop: 4 },
  seedFailed: { paddingHorizontal: 20, paddingBottom: 8 },
  choiceRow: { flexGrow: 0 },
  choices: { paddingHorizontal: CHOICES_INSET, paddingBottom: 12, gap: 6 },
  chip: {
    minHeight: TAP,
    paddingVertical: 8,
    paddingHorizontal: 12,
    borderRadius: 12,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  chipText: { ...interLine(14, 17), fontFamily: FONTS.sans },
  chipTextSelected: { fontFamily: FONTS.sansSemiBold },
  netPanel: { paddingTop: 6, gap: 2 },
  netRow: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  netSlider: { flex: 1 },
  netValue: { ...interLine(15, 20), fontFamily: FONTS.sansSemiBold, minWidth: 48, textAlign: 'right' },
  netBack: { minHeight: TAP, justifyContent: 'center', alignSelf: 'flex-start' },
  netBackDisabled: { opacity: 0.4 },
  netBackText: { ...interLine(14, 17), fontFamily: FONTS.sansSemiBold },
});
