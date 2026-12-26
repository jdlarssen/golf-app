import { describe, expect, it } from 'vitest';
import { balancedTeams, type BalancePlayer } from '@/lib/games/balancedTeams';
import { allowedTeamSizes } from '@/lib/games/teamFormatLimits';
import {
  balanceTeamSizes,
  publishedFlight,
  randomDrawSizes,
  teamsAssignmentParts,
  type TeamsScreenFormat,
} from './teamsScreenRules';

const NONE: TeamsScreenFormat = {
  isMatchplay: false,
  requiresTeams: false,
  isBestBall: false,
  isParStableford: false,
  isPatsome: false,
  isTeamMatchplay: false,
  isTexas: false,
  isAmbrose: false,
  isFlorida: false,
  isShamble: false,
  teamSize: 1,
};
const BEST_BALL = { ...NONE, requiresTeams: true, isBestBall: true, teamSize: 2 };
const TEXAS4 = { ...NONE, requiresTeams: true, isTexas: true, teamSize: 4 };
const PATSOME = { ...NONE, requiresTeams: true, isPatsome: true, teamSize: 2 };
const GREENSOME = { ...NONE, requiresTeams: true, isTeamMatchplay: true, teamSize: 2 };
const ids = (n: number) => Array.from({ length: n }, (_, i) => `p${i + 1}`);

describe('teamsAssignmentParts', () => {
  it('best ball: teams from two players, flights once the pairs are complete, no tee part', () => {
    expect(teamsAssignmentParts({ ...BEST_BALL, selectedPlayerIds: ids(1), teamsComplete: false })).toEqual({
      sides: false,
      teams: false,
      flights: false,
      tee: false,
    });
    expect(teamsAssignmentParts({ ...BEST_BALL, selectedPlayerIds: ids(4), teamsComplete: true })).toEqual({
      sides: false,
      teams: true,
      flights: true,
      tee: false,
    });
  });

  it('best ball in a cup: no flights part, and the tee choice in its own part (#3199)', () => {
    expect(
      teamsAssignmentParts({ ...BEST_BALL, selectedPlayerIds: ids(4), teamsComplete: true, isCupMatch: true }),
    ).toEqual({ sides: false, teams: true, flights: false, tee: true });
    // Singles matchplay carries the side, so that choice stays.
    const singles = { ...BEST_BALL, isBestBall: false, requiresTeams: false, isMatchplay: true };
    expect(
      teamsAssignmentParts({ ...singles, selectedPlayerIds: ids(2), teamsComplete: false, isCupMatch: true }),
    ).toEqual({ sides: true, teams: false, flights: false, tee: true });
  });

  it('scramble shows teams from one full team; singles matchplay shows sides', () => {
    expect(teamsAssignmentParts({ ...TEXAS4, selectedPlayerIds: ids(3), teamsComplete: false }).teams).toBe(false);
    expect(teamsAssignmentParts({ ...TEXAS4, selectedPlayerIds: ids(4), teamsComplete: false }).teams).toBe(true);
    const singles = { ...NONE, isMatchplay: true };
    expect(teamsAssignmentParts({ ...singles, selectedPlayerIds: ids(2), teamsComplete: false })).toEqual({
      sides: true,
      teams: false,
      flights: false,
      tee: true,
    });
  });
});

describe('the deal sizes', () => {
  it('«Trekk tilfeldig» only in the draw formats, and 11 à 4 is 4/4/3', () => {
    expect(randomDrawSizes(TEXAS4, 11, allowedTeamSizes('texas_scramble', 4))).toEqual([4, 4, 3]);
    expect(randomDrawSizes(TEXAS4, 9, allowedTeamSizes('texas_scramble', 4))).toBeNull();
    expect(randomDrawSizes(PATSOME, 8, allowedTeamSizes('patsome', 2))).toBeNull();
    expect(randomDrawSizes(BEST_BALL, 6, allowedTeamSizes('best_ball', 2))).toEqual([2, 2, 2]);
  });

  it('«Jevne lag»: patsome in pairs from four, team matchplay only with four', () => {
    const pairs = allowedTeamSizes('patsome', 2);
    expect(balanceTeamSizes(PATSOME, 2, pairs)).toBeNull();
    expect(balanceTeamSizes(PATSOME, 5, pairs)).toBeNull();
    expect(balanceTeamSizes(PATSOME, 6, pairs)).toEqual([2, 2, 2]);
    expect(balanceTeamSizes(GREENSOME, 4, new Set([2]))).toEqual([2, 2]);
    expect(balanceTeamSizes(GREENSOME, 3, new Set([2]))).toBeNull();
    expect(balanceTeamSizes(NONE, 4, new Set([1]))).toBeNull();
  });

  it('the same players get the same teams (the deal the web and the app both run)', () => {
    const players: BalancePlayer[] = [
      { id: 'a', name: 'Kari N.', hcpIndex: 4.2 },
      { id: 'b', name: 'Ola H.', hcpIndex: 18.1 },
      { id: 'c', name: 'Per S.', hcpIndex: 11.0 },
      { id: 'd', name: 'Lise T.', hcpIndex: 27.5 },
    ];
    const sizes = balanceTeamSizes(BEST_BALL, players.length, allowedTeamSizes('best_ball', 2));
    expect(balancedTeams(players, sizes!).teamOf).toEqual({ a: 1, d: 1, c: 2, b: 2 });
  });
});

describe('publishedFlight (#3097)', () => {
  const FLAGS = { isParStableford: false, isTexas: false, isAmbrose: false, isShamble: false, isPatsome: false, isTeamMatchplay: false };
  it('best ball and Florida keep the held flight, else the team default; the rest send the team', () => {
    expect(publishedFlight(FLAGS, 3, undefined)).toBe(2);
    expect(publishedFlight(FLAGS, 3, 1)).toBe(1);
    expect(publishedFlight({ ...FLAGS, isTexas: true }, 3, 1)).toBe(3);
    expect(publishedFlight({ ...FLAGS, isPatsome: true }, 5, null)).toBe(5);
  });
});
