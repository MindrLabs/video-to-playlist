import { act, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { App } from '../App.tsx'
import { PREVIEW_MESSAGES } from '../shared/preview-protocol.ts'
import { fakeApi } from '../test-fakes.ts'
import { TEXT_RELOAD_DELAY_MILLISECONDS } from './usePreview.ts'

afterEach(() => {
  vi.useRealTimers()
})

function previewFrame(container: HTMLElement) {
  return container.querySelector<HTMLIFrameElement>('iframe.preview-frame')
}

function signalReady(frame: HTMLIFrameElement) {
  act(() => {
    window.dispatchEvent(
      new MessageEvent('message', {
        data: { type: PREVIEW_MESSAGES.ready },
        source: frame.contentWindow,
      }),
    )
  })
}

describe('Preview', () => {
  it('shows the empty state and no frame while no track is selected', () => {
    const { container } = render(<App api={fakeApi()} />)

    expect(screen.getByText('곡을 추가하면 여기서 미리 볼 수 있어요')).toBeInTheDocument()
    expect(previewFrame(container)).toBeNull()
  })

  it('loads the style template and posts the selected track once ready', () => {
    const { container } = render(<App api={fakeApi()} />)
    const input = screen.getByLabelText('곡 링크로 추가')

    fireEvent.change(input, { target: { value: 'https://a.example/1' } })
    fireEvent.keyDown(input, { key: 'Enter' })

    const frame = previewFrame(container) as HTMLIFrameElement
    const postMessage = vi.spyOn(frame.contentWindow as Window, 'postMessage')

    expect(frame).toHaveAttribute('src', '/templates/minimal.html')
    expect(screen.queryByText('곡을 추가하면 여기서 미리 볼 수 있어요')).toBeNull()

    act(() => {
      window.dispatchEvent(
        new MessageEvent('message', {
          data: { type: PREVIEW_MESSAGES.ready },
          source: frame.contentWindow,
        }),
      )
    })

    expect(postMessage).toHaveBeenCalledExactlyOnceWith(
      {
        type: PREVIEW_MESSAGES.properties,
        properties: expect.objectContaining({
          style: 'minimal',
          ratio: '16:9',
          width: 1280,
          height: 720,
          bandCount: 10,
          fps: 30,
          title: 'Untitled',
          artist: 'Unknown Artist',
          track_index: 0,
          cover: null,
        }),
      },
      '*',
    )
  })

  it('replaces the frame after a title edit settles and ignores the old frame ready', () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    const { container } = render(<App api={fakeApi()} />)
    const input = screen.getByLabelText('곡 링크로 추가')

    fireEvent.change(input, { target: { value: 'https://a.example/1' } })
    fireEvent.keyDown(input, { key: 'Enter' })

    const first = previewFrame(container) as HTMLIFrameElement

    signalReady(first)
    fireEvent.change(screen.getByLabelText('01번 곡 제목'), { target: { value: 'Nex' } })
    fireEvent.change(screen.getByLabelText('01번 곡 제목'), { target: { value: 'Next' } })

    expect(previewFrame(container)).toBe(first)

    act(() => vi.advanceTimersByTime(TEXT_RELOAD_DELAY_MILLISECONDS))

    const second = previewFrame(container) as HTMLIFrameElement
    const stale = vi.spyOn(first.contentWindow as Window, 'postMessage')
    const fresh = vi.spyOn(second.contentWindow as Window, 'postMessage')

    expect(second).not.toBe(first)
    expect(second).toHaveAttribute('src', '/templates/minimal.html')

    signalReady(first)

    expect(stale).not.toHaveBeenCalled()
    expect(fresh).not.toHaveBeenCalled()

    signalReady(second)

    expect(fresh).toHaveBeenCalledExactlyOnceWith(
      {
        type: PREVIEW_MESSAGES.properties,
        properties: expect.objectContaining({ title: 'Next' }),
      },
      '*',
    )
  })
})
