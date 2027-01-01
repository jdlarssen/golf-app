'use client';

import type { ErrorInfo } from 'next/error';
import { ErrorScreen } from '@/components/ui/ErrorScreen';

/**
 * #3044: the questionnaire is read with the service role and throws on a failed
 * read, so it has its own boundary (trap 5).
 */
export default function LeagueSurveyError({ error, retry }: ErrorInfo) {
  return (
    <ErrorScreen
      error={error}
      retry={retry}
      back={{ href: '/', labelKey: 'toHome' }}
      context="league-survey-error-boundary"
    />
  );
}
