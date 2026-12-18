// native/app/src/lib/teamScreen.test.ts
// #3097 PR 5: lagskjermens logikk. Kriterium 18 står først: «Jevne lag» i appen
// gir de samme lagene som nettet for de samme spillerne. Nettets hook
// (`useGameFormState`) kan ikke kjøres i jest, men den kaller de samme to delte
// funksjonene med flaggene og spillerne bygget slik under. Blir testen rød, har
// appen eller nettet sluttet å mate den delte regelen likt.
import { balancedTeams } from '../../../../lib/games/balancedTeams';
import { allowedTeamSizes } from '../../../../lib/games/teamFormatLimits';
import { balanceTeamSizes } from '../../../../lib/wizard/teamsScreenRules';
import type { AppGameMode } from './appFormats';
import {
  applyAssignment,
  balancePlayersOf,
  balancedAssignment,
  clearTeams,
  moveToSide,
  moveToTeam,
  randomAssignment,
  startGroupsForDraft,
  swapTeams,
  teamScreenModel,
  type TeamPick,
} from './teamScreen';
import type { GameDraft, ModeSetup } from './wizardPayload';

const PEOPLE: Record<string, { name: string | null; hcpIndex: number; pending: boolean }> = {
  a: { name: 'Kari N.', hcpIndex: 4.2, pending: false },
  b: { name: 'Ola H.', hcpIndex: 18.1, pending: false },
  c: { name: 'Per S.', hcpIndex: 11, pending: false },
  d: { name: 'Lise T.', hcpIndex: 27.5, pending: false },
  e: { name: 'Anne B.', hcpIndex: 11, pending: false },
  f: { name: null, hcpIndex: 54, pending: true },
  g: { name: 'Geir L.', hcpIndex: -1.5, pending: false },
  h: { name: 'Hilde M.', hcpIndex: 33.3, pending: false },
};
const picks = (...ids: string[]): TeamPick[] => ids.map((userId) => ({ userId, teamNumber: null }));
const person = (id: string) => PEOPLE[id] ?? null;

/** Nettets `balancePlayers` og `dealFormat`, bygget som `useGameFormState` bygger dem. */
function webDeal(mode: AppGameMode, teamSize: number, ids: string[], allowed: ReadonlySet<number>) {
  const players = ids.map((id) => {
    const p = PEOPLE[id]!;
    return { id, name: p.name ?? '', hcpIndex: p.pending ? null : p.hcpIndex };
  });
  const format = {
    isMatchplay: mode === 'singles_matchplay',
    requiresTeams: teamSize >= 2,
    isBestBall: mode === 'best_ball' && teamSize === 2,
    isParStableford: (mode === 'stableford' || mode === 'modified_stableford') && teamSize === 2,
    isPatsome: mode === 'patsome',
    isTeamMatchplay: mode === 'greensome_matchplay',
    isTexas: mode === 'texas_scramble',
    isAmbrose: mode === 'ambrose',
    isFlorida: mode === 'florida_scramble',
    isShamble: mode === 'shamble',
    teamSize,
  };
  const sizes = balanceTeamSizes(format, ids.length, allowed);
  return sizes ? balancedTeams(players, sizes).teamOf : null;
}

