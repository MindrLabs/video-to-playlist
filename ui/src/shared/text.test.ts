import { describe, expect, it } from 'vitest'
import { capitalize } from './text.ts'

describe('capitalize', () => {
  it('uppercases the first letter and keeps the rest', () => {
    expect(capitalize('minimal')).toBe('Minimal')
    expect(capitalize('oRbit')).toBe('ORbit')
  })

  it('returns an empty string unchanged', () => {
    expect(capitalize('')).toBe('')
  })
})
