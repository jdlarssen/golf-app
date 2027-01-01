'use client';

import type { ErrorInfo } from 'next/error';
import { ErrorScreen } from '@/components/ui/ErrorScreen';

/**
 * Error boundary for the scoring link's page (#3174). The strokes are on the
 * phone, so «Prøv igjen» picks up where the group was.
 */
export default function ScoringLinkError({ error, retry }: ErrorInfo) {
  return (
    <ErrorScreen
      error={error}
      retry={retry}
      back={{ href: '/', labelKey: 'toHome' }}
      context="scoring-link-error-boundary"
    />
  );
}
