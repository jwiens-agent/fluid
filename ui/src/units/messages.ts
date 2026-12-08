/**
 * Issue-message unit rewrite (section 48.5 of `docs/PLAN.md`). Engine messages
 * are free text, so the conversion is lexical: only a number followed by one
 * space and a unit (`F`, `BTU/hr`, `lb/hr`, `GPM`) is rewritten.
 */
import { formatQuantity, UNIT_LABEL, type Quantity, type UnitSystem } from './units'

const NUM = String.raw`-?(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d+)?`
const START = String.raw`(?<=^|[ (])`
const END = String.raw`(?=[ .,)]|$)`
const GOT = String.raw`(?: \(got (${NUM})\))?`

// A to B F / A..=B F (absolute temperatures), optional (got N).
const RANGE = new RegExp(`${START}(${NUM})( to |\\.\\.=)(${NUM}) F${GOT}${END}`, 'g')
// between A and B F: two absolute temperatures, like the `to` form.
const BETWEEN = new RegExp(`(?<=between )(${NUM})( and )(${NUM}) F${GOT}${END}`, 'g')
// N unit, optional (got N).
const TOKEN = new RegExp(`${START}(${NUM}) (F|BTU/hr·F|BTU/hr|lb/hr|GPM|CFM)${GOT}${END}`, 'g')

// A temperature difference follows one of these words, or precedes ` entered` / ` apart` (PLAN 60.5, 67.5).
const DT_PREFIXES = ['dT of ', 'dT is ', 'dT must be a number greater than ', 'within ']
const DT_SUFFIXES = [' entered', ' apart']

const si = (q: Quantity, v: string): string => formatQuantity(q, Number(v.replace(/,/g, '')), 'si', 'standard')

/** IP: returns `message` unchanged (same string). SI: every quantity token rewritten. */
export function messageInUnits(message: string, system: UnitSystem): string {
  if (system === 'ip') return message
  const temp = UNIT_LABEL.si.temp
  const rangeFn = (_m: string, a: string, sep: string, b: string, got: string | undefined): string =>
    `${si('temp', a)}${sep}${si('temp', b)} ${temp}` +
    (got === undefined ? '' : ` (got ${si('temp', got)} ${temp})`)
  const ranged = message.replace(RANGE, rangeFn).replace(BETWEEN, rangeFn)
  return ranged.replace(
    TOKEN,
    (m: string, n: string, unit: string, got: string | undefined, offset: number) => {
      let q: Quantity
      if (unit === 'F') {
        const before = ranged.slice(0, offset)
        const after = ranged.slice(offset + m.length)
        const isDelta = DT_PREFIXES.some((p) => before.endsWith(p)) || DT_SUFFIXES.some((x) => after.startsWith(x))
        q = isDelta ? 'deltaT' : 'temp'
      } else if (unit === 'BTU/hr·F') q = 'ua'
      else if (unit === 'CFM') q = 'airFlow'
      else if (unit === 'BTU/hr') q = 'load'
      else if (unit === 'lb/hr') q = 'massFlow'
      else q = 'volFlow'
      const label = UNIT_LABEL.si[q]
      return (
        `${si(q, n)} ${label}` + (got === undefined ? '' : ` (got ${si(q, got)} ${label})`)
      )
    },
  )
}
