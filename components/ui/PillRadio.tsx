import type { ReactNode } from 'react';

/**
 * A native radio drawn as a 44 px pill (#2282): the 0 / 1 / 2 winner counts in
 * the side-tournament card. Chosen = a forest fill with the on-colour; not
 * chosen = the card hairline on --surface. The input is visually hidden and
 * keeps its `name`, so a form that posts it reads it straight from FormData;
 * the pill is its label and draws the focus ring (app/globals.css, #2240).
 */
export function PillRadio({
  name,
  value,
  checked,
  onChange,
  onClick,
  disabled = false,
  sizeClassName = 'px-3.5',
  children,
}: {
  /** Left out when a hidden mirror carries the value instead. */
  name?: string;
  value: string;
  checked: boolean;
  onChange: () => void;
  /** Every press, also on the chosen pill: a native radio says nothing about that one through `onChange`. */
  onClick?: () => void;
  disabled?: boolean;
  /**
   * The pill's horizontal padding and width. The format helper's count pills
   * (#2328) are 52 px wide at least, with 12 px padding.
   */
  sizeClassName?: string;
  children: ReactNode;
}) {
  return (
    <label
      className={`inline-flex h-11 shrink-0 cursor-pointer items-center justify-center whitespace-nowrap rounded-full ${sizeClassName} font-sans text-sm font-semibold tabular-nums transition-colors duration-150 has-[:disabled]:cursor-not-allowed has-[:disabled]:opacity-50 ${
        checked
          ? 'bg-primary text-white dark:text-bg'
          : 'border border-border bg-surface text-text hover:bg-primary-soft'
      }`}
    >
      <input
        type="radio"
        name={name}
        value={value}
        checked={checked}
        onChange={onChange}
        onClick={onClick}
        disabled={disabled}
        className="sr-only"
      />
      {children}
    </label>
  );
}
