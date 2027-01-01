'use client';

import type { ErrorInfo } from 'next/error';
import { ErrorScreen } from '@/components/ui/ErrorScreen';

/**
 * Catch-all error-grense for `[locale]`-segmentet (#680). Fanger alt under
 * locale-layouten som ikke fanges av en mer spesifikk grense — inkludert feil i
 * `games/[id]/layout.tsx` (som game-grensen ikke dekker). Feil i selve
 * `[locale]/layout.tsx` bobler videre til `app/global-error.tsx`.
 */
export default function LocaleError({ error, retry }: ErrorInfo) {
  return (
    <ErrorScreen
      error={error}
      retry={retry}
      back={{ href: '/', labelKey: 'toHome' }}
      context="locale-error-boundary"
    />
  );
}
