import { describe, expect, it } from 'vitest'
import {
  DEFAULT_RENDER_SETTINGS,
  DEFAULT_TRACK_COLORS,
  RESOLUTIONS,
  SCREEN_RATIOS,
  STYLE_BAND_COUNTS,
  STYLE_COLOR_ROLES,
  STYLE_USES_COVER,
} from './constants.ts'
import { PREVIEW_MESSAGES } from './preview-protocol.ts'

describe('constants', () => {
  it('defines screen ratios', () => {
    expect(SCREEN_RATIOS).toEqual({
      '16:9': { width: 1280, height: 720 },
      '4:3': { width: 960, height: 720 },
      '1:1': { width: 720, height: 720 },
      '3:4': { width: 720, height: 960 },
      '9:16': { width: 720, height: 1280 },
    })
  })

  it('defines resolutions per ratio', () => {
    expect(RESOLUTIONS).toEqual({
      '16:9': [
        [1280, 720],
        [1920, 1080],
        [2560, 1440],
      ],
      '4:3': [
        [960, 720],
        [1440, 1080],
        [1920, 1440],
      ],
      '1:1': [
        [720, 720],
        [1080, 1080],
        [1440, 1440],
      ],
      '3:4': [
        [720, 960],
        [1080, 1440],
        [1440, 1920],
      ],
      '9:16': [
        [720, 1280],
        [1080, 1920],
        [1440, 2560],
      ],
    })
  })

  it('defines band counts', () => {
    expect(STYLE_BAND_COUNTS).toEqual({
      minimal: 10,
      refined: 18,
      monochrome: 18,
      stacked: 8,
      orbit: 64,
    })
  })

  it('defines color roles', () => {
    expect(STYLE_COLOR_ROLES).toEqual({
      minimal: ['primary'],
      refined: ['primary', 'accent'],
      monochrome: ['primary'],
      stacked: ['primary', 'accent', 'text'],
      orbit: ['primary', 'text'],
    })
  })

  it('defines cover usage', () => {
    expect(STYLE_USES_COVER).toEqual({
      minimal: true,
      refined: true,
      monochrome: true,
      stacked: false,
      orbit: true,
    })
  })

  it('defines default track colors', () => {
    expect(DEFAULT_TRACK_COLORS).toEqual({
      primary: '#f7f7f8',
      secondary: '#eef0f2',
      accent: '#007ffb',
      text: '#1c1d1f',
    })
  })

  it('defines default render settings', () => {
    expect(DEFAULT_RENDER_SETTINGS).toEqual({
      style: 'minimal',
      ratio: '16:9',
      width: 1280,
      height: 720,
      fps: 30,
    })
  })

  it('defines preview messages', () => {
    expect(PREVIEW_MESSAGES).toEqual({
      ready: 'preview-ready',
      properties: 'preview-properties',
      colors: 'preview-colors',
    })
  })
})
