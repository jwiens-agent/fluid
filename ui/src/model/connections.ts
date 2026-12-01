/**
 * Connection rules for `isValidConnection` (section 6 of `docs/PLAN.md`):
 * source must be a component `out` or a junction; target must be a
 * component `in` or a junction; no self-connections; a component port with
 * an existing pipe rejects a second one; no duplicate pipe between the same
 * endpoints. Stub; implemented in T8.
 */
export function isValidConnection(): boolean {
  return false;
}
