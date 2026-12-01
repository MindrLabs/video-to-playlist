import { act, renderHook } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { PREVIEW_MESSAGES } from '../shared/preview-protocol.ts'
import {
  classifyChange,
  TEXT_RELOAD_DELAY_MILLISECONDS,
  usePreview,
  type PreviewProperties,
} from './usePreview.ts'

const BASE: PreviewProperties = {
  style: 'minimal',
  ratio: '16:9',
  width: 1280,
  height: 720,
  bandCount: 10,
  fps: 30,
  title: 'Title',
  artist: 'Artist',
  track_index: 0,
  cover: null,
  colors: { primary: '#111111', secondary: '#222222', accent: '#333333', text: '#444444' },
}

const RECOLORED: PreviewProperties = { ...BASE, colors: { ...BASE.colors, primary: '#abcdef' } }

function mountFrame() {
  const frame = document.createElement('iframe')
  document.body.appendChild(frame)
  const postMessage = vi.spyOn(frame.contentWindow as Window, 'postMessage')

  return { frame, postMessage, ref: { current: frame } }
}

function signalReady(frame: HTMLIFrameElement) {
  window.dispatchEvent(
    new MessageEvent('message', {
      data: { type: PREVIEW_MESSAGES.ready },
      source: frame.contentWindow,
    }),
  )
}

afterEach(() => {
  vi.useRealTimers()
  document.body.replaceChildren()
})

describe('classifyChange', () => {
  it('reloads when there is no current properties', () => {
    expect(classifyChange(null, BASE)).toBe('reload')
  })

  it('only recolours when colors or nothing differ', () => {
    expect(classifyChange(BASE, RECOLORED)).toBe('colors')
    expect(classifyChange(BASE, BASE)).toBe('colors')
  })

  it.each<[string, Partial<PreviewProperties>]>([
    ['title', { title: 'Other' }],
    ['artist', { artist: 'Other' }],
    ['title and colors', { title: 'Other', colors: RECOLORED.colors }],
  ])('reports a text change when %s changes', (_name, change) => {
    expect(classifyChange(BASE, { ...BASE, ...change })).toBe('text')
  })

  it.each<[string, Partial<PreviewProperties>]>([
    ['style', { style: 'refined' }],
    ['ratio', { ratio: '1:1' }],
    ['track_index', { track_index: 1 }],
    ['bandCount', { bandCount: 18 }],
    ['fps', { fps: 60 }],
    ['cover', { cover: 'blob:cover' }],
    ['style and title', { style: 'refined', title: 'Other' }],
  ])('reloads when %s changes', (_name, change) => {
    expect(classifyChange(BASE, { ...BASE, ...change })).toBe('reload')
  })

  it('compares covers by url identity', () => {
    const withCover = { ...BASE, cover: 'blob:a' }

    expect(classifyChange(withCover, { ...BASE, cover: 'blob:a' })).toBe('colors')
    expect(classifyChange(withCover, { ...BASE, cover: 'blob:b' })).toBe('reload')
    expect(classifyChange(withCover, BASE)).toBe('reload')
  })
})

