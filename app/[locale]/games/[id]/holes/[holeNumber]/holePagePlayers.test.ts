import { describe, it, expect } from 'vitest';
import type { GameForHole, PlayerForHole } from '@/lib/games/getGameWithPlayers';
import { MIXED_PAR_18 } from '@/lib/scoring/__fixtures__/mixedPar';
import { compute as computeTexas } from '@/lib/scoring/modes/texasScramble';
import { strokesForHole } from '@/lib/scoring/strokeAllocation';
import { buildMiniCupConfig } from '@/lib/games/miniCup';
import { MIXED_ROUND_SETUP } from '@/lib/games/__fixtures__/mixedRound';
import { buildPlayersForClient, resolveFlight } from './holePagePlayers';

// #2067 — Type A: lagkortets slag-prikker på hull-siden skal regnes av samme
// lag som scoring-motoren. Sletter et medlem kontoen midt i runden, er det
// trukket (0174) og ute av flighten, men handicapet teller det fortsatt i
// én-ball-formatene (`buildUniformContext`). Ellers viser kortet andre slag
// enn tavla og appen.

const WD = '2026-09-17T10:00:00Z';

function player(
  user_id: string,
  team_number: number,
  course_handicap: number,
  withdrawn_at: string | null = null,
): PlayerForHole {
  return {
    user_id,
    team_number,
    flight_number: 1,
    course_handicap,
    submitted_at: null,
    submitted_by_user_id: null,
    marker_user_id: null,
    approved_at: null,
    rejection_reason: null,
    withdrawn_at,
    withdrawn_by_user_id: null,
    accepted_at: null,
    paid_at: null,
    users: { name: user_id, nickname: null, is_guest: false },
    tee_gender: 'mens',
  };
}

function game(
  game_mode: GameForHole['game_mode'],
  mode_config: GameForHole['mode_config'],
): GameForHole {
  return { id: 'g1', game_mode, mode_config } as unknown as GameForHole;
}

function teamCardStrokes(opts: {
  game: GameForHole;
  allPlayers: PlayerForHole[];
  me: PlayerForHole;
  strokeIndex: number;
  holeNumber?: number;
}): Record<number, number> {
  const flight = resolveFlight({ game: opts.game, allPlayers: opts.allPlayers, me: opts.me });
  const cards = buildPlayersForClient({
    game: opts.game,
    holeNumber: opts.holeNumber ?? 10,
    flight,
    allPlayers: opts.allPlayers,
    strokeIndex: opts.strokeIndex,
    scoresByUser: {},
    unknownPlayer: 'Ukjent',
  });
  return Object.fromEntries(
    cards.map((c) => [(c as { teamNumber: number }).teamNumber, c.extraStrokes]),
  );
}

describe('buildPlayersForClient — lag-handicap med trukket medlem (#2067)', () => {
  const TEXAS = game('texas_scramble', {
    kind: 'texas_scramble',
    team_size: 2,
    teams_count: 2,
    team_handicap_pct: 25,
  });

  it('texas: den trukne kapteinen teller i lag-handicapet (10 + 20 → 8, ikke 5)', () => {
    const me = player('b-partner', 1, 20);
    const strokes = teamCardStrokes({
      game: TEXAS,
      allPlayers: [player('a-captain', 1, 10, WD), me, player('c', 2, 0), player('d', 2, 0)],
      me,
      strokeIndex: 7,
    });

    expect(strokes[1]).toBe(1);
  });

  it('texas uten trukne: uendret (10 + 20 → 8)', () => {
    const me = player('b-partner', 1, 20);
    const strokes = teamCardStrokes({
      game: TEXAS,
      allPlayers: [player('a-captain', 1, 10), me, player('c', 2, 0), player('d', 2, 0)],
      me,
      strokeIndex: 7,
    });

    expect(strokes[1]).toBe(1);
  });

  it('foursomes: siden med trukket kaptein beholder sin kombinerte CH mot motstanderne', () => {
    // Side 1: 15 (trukket) + 15 = 30. Side 2: 10 + 10 = 20. Diff 10 × 50 % = 5.
    // Uten det trukne medlemmet ville side 1 stått på 15 og fått 0 slag.
    const FOURSOMES = game('foursomes_matchplay', {
      kind: 'foursomes_matchplay',
      team_size: 2,
      teams_count: 2,
      allowance_pct: 50,
    });
    const me = player('b-partner', 1, 15);
    const strokes = teamCardStrokes({
      game: FOURSOMES,
      allPlayers: [player('a-captain', 1, 15, WD), me, player('c', 2, 10), player('d', 2, 10)],
      me,
      strokeIndex: 5,
    });

    expect(strokes).toEqual({ 1: 1, 2: 0 });
  });

  it('foursomes: et trukket medlem på motstandersiden teller også der', () => {
    // Side 1: 10 + 10 = 20. Side 2: 15 (trukket) + 15 = 30 → side 2 får 5.
    const FOURSOMES = game('foursomes_matchplay', {
      kind: 'foursomes_matchplay',
      team_size: 2,
      teams_count: 2,
      allowance_pct: 50,
    });
    const me = player('a', 1, 10);
    const strokes = teamCardStrokes({
      game: FOURSOMES,
      allPlayers: [me, player('b', 1, 10), player('c-captain', 2, 15, WD), player('d', 2, 15)],
      me,
      strokeIndex: 5,
    });

    expect(strokes).toEqual({ 1: 0, 2: 1 });
  });
});

