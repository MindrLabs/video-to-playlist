import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { App } from '../App.tsx'
import type { TaskState } from '../lib/websocket-client.ts'
import { deferred, fakeApi } from '../test-fakes.ts'
import { RenderPanel } from './RenderPanel.tsx'
import {
  RENDER_MESSAGES,
  RENDER_TASK_STORAGE_KEY,
  type RenderController,
  type RenderView,
} from './useRender.ts'

function controller(view: RenderView): RenderController {
  return {
    view,
    start: vi.fn(),
    reattach: vi.fn(),
    resume: vi.fn(),
    cancel: vi.fn(),
    close: vi.fn(),
  }
}

beforeEach(() => sessionStorage.clear())
afterEach(() => sessionStorage.clear())

describe('RenderPanel', () => {
  it('is hidden when idle', () => {
    const { container } = render(<RenderPanel render={controller({ kind: 'hidden' })} />)

    expect(container.querySelector('.render-panel')).toHaveAttribute('hidden')
  })

  it('offers resume and cancel while waiting', () => {
    const view = controller({ kind: 'waiting', message: '로그인해 주세요' })
    const { container } = render(<RenderPanel render={view} />)

    expect(container.querySelector('.render-panel')).toHaveClass('is-warning')
    expect(screen.getByText('로그인해 주세요')).toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: '계속하기' }))
    fireEvent.click(screen.getByRole('button', { name: '취소' }))

    expect(view.resume).toHaveBeenCalledOnce()
    expect(view.cancel).toHaveBeenCalledOnce()
  })

  it('shows the video and a download link named from the output path', () => {
    const view = controller({
      kind: 'done',
      output: { url: '/media/x.mp4', path: 'C:\\out\\x.mp4' },
    })

    const { container } = render(<RenderPanel render={view} />)

    expect(container.querySelector('.render-panel')).toHaveClass('is-success')
    expect(container.querySelector('video')).toHaveAttribute('src', '/media/x.mp4')
    expect(screen.getByRole('link', { name: 'MP4 내려받기' })).toHaveAttribute('download', 'x.mp4')

    fireEvent.click(screen.getByRole('button', { name: '닫기' }))

    expect(view.close).toHaveBeenCalledOnce()
  })

  it.each([
    ['failed', RENDER_MESSAGES.failed, 'is-danger'],
    ['disconnected', RENDER_MESSAGES.disconnected, 'is-danger'],
    ['cancelled', RENDER_MESSAGES.cancelled, null],
  ] as const)('shows the %s message with a close button', (kind, message, tone) => {
    const { container } = render(<RenderPanel render={controller({ kind })} />)

    expect(screen.getByText(message)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: '닫기' })).toBeInTheDocument()

    if (tone) expect(container.querySelector('.render-panel')).toHaveClass(tone)
  })
})

describe('App render flow', () => {
  it('disables the header while rendering and shows the result', async () => {
    const watched = deferred<TaskState>()
    let report: (state: TaskState) => void = () => {}
    const startRender = vi.fn(() => Promise.resolve({ task_id: 't1' }))
    const api = fakeApi({
      linkDefaults: () => Promise.resolve({ title: 'A', artist: 'B' }),
      startRender,
      watchTask: vi.fn((_id: string, onState?: (state: TaskState) => void) => {
        report = onState ?? report
        return watched.promise
      }),
    })

    const { container } = render(<App api={api} />)
    const input = screen.getByLabelText('곡 링크로 추가')
    fireEvent.change(input, { target: { value: 'https://a.example/1' } })
    fireEvent.keyDown(input, { key: 'Enter' })

    await waitFor(() => expect(screen.getByRole('button', { name: '영상 만들기' })).toBeEnabled())
    fireEvent.click(screen.getByRole('button', { name: '영상 만들기' }))

    await waitFor(() => expect(screen.getByRole('button', { name: '만드는 중…' })).toBeDisabled())
    expect(startRender).toHaveBeenCalledOnce()
    await waitFor(() => expect(sessionStorage.getItem(RENDER_TASK_STORAGE_KEY)).toBe('t1'))

    act(() => report({ task_id: 't1', status: 'interrupted' }))

    expect(screen.getByRole('button', { name: '계속하기' })).toBeInTheDocument()

    await act(async () =>
      watched.resolve({
        task_id: 't1',
        status: 'completed',
        output: { url: '/m.mp4', path: '/o/m.mp4' },
      }),
    )

    expect(container.querySelector('video')).toHaveAttribute('src', '/m.mp4')
    expect(screen.getByRole('button', { name: '영상 만들기' })).toBeEnabled()
  })

  it('reattaches to the remembered task on mount', async () => {
    sessionStorage.setItem(RENDER_TASK_STORAGE_KEY, 'old')
    const watched = deferred<TaskState>()
    const api = fakeApi({ watchTask: vi.fn(() => watched.promise) })
    const { container } = render(<App api={api} />)

    await waitFor(() =>
      expect(container.querySelector('.render-panel')).not.toHaveAttribute('hidden'),
    )

    expect(screen.getByText(RENDER_MESSAGES.running)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: '만드는 중…' })).toBeDisabled()

    await act(async () => watched.resolve({ task_id: 'old', status: 'cancelled' }))

    expect(
      within(container.querySelector('.render-panel') as HTMLElement).getByText(
        RENDER_MESSAGES.cancelled,
      ),
    ).toBeInTheDocument()
  })
})
