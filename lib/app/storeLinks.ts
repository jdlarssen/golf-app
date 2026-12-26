/**
 * Where the native app lives in the stores (#2562).
 *
 * Neither listing is public before release day, so these links cannot be
 * tried yet. The release runbooks (`docs/native/app-store-release.md`,
 * `play-store-release.md`) have the step that opens both before
 * `NEXT_PUBLIC_APP_LAUNCH` is switched on.
 */

/** App ID 6806675951 in App Store Connect; `/no/` is the Norwegian store. */
export const APP_STORE_URL = 'https://apps.apple.com/no/app/id6806675951';

/** `STORE_BUNDLE_ID` in `native/app/app.config.ts`. */
export const GOOGLE_PLAY_URL =
  'https://play.google.com/store/apps/details?id=no.tornygolf.app';

/**
 * Step 2 of the Android test (#3164): the Play page where a member of the test
 * group becomes a tester. Step 1, the group itself, comes from the environment
 * (`lib/app/testLinks.ts`).
 */
export const ANDROID_TESTING_URL =
  'https://play.google.com/apps/testing/no.tornygolf.app';

/**
 * Opens the Play Store app directly (the app's update guard, #2619). Falls back
 * to `GOOGLE_PLAY_URL` on phones without Play.
 */
export const GOOGLE_PLAY_MARKET_URL = 'market://details?id=no.tornygolf.app';

/**
 * Opens the TestFlight app on Tørny's page (#2975), where a tester taps
 * "Update". Apple does not document this link form, so a phone test is the
 * proof; with TestFlight installed the scheme opens the app either way. The
 * public join link is kept out of this public repo on purpose
 * (it comes from the environment, `lib/app/testLinks.ts`).
 */
export const TESTFLIGHT_APP_URL = 'itms-beta://beta.itunes.apple.com/v1/app/6806675951';

/**
 * Where "Oppdater" goes in the app's new-version sheet, the Profile row (#2975)
 * and the must-update dialog (#2619), tried in order until one opens. The
 * submission build (#3041) also goes to the TestFlight testers, so `ios` tries
 * TestFlight first: a tester gets a fix build there before the App Store page is
 * public (1 March). Without TestFlight, `openURL` throws and the App Store opens.
 * Cost: a player who has TestFlight but is no tester lands in TestFlight; that is
 * accepted. Android needs no change, since the Play listing serves the test track
 * and production alike.
 * Each build carries the links it was built with. The first build after the
 * store release sets `ios` to `[APP_STORE_URL]`; see `docs/native/app-store-release.md`.
 */
export const NEW_VERSION_LINKS: Record<'ios' | 'android', readonly string[]> = {
  ios: [TESTFLIGHT_APP_URL, APP_STORE_URL],
  android: [GOOGLE_PLAY_MARKET_URL, GOOGLE_PLAY_URL],
};

export type Store = 'appStore' | 'googlePlay';

export const STORE_URLS: Record<Store, string> = {
  appStore: APP_STORE_URL,
  googlePlay: GOOGLE_PLAY_URL,
};
