'use client';

import { useTranslations } from 'next-intl';
import { redoHoles } from '@/lib/scoringLink/cardProgress';
import type { LinkClient } from '@/lib/scoringLink/linkClient';
import { replacedStrokes, type NamedStroke, type StoredLink } from '@/lib/scoringLink/storedLink';

/**
 * Where the strokes are (artboard 09): sent, or waiting on the phone. The amber
 * box comes only when a call has failed, so it does not blink at every tap.
 */
export function SyncStatus({ client, stored, lost }: { client: LinkClient; stored: StoredLink; lost: boolean }) {
  const t = useTranslations('scoringLink');
  const count = stored.waiting.length;
  const redo = redoHoles(stored);
  const replaced = replacedStrokes(stored);
  return (
    <div role="status">
      {stored.notSaved > 0 && (
        <Note
          title={t('notSaved', { count: stored.notSaved })}
          body={t('notSavedBody')}
          onClose={() => client.closeNotice('refused')}
        >
          <StrokeList strokes={stored.refused ?? []} />
        </Note>
      )}
      {replaced.length > 0 && (
        <Note
          title={t('replaced', { count: replaced.length })}
          body={t('replacedBody')}
          onClose={() => client.closeNotice('replaced')}
        >
          <ul>
            {replaced.map(({ playerId, name, hole, strokes, now }) => (
              <li key={`${playerId}:${hole}`}>
                {now === null
                  ? t('replacedEmpty', { name, hole, strokes })
                  : t('replacedLine', { name, hole, strokes, now })}
              </li>
            ))}
          </ul>
        </Note>
      )}
      {redo.length > 0 && <Note title={t('redo', { holes: redo.join(', ') })} body={t('redoBody')} />}
      {count > 0 && lost ? (
        <Note title={t('waitingTitle', { count })} body={t(client.getSnapshot().onlyInMemory ? 'waitingInMemory' : 'waitingBody', { count })} />
      ) : (
        stored.notSaved === 0 && redo.length === 0 && (
          <p className="text-sm text-muted">{count > 0 ? t('sending') : t('allSent')}</p>
        )
      )}
    </div>
  );
}

/** «Ola, hull 16: 5 slag» */
export function StrokeList({ strokes }: { strokes: readonly NamedStroke[] }) {
  const t = useTranslations('scoringLink');
  return (
    <ul>
      {strokes.map(({ playerId, name, hole, strokes: count, at }) => (
        <li key={`${playerId}:${hole}:${at}`}>
          {name ? t('strokeLine', { name, hole, count }) : t('strokeLineNoName', { hole, count })}
        </li>
      ))}
    </ul>
  );
}

export function Note({
  title,
  body,
  onClose,
  children,
}: {
  title?: string;
  body: string;
  onClose?: () => void;
  children?: React.ReactNode;
}) {
  const t = useTranslations('scoringLink');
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
        {children}
        <p>{body}</p>
        {onClose && (
          <button
            type="button"
            onClick={onClose}
            className="-mb-2 flex min-h-11 min-w-11 items-center font-medium text-primary underline underline-offset-[3px]"
          >
            {t('close')}
          </button>
        )}
      </div>
    </div>
  );
}