// #2218 — Type A: per-spiller-kortene på hullsiden skal vise de slagene
// motoren regner med. Fourball og round robin tar allowance fra
// `mode_config`, og brutto-valget gir 0 slag. Før fiksen fikk kortet slag
// etter rått banehandicap, så flighten trodde et hull var delt som tavla ga
// bort.
function perPlayerStrokes(opts: {
  game: GameForHole;
  allPlayers: PlayerForHole[];
  strokeIndex: number;
  holeNumber?: number;
}): Record<string, number> {
  const me = opts.allPlayers[0];
  const flight = resolveFlight({ game: opts.game, allPlayers: opts.allPlayers, me });
  const cards = buildPlayersForClient({
    game: opts.game,
    holeNumber: opts.holeNumber ?? 1,
    flight,
    allPlayers: opts.allPlayers,
    strokeIndex: opts.strokeIndex,
    scoresByUser: {},
    unknownPlayer: 'Ukjent',
  });
  return Object.fromEntries(cards.map((c) => [c.userId, c.extraStrokes]));
}

describe('buildPlayersForClient — per-spiller-slag som motoren (#2218)', () => {
  const FOURBALL_PLAYERS = [player('a', 1, 20), player('a2', 1, 10), player('b', 2, 4), player('b2', 2, 8)];
  const fourball = (allowance_pct: number) =>
    game('fourball_matchplay', { kind: 'fourball_matchplay', team_size: 2, teams_count: 2, allowance_pct });

  it('fourball 85 %: banehandicap 20 blir 17 — ingen slag på SI 18, ett på SI 1', () => {
    expect(perPlayerStrokes({ game: fourball(85), allPlayers: FOURBALL_PLAYERS, strokeIndex: 18 }).a).toBe(0);
    expect(perPlayerStrokes({ game: fourball(85), allPlayers: FOURBALL_PLAYERS, strokeIndex: 1 }).a).toBe(1);
  });

  it('fourball med allowance 0 (brutto) gir 0 slag', () => {
    expect(perPlayerStrokes({ game: fourball(0), allPlayers: FOURBALL_PLAYERS, strokeIndex: 1 }).a).toBe(0);
  });

  it('round robin uten allowance-felt faller tilbake til 85 % som motoren', () => {
    const RR = game('round_robin', { kind: 'round_robin', team_size: 1, teams_count: 4 } as unknown as GameForHole['mode_config']);
    const players = [player('a', 1, 20), player('b', 2, 10), player('c', 3, 4), player('d', 4, 8)];
    expect(perPlayerStrokes({ game: RR, allPlayers: players, strokeIndex: 18 }).a).toBe(0);
  });

  it('skins brutto gir 0 slag, også med banehandicap 18', () => {
    const SKINS = game('skins', { kind: 'skins', team_size: 1, skins_scoring: 'gross' });
    const players = [player('a', 1, 18), player('b', 1, 4), player('c', 1, 8)];
    expect(perPlayerStrokes({ game: SKINS, allPlayers: players, strokeIndex: 1 }).a).toBe(0);
  });

  it('best ball beholder fullt banehandicap: 20 gir ett slag på SI 18 (uendret)', () => {
    const BEST_BALL = game('best_ball', { kind: 'best_ball', team_size: 2, teams_count: 2 });
    expect(perPlayerStrokes({ game: BEST_BALL, allPlayers: FOURBALL_PLAYERS, strokeIndex: 18 }).a).toBe(1);
  });

  it('ny singel-match: 20 mot 5 gir 20-spilleren en prikk på SI 15, ingen på SI 16, 5-spilleren ingen (revisjonen 20.11)', () => {
    const SINGLES = game('singles_matchplay', {
      kind: 'singles_matchplay',
      team_size: 1,
      teams_count: 2,
      match_strokes: 'difference',
    });
    const players = [player('a', 1, 20), player('b', 2, 5)];
    expect(perPlayerStrokes({ game: SINGLES, allPlayers: players, strokeIndex: 15 })).toEqual({ a: 1, b: 0 });
    expect(perPlayerStrokes({ game: SINGLES, allPlayers: players, strokeIndex: 16 })).toEqual({ a: 0, b: 0 });
  });

  it('minicup: ingen prikker, aldri etter fullt handicap (#3199)', () => {
    const players = [player('a', 1, 20), player('b', 2, 10), player('c', 3, 4), player('d', 4, 8)];
    expect(perPlayerStrokes({ game: game('mini_cup', buildMiniCupConfig()), allPlayers: players, strokeIndex: 1 })).toEqual({ a: 0, b: 0, c: 0, d: 0 });
  });

  it('Byttelag: ingen prikker, aldri etter fullt handicap (#3209)', () => {
    const players = [player('a', 1, 20), player('b', 2, 10), player('c', 3, 4), player('d', 4, 8)];
    expect(perPlayerStrokes({ game: game('mixed_round', MIXED_ROUND_SETUP), allPlayers: players, strokeIndex: 1 })).toEqual({ a: 0, b: 0, c: 0, d: 0 });
  });

  it('ny four-ball-match ved 90 %: 10, 18, 27 og 39 gir 0, 7, 15 og 26 slag, som motoren (#2997, F15)', () => {
    const FOURBALL_NEW = game('fourball_matchplay', {
      kind: 'fourball_matchplay',
      team_size: 2,
      teams_count: 2,
      allowance_pct: 90,
      match_strokes: 'difference',
    });
    const players = [player('a', 1, 10), player('b', 1, 18), player('c', 2, 27), player('d', 2, 39)];
    // SI 7: B's 7th stroke; SI 8: none for B. D has 26: two on SI 1–8.
    expect(perPlayerStrokes({ game: FOURBALL_NEW, allPlayers: players, strokeIndex: 7 })).toEqual({ a: 0, b: 1, c: 1, d: 2 });
    expect(perPlayerStrokes({ game: FOURBALL_NEW, allPlayers: players, strokeIndex: 8 })).toEqual({ a: 0, b: 0, c: 1, d: 2 });
  });

  it('ny four-ball-match tar andelen av det urundede banehandicapet (#2997, F16)', () => {
    const FOURBALL_NEW = game('fourball_matchplay', {
      kind: 'fourball_matchplay',
      team_size: 2,
      teams_count: 2,
      allowance_pct: 90,
      match_strokes: 'difference',
    });
    const raw = (p: PlayerForHole, r: number): PlayerForHole => ({ ...p, raw_course_handicap: r });
    // 90 % of 20,4 − 9,5 = 9,81 → 10: a dot on SI 10. The integers 20 − 10 give 9.
    const players = [raw(player('a', 1, 10), 9.5), raw(player('b', 1, 20), 20.4), raw(player('c', 2, 10), 9.5), raw(player('d', 2, 10), 9.5)];
    expect(perPlayerStrokes({ game: FOURBALL_NEW, allPlayers: players, strokeIndex: 10 }).b).toBe(1);
  });

  it('foursomes ved 50 % med urundet tall: 9,513 + 11,394 mot 0 gir 10 slag, ikke 11 (#2997, F16)', () => {
    const FOURSOMES = game('foursomes_matchplay', {
      kind: 'foursomes_matchplay',
      team_size: 2,
      teams_count: 2,
      allowance_pct: 50,
    });
    const raw = (p: PlayerForHole, r: number): PlayerForHole => ({ ...p, raw_course_handicap: r });
    const me = raw(player('a', 1, 10), 9.513);
    const allPlayers = [me, raw(player('a2', 1, 11), 11.394), raw(player('b', 2, 0), 0), raw(player('b2', 2, 0), 0)];
    expect(teamCardStrokes({ game: FOURSOMES, allPlayers, me, strokeIndex: 10 })).toEqual({ 1: 1, 2: 0 });
    expect(teamCardStrokes({ game: FOURSOMES, allPlayers, me, strokeIndex: 11 })).toEqual({ 1: 0, 2: 0 });
  });

  it('greensome med egne lag-slag {8, 3}: lag 1 får slag på SI 5, ikke på SI 6 (#1447 holder)', () => {
    const GREENSOME = game('greensome_matchplay', {
      kind: 'greensome_matchplay',
      team_size: 2,
      teams_count: 2,
      allowance_pct: 100,
      team_strokes_override: { team1: 8, team2: 3 },
    });
    const me = player('a', 1, 12);
    const allPlayers = [me, player('a2', 1, 20), player('b', 2, 5), player('b2', 2, 8)];
    expect(teamCardStrokes({ game: GREENSOME, allPlayers, me, strokeIndex: 5 })).toEqual({ 1: 1, 2: 0 });
    expect(teamCardStrokes({ game: GREENSOME, allPlayers, me, strokeIndex: 6 })).toEqual({ 1: 0, 2: 0 });
  });
});

