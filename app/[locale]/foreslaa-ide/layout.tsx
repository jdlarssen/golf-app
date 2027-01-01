import type { ReactNode } from 'react';
import { IntlScope } from '@/components/i18n/IntlScope';

/** The idea box is a client component with its own texts (#3199). */
export default function ForeslaaIdeLayout({ children }: { children: ReactNode }) {
  return <IntlScope namespaces={['foreslaaIde']}>{children}</IntlScope>;
}
