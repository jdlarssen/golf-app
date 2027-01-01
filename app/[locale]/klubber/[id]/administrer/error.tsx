'use client';

import type { ErrorInfo } from 'next/error';
import { useParams } from 'next/navigation';
import { ErrorScreen } from '@/components/ui/ErrorScreen';

/**
 * Error boundary for /klubber/[id]/administrer (#2326, trap 5). «Tilbake» goes to the club page.
 */
export default function KlubbAdministrerError({ error, retry }: ErrorInfo) {
  const params = useParams<{ id?: string }>();
  const groupId = typeof params?.id === 'string' ? params.id : undefined;

  return (
    <ErrorScreen
      error={error}
      retry={retry}
      back={groupId ? { href: `/klubber/${groupId}`, labelKey: 'toHome' } : { href: '/', labelKey: 'toHome' }}
      context="klubb-administrer-error-boundary"
    />
  );
}