describe('kriterium 18: «Jevne lag» som nettet', () => {
  const cases: { mode: AppGameMode; setup: ModeSetup; size: number; ids: string[] }[] = [
    { mode: 'best_ball', setup: {}, size: 2, ids: ['a', 'b', 'c', 'd', 'e', 'g'] },
    { mode: 'stableford', setup: { stablefordTeamSize: 2 }, size: 2, ids: ['a', 'b', 'c', 'd'] },
    { mode: 'texas_scramble', setup: { teamSize: 4 }, size: 4, ids: ['a', 'b', 'c', 'd', 'e', 'f', 'g'] },
    { mode: 'texas_scramble', setup: { teamSize: 2 }, size: 2, ids: ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'] },
    { mode: 'shamble', setup: { teamSize: 3 }, size: 3, ids: ['a', 'b', 'c', 'd', 'e', 'g'] },
    { mode: 'patsome', setup: {}, size: 2, ids: ['a', 'b', 'c', 'd', 'e', 'h'] },
    { mode: 'greensome_matchplay', setup: {}, size: 2, ids: ['a', 'b', 'c', 'd'] },
  ];

  it.each(cases)('$mode à $size med $ids.length spillere', ({ mode, setup, size, ids }) => {
    const app = balancedAssignment(mode, setup, balancePlayersOf(picks(...ids), person));
    const web = webDeal(mode, size, ids, allowedTeamSizes(mode, size, 2));
    expect(web).not.toBeNull();
    expect(Object.fromEntries(Object.entries(app!).map(([id, a]) => [id, a.team]))).toEqual(web);
  });

  it('like indekser avgjøres på fullt navn, som nettet: Anne før Per', () => {
    const app = balancedAssignment('best_ball', {}, balancePlayersOf(picks('c', 'e', 'a', 'b'), person))!;
    // Sortert: Kari 4,2, Anne 11,0, Per 11,0, Ola 18,1 → lag 1 Kari og Ola, lag 2 Anne og Per.
    expect(app.a!.team).toBe(1);
    expect(app.b!.team).toBe(1);
    expect(app.e!.team).toBe(2);
    expect(app.c!.team).toBe(2);
  });

  it('knappen er av når antallet ikke går opp, og uten en eneste indeks', () => {
    expect(balancedAssignment('best_ball', {}, balancePlayersOf(picks('a', 'b', 'c'), person))).toBeNull();
    expect(balancedAssignment('best_ball', {}, balancePlayersOf(picks('f', 'f'), person))).toBeNull();
  });
});

describe('modellen', () => {
  it('best ball med fire: lagkort à 2, knappene, og flights når parene er fulle', () => {
    const p = picks('a', 'b', 'c', 'd');
    const before = teamScreenModel({ mode: 'best_ball', setup: {}, picks: p, balance: balancePlayersOf(p, person) });
    expect(before.parts).toEqual({ sides: false, teams: true, flights: false, tee: false });
    expect(before.slotsPerTeam).toBe(2);
    expect(before.canDrawRandom).toBe(true);
    expect(before.canBalance).toBe(true);
    expect(before.unassigned).toEqual(['a', 'b', 'c', 'd']);

    const dealt = applyAssignment(p, balancedAssignment('best_ball', {}, balancePlayersOf(p, person))!);
    const after = teamScreenModel({ mode: 'best_ball', setup: {}, picks: dealt, balance: balancePlayersOf(dealt, person) });
    expect(after.parts.flights).toBe(true);
    expect(after.isBalancedLayout).toBe(true);
    expect(after.teamHcp.mode).toBe('sum');
    expect(after.unassigned).toEqual([]);
    // Et bytte gjør at linja ikke forklarer fordelingen lenger.
    const swapped = swapTeams(dealt, 'a', 'c');
    expect(teamScreenModel({ mode: 'best_ball', setup: {}, picks: swapped, balance: balancePlayersOf(swapped, person) }).isBalancedLayout).toBe(false);
  });

  it('singles matchplay: to sider à én, ingen trekk-knapper, tee per spiller', () => {
    const p = picks('a', 'b');
    const m = teamScreenModel({ mode: 'singles_matchplay', setup: {}, picks: p, balance: balancePlayersOf(p, person) });
    expect(m.parts).toEqual({ sides: true, teams: false, flights: false, tee: true });
    expect(m.teams).toEqual([1, 2]);
    expect(m.slotsPerTeam).toBe(1);
    expect(m.cardsAreSides).toBe(true);
    expect(m.showDrawButtons).toBe(false);
  });

  it('trykk: flytt, bytt, side og tøm', () => {
    const p = moveToTeam(moveToTeam(picks('a', 'b', 'c'), 'a', 1), 'b', 3);
    expect(p.map((x) => [x.userId, x.teamNumber, x.flightNumber])).toEqual([
      ['a', 1, 1],
      ['b', 3, 2],
      ['c', null, undefined],
    ]);
    expect(swapTeams(p, 'a', 'b').map((x) => x.teamNumber)).toEqual([3, 1, null]);
    // Siden tar spilleren; den som sto der, går ut (kom ikke fra den andre siden).
    const sides = moveToSide(moveToSide(picks('a', 'b', 'c'), 'a', 1), 'c', 1);
    expect(sides.map((x) => x.teamNumber)).toEqual([null, null, 1]);
    // Kom spilleren fra den andre siden, bytter de.
    const swappedSides = moveToSide(moveToSide(moveToSide(picks('a', 'b'), 'a', 1), 'b', 2), 'b', 1);
    expect(swappedSides.map((x) => x.teamNumber)).toEqual([2, 1]);
    expect(clearTeams(p).every((x) => x.teamNumber === null && x.flightNumber === null)).toBe(true);
  });

  it('«Trekk tilfeldig» deler alle i lag av riktig størrelse', () => {
    const ids = ['a', 'b', 'c', 'd', 'e', 'g', 'h'];
    const drawn = randomAssignment('texas_scramble', { teamSize: 4 }, ids, () => 0.3)!;
    const sizes = Object.values(drawn).reduce<Record<number, number>>((acc, a) => {
      acc[a.team] = (acc[a.team] ?? 0) + 1;
      return acc;
    }, {});
    expect(sizes).toEqual({ 1: 4, 2: 3 });
    expect(randomAssignment('patsome', {}, ids)).toBeNull();
  });
});

describe('starttidene', () => {
  const draft = (over: Partial<GameDraft>): GameDraft => ({
    name: 'Torsdagsrunden',
    gameMode: 'best_ball',
    courseId: 'c',
    teeBoxId: 't',
    teeOffAt: '2026-09-01T07:00:00.000Z',
    players: [],
    ...over,
  });
  const four = (flight2: number) =>
    ['a', 'b', 'c', 'd', 'e', 'g'].map((userId, i) => ({
      userId,
      teeGender: 'M' as const,
      teamNumber: Math.floor(i / 2) + 1,
      flightNumber: i >= 4 ? flight2 : null,
    }));

  it('best ball med to flights: 10 minutter uten valg, og valget står', () => {
    const groups = startGroupsForDraft(draft({ players: four(2) }));
    expect(groups.map((g) => [g.group, g.offsetMinutes, g.teeOffAt])).toEqual([
      [1, 0, '2026-09-01T07:00:00.000Z'],
      [2, 10, '2026-09-01T07:10:00.000Z'],
    ]);
    expect(startGroupsForDraft(draft({ players: four(2), teeIntervalMinutes: 12 }))[1]!.offsetMinutes).toBe(12);
  });

  it('én flight, et format som går ut samlet, og «Nå» uten klokkeslett', () => {
    expect(startGroupsForDraft(draft({ players: four(1).slice(0, 4) }))).toEqual([]);
    expect(startGroupsForDraft(draft({ gameMode: 'wolf', players: four(2) }))).toEqual([]);
    const now = startGroupsForDraft(draft({ players: four(2), teeOffNow: true, teeOffAt: null }));
    expect(now.map((g) => g.teeOffAt)).toEqual([null, null]);
  });
});