// #2813 — Type A: the player card shows the name, never the nickname in its
// place; the nickname only for a player without a name.
describe('buildPlayersForClient — the card shows the name, not the nickname (#2813)', () => {
  const STROKEPLAY = game('solo_strokeplay', { kind: 'solo_strokeplay' } as unknown as GameForHole['mode_config']);
  const named = (user_id: string, name: string | null, nickname: string | null): PlayerForHole => ({
    ...player(user_id, 1, 10),
    users: { name, nickname, is_guest: false },
  });
  const cardNames = (players: PlayerForHole[]) =>
    buildPlayersForClient({
      game: STROKEPLAY,
      holeNumber: 1,
      flight: players,
      allPlayers: players,
      strokeIndex: 1,
      scoresByUser: {},
      unknownPlayer: 'Ukjent',
    }).map((c) => c.name);

  it('name and nickname: the name', () => {
    expect(cardNames([named('a', 'Anders Andersen', 'AA')])).toEqual(['Anders Andersen']);
  });

  it('only a nickname: the nickname; neither: the unknown-player text', () => {
    expect(cardNames([named('a', null, 'AA'), named('b', null, null)])).toEqual(['AA', 'Ukjent']);
  });
});

// #2580 — Type A: with «Hvem sitt utslag» on, the team line «Lag 1 · …» names
// the members in the picker's order (sortByTeeShotName), so the line and the
// buttons under it agree. Without the setting the line is as before (roster
// order).
describe('buildPlayersForClient — the team line follows the tee-shot picker (#2580)', () => {
  const roster = [player('Per Hauge', 1, 10), player('Marte Lie', 1, 10), player('Jonas Berg', 1, 10), player('Sigrid Aas', 1, 10)];
  const texas = (withSetting: boolean) =>
    game('texas_scramble', {
      kind: 'texas_scramble',
      team_size: 4,
      teams_count: 1,
      team_handicap_pct: 10,
      ...(withSetting ? { min_tee_shots: 4 } : {}),
    } as GameForHole['mode_config']);
  const teamLine = (g: GameForHole) =>
    buildPlayersForClient({
      game: g,
      holeNumber: 7,
      flight: roster,
      allPlayers: roster,
      strokeIndex: 7,
      scoresByUser: {},
      unknownPlayer: 'Ukjent',
    })[0].name;

  it('with the setting: the picker order (short name, Norwegian collation)', () => {
    expect(teamLine(texas(true))).toBe('Lag 1 · Jonas, Marte, Per, Sigrid');
  });

  it('without the setting: the roster order, as before', () => {
    expect(teamLine(texas(false))).toBe('Lag 1 · Per, Marte, Jonas, Sigrid');
  });
});

