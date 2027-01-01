'use client';

import { useEffect, useState } from 'react';
import { useTranslations } from 'next-intl';
import {
  getPushState,
  enablePush,
  disablePush,
  type PushState,
} from '@/lib/pwa/push';
import { savePushSubscription, removePushSubscription } from '@/app/[locale]/profile/pushActions';
import { registerApnsToken, removeApnsToken } from '@/app/[locale]/profile/apnsActions';
import { storePlatform } from '@/lib/pwa/detect';
import { Switch } from '@/components/ui/Switch';

export function PushToggle() {
  const t = useTranslations('pushSettings');
  const [state, setState] = useState<PushState>('loading');
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    getPushState()
      .then((now) => {
        setState(now);
        // The page can be shown again with an old failure still standing.
        setFailed(false);
      })
      .catch(() => setState('unsupported'));
  }, []);

  // On desktop + Android + installed iOS this renders the toggle; on iOS Safari
  // tab it renders the install hint; when unsupported it renders nothing.
  if (state === 'loading' || state === 'unsupported') return null;

  // On a computer the browser asks, and the browser holds the block. Read after
  // the state arrives, so the server's markup never depends on it.
  const computer = storePlatform() === 'other';

  // The second argument is the APNs path, used only inside the iOS shell; in a
  // browser enablePush/disablePush ignore it and take the web-push route.
  async function change(wanted: 'on' | 'off', save: () => Promise<PushState>) {
    setBusy(true);
    setFailed(false);
    try {
      setState(await save());
    } catch (err) {
      console.error('[push] toggle failed', err);
      // Half of it may have gone through: show what the device says now. Off
      // when off was asked for is no failure, and «try again» would turn it on.
      const now = await getPushState().catch(() => null);
      if (now) setState(now);
      setFailed(!(wanted === 'off' && now === 'off'));
    } finally {
      setBusy(false);
    }
  }
  const turnOn = () => change('on', () => enablePush(savePushSubscription, registerApnsToken));
  const turnOff = () => change('off', () => disablePush(removePushSubscription, removeApnsToken));

  // Section heading lives inside the component so it never dangles on desktop /
  // unsupported (where the component returns null above). Matches the other
  // profile sections' 12 px semibold label.
  const heading = (
    <p className="mb-2 px-1 font-sans text-xs font-semibold text-muted">
      {t('sectionHeading')}
    </p>
  );

  if (state === 'ios-install') {
    return (
      <>
        {heading}
        <div
          data-testid="push-ios-install"
          className="rounded-xl border border-border bg-surface p-4"
        >
          <p className="font-serif text-base font-medium text-text">{t('iosInstallTitle')}</p>
          <p className="mt-1 text-xs text-text leading-relaxed">{t('iosInstallBody')}</p>
        </div>
      </>
    );
  }

  if (state === 'blocked') {
    return (
      <>
        {heading}
        <div className="rounded-xl border border-border bg-surface p-4">
          <p className="font-serif text-base font-medium text-text">
            {computer ? t('blockedTitleBrowser') : t('blockedTitle')}
          </p>
          <p className="mt-1 text-xs text-text leading-relaxed">{t('blockedIntro')}</p>
          <ol className="mt-2 space-y-1 text-xs text-text list-decimal list-inside">
            <li>{computer ? t('blockedBrowserStep1') : t('blockedStep1')}</li>
            <li>{computer ? t('blockedBrowserStep2') : t('blockedStep2')}</li>
            <li>{computer ? t('blockedBrowserStep3') : t('blockedStep3')}</li>
          </ol>
          <p className="mt-2 text-xs text-text">
            {computer ? t('blockedFootnoteBrowser') : t('blockedFootnote')}
          </p>
          <p className="mt-2 text-xs text-text">{t('emailBackstop')}</p>
        </div>
      </>
    );
  }

  // 'off' or 'on' — one consistent switch control for both states.
  const on = state === 'on';
  return (
    <>
      {heading}
      <div className="flex items-center justify-between gap-3 rounded-xl border border-border bg-surface p-4">
        <div className="min-w-0">
          <p className="font-serif text-base font-medium text-text">{t('title')}</p>
          <p className="text-xs text-text">
            {on ? t('on') : computer ? t('permissionNoteBrowser') : t('permissionNote')}
          </p>
          {failed && (
            <p role="status" className="mt-1 font-sans text-[12px] text-danger">
              {t('toggleFailed')}
            </p>
          )}
        </div>
        <Switch
          checked={on}
          onToggle={on ? turnOff : turnOn}
          label={t('title')}
          disabled={busy}
        />
      </div>
    </>
  );
}
