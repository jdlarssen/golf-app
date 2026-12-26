import type { ReactNode } from 'react';
import { IntlScope } from '@/components/i18n/IntlScope';

// #3199, #3209: the hole page says who you meet in a minicup, and who you play
// with in Byttelag. Both are computed on the phone.
export default function Layout({ children }: { children: ReactNode }) {
  return <IntlScope namespaces={['miniCup', 'mixedRound']}>{children}</IntlScope>;
}
