'use client';

import { ErrorScreen } from '@/components/ui/ErrorScreen';

/**
 * Error boundary for the scoring link's page (#3174). The strokes are on the
 * phone, so «Prøv igjen» picks up where the group was.
 */
export default function ScoringLinkError({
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
      context="scoring-link-error-boundary"
    />
  );
}
