'use client';

import { useLocale, useTranslations } from 'next-intl';
import { redoHoles } from '@/lib/scoringLink/cardProgress';
import type { StoredLink } from '@/lib/scoringLink/storedLink';

/**
 * Where the strokes are (artboard 09): sent, or waiting on the phone. The amber
 * box comes only when a call has failed, so it does not blink at every tap.
 */
export function SyncStatus({ stored, lost }: { stored: StoredLink; lost: boolean }) {
  const t = useTranslations('scoringLink');
  const locale = useLocale();
  const count = stored.waiting.length;
  const redo = redoHoles(stored);
  const replaced = [...new Set(stored.replaced?.map((slot) => slot.hole))].sort((a, b) => a - b);
  return (
    <div role="status">
      {stored.notSaved > 0 && (
        <Note title={t('notSaved', { count: stored.notSaved })} body={t('notSavedBody')} />
      )}
      {redo.length > 0 && <Note title={t('redo', { holes: redo.join(', ') })} body={t('redoBody')} />}
      {count > 0 && lost ? (
        <Note title={t('waitingTitle', { count })} body={t('waitingBody')} />
      ) : (
        stored.notSaved === 0 && redo.length === 0 && (
          <p className="text-sm text-muted">{count > 0 ? t('sending') : t('allSent')}</p>
        )
      )}
      {replaced.length > 0 && (
        <p className="mt-2 text-sm text-text">
          {t('replaced', {
            count: replaced.length,
            holes: new Intl.ListFormat(locale === 'en' ? 'en' : 'nb', { type: 'conjunction' }).format(replaced.map(String)),
          })}
        </p>
      )}
    </div>
  );
}

export function Note({ title, body }: { title?: string; body: string }) {
  return (
    <div className="mb-2 flex gap-2.5 rounded-xl border border-warning bg-(--warning-soft) p-3 text-sm text-text last:mb-0">
      <svg
        width="20"
        height="20"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
        className="shrink-0 text-warning-text"
      >
        <path d="M10.3 3.9L1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z" />
        <path d="M12 9v4M12 17h.01" />
      </svg>
      <div className="min-w-0">
        {title && <p className="font-semibold">{title}</p>}
        <p>{body}</p>
      </div>
    </div>
  );
}
