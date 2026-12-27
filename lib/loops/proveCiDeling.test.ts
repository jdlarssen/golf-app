// A trial of the split CI check (#3245). This branch is never merged: the test
// is red on GitHub on purpose, to show which job stops on it.
import { expect, it } from 'vitest';

it('trial: vitest is red on GitHub', () => {
  expect(process.env.CI).toBeUndefined();
});
