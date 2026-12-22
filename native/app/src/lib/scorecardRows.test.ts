// Native N4 (#1828): scorekortets rader og summer.
//
// Det som prøves er de tre grenene som skiller et lagkort fra et vanlig kort:
// hvem sine slag som leses, hvor tildelingen kommer fra, og hva som skjer når
// motoren ikke kan svare. Tallene i lag-tilfellet kjøres gjennom den EKTE
// motoren — et håndbygd resultat ville bare bevist at koden leser sitt eget
// felt.
import type { GameMode, ScoringGender } from '../../../../lib/scoring/modes/types';
import { strokesForHole } from '../../../../lib/scoring/strokeAllocation';
import type { LocalScore } from '../data/db';
import type { BundleGame, BundlePlayer, GameBundle } from '../data/gameBundle';
import { toRoster } from './roster';
import { buildScorecardRows } from './scorecardRows';
import { computeGameLeaderboard, type LeaderboardOutcome } from './scoringContext';
import { foldLocalScores, myTeamCaptainId } from './teamPlay';

const SOLO: GameMode = 'solo_strokeplay';
const GREENSOME: GameMode = 'greensome_matchplay';
const MENS: ScoringGender = 'mens';

/** 18 hull, SI = hullnummer. */
const HOLES = Array.from({ length: 18 }, (_, i) => ({
  holeNumber: i + 1,
  parMens: 4,
  parLadies: 5,
  parJuniors: 4,
  strokeIndex: i + 1,
}));

function player(
  overrides: Partial<BundlePlayer> & { userId: string },
): BundlePlayer {
  return {
    name: overrides.userId,
    nickname: null,
    teamNumber: null,
    flightNumber: null,
    courseHandicap: 0,
    teeGender: 'mens',
    acceptedAt: null,
    submittedAt: null,
    approvedAt: null,
    rejectionReason: null,
    withdrawnAt: null,
    withdrawnByUserId: null,
    submittedByUserId: null,
    isGuest: false,
    ...overrides,
  };
}

function score(
  userId: string,
  holeNumber: number,
  strokes: number | null,
): LocalScore {
  return {
    gameId: 'game-1',
    userId,
    holeNumber,
    strokes,
    putts: null,
    clientUpdatedAt: '2026-08-30T10:00:00.000Z',
  } as LocalScore;
}

const GAME_BASE: BundleGame = {
  id: 'game-1',
  name: 'Testrunden',
  status: 'active',
  gameMode: GREENSOME,
  modeConfig: null,
  courseId: 'course-1',
  teeBoxId: 'tee-1',
  requirePeerApproval: false,
  scheduledTeeOffAt: null,
  holeRange: { from: 1, to: 18 },
  sourceGameId: null,
  createdBy: 'anna',
  scoreVisibility: 'live',
  tournamentId: null,
  leagueRoundId: null,
  foursomesSide1TeeStarterUserId: null,
  foursomesSide2TeeStarterUserId: null,
  sideTournamentEnabled: false,
  sideLdCount: 0,
  sideCtpCount: 0,
  sideDisabledCategories: [],
};

/** Greensome 2v2: side 1 = 20 (60/40 av 20/20), side 2 = 0, allowance 50 %. */
const greensomeBundle: GameBundle = {
  game: {
    ...GAME_BASE,
    modeConfig: {
      kind: 'greensome_matchplay',
      team_size: 2,
      teams_count: 2,
      allowance_pct: 50,
    },
  },
  players: [
    player({ userId: 'anna', teamNumber: 1, courseHandicap: 20 }),
    player({ userId: 'bjorn', teamNumber: 1, courseHandicap: 20 }),
    player({ userId: 'cato', teamNumber: 2, courseHandicap: 0 }),
    player({ userId: 'dina', teamNumber: 2, courseHandicap: 0 }),
  ],
  courseName: 'Testbanen',
  teeBoxName: 'Gul',
  holes: HOLES,
  fetchedAt: '2026-08-30T10:00:00.000Z',
};

