'use client';

import type { ErrorInfo } from 'next/error';
import { ErrorScreen } from '@/components/ui/ErrorScreen';

/**
 * Error boundary for «Henvendelser» (#3074, AGENTS.md trap 5): the page reads
 * the e-mails to «Kontakt oss» and its actions send a reply or mark one
 * handled, so a thrown read or write never reaches the admin as a raw 500.
 */
export default function ContactError({ error, retry }: ErrorInfo) {
  return (
    <ErrorScreen
      error={error}
      retry={retry}
      back={{ href: '/admin', labelKey: 'toHome' }}
      context="admin-contact-error-boundary"
    />
  );
}
