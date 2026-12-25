import type { ReactNode } from 'react';
import { IntlScope } from '@/components/i18n/IntlScope';

// #3044: the form is a client component, and only this route needs its texts.
export default function Layout({ children }: { children: ReactNode }) {
  return <IntlScope namespaces={['leagueSurvey']}>{children}</IntlScope>;
}
