'use client';

import { useRef, useState } from 'react';
import { useTranslations } from 'next-intl';
import { Banner } from '@/components/ui/Banner';
import { Button } from '@/components/ui/Button';
import { NewOnReturn } from './NewOnReturn';

/**
 * «Logg ut»-formen på profil-siden (#1404). Før POST-en til /logout kjøres
 * en best-effort drain av sync-køen og — kun når køen da er tom — en tømming
 * av de lokale tabellene, så en delt enhet står ren for nestemann. Racet mot
 * en kort timeout i `prepareLogoutBrowser`, så utloggingen aldri henger på
 * nettet; beholdt data dekkes av eierbytte-vakta i SyncBoot.
 *
 * #1790: samme runde rydder enhetens push-kobling for kontoen som logger ut
 * (server-rad + browser-abonnement + husket APNs-token), mens sesjonen ennå er
 * gyldig. Callbacken injiseres her — formen kan importere server-actions,
 * `lib/sync/` skal ikke. Best-effort inne i samme race: får ikke ryddingen
 * fullført, reddes neste konto av 42501-fallbacken i registreringen.
 *
 * Ligger det slag igjen etter forsøket på å sende, stopper utloggingen og sier
 * hvor mange, som i appen. Det skjer før oppryddingen, for spilleren kan bli.
 *
 * «Logg ut» gjelder denne nettleseren. «Logg ut på alle enheter» er for den som
 * har mistet telefonen: samme skjema med feltet `scope`, som ruta leser.
 *
 * Native `form.submit()` re-trigger IKKE onSubmit, så den programmatiske
 * innsendingen etter oppryddingen løper rett til route-handleren.
 */
export function LogoutForm(props: { label: string; pendingLabel: string }) {
  return (
    <NewOnReturn>
      <Form {...props} />
    </NewOnReturn>
  );
}

function Form({ label, pendingLabel }: { label: string; pendingLabel: string }) {
  const formRef = useRef<HTMLFormElement>(null);
  const t = useTranslations('profile');
  const [cleaning, setCleaning] = useState(false);
  const [unsent, setUnsent] = useState(0);
  const [everywhere, setEverywhere] = useState(false);
  const [offline, setOffline] = useState(false);

  return (
    <form
      ref={formRef}
      action="/logout"
      method="post"
      onSubmit={(event) => {
        event.preventDefault();
        if (cleaning) return;
        // The logout happens on the server. Before anything is cleaned up.
        setOffline(!navigator.onLine);
        if (!navigator.onLine) return;
        setCleaning(true);
        void (async () => {
          try {
            const [cleanup, push, pushActions, apnsActions] = await Promise.all([
              import('@/lib/sync/localDataCleanup'),
              import('@/lib/pwa/push'),
              import('@/app/[locale]/profile/pushActions'),
              import('@/app/[locale]/profile/apnsActions'),
            ]);
            if (unsent === 0) {
              const left = await cleanup.unsentAfterDrainBrowser();
              if (left > 0) {
                setUnsent(left);
                setCleaning(false);
                return;
              }
              // The player has left the page, and stays logged in.
              if (!formRef.current) return;
            }
            await cleanup.prepareLogoutBrowser(() =>
              push.disablePush(
                pushActions.removePushSubscription,
                apnsActions.removeApnsToken,
              ),
            );
          } catch {
            // Best-effort — utloggingen skal aldri blokkeres av opprydding.
          }
          formRef.current?.submit();
        })();
      }}
    >
      {everywhere && <input type="hidden" name="scope" value="global" />}
      {(offline || unsent > 0) && (
        <div className="mb-3">
          <Banner tone="warning">{offline ? t('logoutOffline') : t('logoutUnsent', { count: unsent })}</Banner>
        </div>
      )}
      {/* Button direkte (ikke SubmitButton): useFormStatus fyrer aldri for en
          nativ URL-action, så pending drives av oppryddings-tilstanden. */}
      <Button
        type="submit"
        variant="secondary"
        className="w-full"
        pending={cleaning}
        // The answer to the question keeps the choice it was asked about.
        onClick={() => unsent === 0 && setEverywhere(false)}
        pendingLabel={pendingLabel}
      >
        {unsent > 0 ? t('logoutAnyway') : label}
      </Button>
      {unsent > 0 && !cleaning && (
        <Button type="button" variant="ghost" className="mt-2 w-full" onClick={() => { setUnsent(0); setOffline(false); }}>
          {t('logoutCancel')}
        </Button>
      )}
      {unsent === 0 && (
        // `name` and `value` count when the page has not loaded its scripts yet.
        <button
          type="submit"
          name="scope"
          value="global"
          disabled={cleaning}
          onClick={() => setEverywhere(true)}
          className="mt-2 min-h-11 w-full text-sm text-muted underline underline-offset-[3px] disabled:opacity-50"
        >
          {t('logoutEverywhere')}
        </button>
      )}
    </form>
  );
}
