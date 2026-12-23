import { afterEach, describe, expect, it, vi } from 'vitest';
import { readTestLinks } from './testLinks';

vi.mock('server-only', () => ({}));

afterEach(() => {
  vi.unstubAllEnvs();
});

// Made-up links only: the real ones are never written in this repo (#3164).
const IOS = 'https://testflight.apple.com/join/EXAMPLE1';
const GROUP = 'https://groups.google.com/g/example-testers';

describe('readTestLinks', () => {
  it.each<[string, string | undefined, string | undefined, string | null, string | null]>([
    ['unset', undefined, undefined, null, null],
    ['empty', '', '', null, null],
    ['right', IOS, GROUP, IOS, GROUP],
    ['only iOS', IOS, undefined, IOS, null],
    ['only Android', undefined, GROUP, null, GROUP],
    ['http', IOS.replace('https', 'http'), GROUP.replace('https', 'http'), null, null],
    ['wrong host', 'https://example.com/join/EXAMPLE1', 'https://example.com/g/x', null, null],
    ['look-alike host', 'https://testflight.apple.com.example.com/join/X', 'https://groups.google.com.example.com/g/x', null, null],
    ['swapped', GROUP, IOS, null, null],
    ['prefix alone', 'https://testflight.apple.com/join/', 'https://groups.google.com/g/', null, null],
    ['pasted with spaces', ` ${IOS}\n`, ` ${GROUP} `, IOS, GROUP],
  ])('%s', (_name, ios, group, expectedIos, expectedGroup) => {
    vi.stubEnv('APP_TEST_IOS_URL', ios);
    vi.stubEnv('APP_TEST_ANDROID_GROUP_URL', group);
    expect(readTestLinks()).toEqual({ ios: expectedIos, androidGroup: expectedGroup });
  });
});
