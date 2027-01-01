'use client';

import { SignedOutReturn } from '@/components/auth/SignedOutReturn';
import { usePartAfterLink } from '@/hooks/usePartAfterLink';

// On demand: a visitor who is not logged in never loads the menu's code.
const load = () => import('@/components/ui/BottomNav').then((m) => m.BottomNav);

/** `BottomNavGate`'s two parts when the page was loaded without a user (#3192). */
export function BottomNavAfterLink() {
  const found = usePartAfterLink(load);
  if (found === null) return null;
  return (
    <>
      <SignedOutReturn />
      <found.Part userId={found.userId} />
    </>
  );
}
