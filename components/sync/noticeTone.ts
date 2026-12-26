/**
 * The tints of the notices at the top of the page. The bar follows the page when
 * it scrolls, so a tint is mixed into the page colour and never see-through:
 * `bg-danger/[0.08]` looks the same at the top, but shows the text behind it.
 */
export const NOTICE_TONE = {
  danger: 'bg-[color-mix(in_srgb,var(--danger)_8%,var(--bg))] border-danger/30 text-danger',
  warning: 'bg-[color-mix(in_srgb,var(--warning)_10%,var(--bg))] border-warning/40 text-warning-text',
} as const;
