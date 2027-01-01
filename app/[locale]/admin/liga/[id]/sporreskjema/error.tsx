'use client';

import type { ErrorInfo } from 'next/error';
import { ErrorScreen } from '@/components/ui/ErrorScreen';

/**
 * #3044: the page reads the answers with the service role and throws on a failed
 * read, so it has its own boundary (trap 5).
 */
export default function AdminLeagueSurveyError({ error, retry }: ErrorInfo) {
  return (
    <ErrorScreen
      error={error}
      retry={retry}
      back={{ href: '/admin', labelKey: 'toHome' }}
      context="admin-league-survey-error-boundary"
    />
  );
}
