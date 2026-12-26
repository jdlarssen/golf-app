import type { ReactNode } from 'react';
import { IntlScope } from '@/components/i18n/IntlScope';

// #3199: the hole page says who you meet in a minicup, computed on the phone.
export default function Layout({ children }: { children: ReactNode }) {
  return <IntlScope namespaces={['miniCup']}>{children}</IntlScope>;
}
