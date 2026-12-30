'use client';

import { ErrorScreen } from '@/components/ui/ErrorScreen';

/** The page for a whole knockout could not be read (#3199). */
export default function KnockoutError({
  error,
  unstable_retry,
}: {
  error: Error & { digest?: string };
  unstable_retry: () => void;
}) {
  return (
    <ErrorScreen
      error={error}
      retry={unstable_retry}
      back={{ href: '/', labelKey: 'toHome' }}
      context="knockout-error-boundary"
    />
  );
}
