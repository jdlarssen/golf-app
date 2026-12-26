'use client';

import { useEffect, useState } from 'react';
import { useTranslations } from 'next-intl';
import { guardThenStart } from './guardThenStart';
import { NOTICE_TONE } from './noticeTone';

/**
 * Starts the offline-sync engine (online/focus listeners + 30s interval +
 * bootstrap drain) for every game page. Mounted from the game layout so the
 * Dexie queue drains no matter which game surface the player lands on —
 * game home, leaderboard, approve — not just the hole page (#1367).
 *
 * Deliberately NOT mounted in the locale layout: /demo must never open the
 * 'golf-app' Dexie database, /embed/* runs in third-party iframes where
 * IndexedDB may be blocked, and e2e/sync/offline-sync.spec.ts assumes /login
 * is engine-free.
 *
 * Lazy import keeps Dexie + the sync worker out of the server bundle; the
 * engine itself is idempotent (`started` flag) and SSR-safe.
 */
export function SyncBoot() {
  const t = useTranslations('SyncBanner');
  const [wipeFailed, setWipeFailed] = useState(false);
  const [retrying, setRetrying] = useState(false);

  useEffect(() => {
    void guardThenStart().then((started) => setWipeFailed(!started));
  }, []);

  if (!wipeFailed) return null;

  const handleRetry = async () => {
    setRetrying(true);
    try {
      setWipeFailed(!(await guardThenStart()));
    } finally {
      setRetrying(false);
    }
  };

  return (
    <div
      role="alert"
      className="sticky top-0 z-40 px-3 pt-2"
      style={{ paddingTop: 'max(0.5rem, env(safe-area-inset-top, 0px))' }}
    >
      <div
        data-testid="owner-wipe-failed"
        className={`flex items-center justify-between gap-2 rounded-xl border px-3 py-2 shadow-sm ${NOTICE_TONE.danger}`}
      >
        <p className="min-w-0 text-sm font-medium leading-tight">
          {t('ownerWipeFailed')}
        </p>
        <button
          type="button"
          onClick={() => void handleRetry()}
          disabled={retrying}
          className="inline-flex min-h-[44px] shrink-0 items-center rounded-full border border-current px-2.5 text-sm font-medium transition-opacity disabled:opacity-50"
        >
          {t('retry')}
        </button>
      </div>
    </div>
  );
}