// #2569 — ujevne lag. Laget på 3 i et 4-mannsspill får 80 % av snittet (16),
// samme tall som tavla og scorekortet. Med det gamle uttrykket ble det 12, og
// hull med SI 13–16 mistet slaget sitt.
describe('buildPlayersForClient — lag på 3 i et 4-mannsspill (#2569)', () => {
  const TEXAS_AT_FOUR = game('texas_scramble', {
    kind: 'texas_scramble',
    team_size: 4,
    teams_count: 2,
    team_handicap_pct: 20,
  });
  const me = player('b1', 2, 10);
  const roster = [
    player('a1', 1, 10),
    player('a2', 1, 20),
    player('a3', 1, 30),
    player('a4', 1, 40),
    me,
    player('b2', 2, 20),
    player('b3', 2, 30),
  ];

  it('laget på 3 (10/20/30) har slag til og med SI 16, ikke SI 17', () => {
    expect(teamCardStrokes({ game: TEXAS_AT_FOUR, allPlayers: roster, me, strokeIndex: 16 })[2]).toBe(1);
    expect(teamCardStrokes({ game: TEXAS_AT_FOUR, allPlayers: roster, me, strokeIndex: 17 })[2]).toBe(0);
  });

  it('laget på 4 (10/20/30/40 → 20) er uendret: slag på SI 17, to på SI 2', () => {
    expect(teamCardStrokes({ game: TEXAS_AT_FOUR, allPlayers: roster, me, strokeIndex: 17 })[1]).toBe(1);
    expect(teamCardStrokes({ game: TEXAS_AT_FOUR, allPlayers: roster, me, strokeIndex: 2 })[1]).toBe(2);
  });
});

