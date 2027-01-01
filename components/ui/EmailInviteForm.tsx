'use client';

import { createContext, use, useActionState, useEffect, useRef, type ReactNode } from 'react';
import { Input } from './Input';
import { SubmitButton } from './SubmitButton';
import { useReceipt } from './useReceipt';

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
 * #3199: «inviter på e-post» for a club, for Tørny and for a round. A refusal is the action's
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

/** The page's receipts, by the rule in {@link useReceipt}. */
export function UntilRefused({ children }: { children: ReactNode }) {
  return useReceipt(useScope().refused, children);
}

export function EmailInviteForm({
  id,
  label,
  labelHidden,
  placeholder,
  hint,
  required,
  disabled,
  reasons,
  submitLabel,
  pendingLabel,
  className,
  children,
}: {
  id: string;
  label: string;
  /** The heading over the form already says it. */
  labelHidden?: boolean;
  placeholder: string;
  hint?: string;
  required?: boolean;
  disabled?: boolean;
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
        labelHidden={labelHidden}
        placeholder={placeholder}
        // React empties the form when the action is done; this is what it empties to.
        defaultValue={refused?.email ?? ''}
        autoComplete="off"
        required={required}
        disabled={disabled}
        hint={hint}
        error={refused ? (reasons[refused.reason] ?? reasons.unknown) : undefined}
      />
      <SubmitButton className="w-full" disabled={disabled} pendingLabel={pendingLabel}>
        {submitLabel}
      </SubmitButton>
    </form>
  );
}
