import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { IntlScope } from '@/components/i18n/IntlScope';
import { ScoringLinkPage } from './ScoringLinkPage';

// The scoring link's page (#3174, artboard 09): a group keeps its card in the
// browser, without an account and without the app. The one place the web still
// enters strokes for a cup round (exception to the owner's rule of 27.09).
//
// The page is the same static shell for everyone. The key is after `#`, which
// only the browser sees; the card comes from /api/foring.

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('scoringLink');
  return {
    title: t('metaTitle'),
    robots: { index: false, follow: false },
    referrer: 'no-referrer',
  };
}

export default function Page() {
  return (
    <IntlScope namespaces={['scoringLink']}>
      <ScoringLinkPage />
    </IntlScope>
  );
}
