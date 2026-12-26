import type messages from '@/messages/no.json';

/**
 * Which message namespaces go to the browser (#2227).
 *
 * Without a `messages` prop, next-intl's root `NextIntlClientProvider` inlines
 * the WHOLE catalog (≈316 kB) into every page's RSC payload, including mail
 * copy, guides and landing pages no client component reads. The root layout
 * now sends only `ROOT_CLIENT_NAMESPACES`; the five heavy namespaces are added
 * by `<IntlScope>` in the layouts of the routes that need them.
 *
 * `i18n/clientNamespaces.test.ts` is the guard: it walks the import graph from
 * every route and fails when a client component reaches a namespace its route
 * does not provide, or when a namespace here is no longer used by any client
 * module.
 */
type Namespace = keyof typeof messages;

/** Namespaces client modules use on routes without a scope (≈100 kB). */
export const ROOT_CLIENT_NAMESPACES = [
  'SyncBanner',
  // #2561: the AI question on Home and the switch on Profil.
  'aiConsent',
  'allowance',
  'auth',
  'common',
  'courseForm',
  'demo',
  'error',
  // #2263: the inbox's result row (place for screen readers, matchplay outcome).
  'finishedCard',
  'game',
  // #2562: «Hent appen» on the confirmations, the live board and /demo.
  'getTheApp',
  'holes',
  'inbox',
  'installBanner',
  'installButton',
  'installInstructions',
  'kavalkade',
  'kavalkadeShare',
  'klubb',
  'leaderboard',
  'legal',
  'modes',
  'nav',
  'onboarding',
  // #2748: «Åpne i appen» on the pages a link lands on.
  'openInApp',
  'passkey',
  'payment',
  'prizes',
  'profile',
  'pushSettings',
  // #2459: «Fortsett der du slapp» on Home and its delete page.
  'resumeDraft',
  'scorecard',
  'signup',
  'spectate',
  // #2580: the hole page's tee-shot picker (≈2 kB).
  'teeShots',
] as const satisfies readonly Namespace[];

/** The heavy namespaces only some routes need; `<IntlScope>` adds them. */
export const SCOPED_NAMESPACES = [
  'admin',
  'wizard',
  'formatGuide',
  'cup',
  'liga',
  // #2840: the team form's and the team page's friend picker (≈3 kB).
  'friends',
  // #3174: the scoring link's page, for people without an account.
  'scoringLink',
  // #3044: the questionnaire to a league's players.
  'leagueSurvey',
  // #3199: the hole page's line about the match in a minicup (≈4 kB).
  'miniCup',
  // #3199: the idea box (≈2 kB).
  'foreslaaIde',
  // #3209: the hole page's line about who you play with in Byttelag (≈5 kB).
  'mixedRound',
] as const satisfies readonly Namespace[];

export type ScopedNamespace = (typeof SCOPED_NAMESPACES)[number];

/** The given top-level namespaces of a catalog, and nothing else. */
export function pickMessages<M extends Record<string, unknown>, K extends keyof M>(
  catalog: M,
  namespaces: readonly K[],
): Pick<M, K> {
  const picked = {} as Pick<M, K>;
  for (const ns of namespaces) {
    if (ns in catalog) picked[ns] = catalog[ns];
  }
  return picked;
}
