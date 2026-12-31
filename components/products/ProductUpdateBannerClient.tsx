'use client';

import { useState, useTransition } from 'react';
import { useTranslations } from 'next-intl';
import { markOneAsRead } from '@/app/[locale]/innboks/actions';
import { SmartLink } from '@/components/ui/SmartLink';

/** News closed since the app was opened: on the browser's way back, Next shows the page as it was. */
const closed = new Set<string>();

/**
 * Dismissible in-app banner for new product updates (issue #202).
 *
 * Champagne-stripe på venstre kant (samme aksent som unread-stripe i
 * NotificationCard) for visuell konsistens. Dismiss er optimistisk —
 * banneret forsvinner umiddelbart fra DOM-en, mens markOneAsRead-action
 * sendes i bakgrunnen.
 *
 * Går skrivingen i vasken, kommer banneret tilbake med en diskret feillinje
 * (#1665) — samme rollback-mønster som InboxClient og MonthlyDigestToggle fikk
 * i #1394. Uten den forsvant banneret for godt i denne økta og dukket opp igjen
 * ved neste sidelast, uten forklaring.
 */
export function ProductUpdateBannerClient({
  notificationId,
  title,
  body,
  link,
  ctaLabel,
}: {
  notificationId: string;
  title: string;
  body: string;
  link: string | null;
  ctaLabel: string | null;
}) {
  const t = useTranslations('inbox');
  const [dismissed, setDismissed] = useState(() => closed.has(notificationId));
  const [failed, setFailed] = useState(false);
  const [, startTransition] = useTransition();

  if (dismissed) return null;

  function reopen() {
    closed.delete(notificationId);
    setDismissed(false);
    setFailed(true);
  }

  function handleDismiss() {
    closed.add(notificationId);
    setDismissed(true);
    startTransition(async () => {
      try {
        const result = await markOneAsRead(notificationId);
        if (!result?.ok) {
          reopen();
          return;
        }
        if (failed) setFailed(false);
      } catch (err) {
        console.error('[products] product update banner dismiss failed', err);
        reopen();
      }
    });
  }

  return (
    <div
      data-testid="product-update-banner"
      className="relative mb-4 overflow-hidden rounded-xl border border-border bg-surface px-4 py-3 pl-5"
    >
      <span
        aria-hidden
        className="absolute left-0 top-2 bottom-2 w-1 rounded-r-full"
        style={{ background: 'var(--accent)' }}
      />
      <div className="flex flex-wrap items-start gap-x-3 gap-y-1">
        <div className="min-w-0 flex-[1_1_8rem]">
          <p className="font-sans text-[14px] font-medium leading-tight text-text">
            {title}
          </p>
          <p className="mt-1 font-sans text-[13px] leading-snug text-muted">
            {body}
          </p>
          {link && ctaLabel && (
            <div className="mt-2">
              <SmartLink
                href={link}
                onClick={handleDismiss}
                className="inline-flex min-h-11 items-center rounded-full bg-primary px-4 py-2 font-sans text-[13px] font-medium text-bg transition-colors hover:bg-primary/90"
              >
                {ctaLabel}
              </SmartLink>
            </div>
          )}
        </div>
        <button
          type="button"
          aria-label={t('productUpdateDismissAria')}
          onClick={handleDismiss}
          className="-mr-1 -mt-1 ml-auto flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-muted transition-colors hover:bg-bg hover:text-text"
        >
          <span aria-hidden className="text-base leading-none">
            ✕
          </span>
        </button>
      </div>
      {failed && (
        <p
          role="status"
          data-testid="product-banner-action-error"
          className="mt-2 font-sans text-[12px] text-danger"
        >
          {t('actionFailed')}
        </p>
      )}
    </div>
  );
}
