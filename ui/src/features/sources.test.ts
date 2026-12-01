import { describe, expect, it, vi } from 'vitest'

vi.mock('../shared/palette.ts', () => ({
  extractPalette: vi.fn(async () => ({
    primary: '#111111',
    secondary: '#222222',
    accent: '#333333',
    text: '#444444',
    swatches: [],
  })),
}))

import { createTrack, effective, type Track } from '../lib/state.ts'
import { extractPalette, type Palette } from '../shared/palette.ts'
import { deferred, fakeApi } from '../test-fakes.ts'
import { createSources, type SourcesOptions } from './sources.ts'

function harness(api: SourcesOptions['api']) {
  const tracks = new Map<string, Track>([['t1', createTrack('t1')]])
  const failures: string[] = []
  const write = vi.fn((track: Track) => {
    if (tracks.has(track.id)) tracks.set(track.id, track)
  })

  const sources = createSources({
    api,
    read: (id) => tracks.get(id) ?? null,
    write,
    onPendingChange: () => {},
    onFailure: (message) => failures.push(message),
  })

  return { tracks, failures, write, sources }
}

describe('createSources', () => {
  it('lets the latest resolveLink on a track win over an earlier one', async () => {
    const first = deferred<unknown>()
    const second = deferred<unknown>()
    const linkDefaults = vi
      .fn()
      .mockReturnValueOnce(first.promise)
      .mockReturnValueOnce(second.promise)
    const { tracks, sources } = harness(fakeApi({ linkDefaults }))

    const a = sources.resolveLink('t1', 'https://a.example/1')
    const b = sources.resolveLink('t1', 'https://b.example/2')

    expect(sources.isPending('t1')).toBe(true)

    second.resolve({ title: 'B' })
    await b
    first.resolve({ title: 'A' })
    await a

    const track = tracks.get('t1')!
    expect(effective(track.title)).toBe('B')
    expect(effective(track.source)).toEqual({
      title: 'B',
      kind: 'link',
      url: 'https://b.example/2',
    })

    expect(sources.isPending('t1')).toBe(false)
  })

  it('reports a link failure only for the current request', async () => {
    const first = deferred<unknown>()
    const second = deferred<unknown>()
    const linkDefaults = vi
      .fn()
      .mockReturnValueOnce(first.promise)
      .mockReturnValueOnce(second.promise)
    const { failures, sources } = harness(fakeApi({ linkDefaults }))

    const a = sources.resolveLink('t1', 'https://a.example/1')
    const b = sources.resolveLink('t1', 'https://b.example/2')
    first.reject(new Error('stale'))
    await a
    expect(failures).toEqual([])

    second.reject(new Error('current'))
    await b
    expect(failures).toEqual([
      '링크 정보를 읽지 못했어요. 로그인이 필요한 사이트면 영상을 만들 때 로그인 창이 열려요.',
    ])
  })

  it('keeps a title typed while the link was resolving', async () => {
    const pending = deferred<unknown>()
    const { tracks, sources } = harness(fakeApi({ linkDefaults: () => pending.promise }))

    const resolving = sources.resolveLink('t1', 'https://a.example/1')
    await Promise.resolve()
    const typed = structuredClone(tracks.get('t1')!)
    typed.title.value = 'Mine'
    tracks.set('t1', typed)
    pending.resolve({ title: 'Remote', artist: 'Band' })
    await resolving

    const track = tracks.get('t1')!
    expect(track.title).toEqual({ value: 'Mine', default: 'Remote' })
    expect(effective(track.artist)).toBe('Band')
  })

  it('keeps the colours of a cover picked while the link was resolving', async () => {
    const remotePalette = deferred<Palette>()
    vi.mocked(extractPalette).mockImplementationOnce(() => remotePalette.promise)
    const picked = deferred<unknown>()
    const { tracks, sources } = harness(
      fakeApi({
        linkDefaults: async () => ({
          title: 'Remote',
          cover: { path: '/remote.png', url: 'blob:remote' },
        }),
        coverDefaults: () => picked.promise,
      }),
    )

    const linking = sources.resolveLink('t1', 'https://a.example/1')
    await vi.waitFor(() => expect(extractPalette).toHaveBeenCalledWith('blob:remote'))
    const covering = sources.resolveCover('t1', new File(['x'], 'mine.png', { type: 'image/png' }))
    picked.resolve({
      path: '/mine.png',
      url: 'blob:mine',
      colors: { primary: '#aa0000', secondary: '#bb0000', accent: '#cc0000', text: '#dd0000' },
    })
    await covering
    remotePalette.resolve({
      primary: '#000001',
      secondary: '#000002',
      accent: '#000003',
      text: '#000004',
      swatches: [],
    })
    await linking

    const track = tracks.get('t1')!
    expect(track.cover.value).toMatchObject({ path: '/mine.png' })
    expect(effective(track.title)).toBe('Remote')
    expect(effective(track.primary_color)).toBe('#aa0000')
    expect(effective(track.secondary_color)).toBe('#bb0000')
    expect(effective(track.accent_color)).toBe('#cc0000')
    expect(effective(track.text_color)).toBe('#dd0000')
  })

  it('resolves a file with its name and reports failures in Korean', async () => {
    const file = new File(['x'], 'song.mp3', { type: 'audio/mpeg' })
    const ok = harness(
      fakeApi({ fileDefaults: async () => ({ title: 'Song', path: '/song.mp3' }) }),
    )

    await ok.sources.resolveFile('t1', file)
    expect(effective(ok.tracks.get('t1')!.source)).toEqual({
      title: 'Song',
      path: '/song.mp3',
      kind: 'file',
      name: 'song.mp3',
    })

    const bad = harness(fakeApi({ fileDefaults: async () => Promise.reject(new Error('x')) }))
    await bad.sources.resolveFile('t1', file)
    expect(bad.failures).toEqual(['파일을 읽지 못했어요. 오디오나 비디오 파일인지 확인해 주세요.'])
  })

  it('sets an ingested cover and derives the colours', async () => {
    const image = new File(['x'], 'c.png', { type: 'image/png' })
    const { tracks, sources } = harness(
      fakeApi({
        coverDefaults: async () => ({ path: '/c.png', url: 'blob:c', data_uri: 'data:c' }),
      }),
    )

    await sources.resolveCover('t1', image)

    const track = tracks.get('t1')!
    expect(track.cover.value).toMatchObject({ path: '/c.png', url: 'blob:c' })
    expect(effective(track.primary_color)).toBe('#111111')
    expect(sources.isPending('t1')).toBe(false)
  })

  it('reports a cover failure in Korean', async () => {
    const image = new File(['x'], 'c.png', { type: 'image/png' })
    const { failures, sources } = harness(
      fakeApi({ coverDefaults: async () => Promise.reject(new Error('x')) }),
    )

    await sources.resolveCover('t1', image)

    expect(failures).toEqual([
      '커버 이미지를 읽지 못했어요. PNG, JPEG, WebP 파일로 다시 올려 주세요.',
    ])
  })

  it('drops results for a forgotten track', async () => {
    const pending = deferred<unknown>()
    const { sources, write } = harness(fakeApi({ linkDefaults: () => pending.promise }))

    const resolving = sources.resolveLink('t1', 'https://a.example/1')
    await Promise.resolve()
    write.mockClear()
    sources.forget('t1')
    pending.resolve({ title: 'Late' })
    await resolving

    expect(write).not.toHaveBeenCalled()
    expect(sources.isPending('t1')).toBe(false)
  })
})
