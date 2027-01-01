'use client';

import type { ErrorInfo } from 'next/error';
import { useEffect } from 'react';
import { useTranslations } from 'next-intl';
import { AppShell } from './AppShell';
import { Button, LinkButton } from './Button';
import { MishapView } from '@/components/MishapView';
import { TreeScene } from '@/components/illustrations/HoleScene';

/** Next's hash of a server error, the same as in the server log. Next types what was thrown as `unknown`. */
function digestOf(error: unknown): string | undefined {
  return error instanceof Error && 'digest' in error && typeof error.digest === 'string'
    ? error.digest
    : undefined;
}

type BackTarget = { href: string; labelKey: 'toGame' | 'toHome' | 'toProfile' };

/**
 * Delt fallback-skall for rute-error-grensene (#680). Alle `error.tsx`-filene
 * — game-scoped (`games/[id]/error.tsx`), profil-scoped (`profile/error.tsx`)
 * og `[locale]`-catch-all — rendrer denne; de skiller seg bare i hvor
 * «tilbake»-lenken peker. Feilskjermen og 404 deler oppsettet i `MishapView`,
 * så de er samme familie; her ligger ballen ved et tre (`TreeScene`, #2287).
 *
 * NB: rute-grensene gir `retry`, ikke `reset`. `retry` re-fetcher og re-rendrer
 * segmentet — riktig respons på en forbigående Supabase-/nett-hikke (en ren
 * `reset` ville ikke kjørt spørringen på nytt). Typen `ErrorInfo` kommer fra
 * Next, så typesjekken feiler hvis navnet endres.
 */
export function ErrorScreen({
  error,
  retry,
  back,
  context,
}: {
  error: ErrorInfo['error'];
  retry: () => void;
  back: BackTarget;
  context: string;
}) {
  const t = useTranslations('error');
  const digest = digestOf(error);

  useEffect(() => {
    // Vercel runtime-logg; `digest` matcher server-side stacken.
    console.error(`[${context}]`, error);
  }, [error, context]);

  return (
    <AppShell flush>
      <div data-testid="error-screen">
        <MishapView
          scene={<TreeScene className="mt-6" />}
          heading={t('heading')}
          body={t('body')}
          note={
            digest && (
              <p className="font-mono text-[11px] text-muted">
                {t('reference', { digest })}
              </p>
            )
          }
        >
          <Button size="large" className="w-full leading-[normal]" onClick={retry}>
            {t('retry')}
          </Button>
          <LinkButton
            href={back.href}
            variant="quiet"
            size="tall"
            className="w-full border border-border"
          >
            {t(back.labelKey)}
          </LinkButton>
        </MishapView>
      </div>
    </AppShell>
  );
}
