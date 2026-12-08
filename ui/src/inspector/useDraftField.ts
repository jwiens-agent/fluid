/**
 * `useDraftField.ts`: the commit-on-Enter-or-blur rule for every typed
 * Inspector field (owner decision 2026-12-07: "Save fields only after hitting
 * enter or clicking off the field").
 *
 * Typing and deleting change only the local draft. The draft is committed by
 * Enter, by blur (focus leaving the field for any reason) or when the field
 * unmounts while it still holds a valid change (the selection moved to another
 * object without a blur event); the commit goes to the object the field was
 * created for, never to a newly selected one. Esc reverts the draft.
 *
 * An invalid draft is never stored. It is registered in `invalidFields` as
 * soon as it is typed (Calculate is disabled) and its message shows with it;
 * blur leaves both in place so the user can fix the value.
 */
import { useEffect, useRef, useState, type KeyboardEvent } from 'react'
import { useFluidStore } from '../store'

export type Parsed<T> = { kind: 'skip' } | { kind: 'ok'; value: T } | { kind: 'bad'; message: string }

interface Options<T> {
  /** Key under which an invalid draft is registered in `invalidFields`. */
  key: string
  /** The text the field shows for the stored value (what Esc reverts to). */
  stored: string
  /** Parse and validate the draft text. `skip`: leave as is (untouched mixed field). */
  parse: (text: string) => Parsed<T>
  /** Store a valid value; must do nothing when it equals the stored value. */
  apply: (value: T) => void
}

export function useDraftField<T>(opts: Options<T>) {
  const [draft, setDraft] = useState(opts.stored)
  const [message, setMessage] = useState<string | null>(null)
  // `dirty`: the user typed since the last commit or revert. An untouched
  // field never commits (an SI round trip must not rewrite a stored value).
  const dirty = useRef(false)
  const latest = useRef({ opts, draft })
  latest.current = { opts, draft }
  const mountRevision = useRef(useFluidStore.getState().revision)
  const { key } = opts

  // Drop this field's error when it goes away (selection change, unmount).
  useEffect(() => () => useFluidStore.getState().setFieldValidity(key, null), [key])

  // A valid pending draft is committed when the field unmounts (the selection
  // moved without a blur). Not after undo/redo/load: those bump `revision`.
  useEffect(
    () => () => {
      if (useFluidStore.getState().revision !== mountRevision.current) return
      if (!dirty.current) return
      const { opts: o, draft: d } = latest.current
      const r = o.parse(d)
      if (r.kind === 'ok') o.apply(r.value)
    },
    [],
  )

  const register = (r: Parsed<T>) => {
    const m = r.kind === 'bad' ? r.message : null
    setMessage(m)
    useFluidStore.getState().setFieldValidity(key, m)
  }

  const commit = () => {
    if (!dirty.current) return
    const r = opts.parse(draft)
    register(r)
    if (r.kind === 'bad') return
    dirty.current = false
    if (r.kind === 'ok') opts.apply(r.value)
  }

  const onChange = (text: string) => {
    dirty.current = true
    setDraft(text)
    register(opts.parse(text))
  }

  const revert = () => {
    dirty.current = false
    setDraft(opts.stored)
    setMessage(null)
    useFluidStore.getState().setFieldValidity(key, null)
  }

  const onKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter') {
      e.preventDefault()
      commit()
    } else if (e.key === 'Escape') {
      e.preventDefault()
      e.stopPropagation()
      revert()
    }
  }

  return {
    draft,
    error: message,
    inputProps: {
      value: draft,
      onChange: (e: { target: { value: string } }) => onChange(e.target.value),
      onBlur: commit,
      onKeyDown,
    },
  }
}
