'use client';

import type { ErrorInfo } from 'next/error';
import { ErrorScreen } from '@/components/ui/ErrorScreen';

/**
 * Error boundary for «Rapporter» (#3019, AGENTS.md trap 5): the page reads the
 * reports and its actions rename a round or clear its prizes, so a thrown
 * read or write never reaches the admin as a raw 500.
 */
export default function ReportsError({ error, retry }: ErrorInfo) {
  return (
    <ErrorScreen
      error={error}
      retry={retry}
      back={{ href: '/admin', labelKey: 'toHome' }}
      context="admin-reports-error-boundary"
    />
  );
}
