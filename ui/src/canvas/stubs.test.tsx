// E20: every stub module of PLAN section 17 exists, is typed, and does nothing
// until its wave-5 task fills it. The dispatcher must not depend on them.
// T10 retired the select stubs, T11 the place stubs, T12 the pipe stubs, T13 the segment stub.
import { render } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { BoxOverlay } from './select/BoxOverlay'

describe('wave-5 stub modules', () => {
  it.each([['BoxOverlay', BoxOverlay]])('%s renders nothing', (_n, C) => {
    const { container } = render(<C />)
    expect(container).toBeEmptyDOMElement()
  })
})
