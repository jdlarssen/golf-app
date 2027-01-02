import { createHash } from 'node:crypto';

/**
 * A uuid worked out from `parts`: the same parts always give the same id. Used as
 * the primary key of a row that must be written once, however many times it is tried.
 */
export function stableId(parts: readonly string[]): string {
  const hex = createHash('sha256').update(parts.join('|')).digest('hex');
  // Shaped as a version 8 uuid (RFC 9562: the content is the application's own).
  const variant = ((parseInt(hex[16], 16) & 0x3) | 0x8).toString(16);
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-8${hex.slice(13, 16)}-${variant}${hex.slice(17, 20)}-${hex.slice(20, 32)}`;
}
