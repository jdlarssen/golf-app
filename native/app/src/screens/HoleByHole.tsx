// #2255: «Hull for hull» i appen — flisa på spillets side når runden er
// avsluttet.
//
// Webbens side har en egen visning per format. Appen tar dem format for
// format (`lib/holeByHole.ts` sier hvilke), og tegner samme modell som webben
// (`lib/leaderboard/soloScorecard.ts`, `lib/leaderboard/wolfHoles.ts`,
// `lib/leaderboard/ninesHoles.ts`, `lib/leaderboard/roundRobinHoles.ts`,
// `lib/leaderboard/aceyDeuceyHoles.ts`, `lib/leaderboard/bingoBangoBongoHoles.ts`,
// `lib/leaderboard/bestBallHoles.ts`). Nassau tegnes etter appens egen tegning
// B3 (#2755, `lib/leaderboard/nassauHoles.ts`).
// I en blind runde som pågår holdes alt tilbake, som på webben.
//
// Slagene er de lokale, seedet fra serveren når skjermen åpnes. Etter at
// runden er avsluttet gir RLS deltakerne alle slag i spillet, så appen leser
// med spillerens egen sesjon (webben bruker service-role her, #1632).
import { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, ScrollView, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import type { GameStatus } from '../../../../lib/games/status';
import {
  revealState,
  shouldHideNetto,
  type ScoreVisibility,
} from '../../../../lib/games/visibility';
import { AceyDeuceyHoleCardsView } from '../components/holes/AceyDeuceyHoleCardsView';
import { BestBallHoleCardsView } from '../components/holes/BestBallHoleCardsView';
import { BingoBangoBongoHoleCardsView } from '../components/holes/BingoBangoBongoHoleCardsView';
import { NassauHoleCardsView } from '../components/holes/NassauHoleCardsView';
import { NinesHoleCardsView } from '../components/holes/NinesHoleCardsView';
import { RoundRobinHoleCardsView } from '../components/holes/RoundRobinHoleCardsView';
import { SoloScorecardView } from '../components/holes/SoloScorecardView';
import { WolfHoleCardsView } from '../components/holes/WolfHoleCardsView';
import type { LocalScore } from '../data/db';
import type { GameBundle } from '../data/gameBundle';
import { seedGameScores } from '../data/seedScores';
import { buildHoleByHole, waitsForChoices } from '../lib/holeByHole';
import { HOLES_TEXT } from '../lib/holesCopy';
import { GameLoadFailed } from '../components/GameLoadFailed';
import { CHOICES_MISSING_HOLES_TEXT, SEED_FAILED_TEXT } from '../lib/seedCopy';
import type { ScoringExtras } from '../lib/scoringContext';
import { useGameChoices } from '../lib/useChoices';
import { scoresGameId } from '../lib/segmentRound';
import { useGameBundle, useLocalScores } from '../lib/useGameData';
import type { ScreenProps } from '../navigation';
import { useSession } from '../session';
import { teamNameOf } from '../lib/teamDisplay';
import { fraunces, useTheme } from '../theme';
import { holesStyles } from '../components/holes/holesShared';

export function HoleByHole({ route }: ScreenProps<'HoleByHole'>) {
  // Best ball: nytt lag starter øverst, som webben når `?team=` byttes.
  const scrollRef = useRef<ScrollView>(null);
  const scrollToTop = useCallback(() => scrollRef.current?.scrollTo({ y: 0, animated: false }), []);
  const { colors, ui } = useTheme();
  const insets = useSafeAreaInsets();
  const { userId } = useSession();
  const { gameId } = route.params;
  const { bundle, loading, refresh, notFound } = useGameBundle(gameId);
  // #2752: en avledet kamp har ingen slag selv, og leser dem fra verten.
  const scoresId = bundle ? scoresGameId(bundle.game) : gameId;
  const { scores, reload } = useLocalScores(scoresId);
  // Wolf og Bingo Bango Bongo regner med valgene fra serveren (hvem som var
  // ulv og valgte hva, hvem som tok hvilken prestasjon), som tavla. Andre
  // formater fyrer ingen spørring (`choiceSourceFor`).
  const { extras, failed: choicesFailed } = useGameChoices(
    gameId,
    bundle?.game.gameMode ?? '',
    // Et avsluttet spill endres ikke: prøv igjen bare til første svar, så ingen polling.
    bundle?.game.status === 'finished' ? null : undefined,
  );
  // Hentingen av slagene: mens den pågår, og uten noe lokalt, står et hjul i
  // stedet for et tomt kort. Feiler den (uten nett), sier en linje det, for et
  // kort med bare telefonens slag ser ellers ferdig ut.
  const [seed, setSeed] = useState<'loading' | 'done' | 'failed'>('loading');

  // Starter som 'loading'; `gameId` er en ruteparameter, så en ny verdi er en
  // ny skjerm og ingen nullstilling trengs her.
  // Utfallet settes først når slagene er lest på nytt fra telefonen, ellers
  // står et tomt kort et øyeblikk mellom hjulet og det ferdige kortet.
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

  const needsChoices = bundle != null && waitsForChoices(bundle.game, extras);
  const waiting =
    !bundle || (seed === 'loading' && scores.length === 0) || (needsChoices && !choicesFailed);
  if (waiting) {
    return (
      <View style={ui.centered} testID="hole-by-hole-loading">
        {loading || bundle ? (
          <ActivityIndicator color={colors.primary} testID="hole-by-hole-spinner" />
        ) : (
          <GameLoadFailed notFound={notFound} onRetry={() => void refresh()} />
        )}
      </View>
    );
  }

  return (
    <ScrollView
      ref={scrollRef}
      // #1954 D3: luften under innholdet står over systemlinja (navigasjonslinja på Android, hjemindikatoren på iPhone).
      contentContainerStyle={[ui.scroll, { paddingBottom: 20 + insets.bottom }]}
      testID="hole-by-hole-screen"
    >
      {seed === 'failed' ? (
        <Text style={[ui.muted, { marginBottom: 8 }]} testID="hole-by-hole-seed-failed">
          {SEED_FAILED_TEXT}
        </Text>
      ) : null}
      {needsChoices ? (
        // Valgene kom ikke (uten nett, og aldri hentet før): motoren kan ikke
        // regne Wolf eller Bingo Bango Bongo uten dem. Samme ærlige beskjed som
        // tavla, ikke et hjul som aldri stopper.
        <Text style={ui.muted} testID="hole-by-hole-choices-missing">
          {CHOICES_MISSING_HOLES_TEXT}
        </Text>
      ) : (
        <HoleByHoleBody
          bundle={bundle}
          scores={scores}
          extras={extras}
          viewerUserId={userId}
          onTeamChange={scrollToTop}
        />
      )}
    </ScrollView>
  );
}

/** Kroppen, eksportert for render-testen (samme grep som `LeaderboardBody`). */
export function HoleByHoleBody({
  bundle,
  scores,
  extras = {},
  viewerUserId = null,
  onTeamChange,
}: {
  bundle: GameBundle;
  scores: readonly LocalScore[];
  /** Valgene formatet trenger fra serveren (Wolf, Bingo Bango Bongo). */
  extras?: ScoringExtras;
  /** Den som ser på: «Du» og «Deg» i Nassau, og hullet kortet åpner på. */
  viewerUserId?: string | null;
  /** Best ball: et annet lag er valgt; skjermen ruller til toppen, som webben. */
  onTeamChange?: () => void;
}) {
  const { colors, ui } = useTheme();
  const { game } = bundle;

  // Blind runde som pågår: ingenting regnes eller vises før runden er ferdig.
  if (
    shouldHideNetto(
      revealState(game.scoreVisibility as ScoreVisibility, game.status as GameStatus),
    )
  ) {
    return (
      // Som webbens blindkort (#2716): stiplet kort med 16-hjørner, tittelen i
      // Fraunces 500 (ord, ikke tall), og «Lykke til» som sitatlinje under.
      <View>
        <View
          style={[ui.card, { alignItems: 'center', borderRadius: 16, borderStyle: 'dashed' }]}
          testID="hole-by-hole-reveal-hidden"
        >
          <Text style={[{ ...fraunces(500, 18) }, { color: colors.text, textAlign: 'center' }]}>
            {HOLES_TEXT.revealHiddenTitle}
          </Text>
          <Text style={[ui.muted, { textAlign: 'center' }]}>{HOLES_TEXT.revealHiddenSub}</Text>
        </View>
        <Text style={[holesStyles.footer, { color: colors.muted }]}>{`«${HOLES_TEXT.goodLuck}»`}</Text>
      </View>
    );
  }

  const model = buildHoleByHole(bundle, scores, extras, viewerUserId);
  if (!model) {
    return (
      <Text style={ui.muted} testID="hole-by-hole-unavailable">
        {HOLES_TEXT.notAvailable}
      </Text>
    );
  }

  if (model.kind === 'wolf') {
    return (
      <WolfHoleCardsView
        cards={model.wolf}
        subtitle={model.subtitle}
        players={bundle.players}
        finished={game.status === 'finished'}
      />
    );
  }
  if (model.kind === 'nines') {
    return (
      <NinesHoleCardsView
        cards={model.nines}
        subtitle={model.subtitle}
        players={bundle.players}
        finished={game.status === 'finished'}
      />
    );
  }
  if (model.kind === 'round-robin') {
    return (
      <RoundRobinHoleCardsView
        cards={model.roundRobin}
        subtitle={model.subtitle}
        players={bundle.players}
        finished={game.status === 'finished'}
      />
    );
  }
  if (model.kind === 'acey-deucey') {
    return (
      <AceyDeuceyHoleCardsView
        cards={model.aceyDeucey}
        subtitle={model.subtitle}
        players={bundle.players}
        finished={game.status === 'finished'}
      />
    );
  }
  if (model.kind === 'bingo-bango-bongo') {
    return (
      <BingoBangoBongoHoleCardsView
        cards={model.bingoBangoBongo}
        subtitle={model.subtitle}
        players={bundle.players}
        finished={game.status === 'finished'}
      />
    );
  }
  if (model.kind === 'nassau') {
    return (
      <NassauHoleCardsView
        cards={model.nassau}
        subtitle={model.subtitle}
        players={bundle.players}
        viewerUserId={viewerUserId}
        finished={game.status === 'finished'}
      />
    );
  }
  if (model.kind === 'best-ball') {
    return (
      <BestBallHoleCardsView
        lines={model.lines}
        coursePar={model.coursePar}
        ranking={model.ranking}
        onTeamChange={onTeamChange}
        teamNameOf={teamNameOf(game)}
      />
    );
  }
  return (
    <SoloScorecardView
      card={model.card}
      metric={model.kind === 'solo-stableford' ? 'points' : 'net'}
      subtitle={model.subtitle}
      players={bundle.players}
      finished={game.status === 'finished'}
    />
  );
}
