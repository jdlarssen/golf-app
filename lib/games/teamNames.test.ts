import { describe, expect, it } from 'vitest';
import {
  buildTeamNamesPayload,
  normaliseTeamNameInput,
  parseTeamNames,
  teamDisplayName,
  validateTeamCardName,
} from './teamNames';
import { TEAM_NAME_MAX, TEAM_NAME_MIN } from './registration';

const lag = (n: number) => `Lag ${n}`;

describe('parseTeamNames', () => {
  it('reads text keys as team numbers', () => {
    expect(parseTeamNames({ '1': 'Slicerne', '3': 'Gutta på tur' })).toEqual({
      1: 'Slicerne',
      3: 'Gutta på tur',
    });
  });

  it.each([null, undefined, [], 'Slicerne', 3])('gives {} for %j', (json) => {
    expect(parseTeamNames(json)).toEqual({});
  });

  it('leaves out bad keys, non-text and empty values', () => {
    expect(
      parseTeamNames({ '0': 'Null', '-1': 'Minus', a: 'Bokstav', '2': 7, '4': '   ', '5': ' Ørn ' }),
    ).toEqual({ 5: 'Ørn' });
  });
});

describe('teamDisplayName', () => {
  it('uses the name when the team has one', () => {
    expect(teamDisplayName({ 1: 'Slicerne' }, 1, lag)).toBe('Slicerne');
  });

  it('falls back to «Lag N» without a name', () => {
    expect(teamDisplayName({ 1: 'Slicerne' }, 3, lag)).toBe('Lag 3');
    expect(teamDisplayName(null, 2, lag)).toBe('Lag 2');
    expect(teamDisplayName(undefined, 4, lag)).toBe('Lag 4');
  });

  it('keeps markup as text', () => {
    expect(teamDisplayName({ 1: '<b>Slicerne</b>' }, 1, lag)).toBe('<b>Slicerne</b>');
  });
});

describe('normaliseTeamNameInput', () => {
  it('trims', () => expect(normaliseTeamNameInput('  Slicerne ')).toBe('Slicerne'));
  it.each(['', '   ', null, undefined])('gives null for %j', (raw) => {
    expect(normaliseTeamNameInput(raw)).toBeNull();
  });
});

describe('validateTeamCardName', () => {
  it('lets an empty field through: the team is «Lag N»', () => {
    expect(validateTeamCardName('')).toBeNull();
    expect(validateTeamCardName('  ')).toBeNull();
  });

  it.each([
    ['x'.repeat(TEAM_NAME_MIN - 1), { code: 'teamNameTooShort', min: TEAM_NAME_MIN }],
    ['x'.repeat(TEAM_NAME_MIN), null],
    ['x'.repeat(TEAM_NAME_MAX), null],
    ['x'.repeat(TEAM_NAME_MAX + 1), { code: 'teamNameTooLong', max: TEAM_NAME_MAX }],
    [`  ${'x'.repeat(TEAM_NAME_MAX)}  `, null],
  ])('%j → %j', (raw, expected) => {
    expect(validateTeamCardName(raw)).toEqual(expected);
  });

  it('the limits are 3 and 40 (owner, 20.12)', () => {
    expect([TEAM_NAME_MIN, TEAM_NAME_MAX]).toEqual([3, 40]);
  });
});

describe('buildTeamNamesPayload', () => {
  it('keeps named teams that have players, as text keys', () => {
    expect(
      buildTeamNamesPayload({ 1: ' Slicerne ', 2: '', 3: 'Tomme', 4: 'Ørna' }, [4, 1, 2, 1]),
    ).toEqual({ '1': 'Slicerne', '4': 'Ørna' });
  });

  it('gives {} with no names', () => {
    expect(buildTeamNamesPayload({}, [1, 2])).toEqual({});
  });
});
