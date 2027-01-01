'use client';

import { useEffect, useRef, useState } from 'react';
import { useTranslations } from 'next-intl';
import { isStandalone, isIos } from '@/lib/pwa/detect';
import { getPushState, enablePush, type PushState } from '@/lib/pwa/push';
import { savePushSubscription } from '@/app/[locale]/profile/pushActions';
import { registerApnsToken } from '@/app/[locale]/profile/apnsActions';

const DISMISS_KEY = 'torny-push-nudge-dismissed';

/**
 * One-time post-install prompt to turn on push. MOBILE/TABLET ONLY: shown only
 * when running as an installed PWA (isStandalone) on a touch device, push is
 * supported but off, and the nudge hasn't been dismissed. Never on desktop. (#24)
 */
export function PushNudge({
  visible,
  onVerdict,
}: {
  /** #1797: nudge-køen (HomeNudgeRail) styrer hvilken plass som faktisk vises. */
  visible: boolean;
  /** Meldes når kvalifiseringen er avklart (sync-sjekkene eller push-proben). */
  onVerdict: (qualified: boolean) => void;
}) {
  const t = useTranslations('pushSettings');
  const [show, setShow] = useState(false);
  const [done, setDone] = useState(false);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    if (!isStandalone()) {                  // installed PWA only
      onVerdict(false);
      return;
    }
    if (!isIos() && !('ontouchstart' in window)) { // touch (mobile/tablet) only
      onVerdict(false);
      return;
    }
    let dismissed = false;
    try {
      dismissed = localStorage.getItem(DISMISS_KEY) === '1';
    } catch { /* private mode */ }
    if (dismissed) {
      onVerdict(false);
      return;
    }
    let cancelled = false;
    getPushState()
      .then((s: PushState) => {
        if (cancelled) return;
        if (s === 'off') setShow(true);
        setFailed(false); // the page can be shown again with an old failure
        onVerdict(s === 'off');
      })
      // En feilet probe skal ikke kile fast køen — meld 'no' (#1797).
      .catch(() => {
        if (!cancelled) onVerdict(false);
      });
    return () => {
      cancelled = true;
    };
  }, [onVerdict]);

  function dismiss() {
    try { localStorage.setItem(DISMISS_KEY, '1'); } catch { /* ignore */ }
    setShow(false);
  }

  async function turnOn() {
    setBusy(true);
    setFailed(false);
    try {
      const next = await enablePush(savePushSubscription, registerApnsToken);
      if (next === 'on') { setDone(true); dismiss(); }
      else setShow(false); // blocked/denied — the profile row explains it
    } catch (err) {
      console.error('[push] nudge failed', err);
      setFailed(true);
    } finally {
      setBusy(false);
    }
  }

  // The done message replaces the button that had focus: move focus to it so
  // a screen reader reads it instead of losing its place.
  const doneRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (done) doneRef.current?.focus();
  }, [done]);

  if (!visible) return null; // #1797: en annen nudge holder plassen

  if (done) {
    return (
      <div
        ref={doneRef}
        role="status"
        tabIndex={-1}
        className="mb-4 rounded-xl border border-accent/40 bg-accent/10 px-4 py-3"
      >
        <p className="font-medium text-sm text-text">{t('nudgeDoneTitle')}</p>
        <p className="text-xs text-text mt-0.5">{t('nudgeDoneBody')}</p>
      </div>
    );
  }
  if (!show) return null;

  return (
    <div className="@container mb-4 rounded-xl border border-accent/40 bg-accent/10 p-4">
      <p className="font-medium text-sm text-text">{t('nudgeTitle')}</p>
      <p className="text-xs text-text mt-0.5 leading-relaxed">{t('nudgeBody')}</p>
      {failed && (
        <p role="status" className="mt-1 font-sans text-[12px] text-danger">
          {t('toggleFailed')}
        </p>
      )}
      {/* Large text: each button gets a line of its own. */}
      <div className="mt-3 flex gap-2 @max-[13rem]:flex-wrap">
        <button
          type="button"
          onClick={turnOn}
          disabled={busy}
          className="rounded-full bg-primary text-bg-tint dark:text-bg px-[min(1rem,16px)] py-2 text-sm font-medium min-h-11 disabled:opacity-50"
        >
          {t('enable')}
        </button>
        <button type="button" onClick={dismiss} className="text-text text-sm px-3 min-h-11">
          {t('nudgeLater')}
        </button>
      </div>
    </div>
  );
}
