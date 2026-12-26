// #3113 (Type A): kortet til en annen spiller er regnet som spillerens eget.
//
// `playerCardFor` er utregningen som sto i `Scorecard.tsx` (linjene som bygde
// radene, rutenettet og handicapdelen). Testen holder en kopi av den gamle
// utregningen (`ownCardAsBefore`) og låser at funksjonen gir det samme for
// kortets eier, uansett hvem som ser på. I tillegg står noen tall regnet for
// hånd, så testen ikke bare beviser at to kopier er like.
//
// Par 4 og indeks lik hullnummeret overalt (`homeBundle`).
import type { GameStatus } from '../../../../lib/games/status';
import { revealState, shouldHideNetto, type ScoreVisibility } from '../../../../lib/games/visibility';
import { MIXED_ROUND_SETUP } from '../../../../lib/games/__fixtures__/mixedRound';
import { buildMiniCupConfig } from '../../../../lib/games/miniCup';
import { deliveryCoversWholeTeam } from '../../../../lib/games/teamDelivery';
import { buildScorecardGrid, stablefordPointsFnFor } from '../../../../lib/scorecard/scorecardGrid';
import { matchStrokeHandicap, playerStrokeHandicap } from '../../../../lib/scoring/allocatedStrokes';
import { MODE_LABELS, type GameMode, type GameModeConfig, type ScoringGender } from '../../../../lib/scoring/modes/types';
import { modeCollapsesToTeamCard } from '../../../../lib/scoring/modes/types';
import type { LocalScore } from '../data/db';
import type { GameBundle } from '../data/gameBundle';
import { holeScores, homeBundle, homePlayer } from '../test/homeFixtures';
import { nameLookup } from './leaderboardModel';
import { DIFFERENCE_MATCH_MODES, playerCardFor } from './playerCard';
import { findInRoster, toRoster } from './roster';
import { scorecardHandicapPart } from './scorecardHeader';
import { buildScorecardRows } from './scorecardRows';
import { asModeConfig, matchCourseHandicaps } from './scoringContext';
import { gameHoles } from './segmentRound';
import {
  buildTeamCards,
  findMyTeamCard,
  myTeamCaptainId,
  teamExtraOutcome,
  teamHandicapFor,
} from './teamPlay';

/** Utregningen fra `Scorecard.tsx` før #3113, med `userId` som kortets eier. */
function ownCardAsBefore(bundle: GameBundle, scores: readonly LocalScore[], userId: string) {
  const roster = toRoster(bundle.players);
  const me = findInRoster(roster, userId)!;
  const courseHandicap = me.player.courseHandicap ?? 0;
  const mode = bundle.game.gameMode as GameMode;
  const myCaptainId = myTeamCaptainId(roster, userId);
  const sharedHoles = myCaptainId != null && modeCollapsesToTeamCard(mode, 18);
  const teamMode = myCaptainId != null && deliveryCoversWholeTeam(mode);
  const myTeamCard = teamMode ? findMyTeamCard(buildTeamCards(roster, nameLookup(bundle.players)), userId) : null;
  const leaderboard = sharedHoles ? teamExtraOutcome(bundle, scores) : null;
  const { rows, totals } = buildScorecardRows({
    holes: gameHoles(bundle),
    scores,
    mode,
    game: bundle.game,
    viewerId: userId,
    teamOwnerId: myCaptainId,
    teeGender: me.player.teeGender as ScoringGender,
    courseHandicap,
    rawCourseHandicap: me.player.rawCourseHandicap ?? null,
    matchCourseHandicaps: matchCourseHandicaps(bundle),
    teamNumber: myTeamCard?.teamNumber ?? me.player.teamNumber,
    leaderboard,
  });
  const revealActive = shouldHideNetto(
    revealState(bundle.game.scoreVisibility as ScoreVisibility, bundle.game.status as GameStatus),
  );
  const pointsFn = revealActive ? null : stablefordPointsFnFor(mode);
  const grid = buildScorecardGrid({ rows, pointsFn });
  const valueRows = revealActive ? [] : pointsFn ? ['points'] : ['net'];
  const teamNumber = myTeamCard?.teamNumber ?? me.player.teamNumber;
  const handicapPart = scorecardHandicapPart({
    game: bundle.game,
    courseHandicap: me.player.courseHandicap,
    rawCourseHandicap: me.player.rawCourseHandicap ?? null,
    teamMode,
    teamHandicap: leaderboard != null && teamNumber != null ? teamHandicapFor(leaderboard, teamNumber) : null,
    revealActive,
  });
  return { rows, totals, grid, valueRows, handicapPart, teamCard: myTeamCard, sharedHoles, teamMode, revealActive };
}

