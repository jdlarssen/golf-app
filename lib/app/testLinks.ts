import 'server-only';
import type { TestLinks } from './appLaunch';

/**
 * The open test links (#3164). They live in the environment, never in this
 * public repo, and have no `NEXT_PUBLIC_` prefix so they stay out of the
 * JavaScript anyone can download: server pages pass them down as a prop.
 *
 * A variable that is unset or does not start as expected means no test channel
 * for that platform. Removing both turns the offer off.
 */
const PREFIXES = {
  ios: 'https://testflight.apple.com/join/',
  androidGroup: 'https://groups.google.com/g/',
} as const;

function accept(raw: string | undefined, prefix: string): string | null {
  const value = raw?.trim();
  return value && value.startsWith(prefix) && value.length > prefix.length ? value : null;
}

export function readTestLinks(): TestLinks {
  return {
    ios: accept(process.env.APP_TEST_IOS_URL, PREFIXES.ios),
    androidGroup: accept(process.env.APP_TEST_ANDROID_GROUP_URL, PREFIXES.androidGroup),
  };
}
