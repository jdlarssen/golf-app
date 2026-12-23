import { describe, it, expect } from 'vitest';
import { ROUND_TEMPLATES } from './cupTemplates';
import { parseRoundSetup } from './parseRoundSetup';
import { toRoundSetup } from './roundDraft';

const id = (n: number) => `${n}${n}${n}${n}${n}${n}${n}${n}-1111-4111-8111-111111111111`;
const SETUP = toRoundSetup(ROUND_TEMPLATES[0].games, [
  { team1: [id(1), id(2)], team2: [id(3), id(4)], swapped: [] },
]);
type Loose = {
  teamBall: unknown;
  matches: Record<string, unknown>[];
  groups: { players: Record<string, unknown>[]; sides: Record<string, unknown> }[];
};

describe('parseRoundSetup', () => {
  it('takes what the app sends, and nothing more than the setup has', () => {
    expect(parseRoundSetup(JSON.parse(JSON.stringify(SETUP)))).toEqual(SETUP);
    const extra = structuredClone(SETUP) as unknown as Loose;
    extra.matches[0].status = 'finished';
    expect(parseRoundSetup(extra)).toEqual(SETUP);
  });

  it.each<[string, (setup: Loose) => void]>([
    ['a type the round has not', (s) => { s.matches[0].type = 'skins'; }],
    ['holes that are text', (s) => { s.matches[0].holes = { from: '1', to: 9 }; }],
    ['points that are not a number', (s) => { s.matches[0].winPoints = NaN; }],
    ['two matches with one id', (s) => { s.matches[1].id = s.matches[0].id; }],
    ['a player who is no id', (s) => { s.groups[0].players[0].userId = 'ola'; }],
    ['a team that is not 1 or 2', (s) => { s.groups[0].players[0].team = 3; }],
    ['a side that is no list', (s) => { s.groups[0].sides[String(s.matches[0].id)] = { side1: id(1), side2: [id(3)] }; }],
    ['no team ball list', (s) => { delete s.teamBall; }],
    ['more games than any cup has', (s) => { s.groups = Array.from({ length: 300 }, () => s.groups[0]); }],
  ])('refuses %s', (_what, change) => {
    const setup = structuredClone(SETUP) as unknown as Loose;
    change(setup);
    expect(parseRoundSetup(setup)).toBeNull();
  });

  it.each([null, undefined, [], 'x', {}])('refuses %o', (value) => {
    expect(parseRoundSetup(value)).toBeNull();
  });

  it('a match with no sides is left for the rule to explain', () => {
    const setup = structuredClone(SETUP) as unknown as Loose;
    setup.groups[0].sides = {};
    expect(parseRoundSetup(setup)?.groups[0].sides).toEqual({});
  });
});
