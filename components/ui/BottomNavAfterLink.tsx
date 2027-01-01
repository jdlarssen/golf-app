'use client';

import { SignedOutReturn } from '@/components/auth/SignedOutReturn';
import { BottomNav } from '@/components/ui/BottomNav';
import { useUserIdAfterLink } from '@/hooks/useUserIdAfterLink';

/** `BottomNavGate`'s two parts when the page was loaded without a user (#3192). */
export function BottomNavAfterLink() {
  const userId = useUserIdAfterLink();
  if (userId === null) return null;
  return (
    <>
      <SignedOutReturn />
      <BottomNav userId={userId} />
    </>
  );
}
