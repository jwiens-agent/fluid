/**
 * Id generation: `B<n>` (boiler), `CH<n>` (chiller), `C<n>` (coil),
 * `J<n>` (junction), `P<n>` (pipe), with `n` = 1 + the highest number in use
 * for that prefix (section 2.1 of `docs/PLAN.md`).
 */
export type IdKind = 'boiler' | 'chiller' | 'coil' | 'junction' | 'pipe'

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
  let max = 0
  for (const id of taken) {
    const m = re.exec(id)
    if (m) max = Math.max(max, Number(m[1]))
  }
  let n = max + 1
  while (taken.has(`${prefix}${n}`)) n += 1
  return `${prefix}${n}`
}
