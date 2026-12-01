export const SCREEN_RATIOS = {
  '16:9': { width: 1280, height: 720 },
  '4:3': { width: 960, height: 720 },
  '1:1': { width: 720, height: 720 },
  '3:4': { width: 720, height: 960 },
  '9:16': { width: 720, height: 1280 },
} as const

export type RatioKey = keyof typeof SCREEN_RATIOS

export const RESOLUTIONS: Readonly<Record<RatioKey, readonly (readonly [number, number])[]>> = {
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
}

export const STYLE_BAND_COUNTS = {
  minimal: 10,
  refined: 18,
  monochrome: 18,
  stacked: 8,
  orbit: 64,
} as const

export type StyleKey = keyof typeof STYLE_BAND_COUNTS

export type ColorRole = 'primary' | 'secondary' | 'accent' | 'text'

export const STYLE_COLOR_ROLES: Readonly<Record<StyleKey, readonly ColorRole[]>> = {
  minimal: ['primary'],
  refined: ['primary', 'accent'],
  monochrome: ['primary'],
  stacked: ['primary', 'accent', 'text'],
  orbit: ['primary', 'text'],
}

export const STYLE_USES_COVER: Readonly<Record<StyleKey, boolean>> = {
  minimal: true,
  refined: true,
  monochrome: true,
  stacked: false,
  orbit: true,
}

export const DEFAULT_TRACK_COLORS: Readonly<Record<ColorRole, string>> = {
  primary: '#f7f7f8',
  secondary: '#eef0f2',
  accent: '#007ffb',
  text: '#1c1d1f',
}

export interface RenderSettings {
  style: StyleKey
  ratio: RatioKey
  width: number
  height: number
  fps: number
}

export const DEFAULT_RENDER_SETTINGS: Readonly<RenderSettings> = {
  style: 'minimal',
  ratio: '16:9',
  width: 1280,
  height: 720,
  fps: 30,
}
