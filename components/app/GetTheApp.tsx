'use client';

import { useId } from 'react';
import { useTranslations } from 'next-intl';
import {
  appChannels,
  appLaunchFlag,
  storesFor,
  type AppChannel,
  type TestLinks,
} from '@/lib/app/appLaunch';
import { useStorePlatform } from '@/hooks/useStorePlatform';
import { StoreBadges } from './StoreBadges';

/**
 * «Hent appen» on the website (#2562). Renders nothing while
 * `NEXT_PUBLIC_APP_LAUNCH` is `off`, and nothing where no store fits the
 * device (an Android phone while only the App Store is out).
 *
 * The server and the first render show every store that is out; after
 * hydration an iPhone keeps the App Store and an Android phone Google Play
 * (`useStorePlatform`, no hydration mismatch).
 *
 * - `card`: the confirmations (game page before start, sign-up) and `/demo`.
 * - `inline`: one quiet line with the badges, for the live board.
 * - `badges`: the badges alone, for the `/demo` page that points to the app.
 * - `deviceOnly`: only on a phone or tablet whose store is out. `/demo` uses
 *   it with `ios`, where the demo stays and an iPhone gets the card above it.
 * - `visitor`: the card's line for someone who may have no account (`/demo`):
 *   it does not mention logging in with the same email.
 * - `testLinks`: the card also offers the test version where a store is not out
 *   yet (#3164). Server pages pass `readTestLinks()`; the live board and `/demo`
 *   do not, since most visitors there were not invited.
 */
export function GetTheApp({
  variant = 'card',
  deviceOnly = false,
  visitor = false,
  testLinks,
  className = '',
}: {
  variant?: 'card' | 'inline' | 'badges';
  deviceOnly?: boolean;
  visitor?: boolean;
  testLinks?: TestLinks;
  className?: string;
}) {
  const t = useTranslations('getTheApp');
  const headingId = useId();
  const platform = useStorePlatform();

  if (deviceOnly && (platform === 'unknown' || platform === 'other')) {
    return null;
  }
  const flag = appLaunchFlag();
  const stores = storesFor(flag, platform);
  // Only the card has room for the test steps.
  const tests =
    variant === 'card'
      ? appChannels(flag, platform, testLinks).filter((c) => c.kind !== 'store')
      : [];
  if (stores.length === 0 && tests.length === 0) return null;

  if (variant === 'badges') {
    return (
      <div data-testid="get-the-app" className={className}>
        <StoreBadges stores={stores} />
      </div>
    );
  }

  if (variant === 'inline') {
    return (
      <div
        data-testid="get-the-app"
        className={`flex flex-col items-center gap-1.5 text-center ${className}`}
      >
        <p className="text-[13px] leading-snug text-muted">{t('inline')}</p>
        <StoreBadges stores={stores} className="justify-center" />
      </div>
    );
  }

  return (
    <section
      aria-labelledby={headingId}
      data-testid="get-the-app"
      className={`rounded-2xl border border-border bg-surface px-4 py-3.5 ${className}`}
    >
      <h2
        id={headingId}
        className="font-serif text-[17px] leading-snug font-medium text-text"
      >
        {t('title')}
      </h2>
      <p className="mt-1 text-[14px] leading-relaxed text-muted">
        {t(stores.length === 0 ? 'bodyTest' : visitor ? 'bodyVisitor' : 'body')}
      </p>
      {stores.length > 0 && <StoreBadges stores={stores} className="mt-2" />}
      {tests.map((channel) => (
        <TestChannel key={channel.platform} channel={channel} mixed={stores.length > 0} />
      ))}
    </section>
  );
}

const testLinkClass =
  'inline-flex min-h-11 items-center justify-center rounded-full border border-border px-4 py-2 text-[14px] font-semibold text-primary hover:bg-bg-tint';

/** TestFlight on iPhone, the two steps on Android (#3164). Never a store badge. */
function TestChannel({ channel, mixed }: { channel: AppChannel; mixed: boolean }) {
  const t = useTranslations('getTheApp');

  if (channel.kind === 'testflight') {
    return (
      <div className="mt-3">
        <h3 className="text-[14px] font-semibold text-text">iPhone</h3>
        <p className="text-[14px] leading-relaxed text-muted">{t('testflightHint')}</p>
        <a href={channel.url} className={`mt-2 ${testLinkClass}`}>
          {t('testflightLink')}
        </a>
      </div>
    );
  }
  if (channel.kind !== 'androidTest') return null;
  return (
    <div className="mt-3">
      <h3 className="text-[14px] font-semibold text-text">Android</h3>
      {mixed && <p className="text-[14px] leading-relaxed text-muted">{t('androidInTest')}</p>}
      <ol className="mt-2 list-decimal space-y-2 pl-5 text-[14px] text-muted">
        <li>
          <a href={channel.groupUrl} className={testLinkClass}>
            {t('androidJoin')}
          </a>
        </li>
        <li>
          <a href={channel.testingUrl} className={testLinkClass}>
            {t('androidOpen')}
          </a>
        </li>
      </ol>
      <p className="mt-2 text-[14px] leading-relaxed text-muted">{t('androidHint')}</p>
    </div>
  );
}
