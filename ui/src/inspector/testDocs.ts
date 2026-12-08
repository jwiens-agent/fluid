// V2.1-T11 test helpers: v3 example documents the Inspector tests load.
import { readFileSync } from 'node:fs'
import { parseDrawing } from '../model/checkDrawing'
import type { Component, Room, SystemDescription } from '../model/schema'

const root = `${process.cwd()}/../schema/examples/v3/valid`

/** A shared v3 example as a document the UI can load (a diagonal duct of rc-s gets an elbow). */
export function loadExample(name: string): SystemDescription {
  const raw = JSON.parse(readFileSync(`${root}/${name}.json`, 'utf8')) as SystemDescription
  for (const d of raw.ducts) {
    const out = [d.route[0]]
    for (const q of d.route.slice(1)) {
      const p = out[out.length - 1]
      if (p.x !== q.x && p.y !== q.y) out.push({ x: q.x, y: p.y })
      out.push(q)
    }
    d.route = out
  }
  const r = parseDrawing(raw)
  if ('message' in r) throw new Error(r.message)
  return r.doc
}

export const coilOf = (doc: SystemDescription, id: string): Extract<Component, { type: 'coil' }> => {
  const c = doc.components.find((x) => x.id === id)
  if (!c || c.type !== 'coil') throw new Error(`no coil ${id}`)
  return c
}

export const roomOf = (doc: SystemDescription, id: string): Room => {
  const r = doc.rooms.find((x) => x.id === id)
  if (!r) throw new Error(`no room ${id}`)
  return r
}
