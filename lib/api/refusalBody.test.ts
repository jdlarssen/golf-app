// @vitest-environment node
import { expect, it } from 'vitest';
import { refusalBody } from './refusalBody';

/** Type A (#3174): a code the released app lacks goes in `reason`, next to one it knows. */
it.each([
  ['cup_roster_locked', 'game_locked'],
  ['player_outside_matches', 'unassigned_teams'],
  ['derived_match_locked', 'not_scheduled'],
  ['waits_for_round', 'not_scheduled'],
])('%s goes out as %s', (code, error) => {
  expect(refusalBody(code)).toEqual({ error, reason: code });
});

it('a code every build knows stands alone', () => {
  expect(refusalBody('tee_missing')).toEqual({ error: 'tee_missing' });
});
