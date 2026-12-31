/**
 * UNIQUE violation (23505), or «duplicate» in the message (mocks, older
 * PostgREST). Same check as `selfRegistration.ts`.
 */
export function isDuplicateError(err: { code?: string; message?: string } | null): boolean {
  if (!err) return false;
  if (err.code === '23505') return true;
  return String(err.message ?? '')
    .toLowerCase()
    .includes('duplicate');
}
