import { describe, expect, it, vi } from 'vitest'
import { STATE_STORAGE_KEY } from '../lib/persistence.ts'
import { effective } from '../lib/state.ts'
import { DEFAULT_RENDER_SETTINGS } from '../shared/constants.ts'
import { deferred, fakeApi } from '../test-fakes.ts'
import { createAppStore, storeFor } from './useStore.ts'

function ids(store: ReturnType<typeof createAppStore>) {
  return store.getState().tracks.map((track) => track.id)
}

function persisted() {
  return JSON.parse(localStorage.getItem(STATE_STORAGE_KEY) ?? 'null')
}

describe('createAppStore', () => {
  it('starts from the default settings with no tracks', () => {
    const state = createAppStore(fakeApi()).getState()

    expect(state.settings).toEqual(DEFAULT_RENDER_SETTINGS)
    expect(state.tracks).toEqual([])
    expect(state.selectedId).toBeNull()
    expect(state.busy).toBe(false)
  })

  it('hands out one store per api', () => {
    const api = fakeApi()

    expect(storeFor(api)).toBe(storeFor(api))
    expect(storeFor(fakeApi())).not.toBe(storeFor(api))
  })

  it('adds one track per link and selects the last', () => {
    const store = createAppStore(fakeApi())

    expect(store.getState().addLinks('https://a.example/1\nhttps://b.example/2')).toBe(true)

    expect(ids(store)).toEqual(['t1', 't2'])
    expect(store.getState().selectedId).toBe('t2')
    expect(store.getState().pendingIds).toEqual(['t1', 't2'])
  })

  it('rejects a batch with a non-http link', () => {
    const store = createAppStore(fakeApi())

    expect(store.getState().addLinks('https://a.example ftp://b')).toBe(false)

    expect(ids(store)).toEqual([])
    expect(store.getState().status).toEqual({
      message: 'http:// 나 https:// 로 시작하는 링크를 넣어 주세요.',
      isError: true,
    })
  })

  it('adds only audio, video or untyped files', () => {
    const store = createAppStore(fakeApi())

    store
      .getState()
      .addFiles([
        new File(['a'], 'a.mp3', { type: 'audio/mpeg' }),
        new File(['b'], 'b.png', { type: 'image/png' }),
        new File(['c'], 'c.bin'),
      ])

    expect(ids(store)).toEqual(['t1', 't2'])
  })

  it('moves a track by an offset within bounds', () => {
    const store = createAppStore(fakeApi())
    store.getState().addLinks('https://a.example https://b.example https://c.example')

    store.getState().moveTrack('t3', -1)
    expect(ids(store)).toEqual(['t1', 't3', 't2'])
    store.getState().moveTrack('t1', -1)
    expect(ids(store)).toEqual(['t1', 't3', 't2'])
  })

  it('inserts a dragged track before the drop target', () => {
    const store = createAppStore(fakeApi())
    store.getState().addLinks('https://a.example https://b.example https://c.example')

    store.getState().moveTrackTo('t1', 't3')
    expect(ids(store)).toEqual(['t2', 't1', 't3'])

    store.getState().moveTrackTo('t3', 't2')
    expect(ids(store)).toEqual(['t3', 't2', 't1'])
  })

  it('selects the neighbour when the selected track is removed', () => {
    const store = createAppStore(fakeApi())
    store.getState().addLinks('https://a.example https://b.example https://c.example')
    store.getState().select('t2')

    store.getState().removeTrack('t2')

    expect(ids(store)).toEqual(['t1', 't3'])
    expect(store.getState().selectedId).toBe('t3')
    expect(store.getState().pendingIds).not.toContain('t2')
  })

  it('reverts an emptied title to its default on commit', () => {
    const store = createAppStore(fakeApi())
    store.getState().addLinks('https://a.example')

    store.getState().setText('t1', 'title', '')
    expect(store.getState().tracks[0].title.value).toBe('')
    store.getState().commitText('t1', 'title', ' ')
    expect(store.getState().tracks[0].title.value).toBeNull()

    store.getState().setText('t1', 'title', 'Mine')
    store.getState().commitText('t1', 'title', 'Mine')
    expect(effective(store.getState().tracks[0].title)).toBe('Mine')
  })

  it('leaves an untouched default alone on commit', () => {
    const store = createAppStore(fakeApi())
    store.getState().addLinks('https://a.example')

    store.getState().commitText('t1', 'title', 'Shown default')

    expect(store.getState().tracks[0].title.value).toBeNull()
  })

  it('snaps the resolution to the new ratio', () => {
    const store = createAppStore(fakeApi())

    store.getState().setResolution(1920, 1080)
    expect(store.getState().settings).toMatchObject({ width: 1920, height: 1080 })
    store.getState().setRatio('9:16')
    expect(store.getState().settings).toMatchObject({ ratio: '9:16', width: 720, height: 1280 })
  })

  it('autosaves settings, tracks and the next id', () => {
    const store = createAppStore(fakeApi())

    store.getState().setFps(60)
    store.getState().addLinks('https://a.example')

    expect(persisted()).toMatchObject({ settings: { fps: 60 }, nextId: 2 })
    expect(persisted().tracks.map((track: { id: string }) => track.id)).toEqual(['t1'])
  })

  it('restores the saved state and selects the first track', () => {
    createAppStore(fakeApi()).getState().addLinks('https://a.example https://b.example')

    const restored = createAppStore(fakeApi()).getState()

    expect(restored.tracks.map((track) => track.id)).toEqual(['t1', 't2'])
    expect(restored.selectedId).toBe('t1')
    expect(restored.nextId).toBe(3)
  })

  it('falls back to defaults for invalid saved settings', () => {
    localStorage.setItem(
      STATE_STORAGE_KEY,
      JSON.stringify({
        settings: { style: 'bogus', ratio: '2:1', width: 1, height: 1, fps: 999 },
        tracks: [],
        nextId: 1,
      }),
    )

    expect(createAppStore(fakeApi()).getState().settings).toEqual(DEFAULT_RENDER_SETTINGS)
  })

  it('keeps valid saved settings and snaps a stale resolution', () => {
    localStorage.setItem(
      STATE_STORAGE_KEY,
      JSON.stringify({
        settings: { style: 'orbit', ratio: '1:1', width: 1920, height: 1080, fps: 24 },
        tracks: [],
        nextId: 1,
      }),
    )

    expect(createAppStore(fakeApi()).getState().settings).toEqual({
      style: 'orbit',
      ratio: '1:1',
      width: 720,
      height: 720,
      fps: 24,
    })
  })

  it('adopts the style and fps options declared by the workflow', async () => {
    const store = createAppStore(
      fakeApi({
        workflowSchema: async () => ({
          input: [
            { name: 'style', subtype: 'refined, orbit' },
            { name: 'fps', subtype: '24, 60' },
          ],
        }),
      }),
    )

    await store.getState().adoptWorkflowSchema()

    expect(store.getState().styles).toEqual(['refined', 'orbit'])
    expect(store.getState().fpsOptions).toEqual([24, 60])
    expect(store.getState().settings).toMatchObject({ style: 'refined', fps: 24 })
  })

  it('keeps current values that the workflow still declares', async () => {
    const store = createAppStore(
      fakeApi({
        workflowSchema: async () => ({ input: [{ name: 'fps', subtype: '30,60' }] }),
      }),
    )

    await store.getState().adoptWorkflowSchema()

    expect(store.getState().styles).toEqual([
      'minimal',
      'refined',
      'monochrome',
      'stacked',
      'orbit',
    ])
    expect(store.getState().settings).toMatchObject({ style: 'minimal', fps: 30 })
  })

  it('ignores a failing workflow schema', async () => {
    const store = createAppStore(fakeApi())

    await store.getState().adoptWorkflowSchema()

    expect(store.getState().fpsOptions).toEqual([24, 30, 60])
  })

  it('asks to wait while sources are pending', () => {
    const store = createAppStore(fakeApi())
    store.getState().addLinks('https://a.example')

    const start = vi.fn()

    store.getState().requestRender(start)

    expect(start).not.toHaveBeenCalled()
    expect(store.getState().status).toEqual({
      message: '곡 정보를 불러오는 중이에요. 끝나면 다시 눌러 주세요.',
      isError: true,
    })
  })

  it('clears the status and starts the render with the built input', () => {
    const store = createAppStore(fakeApi())
    const start = vi.fn()
    store.setState({ status: { message: 'old', isError: true } })

    store.getState().requestRender(start)

    expect(start).toHaveBeenCalledExactlyOnceWith(store.getState().buildRenderInput())
    expect(store.getState().status).toBeNull()
  })

  it('builds the render input from the effective track values', async () => {
    const link = deferred<unknown>()
    const store = createAppStore(fakeApi({ linkDefaults: () => link.promise }))
    store.getState().setStyle('stacked')
    store.getState().addLinks('https://a.example/v')
    link.resolve({
      title: 'A',
      artist: 'B',
      cover: { path: '/c.png', colors: { primary: '#123456' } },
    })
    await vi.waitFor(() => expect(store.getState().pendingIds).toEqual([]))
    store.getState().setColor('t1', 'accent_color', '#abcdef')

    expect(store.getState().buildRenderInput()).toEqual({
      style: 'stacked',
      fps: 30,
      band_count: 8,
      width: 1280,
      height: 720,
      tracks: [
        {
          url: 'https://a.example/v',
          audio_path: null,
          cover_image: null,
          title: 'A',
          artist: 'B',
          colors: { primary: '#123456', secondary: '#eef0f2', accent: '#abcdef', text: '#1c1d1f' },
        },
      ],
    })

    store.getState().setStyle('minimal')
    expect(store.getState().buildRenderInput().tracks[0].cover_image).toBe('/c.png')
  })
})
