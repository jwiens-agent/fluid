/**
 * Id generation: `B<n>` (boiler), `CH<n>` (chiller), `C<n>` (coil),
 * `J<n>` (junction), `P<n>` (pipe), with `n` = 1 + the highest number in use
 * for that prefix (section 2.1 of `docs/PLAN.md`).
 */
export type IdKind = 'boiler' | 'chiller' | 'coil' | 'junction' | 'pipe'

/** Schema limit on id length. */
const MAX_ID_LENGTH = 64

export const ID_PREFIX: Record<IdKind, string> = {
  boiler: 'B',
  chiller: 'CH',
  coil: 'C',
  junction: 'J',
  pipe: 'P',
}

/**
 * The next id for `kind`, given every id currently in use (components,
 * junctions and pipes together). Never returns an id that is in `used`.
 */
export function nextId(kind: IdKind, used: Iterable<string>): string {
  const prefix = ID_PREFIX[kind]
  const taken = new Set(used)
  const re = new RegExp(`^${prefix}(\\d+)$`)
  let max = 0n
  for (const id of taken) {
    const m = re.exec(id)
    if (m) {
      const v = BigInt(m[1])
      if (v > max) max = v
    }
  }
  const next = `${prefix}${max + 1n}`
  if (next.length <= MAX_ID_LENGTH && !taken.has(next)) return next
  // max + 1 does not fit the schema limit: use the smallest positive unused
  // n. Terminates because `taken` is finite.
  let n = 1
  while (taken.has(`${prefix}${n}`)) n += 1
  return `${prefix}${n}`
}
