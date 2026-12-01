import { act, renderHook } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { TaskState } from '../lib/websocket-client.ts'
import { deferred, fakeApi } from '../test-fakes.ts'
import { RENDER_MESSAGES, RENDER_TASK_STORAGE_KEY, outputFileName, useRender } from './useRender.ts'

const INPUT = { style: 'minimal' }

function setup() {
  const started = deferred<{ task_id: string }>()
  const watched = deferred<TaskState>()
  let report: (state: TaskState) => void = () => {}
  const api = fakeApi({
    startRender: vi.fn(() => started.promise),
    watchTask: vi.fn((_id: string, onState?: (state: TaskState) => void) => {
      report = onState ?? report
      return watched.promise
    }),
    resumeTask: vi.fn(() => Promise.resolve({})),
    cancelTask: vi.fn(() => Promise.resolve()),
  })

  const hook = renderHook(() => useRender({ api }))

  return { api, hook, started, watched, report: (state: TaskState) => act(() => report(state)) }
}

beforeEach(() => sessionStorage.clear())
afterEach(() => sessionStorage.clear())

describe('outputFileName', () => {
  it('uses the last path segment and falls back', () => {
    expect(outputFileName({ path: 'C:\\out\\a.mp4' })).toBe('a.mp4')
    expect(outputFileName({ path: '/out/b.mp4' })).toBe('b.mp4')
    expect(outputFileName({})).toBe('video-to-playlist.mp4')
  })
})

