import { afterEach, describe, expect, it, vi } from 'vitest'

vi.mock('../shared/palette.ts', () => ({
  extractPalette: vi.fn(async () => ({
    primary: '#010101',
    secondary: '#020202',
    accent: '#030303',
    text: '#040404',
    swatches: [],
  })),
}))

import { DEFAULT_RENDER_SETTINGS } from '../shared/constants.ts'
import { extractPalette } from '../shared/palette.ts'
import { load, save, STATE_STORAGE_KEY } from './persistence.ts'
import { createTrack, invalidate } from './state.ts'

afterEach(() => {
  vi.restoreAllMocks()
})

describe('persistence', () => {
  it('round-trips the state without the cover data_uri', () => {
    const track = createTrack('t3')
    track.title.value = 'Mine'
    track.cover.value = { path: '/v.png', url: 'blob:v', data_uri: 'data:v' }
    track.cover.default = { path: '/d.png', url: 'blob:d', data_uri: 'data:d' }

    save({ settings: { ...DEFAULT_RENDER_SETTINGS, fps: 60 }, tracks: [track], nextId: 4 })
    const loaded = load()

    expect(loaded?.nextId).toBe(4)
    expect(loaded?.settings.fps).toBe(60)
    expect(loaded?.tracks[0].title.value).toBe('Mine')
    expect(loaded?.tracks[0].cover).toEqual({
      value: { path: '/v.png', url: 'blob:v' },
      default: { path: '/d.png', url: 'blob:d' },
    })

    expect(track.cover.value?.data_uri).toBe('data:v')
  })

  it('re-derives the palette of a restored cover from its url', async () => {
    const track = createTrack('t1')
    track.cover.value = { path: '/v.png', url: 'blob:v', data_uri: 'data:v' }
    save({ settings: { ...DEFAULT_RENDER_SETTINGS }, tracks: [track], nextId: 2 })
    const restored = load()!.tracks[0]

    await invalidate(restored, 'cover')

    expect(extractPalette).toHaveBeenCalledExactlyOnceWith('blob:v')
    expect(restored.primary_color.default).toBe('#010101')
    expect(restored.text_color.default).toBe('#040404')
  })

  it('stores under the legacy key', () => {
    save({ settings: { ...DEFAULT_RENDER_SETTINGS }, tracks: [], nextId: 1 })

    expect(JSON.parse(localStorage.getItem(STATE_STORAGE_KEY) ?? 'null')).toEqual({
      settings: DEFAULT_RENDER_SETTINGS,
      tracks: [],
      nextId: 1,
    })

    expect(STATE_STORAGE_KEY).toBe('video-to-playlist/state')
  })

  it('returns null when nothing or garbage is stored', () => {
    expect(load()).toBeNull()
    localStorage.setItem(STATE_STORAGE_KEY, '{not json')
    expect(load()).toBeNull()
  })

  it('swallows storage failures', () => {
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('quota')
    })

    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('denied')
    })

    expect(() =>
      save({ settings: { ...DEFAULT_RENDER_SETTINGS }, tracks: [], nextId: 1 }),
    ).not.toThrow()
    expect(load()).toBeNull()
  })
})
