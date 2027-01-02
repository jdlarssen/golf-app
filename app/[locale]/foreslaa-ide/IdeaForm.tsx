'use client';

import { useActionState } from 'react';
import { rethrowUnlessLost } from '@/lib/forms/rethrowUnlessLost';
import { useTranslations } from 'next-intl';
import { Banner } from '@/components/ui/Banner';
import { SubmitButton } from '@/components/ui/SubmitButton';
import { submitIdea } from './actions';

type Props = {
  formId: string;
  courseSlug?: string;
  prefill?: string;
  /** What the server said about the last try, from the address. */
  pageError?: 'errorRate' | 'errorEmpty';
};
type State = { id: string; text?: string; error?: 'errorNoAnswer' | 'errorAlreadySent' };

/**
 * The idea box. `formId` becomes the id of the row, so two presses send one idea.
 * When the answer is lost, the page cannot know whether it was sent: the id and the
 * text stay, and the next press is the same one. When the first one was sent and the
 * text is another now, the next press is a new idea.
 *
 * The form belongs to the course the page is about: another course, or none, is a new
 * form with its own id and text.
 */
export function IdeaForm(props: Props) {
  return <FormForCourse key={props.courseSlug ?? ''} {...props} />;
}

function FormForCourse({ formId, courseSlug, prefill, pageError }: Props) {
  const t = useTranslations('foreslaaIde');
  const [state, action] = useActionState(
    async (prev: State, formData: FormData): Promise<State> => {
      const text = String(formData.get('text') ?? '');
      try {
        const answer = await submitIdea(formData);
        return answer ? { id: crypto.randomUUID(), text, error: 'errorAlreadySent' } : prev;
      } catch (err) {
        rethrowUnlessLost(err);
        console.error('[IdeaForm] no answer', err);
        return { id: prev.id, text, error: 'errorNoAnswer' };
      }
    },
    { id: formId },
  );

  // The form's own message is always newer: it comes after the page did.
  const error = state.error ?? pageError;

  return (
    <form action={action}>
      <input type="hidden" name="id" value={state.id} />
      {/* #2277: lets submitIdea tell an untouched prefill from an idea
          and keep ?bane on its error redirect. */}
      {courseSlug && <input type="hidden" name="bane" value={courseSlug} />}
      {prefill && <input type="hidden" name="prefill" value={prefill} />}
      <div className="space-y-4">
        {error && <Banner tone="error">{t(error)}</Banner>}
        <div>
          <label htmlFor="idea-text" className="block font-sans text-sm font-medium text-text mb-2">
            {t('fieldLabel')}
          </label>
          <textarea
            id="idea-text"
            name="text"
            rows={5}
            maxLength={2000}
            placeholder={t('fieldPlaceholder')}
            defaultValue={state.text ?? prefill}
            className="w-full resize-none rounded-xl border border-border bg-bg px-4 py-3 font-sans text-sm text-text placeholder:text-muted focus:ring-2 focus:ring-primary/30 leading-relaxed"
            aria-describedby={courseSlug ? 'idea-helper' : 'idea-helper idea-public'}
          />
          <p id="idea-helper" className="mt-1.5 font-sans text-xs text-muted">
            {t('fieldHelper')}
          </p>
          {/* Ideas are published openly on GitHub; a course report is not. */}
          {!courseSlug && (
            <p id="idea-public" className="mt-1.5 font-sans text-xs font-medium text-text">
              {t('publicNotice')}
            </p>
          )}
        </div>

        <SubmitButton className="w-full" pendingLabel={t('submitPending')}>
          {t('submitLabel')}
        </SubmitButton>
      </div>
    </form>
  );
}
