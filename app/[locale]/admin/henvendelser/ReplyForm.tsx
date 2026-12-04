'use client';

import { useActionState, useState } from 'react';
import { SubmitButton } from '@/components/ui/SubmitButton';
import { Banner } from '@/components/ui/Banner';
import { CONTACT_REPLY_MAX } from '@/lib/contact/limits';
import { sendContactReplyAction, type ContactReplyError, type ReplyFormState } from './actions';

export type ReplyFormLabels = {
  label: string;
  help: string;
  send: string;
  sending: string;
  errors: Record<ContactReplyError, string>;
};

const INITIAL: ReplyFormState = { error: null };

/**
 * #3074: the reply to one e-mail to «Kontakt oss». The text lives in state,
 * so a failed send keeps what the admin wrote; a sent reply goes back to the
 * list. The page passes the texts in, so this needs no client namespace.
 */
export function ReplyForm({ id, labels }: { id: string; labels: ReplyFormLabels }) {
  const [reply, setReply] = useState('');
  const [state, action] = useActionState(sendContactReplyAction, INITIAL);

  return (
    <form action={action} className="space-y-2 border-t border-border pt-3">
      <input type="hidden" name="id" value={id} />
      {state.error && (
        <Banner tone={state.error === 'send_unknown' ? 'warning' : 'error'} testId="contact-reply-error">
          {labels.errors[state.error]}
        </Banner>
      )}
      <label htmlFor={`reply-${id}`} className="block font-sans text-sm font-semibold text-text">
        {labels.label}
      </label>
      <textarea
        id={`reply-${id}`}
        name="reply"
        rows={5}
        maxLength={CONTACT_REPLY_MAX}
        required
        value={reply}
        onChange={(e) => setReply(e.target.value)}
        className="w-full resize-y rounded-xl border border-border bg-bg px-4 py-3 font-sans text-sm leading-relaxed text-text placeholder:text-muted focus:ring-2 focus:ring-primary/30"
        aria-describedby={`reply-help-${id}`}
      />
      <p id={`reply-help-${id}`} className="font-sans text-xs text-muted">
        {labels.help}
      </p>
      <SubmitButton className="text-sm" pendingLabel={labels.sending} data-testid="contact-send-reply">
        {labels.send}
      </SubmitButton>
    </form>
  );
}
