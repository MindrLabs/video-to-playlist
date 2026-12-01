import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { Renderer } from './common.ts'

beforeEach(() => {
  document.body.innerHTML = '<div id="screen"></div>'
})

afterEach(() => {
  vi.restoreAllMocks()
  delete window.__renderer
  delete window.render
})

describe('pickScreen', () => {
  it('snaps 1920x1080 to the 16:9 logical screen and scales to the output', () => {
    expect(Renderer.pickScreen(1920, 1080)).toEqual({
      ratio: '16:9',
      width: 1280,
      height: 720,
      scale: 1.5,
    })
  })

  it('falls back to the default ratio without a usable size', () => {
    expect(Renderer.pickScreen(0, 0)).toEqual({ ratio: '16:9', width: 1280, height: 720, scale: 1 })
  })

  it('picks the nearest ratio for portrait output', () => {
    expect(Renderer.pickScreen(1080, 1920).ratio).toBe('9:16')
  })
})

describe('readSpectrum', () => {
  it('returns the frame nearest to the requested time', () => {
    const spectrum = Renderer.readSpectrum({
      frames: [[0, 1]],
      frame_rate: 30,
      band_count: 2,
      duration: 1,
    })

    expect(spectrum.frameAt(0)).toEqual([0, 1])
  })

  it('averages neighbouring frames with a Hann window', () => {
    const spectrum = Renderer.readSpectrum({
      frames: [[0], [1], [0], [1], [0]],
      frame_rate: 4,
      band_count: 1,
      duration: 1.25,
    })

    expect(spectrum.smoothedFrameAt(0.5, 1)?.[0]).toBeCloseTo(0.5, 10)
    expect(spectrum.smoothedFrameAt(0.5, 0)).toEqual([0])
  })

  it('returns null frames when the spectrum is empty', () => {
    const spectrum = Renderer.readSpectrum({})

    expect(spectrum.frameAt(0)).toBeNull()
    expect(spectrum.smoothedFrameAt(0, 1)).toBeNull()
  })
})

describe('buildMockSpectrum', () => {
  it('is deterministic and stays within [0, 1]', () => {
    const first = Renderer.buildMockSpectrum(8, 30, 1)
    const second = Renderer.buildMockSpectrum(8, 30, 1)

    expect(first.frames[0]).toEqual(second.frames[0])
    expect(first.frames).toHaveLength(30)
    expect(first.frames.flat().every((value) => value >= 0 && value <= 1)).toBe(true)
  })
})

describe('start', () => {
  it('publishes the render contract and draws frame zero when engine driven', () => {
    const rendered = vi.fn()
    window.__renderer = { props: { width: 1920, height: 1080 }, rendered }
    const context = Renderer.createContext()
    const draw = vi.fn()

    Renderer.start(context, draw)

    expect(context.isEngineDriven).toBe(true)
    expect(window.__renderer.ready).toBe(true)
    expect(typeof window.render).toBe('function')
    expect(draw).toHaveBeenCalledWith(0, context)
    expect(rendered).toHaveBeenCalledWith(0)

    window.render?.(2)

    expect(draw).toHaveBeenLastCalledWith(2, context)
    expect(rendered).toHaveBeenLastCalledWith(2)
  })

  it('leaves sizing the screen to the template', () => {
    window.__renderer = { props: { width: 1920, height: 1080 } }

    Renderer.start(Renderer.createContext(), vi.fn())

    expect(document.getElementById('screen')?.getAttribute('style')).toBeNull()
  })

  it('publishes only the render contract', () => {
    window.__renderer = { props: {} }

    Renderer.start(Renderer.createContext(), vi.fn())

    expect(Object.keys(window.__renderer).sort()).toEqual(['props', 'ready'])
  })
})

describe('createScreen', () => {
  it('sizes the screen to logical units and scales it to the engine output', () => {
    window.__renderer = { props: { width: 1920, height: 1080 } }

    Renderer.createScreen(Renderer.createContext())

    const screen = document.getElementById('screen')

    expect(screen?.style.width).toBe('1280px')
    expect(screen?.style.height).toBe('720px')
    expect(screen?.getAttribute('data-ratio')).toBe('16:9')
    expect(screen?.style.transform).toBe('scale(1.5)')
  })
})

describe('createContext', () => {
  it('ignores undefined layer values when merging color roles', () => {
    window.__renderer = { props: { colors: { primary: undefined, accent: '#123456' } } }

    const context = Renderer.createContext({ colors: { primary: '#111111' } })

    expect(context.colors.primary).toBe('#111111')
    expect(context.colors.accent).toBe('#123456')
  })
})

describe('applyColors', () => {
  it('sets a css variable per non-null role', () => {
    const element = document.createElement('div')

    Renderer.applyColors(element, { primary: '#111111', accent: null })

    expect(element.style.getPropertyValue('--primary')).toBe('#111111')
    expect(element.style.getPropertyValue('--accent')).toBe('')
  })
})
