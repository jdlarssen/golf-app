'use client';

import { useActionState, type ReactNode } from 'react';
import { useTranslations } from 'next-intl';
import { useReportRefusal } from '@/components/ui/AddressMessage';
import { Banner } from '@/components/ui/Banner';
import { keepOnReset } from '@/components/ui/keepOnReset';
import { SubmitButton } from '@/components/ui/SubmitButton';
import { updateUser, type UpdateUserResult } from './actions';

/** The admin's form for one player. A refused save says why, and what was typed stands. */
export function PlayerForm({ children }: { children: ReactNode }) {
  const t = useTranslations('admin.players.profile');
  const [{ error }, save] = useActionState<UpdateUserResult, FormData>(updateUser, { error: '' });
  useReportRefusal(error);
  return (
    <form ref={keepOnReset} action={save} className="space-y-3" data-testid="admin-player-form">
      {children}
      {error && (
        <Banner tone="error" testId="admin-player-form-error">
          {t(`errors.${error}`)}
        </Banner>
      )}
      <SubmitButton className="w-full" pendingLabel={t('savingBusy')}>
        {t('saveButton')}
      </SubmitButton>
    </form>
  );
}