describe('buildPlayersForClient — ulik par (#2941, F17)', () => {
  // The course has par 5 for ladies on SI 1 and 2 (men 72, ladies 74). A new
  // match gives her a dot on SI 1 and 2, as the engine does; a match created
  // before gives none.
  const lady = (p: PlayerForHole): PlayerForHole => ({ ...p, tee_gender: 'ladies' });
  const strokesOn = (g: GameForHole, allPlayers: PlayerForHole[], strokeIndex: number, holeNumber = 1) => {
    const flight = resolveFlight({ game: g, allPlayers, me: allPlayers[0] });
    const cards = buildPlayersForClient({
      game: g,
      holeNumber,
      flight,
      allPlayers,
      strokeIndex,
      scoresByUser: {},
      unknownPlayer: 'Ukjent',
      scopeHoles: MIXED_PAR_18,
    });
    return Object.fromEntries(cards.map((c) => [(c as { teamNumber?: number }).teamNumber ?? c.userId, c.extraStrokes]));
  };
  const singles = (extra: object) =>
    game('singles_matchplay', { kind: 'singles_matchplay', team_size: 1, teams_count: 2, match_strokes: 'difference', ...extra } as GameForHole['mode_config']);
  const SINGLES_PLAYERS = [player('a', 1, 0), lady(player('b', 2, 0))];

  it('ny singel: damen får en prikk på SI 1 og 2, herren ingen', () => {
    const g = singles({ par_strokes: 'difference' });
    expect(strokesOn(g, SINGLES_PLAYERS, 1)).toEqual({ a: 0, b: 1 });
    expect(strokesOn(g, SINGLES_PLAYERS, 3)).toEqual({ a: 0, b: 0 });
  });

  it('en singel opprettet før gir ingen par-prikk', () => {
    expect(strokesOn(singles({}), SINGLES_PLAYERS, 1)).toEqual({ a: 0, b: 0 });
  });

  it('foursomes: laget med kapteinen på damenes tee får lag-slagene på SI 1 og 2', () => {
    const g = game('foursomes_matchplay', {
      kind: 'foursomes_matchplay',
      team_size: 2,
      teams_count: 2,
      allowance_pct: 50,
      par_strokes: 'difference',
    } as GameForHole['mode_config']);
    const players = [player('a1', 1, 0), player('a2', 1, 0), lady(player('b1', 2, 0)), player('b2', 2, 0)];
    expect(strokesOn(g, players, 1)).toEqual({ 1: 0, 2: 1 });
    expect(strokesOn(g, players, 3)).toEqual({ 1: 0, 2: 0 });
  });
});

