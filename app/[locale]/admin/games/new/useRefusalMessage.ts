import { useTranslations } from 'next-intl';
import { useReportRefusal } from '@/components/ui/AddressMessage';

/**
 * The sentence for a refused save, or null when nothing was refused. A code without a text of
 * its own still says something: a refusal is never silent.
 */
export function useRefusalMessage({ error, held = 0 }: { error: string; held?: number }): string | null {
  const t = useTranslations('wizard.errors');
  useReportRefusal(error);
  if (!error) return null;
  const key = error as Parameters<typeof t>[0];
  return t.has(key) ? t(key, { held }) : t('unexpected', { code: error });
}
