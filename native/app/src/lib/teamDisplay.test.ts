// #2479 (Type A): what a team is called in the app. A named team carries its
// name (`games.team_names`), every other team is «Lag N» as before.
import { teamNameOf } from './teamDisplay';

describe('teamNameOf', () => {
  it('gives the name for a named team and «Lag N» for the rest', () => {
    const nameOf = teamNameOf({ teamNames: { 1: 'Slicerne' } });
    expect(nameOf(1)).toBe('Slicerne');
    expect(nameOf(2)).toBe('Lag 2');
  });

  it('gives «Lag N» for a game without names, also a cached bundle without the field', () => {
    expect(teamNameOf({ teamNames: {} })(3)).toBe('Lag 3');
    expect(teamNameOf({})(4)).toBe('Lag 4');
    expect(teamNameOf(null)(1)).toBe('Lag 1');
  });

  it('keeps a name that looks like markup as plain text', () => {
    expect(teamNameOf({ teamNames: { 2: '<b>Slicerne</b>' } })(2)).toBe('<b>Slicerne</b>');
  });
});