describe('useRender', () => {
  it('runs start, interrupt, resume and completion', async () => {
    const { api, hook, started, watched, report } = setup()

    expect(hook.result.current.view).toEqual({ kind: 'hidden' })

    let finished: Promise<void> = Promise.resolve()
    act(() => {
      finished = hook.result.current.start(INPUT)
    })

    expect(hook.result.current.view).toEqual({ kind: 'running' })

    await act(async () => started.resolve({ task_id: 't1' }))

    expect(sessionStorage.getItem(RENDER_TASK_STORAGE_KEY)).toBe('t1')
    expect(api.watchTask).toHaveBeenCalledWith('t1', expect.any(Function))

    report({ task_id: 't1', status: 'interrupted', interrupt: [{ message: '로그인해 주세요' }] })

    expect(hook.result.current.view).toEqual({ kind: 'waiting', message: '로그인해 주세요' })

    await act(async () => hook.result.current.resume())

    expect(api.resumeTask).toHaveBeenCalledWith('t1')
    expect(hook.result.current.view).toEqual({ kind: 'resuming' })

    report({ task_id: 't1', status: 'running' })

    expect(hook.result.current.view).toEqual({ kind: 'running' })

    await act(async () => {
      watched.resolve({
        task_id: 't1',
        status: 'completed',
        output: { url: '/media/a.mp4', path: '/out/a.mp4' },
      })
      await finished
    })

    expect(hook.result.current.view).toEqual({
      kind: 'done',
      output: { url: '/media/a.mp4', path: '/out/a.mp4' },
    })

    expect(sessionStorage.getItem(RENDER_TASK_STORAGE_KEY)).toBeNull()
  })

  it('uses the default waiting message without an interrupt message', async () => {
    const { hook, started, report } = setup()

    act(() => void hook.result.current.start(INPUT))
    await act(async () => started.resolve({ task_id: 't1' }))
    report({ task_id: 't1', status: 'interrupted' })

    expect(hook.result.current.view).toEqual({ kind: 'waiting', message: RENDER_MESSAGES.waiting })
  })

  it('shows the disconnected message when the watch rejects mid-way', async () => {
    const { hook, started, watched, report } = setup()

    let finished: Promise<void> = Promise.resolve()
    act(() => {
      finished = hook.result.current.start(INPUT)
    })
    await act(async () => started.resolve({ task_id: 't1' }))
    report({ task_id: 't1', status: 'running' })
    await act(async () => {
      watched.reject(new Error('socket closed'))
      await finished
    })

    expect(hook.result.current.view).toEqual({ kind: 'disconnected' })
    expect(sessionStorage.getItem(RENDER_TASK_STORAGE_KEY)).toBeNull()
  })

  it('shows the failed message for a failed task', async () => {
    const { hook, started, watched } = setup()

    let finished: Promise<void> = Promise.resolve()
    act(() => {
      finished = hook.result.current.start(INPUT)
    })
    await act(async () => started.resolve({ task_id: 't1' }))
    await act(async () => {
      watched.resolve({ task_id: 't1', status: 'failed' })
      await finished
    })

    expect(hook.result.current.view).toEqual({ kind: 'failed' })
  })

  it('shows the disconnected message when start rejects', async () => {
    const { api, hook, started } = setup()

    await act(async () => {
      const finished = hook.result.current.start(INPUT)
      started.reject(new Error('offline'))
      await finished
    })

    expect(api.watchTask).not.toHaveBeenCalled()
    expect(hook.result.current.view).toEqual({ kind: 'disconnected' })
  })

  it('reattaches to the remembered task and clears it once settled', async () => {
    sessionStorage.setItem(RENDER_TASK_STORAGE_KEY, 'old')
    const { api, hook, watched } = setup()

    let finished: Promise<void> = Promise.resolve()
    act(() => {
      finished = hook.result.current.reattach()
    })

    expect(hook.result.current.view).toEqual({ kind: 'running' })
    expect(api.watchTask).toHaveBeenCalledWith('old', expect.any(Function))

    await act(async () => {
      watched.resolve({ task_id: 'old', status: 'cancelled' })
      await finished
    })

    expect(hook.result.current.view).toEqual({ kind: 'cancelled' })
    expect(sessionStorage.getItem(RENDER_TASK_STORAGE_KEY)).toBeNull()
  })

  it('does nothing on reattach without a remembered task', async () => {
    const { api, hook } = setup()

    await act(async () => hook.result.current.reattach())

    expect(api.watchTask).not.toHaveBeenCalled()
    expect(hook.result.current.view).toEqual({ kind: 'hidden' })
  })

  it('hides quietly when a reattached watch fails before reporting', async () => {
    sessionStorage.setItem(RENDER_TASK_STORAGE_KEY, 'old')
    const { hook, watched } = setup()

    let finished: Promise<void> = Promise.resolve()
    act(() => {
      finished = hook.result.current.reattach()
    })
    await act(async () => {
      watched.reject(new Error('gone'))
      await finished
    })

    expect(hook.result.current.view).toEqual({ kind: 'hidden' })
    expect(sessionStorage.getItem(RENDER_TASK_STORAGE_KEY)).toBeNull()
  })

  it('cancels through the api and shows the cancelled message when the task settles', async () => {
    const { api, hook, started, watched } = setup()

    let finished: Promise<void> = Promise.resolve()
    act(() => {
      finished = hook.result.current.start(INPUT)
    })
    await act(async () => started.resolve({ task_id: 't1' }))
    await act(async () => hook.result.current.cancel())

    expect(api.cancelTask).toHaveBeenCalledWith('t1')
    expect(hook.result.current.view).toEqual({ kind: 'cancelling' })

    await act(async () => {
      watched.resolve({ task_id: 't1', status: 'cancelled' })
      await finished
    })

    expect(hook.result.current.view).toEqual({ kind: 'cancelled' })
  })

  it('cancels a task whose start is still pending once it has an id', async () => {
    const { api, hook, started, watched } = setup()

    let finished: Promise<void> = Promise.resolve()
    act(() => {
      finished = hook.result.current.start(INPUT)
    })
    await act(async () => hook.result.current.cancel())

    expect(api.cancelTask).not.toHaveBeenCalled()
    expect(hook.result.current.view).toEqual({ kind: 'cancelling' })

    await act(async () => started.resolve({ task_id: 't9' }))

    expect(api.cancelTask).toHaveBeenCalledWith('t9')

    await act(async () => {
      watched.resolve({ task_id: 't9', status: 'cancelled' })
      await finished
    })

    expect(hook.result.current.view).toEqual({ kind: 'cancelled' })
  })

  it('shows the real final state when a requested cancel loses the race', async () => {
    const { hook, started, watched } = setup()

    let finished: Promise<void> = Promise.resolve()
    act(() => {
      finished = hook.result.current.start(INPUT)
    })
    await act(async () => hook.result.current.cancel())
    await act(async () => started.resolve({ task_id: 't9' }))
    await act(async () => {
      watched.resolve({ task_id: 't9', status: 'failed' })
      await finished
    })

    expect(hook.result.current.view).toEqual({ kind: 'failed' })
  })

  it('shows disconnected when the deferred cancel fails', async () => {
    const { api, hook, started } = setup()
    vi.mocked(api.cancelTask).mockRejectedValueOnce(new Error('down'))

    act(() => void hook.result.current.start(INPUT))
    await act(async () => hook.result.current.cancel())
    await act(async () => started.resolve({ task_id: 't9' }))

    expect(hook.result.current.view).toEqual({ kind: 'disconnected' })
  })

  it('watches a remembered task once when reattach runs twice', async () => {
    sessionStorage.setItem(RENDER_TASK_STORAGE_KEY, 'old')
    const { api, hook } = setup()

    act(() => {
      void hook.result.current.reattach()
      void hook.result.current.reattach()
    })

    expect(api.watchTask).toHaveBeenCalledOnce()
  })

  it('ignores start while a render is in progress', async () => {
    const { api, hook } = setup()

    act(() => {
      void hook.result.current.start(INPUT)
      void hook.result.current.start(INPUT)
    })

    expect(api.startRender).toHaveBeenCalledOnce()
  })

  it('closes the panel', async () => {
    const { hook, started, watched } = setup()

    let finished: Promise<void> = Promise.resolve()
    act(() => {
      finished = hook.result.current.start(INPUT)
    })
    await act(async () => started.resolve({ task_id: 't1' }))
    await act(async () => {
      watched.resolve({ task_id: 't1', status: 'failed' })
      await finished
    })

    act(() => hook.result.current.close())

    expect(hook.result.current.view).toEqual({ kind: 'hidden' })
  })

  it('ignores results that arrive after unmount', async () => {
    const { hook, started, watched } = setup()

    let finished: Promise<void> = Promise.resolve()
    act(() => {
      finished = hook.result.current.start(INPUT)
    })
    await act(async () => started.resolve({ task_id: 't1' }))
    hook.unmount()
    watched.resolve({ task_id: 't1', status: 'completed', output: { url: '/a.mp4' } })
    await finished

    expect(hook.result.current.view).toEqual({ kind: 'running' })
  })
})
