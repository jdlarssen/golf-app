'use client';

import { useActionState } from 'react';
import { rethrowUnlessLost } from '@/lib/forms/rethrowUnlessLost';
import { useTranslations } from 'next-intl';
import { Banner } from '@/components/ui/Banner';
import { Input } from '@/components/ui/Input';
import { SubmitButton } from '@/components/ui/SubmitButton';
import { publishProductUpdateAction } from './actions';

type Typed = { id: string; title: string; body: string; link: string; cta_label: string };

/**
 * The form for a new update. `formId` becomes the id of the row, so two presses
 * give one update. When the answer is lost, the page cannot know whether it went
 * out: the id and the text stay, and the next press is the same one. `pageError` is
 * what the server said about the last try; the form's own message is always newer.
 */
export function PublishForm({ formId, pageError }: { formId: string; pageError?: string }) {
  const t = useTranslations('admin.launches');
  const [typed, action] = useActionState(async (_prev: Typed | null, formData: FormData) => {
    try {
      await publishProductUpdateAction(formData);
      return null;
    } catch (err) {
      rethrowUnlessLost(err);
      console.error('[PublishForm] no answer', err);
      const text = (name: keyof Typed) => String(formData.get(name) ?? '');
      return { id: text('id'), title: text('title'), body: text('body'), link: text('link'), cta_label: text('cta_label') };
    }
  }, null);

  const error = typed ? t('errors.no_answer') : pageError;

  return (
    <form action={action} className="space-y-4">
      {error && <Banner tone="error">{error}</Banner>}
      <input type="hidden" name="id" value={typed?.id ?? formId} />
      <Input
        id="title"
        name="title"
        defaultValue={typed?.title}
        type="text"
        label={t('titleLabel')}
        hint={t('titleHint')}
        required
        maxLength={120}
      />
      <div>
        <label
          htmlFor="body"
          className="block text-sm font-medium text-text mb-1.5"
        >
          {t('bodyLabel')}
        </label>
        <textarea
          id="body"
          name="body"
          defaultValue={typed?.body}
          required
          rows={3}
          maxLength={400}
          className="block w-full rounded-lg border border-border bg-surface px-3 py-2 text-text placeholder:text-muted focus:border-primary focus:ring-2 focus:ring-primary/20"
          placeholder={t('bodyPlaceholder')}
        />
        <p className="mt-1.5 text-xs text-muted">
          {t('bodyHint')}
        </p>
      </div>
      <Input
        id="link"
        name="link"
        defaultValue={typed?.link}
        type="text"
        label={t('linkLabel')}
        hint={t('linkHint')}
        pattern="^/.*"
        maxLength={200}
      />
      <Input
        id="cta_label"
        name="cta_label"
        defaultValue={typed?.cta_label}
        type="text"
        label={t('ctaLabel')}
        hint={t('ctaHint')}
        maxLength={40}
      />
      <div className="pt-1">
        <SubmitButton pendingLabel={t('publishingBusy')}>{t('publishButton')}</SubmitButton>
      </div>
    </form>
  );
}
