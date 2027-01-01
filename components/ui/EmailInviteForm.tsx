'use client';

import { createContext, use, useActionState, useEffect, useRef, useState, type ReactNode } from 'react';
import { Input } from './Input';
import { SubmitButton } from './SubmitButton';

/** A refused invitation: why, and the address as it was typed. */
export type RefusedEmail = { reason: string; email: string };

type EmailInviteAction = (
  before: RefusedEmail | null,
  form: FormData,
) => Promise<RefusedEmail | null>;

const Scope = createContext<{
  refused: RefusedEmail | null;
  submit: (form: FormData) => void;
} | null>(null);

function useScope() {
  const scope = use(Scope);
  if (!scope) throw new Error('EmailInviteForm must stand inside EmailInviteScope');
  return scope;
}

/**
 * #3199: «inviter på e-post» for a club and for Tørny. A refusal is the action's
 * answer, never a redirect: a redirect loads the page again with an empty field.
 * The scope goes around the page, so the receipt at the top can leave when the
 * form further down is refused.
 */
export function EmailInviteScope({
  action,
  children,
}: {
  action: EmailInviteAction;
  children: ReactNode;
}) {
  const [refused, submit] = useActionState(action, null);
  return <Scope value={{ refused, submit }}>{children}</Scope>;
}

/**
 * The page's receipts. The one that stood there when an address was refused
 * leaves. One that comes later («Avslå», «Send på nytt») shows, though the
 * refusal still stands in the form.
 *
 * `children` is a new object each time the server draws the page, and the same
 * one when only the form answers. That tells an old receipt from a new one.
 */
export function UntilRefused({ children }: { children: ReactNode }) {
  const { refused } = useScope();
  const [last, setLast] = useState<{ refused: RefusedEmail | null; receipt: ReactNode }>({
    refused,
    receipt: null,
  });
  if (last.refused !== refused) setLast({ refused, receipt: children });
  return refused && last.receipt === children ? null : children;
}

export function EmailInviteForm({
  id,
  label,
  placeholder,
  hint,
  required,
  reasons,
  submitLabel,
  pendingLabel,
  className,
  children,
}: {
  id: string;
  label: string;
  placeholder: string;
  hint?: string;
  required?: boolean;
  /** One text per reason; `unknown` covers a reason without a text of its own. */
  reasons: Record<string, string>;
  submitLabel: string;
  pendingLabel: string;
  className?: string;
  /** Hidden fields. */
  children?: ReactNode;
}) {
  const { refused, submit } = useScope();
  const field = useRef<HTMLInputElement>(null);

  // The field takes the focus, so a screen reader reads the reason with it.
  useEffect(() => {
    if (refused) field.current?.focus();
  }, [refused]);

  return (
    <form action={submit} className={className}>
      {children}
      <Input
        id={id}
        ref={field}
        name="email"
        type="email"
        label={label}
        placeholder={placeholder}
        // React empties the form when the action is done; this is what it empties to.
        defaultValue={refused?.email ?? ''}
        autoComplete="off"
        required={required}
        hint={hint}
        error={refused ? (reasons[refused.reason] ?? reasons.unknown) : undefined}
      />
      <SubmitButton className="w-full" pendingLabel={pendingLabel}>
        {submitLabel}
      </SubmitButton>
    </form>
  );
}
