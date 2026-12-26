'use client';

import { useRef, useState, useTransition } from 'react';
import { useTranslations } from 'next-intl';
import { Banner } from '@/components/ui/Banner';
import { Button } from '@/components/ui/Button';
import { useRouter } from '@/i18n/navigation';
import { NewOnReturn } from './NewOnReturn';
import { deleteOwnAccount } from '@/app/[locale]/profile/slett-konto/actions';

/**
 * «Slett kontoen min for alltid» (#1987) — sister of `LogoutForm`. The one
 * exit that used to leave the deleted user's strokes in the browser's local
 * base.
 *
 * Order is the rule, mirroring the app (`native/app/src/data/account.ts`):
 *  1. best-effort drain of offline strokes (bounded, never blocks). If some are
 *     left, the form says how many are lost, and the next tap deletes,
 *  2. the server delete,
 *  3. ONLY when the action returned `{ ok: true }`: wipe the local base and
 *     the owner stamp, then go to login.
 * A blocked or failed delete redirects server-side back to this page with
 * `?error=` (the action promise rejects and Next follows the redirect), so
 * the wipe below is never reached and nothing local is touched
 * — the account still exists, and so must its strokes.
 *
 * The local steps (1 and the wipe in 3) are best-effort. A cleanup chunk that
 * does not load, or a browser store that throws, never decides whether the
 * account is deleted: before the delete the form goes on to the server call,
 * and after it the form still leaves for login. Without this a throw in step 1
 * left the button dead (the re-entrancy ref stayed set), and a throw in step 3
 * left the user on the page of an account that no longer exists. Rows a failed
 * wipe leaves behind are cleared by the owner guard at the next login
 * (`ensureLocalDataOwner`).
 *
 * The strokes are sent BEFORE the transition starts: React holds back every
 * navigation until a transition ends, so «Avbryt» would wait for the deletion.
 *
 * `onSubmit` + `startTransition` instead of `<form action>`: React 19 resets a
 * form action on submit, and the client needs control after the success.
 */
export function DeleteAccountForm(props: { label: string; pendingLabel: string }) {
  return (
    <NewOnReturn>
      <Form {...props} />
    </NewOnReturn>
  );
}

function Form({ label, pendingLabel }: { label: string; pendingLabel: string }) {
  const router = useRouter();
  const t = useTranslations('profile.deleteAccount');
  const [unsent, setUnsent] = useState(0);
  const [offline, setOffline] = useState(false);
  const [sending, setSending] = useState(false);
  const [isPending, startTransition] = useTransition();
  // A ref, not `isPending`: a second tap can land before the re-render.
  const submitting = useRef(false);
  const formRef = useRef<HTMLFormElement>(null);

  return (
    <form
      ref={formRef}
      onSubmit={(event) => {
        event.preventDefault();
        if (submitting.current) return;
        // The deletion needs the server. Before the question about the strokes.
        setOffline(!navigator.onLine);
        if (!navigator.onLine) return;
        submitting.current = true;
        setSending(true);
        void (async () => {
          let cleanup: typeof import('@/lib/sync/localDataCleanup') | null = null;
          // A tap that takes the player away is a no from that moment. Next
          // keeps this page on the screen until the next one is fetched.
          let gone = false;
          const leave = (e: Event) => {
            gone ||= e.type !== 'click' || (e.target instanceof Element && e.target.closest('a[href]') !== null);
          };
          document.addEventListener('click', leave, true);
          window.addEventListener('popstate', leave);
          window.addEventListener('pagehide', leave);
          try {
            cleanup = await import('@/lib/sync/localDataCleanup');
            const left = unsent > 0 ? 0 : await cleanup.unsentAfterDrainBrowser();
            if (left > 0 && !gone) {
              setUnsent(left);
              setSending(false);
              submitting.current = false;
              return;
            }
          } catch (error) {
            console.error('[DeleteAccountForm] drain before deletion failed', error);
          } finally {
            document.removeEventListener('click', leave, true);
            window.removeEventListener('popstate', leave);
            window.removeEventListener('pagehide', leave);
          }
          setSending(false);
          if (gone || !formRef.current) {
            submitting.current = false;
            return;
          }
          startTransition(async () => {
            let result: Awaited<ReturnType<typeof deleteOwnAccount>>;
            try {
              result = await deleteOwnAccount();
            } catch (error) {
              setUnsent(0);
              submitting.current = false;
              throw error;
            }
            if (result?.ok !== true) {
              setUnsent(0);
              submitting.current = false;
              return;
            }
            // The account IS deleted from here on. Whatever the cleanup does,
            // the user leaves for login.
            try {
              cleanup ??= await import('@/lib/sync/localDataCleanup');
              await cleanup.finishAccountDeletionBrowser();
            } catch (error) {
              console.error('[DeleteAccountForm] local cleanup after deletion failed', error);
            }
            router.replace('/login?melding=konto_slettet');
          });
        })();
      }}
    >
      {(offline || unsent > 0) && (
        <div className="mb-3">
          <Banner tone="warning">{offline ? t('offline') : t('unsent', { count: unsent })}</Banner>
        </div>
      )}
      <Button
        type="submit"
        data-testid="delete-account-submit"
        className="w-full"
        style={{ background: 'var(--danger-deep)', borderColor: 'var(--danger-deep)' }}
        pending={sending || isPending}
        pendingLabel={pendingLabel}
      >
        {unsent > 0 ? t('deleteAnyway') : label}
      </Button>
    </form>
  );
}