// #3002 (F23): a new Texas game weighs each player (NGF vedlegg C). The hole
// page reads the same home as the engine (`scrambleTeamHandicapFor`), so the
// team card gives the strokes the board counts on every index: a full team of
// four, a team of three in a game of four, and a game without the key.
describe('buildPlayersForClient — scramble-vekting som tavla (#3002, F23)', () => {
  const me = player('b1', 2, 10);
  const roster = [
    player('a1', 1, 10),
    player('a2', 1, 18),
    player('a3', 1, 27),
    player('a4', 1, 39),
    me,
    player('b2', 2, 18),
    player('b3', 2, 27),
  ];
  const config = (weighted: boolean) => ({
    kind: 'texas_scramble' as const,
    team_size: 4 as const,
    teams_count: 2,
    team_handicap_pct: 10,
    ...(weighted ? { team_handicap_rule: 'ngf_weighted' as const } : {}),
  });

  it.each([
    { label: 'med vekting', weighted: true, expected: { 1: 14, 2: 9 } },
    { label: 'uten nøkkel', weighted: false, expected: { 1: 9, 2: 7 } },
  ])('$label: kortets slag = motorens slag på hver hullindeks', ({ weighted, expected }) => {
    const engine = computeTexas({
      game: { id: 'g1', game_mode: 'texas_scramble', mode_config: config(weighted) },
      players: roster.map((p) => ({
        userId: p.user_id,
        teamNumber: p.team_number,
        flightNumber: p.flight_number,
        courseHandicap: p.course_handicap ?? 0,
      })),
      holes: [],
      scores: [],
    });
    const byTeam = Object.fromEntries(engine.teams.map((t) => [t.teamNumber, t.teamHandicap]));
    expect(byTeam).toEqual(expected);
    for (let si = 1; si <= 18; si++) {
      const strokes = teamCardStrokes({ game: game('texas_scramble', config(weighted)), allPlayers: roster, me, strokeIndex: si });
      expect(strokes).toEqual({ 1: strokesForHole(byTeam[1], si), 2: strokesForHole(byTeam[2], si) });
    }
  });
});

// #3174 — Type A: rundekortet er et vanlig scorekort der laget deler ball på noen hull.
describe('buildPlayersForClient: rundekort med lagball', () => {
  const card = game('solo_strokeplay', {
    kind: 'solo_strokeplay',
    team_size: 1,
    team_ball: [{ from: 1, to: 9, format: 'foursomes_matchplay' }],
  });
  const allPlayers = [player('selma', 1, 5), player('aksel', 1, 12), player('tuva', 2, 20), player('even', 2, 3)];
  const at = (holeNumber: number, played: GameForHole = card) =>
    buildPlayersForClient({
      game: played,
      holeNumber,
      flight: allPlayers,
      allPlayers,
      strokeIndex: 1,
      scoresByUser: {},
      unknownPlayer: '?',
    });

  it('ett kort per lag på lagball-hullene, på lagets rad og uten slag', () => {
    expect(at(9).map((p) => [p.userId, p.teamNumber, p.extraStrokes])).toEqual([
      ['aksel', 1, 0],
      ['even', 2, 0],
    ]);
  });

  it('ett kort per spiller på de andre', () => {
    expect(at(10).map((p) => p.userId)).toEqual(['selma', 'aksel', 'tuva', 'even']);
  });

  // The matches on the card give the strokes, each by its own allowance.
  it.each([
    ['rundekortet', card, [0, 0, 0, 0]],
    ['et rundekort uten lagball', { ...game('solo_strokeplay', { kind: 'solo_strokeplay', team_size: 1 }), is_round_card: true }, [0, 0, 0, 0]],
    ['et vanlig slagspill', game('solo_strokeplay', { kind: 'solo_strokeplay', team_size: 1 }), [1, 1, 2, 1]],
  ])('eget kort på hull 10, %s: slag på det vanskeligste hullet', (_what, played, strokes) => {
    expect(at(10, played).map((p) => p.extraStrokes)).toEqual(strokes);
  });
});
