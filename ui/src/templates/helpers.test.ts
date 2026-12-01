import { beforeEach, describe, expect, it } from 'vitest'

import { byId, context2d, smoothstep } from './helpers.ts'

beforeEach(() => {
  document.body.innerHTML = '<canvas id="eq"></canvas>'
})

describe('byId', () => {
  it('returns the element with the given id', () => {
    expect(byId<HTMLCanvasElement>('eq').tagName).toBe('CANVAS')
  })

  it('throws when the element is missing', () => {
    expect(() => byId('missing')).toThrow('missing element #missing')
  })
})

describe('context2d', () => {
  it('throws when the canvas has no 2d context', () => {
    const canvas = document.createElement('canvas')
    canvas.getContext = () => null

    expect(() => context2d(canvas)).toThrow('2d canvas context unavailable')
  })
})

describe('smoothstep', () => {
  it('eases between zero and one', () => {
    expect(smoothstep(0)).toBe(0)
    expect(smoothstep(0.5)).toBe(0.5)
    expect(smoothstep(1)).toBe(1)
  })
})
