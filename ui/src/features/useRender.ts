import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { Api } from '../lib/api.ts'
import type { TaskState } from '../lib/websocket-client.ts'

export const RENDER_TASK_STORAGE_KEY = 'video-to-playlist/render-task'
const FALLBACK_FILE_NAME = 'video-to-playlist.mp4'

export const RENDER_MESSAGES = {
  running: '영상을 만들고 있어요.',
  cancelling: '취소하는 중이에요.',
  resuming: '이어서 만드는 중이에요.',
  waiting:
    '다음 단계로 넘어가기 전에 기다리고 있어요. 열린 Chrome 창에서 로그인했다면 계속하기를 눌러 주세요.',
  done: '영상을 만들었어요.',
  cancelled: '영상 만들기를 취소했어요.',
  failed:
    '영상을 만들지 못했어요. model-compose 로그에서 실패한 단계를 확인한 뒤 다시 만들어 주세요.',
  disconnected: '렌더 서버와 연결이 끊겼어요. model-compose가 실행 중인지 확인해 주세요.',
} as const

export interface RenderOutput {
  url?: string
  path?: string
}

export type RenderView =
  | { kind: 'hidden' }
  | { kind: 'running' }
  | { kind: 'cancelling' }
  | { kind: 'resuming' }
  | { kind: 'waiting'; message: string }
  | { kind: 'done'; output: RenderOutput }
  | { kind: 'cancelled' }
  | { kind: 'failed' }
  | { kind: 'disconnected' }

export interface RenderController {
  view: RenderView
  start: (input: unknown) => Promise<void>
  reattach: () => Promise<void>
  resume: () => Promise<void>
  cancel: () => Promise<void>
  close: () => void
}

const HIDDEN: RenderView = { kind: 'hidden' }
const BUSY_KINDS: readonly RenderView['kind'][] = ['running', 'cancelling', 'resuming', 'waiting']

export function isRenderBusy(view: RenderView): boolean {
  return BUSY_KINDS.includes(view.kind)
}

export function outputFileName(output: RenderOutput): string {
  const segments = String(output.path || '').split(/[\\/]/)

  return segments[segments.length - 1] || FALLBACK_FILE_NAME
}

function rememberTask(taskId: string) {
  try {
    sessionStorage.setItem(RENDER_TASK_STORAGE_KEY, taskId)
  } catch {
    return
  }
}

function forgetTask() {
  try {
    sessionStorage.removeItem(RENDER_TASK_STORAGE_KEY)
  } catch {
    return
  }
}

function rememberedTask(): string | null {
  try {
    return sessionStorage.getItem(RENDER_TASK_STORAGE_KEY)
  } catch {
    return null
  }
}

function isInterrupted(state: TaskState): boolean {
  return String(state.status).toLowerCase() === 'interrupted'
}

function interruptMessage(state: TaskState): string {
  const interrupts = Array.isArray(state.interrupt)
    ? (state.interrupt as { message?: unknown }[])
    : []
  const message = interrupts[0]?.message

  return typeof message === 'string' && message ? message : RENDER_MESSAGES.waiting
}

export function useRender({ api }: { api: Api }): RenderController {
  const [view, setView] = useState<RenderView>(HIDDEN)
  const mounted = useRef(false)
  const activeTaskId = useRef<string | null>(null)
  const inProgress = useRef(false)
  const cancelRequested = useRef(false)
  const resumeRequested = useRef(false)

  useEffect(() => {
    mounted.current = true

    return () => {
      mounted.current = false
    }
  }, [])

  const show = useCallback((next: RenderView) => {
    if (mounted.current) setView(next)
  }, [])

  const report = useCallback(
    (state: TaskState) => {
      if (cancelRequested.current) return

      if (isInterrupted(state) && !resumeRequested.current) {
        show({ kind: 'waiting', message: interruptMessage(state) })
        return
      }

      if (!isInterrupted(state)) resumeRequested.current = false

      show({ kind: 'running' })
    },
    [show],
  )

  const follow = useCallback(
    async (taskId: string, reattaching: boolean) => {
      const owns = () => activeTaskId.current === taskId
      let reported = false

      try {
        const final = await api.watchTask(taskId, (state) => {
          if (!owns()) return

          reported = true
          report(state)
        })

        if (!owns()) return

        const status = String(final.status).toLowerCase()

        forgetTask()

        if (status === 'completed')
          show({ kind: 'done', output: (final.output ?? {}) as RenderOutput })
        else if (status === 'cancelled') show({ kind: 'cancelled' })
        else show({ kind: 'failed' })
      } catch {
        if (!owns()) return

        forgetTask()

        if (reported || !reattaching) show({ kind: 'disconnected' })
        else show(HIDDEN)
      } finally {
        if (owns()) {
          inProgress.current = false
          activeTaskId.current = null
          cancelRequested.current = false
          resumeRequested.current = false
        }
      }
    },
    [api, report, show],
  )

  const start = useCallback(
    async (input: unknown) => {
      if (inProgress.current) return

      inProgress.current = true
      activeTaskId.current = null
      cancelRequested.current = false
      resumeRequested.current = false
      show({ kind: 'running' })

      let started

      try {
        started = await api.startRender(input)
      } catch {
        inProgress.current = false
        show({ kind: 'disconnected' })
        return
      }

      activeTaskId.current = started.task_id
      rememberTask(started.task_id)
      report(started as TaskState)

      const following = follow(started.task_id, false)

      if (cancelRequested.current) {
        try {
          await api.cancelTask(started.task_id)
        } catch {
          if (activeTaskId.current === started.task_id) {
            cancelRequested.current = false
            show({ kind: 'disconnected' })
          }
        }
      }

      await following
    },
    [api, follow, report, show],
  )

  const reattach = useCallback(async () => {
    const taskId = rememberedTask()

    if (!taskId || inProgress.current) return

    inProgress.current = true
    activeTaskId.current = taskId
    show({ kind: 'running' })

    await follow(taskId, true)
  }, [follow, show])

  const resume = useCallback(async () => {
    const taskId = activeTaskId.current

    resumeRequested.current = true
    show({ kind: 'resuming' })

    try {
      if (taskId) await api.resumeTask(taskId)
    } catch {
      if (activeTaskId.current !== taskId) return

      resumeRequested.current = false
      show({ kind: 'disconnected' })
    }
  }, [api, show])

  const cancel = useCallback(async () => {
    const taskId = activeTaskId.current

    cancelRequested.current = true
    show({ kind: 'cancelling' })

    try {
      if (taskId) await api.cancelTask(taskId)
    } catch {
      if (activeTaskId.current !== taskId) return

      cancelRequested.current = false
      show({ kind: 'disconnected' })
    }
  }, [api, show])

  const close = useCallback(() => show(HIDDEN), [show])

  return useMemo(
    () => ({ view, start, reattach, resume, cancel, close }),
    [view, start, reattach, resume, cancel, close],
  )
}
