'use client';

import { useActionState, useEffect, useRef } from 'react';
import { useTranslations } from 'next-intl';
import { Input } from '@/components/ui/Input';
import { SubmitButton } from '@/components/ui/SubmitButton';

/** A refused club: why, and both fields as they were typed. */
export type RefusedClub = {
  reason: 'not_auth' | 'name_req' | 'too_long' | 'email_req' | 'owner_not_found' | 'unknown';
  name: string;
  ownerEmail: string;
};

/**
 * The reason stands under the field it is about. One that is about neither
 * stands under the last field, next to the button.
 */
export function NewClubForm({
  action,
}: {
  action: (before: RefusedClub | null, form: FormData) => Promise<RefusedClub | null>;
}) {
  const t = useTranslations('klubb.create');
  const [refused, submit] = useActionState(action, null);
  const nameField = useRef<HTMLInputElement>(null);
  const emailField = useRef<HTMLInputElement>(null);

  const aboutName = refused?.reason === 'name_req' || refused?.reason === 'too_long';
  const why = refused
    ? t(`errors.${refused.reason}`, { email: refused.ownerEmail.trim() })
    : undefined;

  // The field takes the focus, so a screen reader reads the reason with it.
  useEffect(() => {
    if (refused) (aboutName ? nameField : emailField).current?.focus();
  }, [refused, aboutName]);

  return (
    <form action={submit} className="space-y-5">
      <Input
        id="name"
        ref={nameField}
        name="name"
        type="text"
        label={t('nameLabel')}
        placeholder={t('namePlaceholder')}
        // React empties the form when the action is done; this is what it empties to.
        defaultValue={refused?.name ?? ''}
        maxLength={60}
        required
        error={aboutName ? why : undefined}
      />
      <Input
        id="owner_email"
        ref={emailField}
        name="owner_email"
        type="email"
        label={t('ownerEmailLabel')}
        placeholder={t('ownerEmailPlaceholder')}
        defaultValue={refused?.ownerEmail ?? ''}
        autoComplete="off"
        hint={t('ownerEmailHint')}
        required
        error={aboutName ? undefined : why}
      />

      <SubmitButton className="w-full" pendingLabel={t('submitPending')}>
        {t('submitButton')}
      </SubmitButton>
    </form>
  );
}