describe('buildScorecardRows — vanlig kort', () => {
  it('leser mine egne slag og fordeler MITT banehandicap', () => {
    const { rows, totals } = buildScorecardRows({
      holes: HOLES,
      scores: [score('me', 1, 5), score('me', 2, 4), score('mate', 3, 9)],
      mode: SOLO,
      game: { gameMode: SOLO, modeConfig: null },
      viewerId: 'me',
      teamOwnerId: null,
      teeGender: MENS,
      courseHandicap: 18,
      matchCourseHandicaps: [],
      teamNumber: null,
      leaderboard: null,
    });

    expect(rows[0]!.strokes).toBe(5);
    expect(rows[0]!.extra).toBe(strokesForHole(18, 1));
    expect(rows[0]!.netto).toBe(5 - strokesForHole(18, 1));
    // Makkerens rad hører ikke hjemme på mitt kort.
    expect(rows[2]!.strokes).toBeNull();
    expect(rows[2]!.netto).toBeNull();
    expect(totals.playedHoles).toBe(2);
    expect(totals.totalGross).toBe(9);
    expect(totals.totalExtra).toBe(2);
    expect(totals.totalNet).toBe(7);
  });

  // #2262: «Ført av»-raden på kortet leser hvem som førte raden som vises.
  it('bærer med seg hvem som førte hvert hull, og null der ingen har ført', () => {
    const { rows } = buildScorecardRows({
      holes: HOLES,
      scores: [
        { ...score('me', 1, 5), enteredBy: 'me' },
        { ...score('me', 2, 4), enteredBy: 'mate' },
      ],
      mode: SOLO,
      game: { gameMode: SOLO, modeConfig: null },
      viewerId: 'me',
      teamOwnerId: null,
      teeGender: MENS,
      courseHandicap: 0,
      matchCourseHandicaps: [],
      teamNumber: null,
      leaderboard: null,
    });

    expect(rows.slice(0, 3).map((row) => row.enteredBy)).toEqual(['me', 'mate', null]);
  });

  it('par følger tee-kjønnet, ikke herre-paret som standard', () => {
    const { rows } = buildScorecardRows({
      holes: HOLES,
      scores: [],
      mode: SOLO,
      game: { gameMode: SOLO, modeConfig: null },
      viewerId: 'me',
      teamOwnerId: null,
      teeGender: 'ladies',
      courseHandicap: 0,
      matchCourseHandicaps: [],
      teamNumber: null,
      leaderboard: null,
    });

    expect(rows[0]!.par).toBe(5);
  });

  // #2218: kortet regner med slagene motoren bruker, ikke rått banehandicap.
  it('fourball 85 % regner netto med 17, ikke 20 — og ukjent config gir netto null', () => {
    const base = {
      holes: HOLES,
      scores: [score('me', 1, 5), score('me', 18, 5)],
      mode: 'fourball_matchplay' as GameMode,
      viewerId: 'me',
      teamOwnerId: null,
      teeGender: MENS,
      courseHandicap: 20,
      matchCourseHandicaps: [],
      teamNumber: 1,
      leaderboard: null,
    };
    const { rows, totals } = buildScorecardRows({
      ...base,
      game: {
        gameMode: 'fourball_matchplay',
        modeConfig: { kind: 'fourball_matchplay', team_size: 2, teams_count: 2, allowance_pct: 85 },
      },
    });

    expect(rows[17]!.extra).toBe(0);
    expect(rows[17]!.netto).toBe(5);
    expect(rows[0]!.extra).toBe(1);
    expect(totals.totalExtra).toBe(1);
    expect(totals.totalNet).toBe(9);

    const unknown = buildScorecardRows({
      ...base,
      game: { gameMode: 'fourball_matchplay', modeConfig: { kind: 'skins', team_size: 1 } },
    });
    expect(unknown.rows[17]!.netto).toBeNull();
    expect(unknown.totals.totalExtra).toBeNull();
    expect(unknown.totals.totalNet).toBeNull();
  });
});

