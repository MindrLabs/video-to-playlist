import { afterEach, describe, expect, it, vi } from 'vitest'
import type { Channels } from './hex.ts'
import { assignRoles, extractPalette } from './palette.ts'

const EDGE = 120
const TOTAL = EDGE * EDGE

function buffer(fills: [Channels, number][]): Uint8ClampedArray {
  const data = new Uint8ClampedArray(TOTAL * 4)
  let pixel = 0

  for (const [[red, green, blue], share] of fills) {
    const end = pixel + Math.round(TOTAL * share)

    for (; pixel < end && pixel < TOTAL; pixel++) {
      data.set([red, green, blue, 255], pixel * 4)
    }
  }

  return data
}

function stubImage(outcome: 'load' | 'error') {
  class StubImage {
    crossOrigin = ''
    onload: (() => void) | null = null
    onerror: (() => void) | null = null
    set src(_value: string) {
      queueMicrotask(() => (outcome === 'load' ? this.onload?.() : this.onerror?.()))
    }
  }

  vi.stubGlobal('Image', StubImage)
}

function stubCanvas(data: Uint8ClampedArray) {
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({
    drawImage: vi.fn(),
    getImageData: vi.fn(() => ({ data })),
  } as unknown as CanvasRenderingContext2D)
}

afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('assignRoles', () => {
  it('puts the brightest remaining color first on dark primaries and uses light text', () => {
    expect(assignRoles(['#000000', '#646464', '#c8c8c8'])).toEqual({
      primary: '#000000',
      secondary: '#646464',
      accent: '#c8c8c8',
      text: '#f5f5f0',
    })
  })

  it('puts the darkest remaining color first on light primaries and uses dark text', () => {
    expect(assignRoles(['#ffffff', '#c8c8c8', '#646464'])).toEqual({
      primary: '#ffffff',
      secondary: '#c8c8c8',
      accent: '#646464',
      text: '#111111',
    })
  })

  it('reuses the accent as secondary when only one other color exists', () => {
    expect(assignRoles(['#0a143c', '#fac800'])).toEqual({
      primary: '#0a143c',
      secondary: '#fac800',
      accent: '#fac800',
      text: '#f5f5f0',
    })
  })

  it('falls back to a yellow accent for a single color', () => {
    expect(assignRoles(['#808080'])).toEqual({
      primary: '#808080',
      secondary: '#ffcc00',
      accent: '#ffcc00',
      text: '#f5f5f0',
    })
  })

  it('falls back to a near-black primary without colors', () => {
    expect(assignRoles([])).toEqual({
      primary: '#111111',
      secondary: '#ffcc00',
      accent: '#ffcc00',
      text: '#f5f5f0',
    })
  })
})

describe('extractPalette', () => {
  it('returns null when the image fails to load', async () => {
    stubImage('error')
    expect(await extractPalette('broken.png')).toBeNull()
  })

  it('orders swatches by population and derives roles from a stubbed two-color image', async () => {
    stubImage('load')
    stubCanvas(
      buffer([
        [[10, 20, 60], 0.75],
        [[250, 200, 0], 0.25],
      ]),
    )

    const palette = await extractPalette('cover.png')

    expect(palette?.primary).toBe('#0a143c')
    expect(palette?.accent).toBe('#fac800')
    expect(palette?.text).toBe('#f5f5f0')
    expect(palette?.swatches[0]).toBe('#0a143c')
    expect(palette?.swatches).toContain('#fac800')
  })

  it('is deterministic for the same pixels', async () => {
    stubImage('load')
    stubCanvas(
      buffer([
        [[0, 0, 0], 0.5],
        [[200, 200, 200], 0.3],
        [[100, 100, 100], 0.2],
      ]),
    )

    expect(await extractPalette('cover.png')).toEqual(await extractPalette('cover.png'))
  })
})
