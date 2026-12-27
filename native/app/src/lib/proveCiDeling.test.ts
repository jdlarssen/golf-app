// native/app/src/lib/proveCiDeling.test.ts
// A trial of the split CI check (#3245). This branch is never merged: the test
// is red on GitHub on purpose, to show which job stops on it.
it('trial: the app tests are red on GitHub', () => {
  expect(process.env.CI).toBeUndefined();
});