describe('buildScorecardRows — lagkort', () => {
  const leaderboard = computeGameLeaderboard(greensomeBundle, [
    score('anna', 1, 5),
    score('anna', 2, 4),
  ]);

  it('viser KAPTEINENS slag, også når det er makkeren som ser på kortet', () => {
    const { rows, totals } = buildScorecardRows({
      holes: HOLES,
      scores: [score('anna', 1, 5), score('anna', 2, 4), score('bjorn', 3, 9)],
      mode: GREENSOME,
      game: greensomeBundle.game,
      viewerId: 'bjorn',
      teamOwnerId: 'anna',
      teeGender: MENS,
      courseHandicap: 20,
      matchCourseHandicaps: [],
      teamNumber: 1,
      leaderboard,
    });

    expect(rows[0]!.strokes).toBe(5);
    expect(rows[1]!.strokes).toBe(4);
    // Min egen rad på hull 3 finnes, men den er ikke lagets — laget spilte
    // ikke hullet.
    expect(rows[2]!.strokes).toBeNull();
    expect(totals.playedHoles).toBe(2);
  });

  it('netto bruker LAGETS tildeling fra motoren, ikke mitt eget handicap', () => {
    const { rows, totals } = buildScorecardRows({
      holes: HOLES,
      scores: [score('anna', 1, 5), score('anna', 2, 4)],
      mode: GREENSOME,
      game: greensomeBundle.game,
      viewerId: 'bjorn',
      teamOwnerId: 'anna',
      teeGender: MENS,
      // Mitt eget banehandicap er 20; laget får 10. Ville koden falt tilbake
      // til mitt, ga hull 1 og 2 to slag i stedet for ett hver.
      courseHandicap: 20,
      matchCourseHandicaps: [],
      teamNumber: 1,
      leaderboard,
    });

    expect(rows[0]!.extra).toBe(1);
    expect(rows[0]!.netto).toBe(4);
    expect(rows[1]!.extra).toBe(1);
    expect(rows[1]!.netto).toBe(3);
    expect(totals.totalExtra).toBe(2);
    expect(totals.totalNet).toBe(7);
    // Hull 11 ligger utenfor lagets ti slag.
    expect(rows[10]!.extra).toBe(0);
  });

  it('lavsiden får ingen slag — netto er brutto', () => {
    const { rows } = buildScorecardRows({
      holes: HOLES,
      scores: [score('cato', 1, 4)],
      mode: GREENSOME,
      game: greensomeBundle.game,
      viewerId: 'dina',
      teamOwnerId: 'cato',
      teeGender: MENS,
      courseHandicap: 0,
      matchCourseHandicaps: [],
      teamNumber: 2,
      leaderboard,
    });

    expect(rows[0]!.extra).toBe(0);
    expect(rows[0]!.netto).toBe(4);
  });

  it('kan ikke motoren svare, står netto som ukjent — aldri som brutto', () => {
    const blind: LeaderboardOutcome = { ok: false, problem: 'no-course' };
    const { rows, totals } = buildScorecardRows({
      holes: HOLES,
      scores: [score('anna', 1, 5)],
      mode: GREENSOME,
      game: greensomeBundle.game,
      viewerId: 'bjorn',
      teamOwnerId: 'anna',
      teeGender: MENS,
      courseHandicap: 20,
      matchCourseHandicaps: [],
      teamNumber: 1,
      leaderboard: blind,
    });

    expect(rows[0]!.strokes).toBe(5);
    expect(rows[0]!.extra).toBeNull();
    expect(rows[0]!.netto).toBeNull();
    // Brutto er fortsatt kjent; netto-summen er det ikke.
    expect(totals.totalGross).toBe(5);
    expect(totals.totalExtra).toBeNull();
    expect(totals.totalNet).toBeNull();
  });

  it('uten lagnummer finnes ingen lag-tildeling å hente', () => {
    const { rows } = buildScorecardRows({
      holes: HOLES,
      scores: [score('anna', 1, 5)],
      mode: GREENSOME,
      game: greensomeBundle.game,
      viewerId: 'bjorn',
      teamOwnerId: 'anna',
      teeGender: MENS,
      courseHandicap: 20,
      matchCourseHandicaps: [],
      teamNumber: null,
      leaderboard,
    });

    expect(rows[0]!.extra).toBeNull();
  });
});

describe('buildScorecardRows — kapteinen har slettet kontoen (#2067)', () => {
  // Greensome-laget over, men anna (kapteinen) er trukket etter ni hull.
  // bjorn eier radene nå og har ført tre hull til.
  const withdrawnBundle: GameBundle = {
    ...greensomeBundle,
    players: greensomeBundle.players.map((p) =>
      p.userId === 'anna' ? { ...p, withdrawnAt: '2026-09-17T10:00:00.000Z' } : p,
    ),
  };
  const roster = toRoster(withdrawnBundle.players);
  const raw = [
    ...HOLES.slice(0, 9).map((hole) => score('anna', hole.holeNumber, 5)),
    ...HOLES.slice(9, 12).map((hole) => score('bjorn', hole.holeNumber, 4)),
  ];

  it('viser alle tolv hullene: ni på den trukne kapteinen, tre på den nye eieren', () => {
    // Samme vei som skjermen: fold rett etter lesingen, eieren fra rosteret.
    const scores = foldLocalScores(raw, roster, GREENSOME);
    const teamOwnerId = myTeamCaptainId(roster, 'bjorn');

    const { rows, totals } = buildScorecardRows({
      holes: HOLES,
      scores,
      mode: GREENSOME,
      game: greensomeBundle.game,
      viewerId: 'bjorn',
      teamOwnerId,
      teeGender: MENS,
      courseHandicap: 20,
      matchCourseHandicaps: [],
      teamNumber: 1,
      leaderboard: computeGameLeaderboard(withdrawnBundle, scores),
    });

    expect(teamOwnerId).toBe('bjorn');
    expect(totals.playedHoles).toBe(12);
    expect(rows[4]!.strokes).toBe(5);
    expect(rows[11]!.strokes).toBe(4);
    expect(rows[12]!.strokes).toBeNull();
  });
});
