'use client';

import type { ErrorInfo } from 'next/error';
import { ErrorScreen } from '@/components/ui/ErrorScreen';

/**
 * Feil-grense for liga-embedden (#1024). Fanger ukontrollerte throws fra
 * server-komponenten så en klubbside aldri viser en rå 500 inne i iframen.
 */
export default function EmbedLigaError({ error, retry }: ErrorInfo) {
  return (
    <ErrorScreen
      error={error}
      retry={retry}
      back={{ href: '/', labelKey: 'toHome' }}
      context="embed-liga-error-boundary"
    />
  );
}
