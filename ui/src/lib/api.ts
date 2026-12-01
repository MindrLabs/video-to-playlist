import {
  createWebSocketClient,
  socketUrlFor,
  type StartedTask,
  type StateListener,
  type TaskState,
} from './websocket-client.ts'

export const RENDER_WORKFLOW_ID = 'render-playlist'

const DEFAULT_BASE_URL = '/api'

const FILE_EXTENSION_PATTERN = /\.([A-Za-z0-9]+)$/

export interface Api {
  workflowSchema: (workflowId: string) => Promise<unknown>
  linkDefaults: (link: string) => Promise<unknown>
  fileDefaults: (file: File) => Promise<unknown>
  coverDefaults: (file: File) => Promise<unknown>
  startRender: (input: unknown) => Promise<StartedTask>
  watchTask: (taskId: string, onState?: StateListener) => Promise<TaskState>
  resumeTask: (taskId: string) => Promise<Record<string, unknown>>
  cancelTask: (taskId: string) => Promise<void>
}

export function fileFormat(fileName: string | null | undefined): string | null {
  const match = FILE_EXTENSION_PATTERN.exec(String(fileName ?? ''))

  return match ? match[1].toLowerCase() : null
}

async function readError(response: Response): Promise<string> {
  const text = await response.text()

  try {
    const detail = (JSON.parse(text) as { detail?: unknown }).detail

    if (detail == null) return text

    return typeof detail === 'string' ? detail : JSON.stringify(detail)
  } catch {
    return text || `HTTP ${response.status}`
  }
}

export function createApi(baseUrl?: string): Api {
  const url = baseUrl || DEFAULT_BASE_URL
  const socket = createWebSocketClient(socketUrlFor(url))

  async function runToCompletion(workflowId: string, input: unknown): Promise<unknown> {
    const started = await socket.runWorkflow(workflowId, input)
    const final = await socket.watchTask(started.task_id)

    if (String(final.status).toLowerCase() !== 'completed') {
      throw new Error(final.error || 'The workflow did not complete.')
    }

    return final.output
  }

  return {
    workflowSchema: async (workflowId) => {
      const response = await fetch(`${url}/workflows/${workflowId}/schema`)

      if (!response.ok) throw new Error(await readError(response))

      return response.json() as Promise<unknown>
    },

    linkDefaults: (link) => runToCompletion('resolve-link-defaults', { url: link }),

    fileDefaults: async (file) => {
      const opaque = new File([file], file.name, { type: 'application/octet-stream' })

      return runToCompletion('resolve-file-defaults', {
        file: socket.streamFile(opaque),
        format: fileFormat(file.name),
      })
    },

    coverDefaults: (file) =>
      runToCompletion('resolve-cover-defaults', { cover_image: socket.streamFile(file) }),

    startRender: (input) => socket.runWorkflow(RENDER_WORKFLOW_ID, input),

    watchTask: (taskId, onState) => socket.watchTask(taskId, onState),

    resumeTask: (taskId) => socket.resumeTask(taskId),

    cancelTask: async (taskId) => {
      const response = await fetch(`${url}/tasks/${taskId}/cancel`, { method: 'POST' })

      if (!response.ok) throw new Error(await readError(response))
    },
  }
}