describe('usePreview', () => {
  it('posts the pending properties once the frame is ready', () => {
    const { frame, postMessage, ref } = mountFrame()

    renderHook(() => usePreview(ref, BASE))

    expect(postMessage).not.toHaveBeenCalled()

    signalReady(frame)

    expect(postMessage).toHaveBeenCalledExactlyOnceWith(
      { type: PREVIEW_MESSAGES.properties, properties: BASE },
      '*',
    )
  })

  it('ignores ready messages from other windows', () => {
    const { postMessage, ref } = mountFrame()

    renderHook(() => usePreview(ref, BASE))
    window.dispatchEvent(
      new MessageEvent('message', { data: { type: PREVIEW_MESSAGES.ready }, source: window }),
    )

    expect(postMessage).not.toHaveBeenCalled()
  })

  it('posts a colors message for a colour-only change after ready', () => {
    const { frame, postMessage, ref } = mountFrame()
    const { rerender } = renderHook(({ properties }) => usePreview(ref, properties), {
      initialProps: { properties: BASE },
    })

    signalReady(frame)
    postMessage.mockClear()
    rerender({ properties: RECOLORED })

    expect(postMessage).toHaveBeenCalledExactlyOnceWith(
      { type: PREVIEW_MESSAGES.colors, colors: RECOLORED.colors },
      '*',
    )
  })

  it('folds a colour-only change into the pending properties before ready', () => {
    const { frame, postMessage, ref } = mountFrame()
    const { rerender } = renderHook(({ properties }) => usePreview(ref, properties), {
      initialProps: { properties: BASE },
    })

    rerender({ properties: RECOLORED })

    expect(postMessage).not.toHaveBeenCalled()

    signalReady(frame)

    expect(postMessage).toHaveBeenCalledExactlyOnceWith(
      { type: PREVIEW_MESSAGES.properties, properties: RECOLORED },
      '*',
    )
  })

  it('asks for a fresh frame and waits for its ready after a reload-worthy change', () => {
    const { frame, postMessage, ref } = mountFrame()
    const { result, rerender } = renderHook(({ properties }) => usePreview(ref, properties), {
      initialProps: { properties: BASE },
    })

    expect(result.current).toBe(0)

    signalReady(frame)
    postMessage.mockClear()

    const next: PreviewProperties = { ...BASE, style: 'refined' }
    rerender({ properties: next })

    expect(result.current).toBe(1)

    const fresh = mountFrame()
    ref.current = fresh.frame

    expect(fresh.postMessage).not.toHaveBeenCalled()

    signalReady(fresh.frame)

    expect(fresh.postMessage).toHaveBeenCalledExactlyOnceWith(
      { type: PREVIEW_MESSAGES.properties, properties: next },
      '*',
    )
  })

  it('does not reload for a colour-only change', () => {
    const { frame, ref } = mountFrame()
    const { result, rerender } = renderHook(({ properties }) => usePreview(ref, properties), {
      initialProps: { properties: BASE },
    })

    signalReady(frame)
    rerender({ properties: RECOLORED })

    expect(result.current).toBe(0)
  })

  it('rejects a stale ready from the replaced frame', () => {
    const { frame, postMessage, ref } = mountFrame()
    const { rerender } = renderHook(({ properties }) => usePreview(ref, properties), {
      initialProps: { properties: BASE },
    })

    signalReady(frame)

    const next: PreviewProperties = { ...BASE, fps: 60 }
    rerender({ properties: next })

    const fresh = mountFrame()
    ref.current = fresh.frame
    postMessage.mockClear()

    signalReady(frame)

    expect(postMessage).not.toHaveBeenCalled()
    expect(fresh.postMessage).not.toHaveBeenCalled()

    signalReady(fresh.frame)

    expect(fresh.postMessage).toHaveBeenCalledExactlyOnceWith(
      { type: PREVIEW_MESSAGES.properties, properties: next },
      '*',
    )
  })

  it('reloads once after rapid title edits settle', () => {
    vi.useFakeTimers()
    const { frame, ref } = mountFrame()
    const { result, rerender } = renderHook(({ properties }) => usePreview(ref, properties), {
      initialProps: { properties: BASE },
    })

    signalReady(frame)

    let title = BASE.title

    for (const character of ' Drive 123') {
      title += character
      rerender({ properties: { ...BASE, title } })
      act(() => vi.advanceTimersByTime(TEXT_RELOAD_DELAY_MILLISECONDS - 1))
    }

    expect(result.current).toBe(0)

    act(() => vi.advanceTimersByTime(1))

    expect(result.current).toBe(1)

    const fresh = mountFrame()
    ref.current = fresh.frame
    signalReady(fresh.frame)

    expect(fresh.postMessage).toHaveBeenCalledExactlyOnceWith(
      { type: PREVIEW_MESSAGES.properties, properties: { ...BASE, title: 'Title Drive 123' } },
      '*',
    )

    act(() => vi.advanceTimersByTime(TEXT_RELOAD_DELAY_MILLISECONDS * 10))

    expect(result.current).toBe(1)
  })

  it('recolours at once while a text reload waits', () => {
    vi.useFakeTimers()
    const { frame, postMessage, ref } = mountFrame()
    const { result, rerender } = renderHook(({ properties }) => usePreview(ref, properties), {
      initialProps: { properties: BASE },
    })

    signalReady(frame)
    postMessage.mockClear()

    const retitled = { ...BASE, title: 'Next' }
    rerender({ properties: retitled })
    act(() => vi.advanceTimersByTime(TEXT_RELOAD_DELAY_MILLISECONDS - 100))

    const recolored = { ...retitled, colors: RECOLORED.colors }
    rerender({ properties: recolored })

    expect(postMessage).toHaveBeenLastCalledWith(
      { type: PREVIEW_MESSAGES.colors, colors: RECOLORED.colors },
      '*',
    )

    act(() => vi.advanceTimersByTime(100))

    expect(result.current).toBe(1)

    const fresh = mountFrame()
    ref.current = fresh.frame
    signalReady(fresh.frame)

    expect(fresh.postMessage).toHaveBeenCalledExactlyOnceWith(
      { type: PREVIEW_MESSAGES.properties, properties: recolored },
      '*',
    )
  })

  it('reloads at once for a style change and drops the waiting text reload', () => {
    vi.useFakeTimers()
    const { frame, ref } = mountFrame()
    const { result, rerender } = renderHook(({ properties }) => usePreview(ref, properties), {
      initialProps: { properties: BASE },
    })

    signalReady(frame)
    rerender({ properties: { ...BASE, title: 'Next' } })
    rerender({ properties: { ...BASE, title: 'Next', style: 'refined' } })

    expect(result.current).toBe(1)

    act(() => vi.advanceTimersByTime(TEXT_RELOAD_DELAY_MILLISECONDS * 2))

    expect(result.current).toBe(1)
  })

  it('cancels the text reload when the text returns to what the frame shows', () => {
    vi.useFakeTimers()
    const { frame, ref } = mountFrame()
    const { result, rerender } = renderHook(({ properties }) => usePreview(ref, properties), {
      initialProps: { properties: BASE },
    })

    signalReady(frame)
    rerender({ properties: { ...BASE, title: 'Titles' } })
    rerender({ properties: { ...BASE } })
    act(() => vi.advanceTimersByTime(TEXT_RELOAD_DELAY_MILLISECONDS * 2))

    expect(result.current).toBe(0)
  })

  it('folds a text change into the properties of a frame that is still loading', () => {
    vi.useFakeTimers()
    const { frame, postMessage, ref } = mountFrame()
    const { result, rerender } = renderHook(({ properties }) => usePreview(ref, properties), {
      initialProps: { properties: BASE },
    })

    const retitled = { ...BASE, title: 'Next' }
    rerender({ properties: retitled })
    act(() => vi.advanceTimersByTime(TEXT_RELOAD_DELAY_MILLISECONDS * 2))
    signalReady(frame)

    expect(result.current).toBe(0)
    expect(postMessage).toHaveBeenCalledExactlyOnceWith(
      { type: PREVIEW_MESSAGES.properties, properties: retitled },
      '*',
    )
  })

  it('drops a waiting text reload on unmount', () => {
    vi.useFakeTimers()
    const { frame, ref } = mountFrame()
    const { rerender, unmount } = renderHook(({ properties }) => usePreview(ref, properties), {
      initialProps: { properties: BASE },
    })

    signalReady(frame)
    rerender({ properties: { ...BASE, title: 'Next' } })

    const timers = vi.getTimerCount()
    unmount()

    expect(vi.getTimerCount()).toBe(timers - 1)
  })

  it('stops listening after unmount', () => {
    const { frame, postMessage, ref } = mountFrame()
    const { unmount } = renderHook(() => usePreview(ref, BASE))

    unmount()
    signalReady(frame)

    expect(postMessage).not.toHaveBeenCalled()
  })
})
