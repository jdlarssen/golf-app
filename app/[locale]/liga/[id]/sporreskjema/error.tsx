'use client';

import { ErrorScreen } from '@/components/ui/ErrorScreen';

/**
 * #3044: the questionnaire is read with the service role and throws on a failed
 * read, so it has its own boundary (trap 5).
 */
export default function LeagueSurveyError({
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
      context="league-survey-error-boundary"
    />
  );
}
