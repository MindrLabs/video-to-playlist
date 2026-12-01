import { describe, expect, it } from 'vitest'
import { isHex, toChannels, toHex } from './hex.ts'

describe('hex', () => {
  it('detects six-digit hex strings', () => {
    expect(isHex('#007ffb')).toBe(true)
    expect(isHex('#007ff')).toBe(false)
    expect(isHex(12)).toBe(false)
  })

  it('converts hex to channels', () => {
    expect(toChannels('#007ffb')).toEqual([0, 127, 251])
  })

  it('converts channels to hex with clamping and rounding', () => {
    expect(toHex([0, 127, 251])).toBe('#007ffb')
    expect(toHex([-5, 255.4, 300])).toBe('#00ffff')
  })
})