/** Kortet til `ownerId` er det samme som eierens eget kort, slik skjermen regnet det før. */
function expectSameAsOwnCard(bundle: GameBundle, scores: readonly LocalScore[], ownerId: string) {
  const card = playerCardFor({ bundle, scores, ownerId });
  expect(card).not.toBeNull();
  const before = ownCardAsBefore(bundle, scores, ownerId);
  expect(card!.owner.user_id).toBe(ownerId);
  expect(card!.grid).toEqual(before.grid);
  expect(card!.rows).toEqual(before.rows);
  expect(card!.totals).toEqual(before.totals);
  expect(card!.valueRows).toEqual(before.valueRows);
  expect(card!.handicapPart).toEqual(before.handicapPart);
  expect(card!.teamCard).toEqual(before.teamCard);
  expect(card!.sharedHoles).toBe(before.sharedHoles);
  expect(card!.teamMode).toBe(before.teamMode);
  expect(card!.revealActive).toBe(before.revealActive);
  return card!;
}

const finished = { status: 'finished' } as const;

describe('playerCardFor', () => {
  // #3042 K16-5 (tillegg 2): hvilke kort som får bryteren for nettoprosent.
  // Utregningen er `lib/scorecard/netPercent.test.ts` sin.
  it('bryteren: best ball på 85 % har den, med rundens prosent og hullenes indeks', () => {
    const bestBall = homeBundle({
      game: {
        ...finished,
        gameMode: 'best_ball',
        modeConfig: { kind: 'best_ball', team_size: 2, teams_count: 2 },
        hcpAllowancePct: 85,
      },
      players: [
        homePlayer({ userId: 'me', teamNumber: 1, courseHandicap: 16, rawCourseHandicap: 19.4, fullCourseHandicap: 19 }),
        homePlayer({ userId: 'kari', teamNumber: 1, courseHandicap: 9, fullCourseHandicap: 10 }),
        homePlayer({ userId: 'per', teamNumber: 2, flightNumber: 2, courseHandicap: 9 }),
      ],
    });
    const scores = ['me', 'kari', 'per'].flatMap((id) => holeScores('g-live', id, 18, 5));
    const mine = playerCardFor({ bundle: bestBall, scores, ownerId: 'me' })!.netPercent!;
    expect(mine.roundPercent).toBe(85);
    expect(mine).toMatchObject({ rawCourseHandicap: 19.4, fullCourseHandicap: 19 });
    expect(mine.rows).toHaveLength(18);
    expect(mine.rows[0]).toEqual({ holeNumber: 1, par: 4, strokes: 5, strokeIndex: 1 });
    // Uten frosset fullt banehandicap (en eldre runde): ingen bryter.
    expect(playerCardFor({ bundle: bestBall, scores, ownerId: 'per' })!.netPercent).toBeNull();
  });

  it.each([
    ['stableford på 100 %', 'stableford', { kind: 'stableford', team_size: 1, points_table: 'standard' }, 100],
    ['netto skins (100 %)', 'skins', { kind: 'skins', team_size: 1, skins_scoring: 'net' }, 100],
    ['netto shamble', 'shamble', { kind: 'shamble', team_size: 2, teams_count: 1, shamble_scoring: 'net' }, 100],
    // Brutto gir 0 slag: netto er brutto, og en bryter ville gitt slag likevel.
    ['brutto skins', 'skins', { kind: 'skins', team_size: 1, skins_scoring: 'gross' }, null],
    ['brutto shamble', 'shamble', { kind: 'shamble', team_size: 2, teams_count: 1, shamble_scoring: 'gross' }, null],
    ['texas scramble (lagkort)', 'texas_scramble', { kind: 'texas_scramble', team_size: 2, teams_count: 1, team_handicap_pct: 25 }, null],
    ['singel matchplay', 'singles_matchplay', { kind: 'singles_matchplay', team_size: 1, teams_count: 2 }, null],
    ['fourball', 'fourball_matchplay', { kind: 'fourball_matchplay', team_size: 2, teams_count: 2, allowance_pct: 90 }, null],
  ])('bryteren: %s', (_case, gameMode, modeConfig, roundPercent) => {
    const bundle = homeBundle({
      game: { ...finished, gameMode, modeConfig, hcpAllowancePct: 100 },
      players: [
        homePlayer({ userId: 'me', teamNumber: 1, courseHandicap: 18, fullCourseHandicap: 18 }),
        homePlayer({ userId: 'kari', teamNumber: gameMode === 'texas_scramble' ? 1 : 2, courseHandicap: 10, fullCourseHandicap: 10 }),
      ],
    });
    const scores = ['me', 'kari'].flatMap((id) => holeScores('g-live', id, 18, 5));
    expect(playerCardFor({ bundle, scores, ownerId: 'me' })!.netPercent?.roundPercent ?? null).toBe(roundPercent);
  });

  it('bryteren: en ligaflight tar med taket på slag', () => {
    const bundle = homeBundle({
      game: {
        ...finished,
        gameMode: 'stableford',
        modeConfig: { kind: 'stableford', team_size: 1, points_table: 'standard' },
        hcpAllowancePct: 85,
        hcpMaxStrokes: 32,
      },
      players: [homePlayer({ userId: 'me', courseHandicap: 32, rawCourseHandicap: 54, fullCourseHandicap: 54 })],
    });
    const scores = holeScores('g-live', 'me', 18, 6);
    expect(playerCardFor({ bundle, scores, ownerId: 'me' })!.netPercent).toMatchObject({ roundPercent: 85, maxStrokes: 32 });
  });

  // To hjem for «hvilke format gir slag av forskjellen i matchen»: listen her
  // og `isDifferenceMatch` i lib/scoring. Testen låser at de er enige.
  it('DIFFERENCE_MATCH_MODES er formatene der matchen gir andre slag enn spillerens eget tall', () => {
    const differs = (Object.keys(MODE_LABELS) as GameMode[]).filter((mode) => {
      // `match_strokes: 'difference'`: en ny match (revisjonen 20.11, #2997).
      const cfg = { ...asModeConfig(mode, undefined)!, match_strokes: 'difference' } as GameModeConfig;
      const own = playerStrokeHandicap(mode, cfg, 10, null);
      return matchStrokeHandicap(mode, cfg, { courseHandicap: 10, rawCourseHandicap: null }, [4, 10]) !== own;
    });
    expect(new Set(differs)).toEqual(DIFFERENCE_MATCH_MODES);
  });

  it('slagspill: kortet til Kari har hennes netto, ikke seerens', () => {
    const bundle = homeBundle({
      game: { ...finished, gameMode: 'solo_strokeplay', modeConfig: { kind: 'solo_strokeplay', team_size: 1 } },
      players: [
        homePlayer({ userId: 'me', name: 'Meg Selv', courseHandicap: 0 }),
        homePlayer({ userId: 'kari', name: 'Kari Nord', courseHandicap: 18, flightNumber: 2 }),
      ],
    });
    const scores = [...holeScores('g-live', 'me', 18, 4), ...holeScores('g-live', 'kari', 18, 5)];
    const card = expectSameAsOwnCard(bundle, scores, 'kari');
    // Banehandicap 18: ett slag på hvert hull, 5 − 1 = 4 netto.
    expect(card.grid.totals).toMatchObject({ played: 18, brutto: 90, netto: 72, points: null });
    expect(card.grid.halves[0].cells[0]).toMatchObject({ holeNumber: 1, strokes: 5, net: 4 });
    expect(card.valueRows).toEqual(['net']);
    expect(card.handicapPart).toEqual({ kind: 'course', value: 18 });
    // Seerens eget kort er ikke Karis.
    expect(playerCardFor({ bundle, scores, ownerId: 'me' })!.grid.totals.netto).toBe(72);
    expect(playerCardFor({ bundle, scores, ownerId: 'me' })!.grid.totals.brutto).toBe(72);
  });

  it.each([
    ['stableford', { kind: 'stableford', team_size: 1, points_table: 'standard' }, 36],
    ['modified_stableford', { kind: 'modified_stableford', team_size: 1, points_table: 'modified' }, 0],
  ])('%s: poeng per hull fra eierens handicap', (gameMode, modeConfig, points) => {
    const bundle = homeBundle({
      game: { ...finished, gameMode, modeConfig },
      players: [
        homePlayer({ userId: 'me', courseHandicap: 0 }),
        homePlayer({ userId: 'kari', courseHandicap: 18, flightNumber: 2 }),
      ],
    });
    const scores = [...holeScores('g-live', 'me', 18, 6), ...holeScores('g-live', 'kari', 18, 5)];
    const card = expectSameAsOwnCard(bundle, scores, 'kari');
    // Netto 4 på par 4: 2 poeng i stableford, 0 i modifisert.
    expect(card.valueRows).toEqual(['points']);
    expect(card.grid.totals.points).toBe(points);
  });

  it('singel matchplay: slagene er forskjellen til den laveste i matchen', () => {
    const bundle = homeBundle({
      game: {
        ...finished,
        gameMode: 'singles_matchplay',
        // En ny match (`match_strokes: 'difference'`): den laveste spiller på 0.
        modeConfig: { kind: 'singles_matchplay', team_size: 1, teams_count: 2, match_strokes: 'difference' },
      },
      players: [
        homePlayer({ userId: 'me', courseHandicap: 4, teamNumber: 1 }),
        homePlayer({ userId: 'kari', courseHandicap: 10, teamNumber: 2 }),
      ],
    });
    const scores = [...holeScores('g-live', 'me', 18, 4), ...holeScores('g-live', 'kari', 18, 5)];
    const card = expectSameAsOwnCard(bundle, scores, 'kari');
    // 10 − 4 = 6: ett slag på indeks 1–6, ingen på resten.
    const cells = card.grid.halves.flatMap((half) => half.cells);
    expect(cells.slice(0, 6).every((cell) => cell.net === 4)).toBe(true);
    expect(cells.slice(6).every((cell) => cell.net === 5)).toBe(true);
    expectSameAsOwnCard(bundle, scores, 'me');
    expect(playerCardFor({ bundle, scores, ownerId: 'me' })!.grid.totals.netto).toBe(72);
  });

  it('texas scramble: lagets rader, uansett hvem på laget som er valgt', () => {
    const bundle = homeBundle({
      game: {
        ...finished,
        gameMode: 'texas_scramble',
        modeConfig: { kind: 'texas_scramble', team_size: 2, teams_count: 2, team_handicap_pct: 25 },
      },
      players: [
        homePlayer({ userId: 'a-kaptein', name: 'Anna Berg', teamNumber: 1 }),
        homePlayer({ userId: 'b-makker', name: 'Bjørn Dahl', teamNumber: 1 }),
        homePlayer({ userId: 'c-rival', name: 'Cato Eik', teamNumber: 2, flightNumber: 2 }),
        homePlayer({ userId: 'd-rival', name: 'Dina Fjell', teamNumber: 2, flightNumber: 2 }),
      ],
    });
    // Lagets slag står på kapteinen (lex-minste id); makkerens egne rader leses ikke.
    const scores = [
      ...holeScores('g-live', 'a-kaptein', 18, 4),
      ...holeScores('g-live', 'b-makker', 18, 9),
      ...holeScores('g-live', 'c-rival', 18, 5),
    ];
    const captain = expectSameAsOwnCard(bundle, scores, 'a-kaptein');
    const mate = expectSameAsOwnCard(bundle, scores, 'b-makker');
    expect(mate.grid).toEqual(captain.grid);
    expect(mate.grid.totals.brutto).toBe(72);
    expect(mate.teamMode).toBe(true);
    expect(mate.teamCard?.teamNumber).toBe(1);
    expect(mate.teamCard?.label).toBe('Lag 1 · Anna, Bjørn');
    expect(expectSameAsOwnCard(bundle, scores, 'd-rival').grid.totals.brutto).toBe(90);
  });

  it('patsome: hull 1–6 er eierens egne, 7–18 lagets', () => {
    const bundle = homeBundle({
      game: {
        ...finished,
        gameMode: 'patsome',
        modeConfig: { kind: 'patsome', team_size: 2, teams_count: 2, patsome_scoring: 'net' },
      },
      players: [
        homePlayer({ userId: 'a-kaptein', teamNumber: 1 }),
        homePlayer({ userId: 'b-makker', teamNumber: 1 }),
        homePlayer({ userId: 'c-rival', teamNumber: 2, flightNumber: 2 }),
        homePlayer({ userId: 'd-rival', teamNumber: 2, flightNumber: 2 }),
      ],
    });
    const scores = [
      ...holeScores('g-live', 'a-kaptein', 18, 4),
      ...holeScores('g-live', 'b-makker', 18, 6),
    ];
    const card = expectSameAsOwnCard(bundle, scores, 'b-makker');
    const strokes = card.grid.halves.flatMap((half) => half.cells.map((cell) => cell.strokes));
    expect(strokes).toEqual([6, 6, 6, 6, 6, 6, ...Array<number>(12).fill(4)]);
    // Hver spiller leverer sitt eget kort.
    expect(card.teamMode).toBe(false);
    expect(card.sharedHoles).toBe(true);
    expect(card.teamCard).toBeNull();
  });

  it('en blind runde som pågår, holder netto og poeng tilbake, som eget kort', () => {
    const bundle = homeBundle({
      game: { gameMode: 'stableford', modeConfig: { kind: 'stableford', team_size: 1 }, scoreVisibility: 'reveal' },
      players: [homePlayer({ userId: 'me' }), homePlayer({ userId: 'kari', courseHandicap: 18 })],
    });
    const card = expectSameAsOwnCard(bundle, holeScores('g-live', 'kari', 9, 5), 'kari');
    expect(card.revealActive).toBe(true);
    expect(card.valueRows).toEqual([]);
    expect(card.handicapPart).toBeNull();
  });

  it.each([
    ['mini_cup', buildMiniCupConfig()],
    ['mixed_round', MIXED_ROUND_SETUP],
  ])('%s har brutto og ingen nettorad: slagene hører til hver match (#3199, #3209)', (gameMode, modeConfig) => {
    const bundle = homeBundle({
      game: { ...finished, gameMode, modeConfig },
      players: ['me', 'kari', 'nora', 'jon'].map((userId, i) =>
        homePlayer({ userId, teamNumber: i + 1, flightNumber: 1, courseHandicap: 18 }),
      ),
    });
    const card = playerCardFor({ bundle, scores: holeScores('g-live', 'kari', 18, 5), ownerId: 'kari' })!;
    expect(card.valueRows).toEqual([]);
    expect(card.totals.totalGross).toBe(90);
  });

  it('gir null for en som ikke står i spillet', () => {
    const bundle = homeBundle({ game: finished, players: [homePlayer({ userId: 'me' })] });
    expect(playerCardFor({ bundle, scores: [], ownerId: 'admin' })).toBeNull();
  });
});
