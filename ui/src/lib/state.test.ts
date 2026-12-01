import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('../shared/palette.ts', () => ({ extractPalette: vi.fn() }))

import { extractPalette } from '../shared/palette.ts'
import {
  coverIdentity,
  createTrack,
  effective,
  field,
  invalidate,
  isOverridden,
  revert,
  setCover,
  setSource,
} from './state.ts'

const palette = {
  primary: '#111111',
  secondary: '#222222',
  accent: '#333333',
  text: '#444444',
  swatches: [],
}

const extract = vi.mocked(extractPalette)

beforeEach(() => {
  extract.mockReset()
  extract.mockResolvedValue(palette)
})

describe('field helpers', () => {
  it('prefers the override and falls back to the default', () => {
    expect(effective(field<string>())).toBeNull()
    expect(effective(field('a', 'b'))).toBe('a')
    expect(effective(field<string>(null, 'b'))).toBe('b')
    expect(isOverridden(field('a'))).toBe(true)
    expect(isOverridden(field<string>(null, 'b'))).toBe(false)
  })

  it('creates a track with empty fields', () => {
    const track = createTrack('t1')

    expect(track.id).toBe('t1')
    expect(track.title).toEqual({ value: null, default: null })
    expect(track.text_color).toEqual({ value: null, default: null })
  })
})

describe('coverIdentity', () => {
  it('identifies a cover by its path', () => {
    expect(coverIdentity({ path: '/a.png', url: 'blob:a' })).toBe('/a.png')
    expect(coverIdentity(null)).toBeNull()
  })
})

describe('setSource', () => {
  it('derives the title default from the source', async () => {
    const track = createTrack('t1')

    await setSource(track, { title: 'A', colors: null })

    expect(track.title.default).toBe('A')
    expect(track.artist.default).toBeNull()
    expect(effective(track.title)).toBe('A')
  })

  it('keeps an overridden title across invalidate', async () => {
    const track = createTrack('t1')

    await setSource(track, { title: 'A', colors: null })
    track.title.value = 'Mine'
    await invalidate(track, 'source')

    expect(track.title.value).toBe('Mine')
    expect(track.title.default).toBe('A')
    expect(effective(track.title)).toBe('Mine')
  })

  it('cascades a source cover into the four colour defaults', async () => {
    const track = createTrack('t1')

    await setSource(track, { title: 'A', cover: { path: '/a.png', url: 'u' } })

    expect(extract).toHaveBeenCalledWith('u')
    expect(track.cover.default).toEqual({ path: '/a.png', url: 'u', colors: palette })
    expect(track.primary_color.default).toBe('#111111')
    expect(track.text_color.default).toBe('#444444')
  })
})

describe('revert', () => {
  it('clears the override and re-derives the default', async () => {
    const track = createTrack('t1')

    await setSource(track, { title: 'A' })
    track.title.value = 'Mine'
    await revert(track, 'title')

    expect(track.title.value).toBeNull()
    expect(effective(track.title)).toBe('A')
  })

  it('re-derives the colours when a cover override is reverted', async () => {
    const track = createTrack('t1')

    await setSource(track, { cover: { path: '/a.png', colors: { primary: '#aaaaaa' } } })
    await setCover(track, { path: '/b.png', colors: { primary: '#bbbbbb' } })
    expect(effective(track.primary_color)).toBe('#bbbbbb')

    await revert(track, 'cover')

    expect(track.cover.value).toBeNull()
    expect(effective(track.primary_color)).toBe('#aaaaaa')
  })
})

describe('setCover', () => {
  it('derives the four colours from the cover palette', async () => {
    const track = createTrack('t1')

    await setCover(track, { path: '/c.png', data_uri: 'data:x', url: 'ignored' })

    expect(extract).toHaveBeenCalledWith('data:x')
    expect(track.primary_color.default).toBe('#111111')
    expect(track.secondary_color.default).toBe('#222222')
    expect(track.accent_color.default).toBe('#333333')
    expect(track.text_color.default).toBe('#444444')
  })

  it('reuses colours already on the cover', async () => {
    const track = createTrack('t1')

    await setCover(track, { path: '/c.png', colors: { primary: '#abcdef' } })

    expect(extract).not.toHaveBeenCalled()
    expect(track.primary_color.default).toBe('#abcdef')
    expect(track.secondary_color.default).toBeNull()
  })

  it('does not recurse into colours when the effective cover identity is unchanged', async () => {
    const track = createTrack('t1')

    await setSource(track, { cover: { path: '/same.png', colors: { primary: '#aaaaaa' } } })
    track.primary_color.default = '#ffffff'
    await invalidate(track, 'source')

    expect(track.primary_color.default).toBe('#ffffff')
  })
})
