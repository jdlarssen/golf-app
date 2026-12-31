import { defineConfig, configDefaults } from 'vitest/config';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const dirname = path.dirname(fileURLToPath(import.meta.url));

/**
 * Logic tests (.test.ts) that need a browser environment.
 *
 * Making jsdom takes longer than running the tests, so a `.test.ts` runs in
 * plain Node and only `.test.tsx` gets jsdom. The exceptions are the tests
 * that reach a module using `window`, `document`, `navigator`, `localStorage`,
 * `sessionStorage` or `matchMedia`, directly or through other modules. In Node
 * such code may return early (`typeof window === 'undefined'`), and the test
 * is green without having tested anything. A test that renders a hook
 * needs a page too, but that one is red in Node.
 *
 * `tests/vitestEnvironment.test.ts` works this list out from the imports and
 * goes red when a file is missing here.
 */
const JSDOM_LOGIC_TESTS = [
  'app/[locale]/admin/games/[id]/derivedMatchPages.test.ts',
  'app/[locale]/admin/games/[id]/missingScoresPages.test.ts',
  'app/[locale]/admin/games/[id]/signups/page.test.ts',
  'app/[locale]/admin/games/[id]/status/page.test.ts',
  'app/[locale]/admin/games/new/useGameFormState.test.ts',
  'app/[locale]/admin/games/new/wizardStatePersistence.test.ts',
  'app/[locale]/admin/liga/[id]/sporreskjema/actions.test.ts',
  'app/[locale]/cup/[id]/badLink.test.ts',
  'app/[locale]/games/[id]/holes/[holeNumber]/holeLiveQueries.test.ts',
  'app/[locale]/games/[id]/holes/[holeNumber]/useMiniCupHole.test.ts',
  'app/[locale]/games/[id]/holes/[holeNumber]/useMixedRoundHole.test.ts',
  'app/[locale]/games/[id]/holes/[holeNumber]/useSideClaims.test.ts',
  'app/[locale]/games/[id]/leaderboard/holes/page.test.ts',
  'app/[locale]/games/[id]/leaderboard/sideTournament.test.ts',
  'app/[locale]/games/[id]/rediger/page.test.ts',
  'app/[locale]/games/[id]/spillere/page.test.ts',
  'app/[locale]/page.metadata.test.ts',
  'components/sync/guardThenStart.test.ts',
  'components/sync/queueLockStore.noDatabase.test.ts',
  'components/sync/queueLockStore.test.ts',
  'hooks/useUnreadNotificationsCount.test.ts',
  'lib/i18n/pathLocale.test.ts',
  'lib/leaderboard/followPlayer.test.ts',
  'lib/pwa/detect.test.ts',
  'lib/pwa/push.test.ts',
  'lib/scoringLink/linkClient.test.ts',
  'lib/scoringLink/storedLink.test.ts',
  'lib/share/useSharePng.test.ts',
  'lib/sync/localDataCleanup.test.ts',
  'lib/sync/realtime.test.ts',
  'lib/sync/realtimeChannel.test.ts',
  'lib/sync/syncWorker.test.ts',
  'lib/theme/themePreference.test.ts',
];

/** `[locale]` and `(home)` are folder names here, not glob patterns. */
const asGlob = (file: string) => file.replace(/[[\]()]/g, '\\$&');
const jsdomLogicTests = JSDOM_LOGIC_TESTS.map(asGlob);

// Nested git worktrees (other sessions) live under .claude/.claire — they
// hold full repo copies whose *.test files would otherwise be scanned by the
// parent checkout's run. CI checks out clean so never sees them; locally we
// must exclude them or every run balloons + fails on foreign node_modules.
const exclude = [
  ...configDefaults.exclude,
  'e2e/**',
  // The native app (native/app) is its own npm project with a jest-expo
  // suite — its *.test files use jest globals and must never be picked up
  // by the web's vitest run (they fail with "jest is not defined").
  'native/**',
  '**/.claude/worktrees/**',
  '**/.claire/worktrees/**',
  // Copies of the code made by the mutation tool (docs/test-discipline.md).
  'target/**',
];

export default defineConfig({
  resolve: {
    alias: {
      '@': dirname,
      // `server-only` is a Next.js marker module — fails the build if a
      // server module ends up in client code. In vitest the resolver doesn't
      // know about it, so we redirect to an empty stub.
      'server-only': path.join(dirname, 'vitest.server-only-stub.ts'),
    },
  },
  test: {
    globals: true,
    // #506: the 5000ms default is too tight for a 248-file parallel jsdom suite.
    // Heavy render tests (GameForm/GameWizard) run in ≤122ms isolated but balloon
    // to 5–7s under full-suite CPU/memory contention (10 forks saturating 10 cores
    // + jsdom GC churn), tipping over 5s non-deterministically. 20s gives ~3×
    // headroom over the worst observed (7s) without masking genuine hangs.
    testTimeout: 20_000,
    hookTimeout: 20_000,
    // `extends: true`: a project inherits nothing from the root without it.
    // `--exclude` and `--environment` on the command line do nothing with projects.
    projects: [
      {
        extends: true,
        test: {
          name: 'dom',
          environment: 'jsdom',
          setupFiles: ['./vitest.setup.ts', './vitest.setup.dom.ts'],
          include: ['**/*.{test,spec}.{tsx,jsx}', ...jsdomLogicTests],
          exclude,
        },
      },
      {
        extends: true,
        test: {
          name: 'node',
          environment: 'node',
          setupFiles: ['./vitest.setup.ts'],
          include: ['**/*.{test,spec}.{ts,mts,cts,js,mjs,cjs}'],
          exclude: [...exclude, ...jsdomLogicTests],
        },
      },
    ],
  },
});
