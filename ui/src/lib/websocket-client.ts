const RECONNECT_DELAYS = [250, 500, 1000, 2000, 4000, 8000]
const RECONNECT_ATTEMPT_LIMIT = 8
const TERMINAL_STATUSES = ['completed', 'failed', 'cancelled']

export interface TaskState {
  task_id: string
  status: string
  output?: unknown
  error?: string
  [key: string]: unknown
}

export interface StartedTask {
  task_id: string
  [key: string]: unknown
}

export interface StreamVariable {
  __variable__: {
    type: 'stream'
    id: string
    kind: 'bytes'
    content_type: string
    filename: string
    size: number
  }
}

export type StateListener = (state: TaskState) => void

export interface WebSocketClient {
  streamFile: (file: File) => StreamVariable
  runWorkflow: (workflowId: string, input: unknown) => Promise<StartedTask>
  watchTask: (taskId: string, onState?: StateListener) => Promise<TaskState>
  resumeTask: (taskId: string) => Promise<Record<string, unknown>>
}

interface ServerMessage {
  type: string
  id?: string
  data?: Record<string, unknown>
}

interface PendingRequest {
  resolve: (data: Record<string, unknown>) => void
  reject: (error: Error) => void
}

interface Watcher {
  onState?: StateListener
  resolve: (state: TaskState) => void
  reject: (error: Error) => void
}

interface TaskEntry {
  state: TaskState | null
  subscribed: boolean
  done: boolean
  watchers: Set<Watcher>
}

interface Upload {
  reader: ReadableStreamDefaultReader<Uint8Array>
  sequence: number
}

export function isTerminalStatus(status: unknown): boolean {
  return TERMINAL_STATUSES.includes(String(status).toLowerCase())
}

export function socketUrlFor(baseUrl: string): string {
  const resolved = new URL(baseUrl, location.href)
  resolved.protocol = resolved.protocol === 'https:' ? 'wss:' : 'ws:'

  return resolved.href.replace(/\/$/, '') + '/ws'
}

export function encodeChunkFrame(
  streamId: string,
  sequence: number,
  chunk: Uint8Array,
): Uint8Array {
  const identifier = new TextEncoder().encode(streamId)
  const frame = new Uint8Array(2 + identifier.length + 4 + chunk.length)
  const header = new DataView(frame.buffer)

  header.setUint16(0, identifier.length)
  frame.set(identifier, 2)
  header.setUint32(2 + identifier.length, sequence)
  frame.set(chunk, 2 + identifier.length + 4)

  return frame
}

function messageError(message: ServerMessage, fallback: string): Error {
  const data = message.data ?? {}
  const text = data.message || data.code

  return new Error(typeof text === 'string' && text ? text : fallback)
}

export function createWebSocketClient(url: string): WebSocketClient {
  const pending = new Map<string, PendingRequest>()
  const tasks = new Map<string, TaskEntry>()
  const uploads = new Map<string, Upload>()

  let socket: WebSocket | null = null
  let connecting: Promise<WebSocket> | null = null
  let reconnectAttempt = 0
  let nextIdentifier = 1

  function identify(prefix: string): string {
    const serial = nextIdentifier
    nextIdentifier += 1

    return `${prefix}-${serial}`
  }

  function notify(entry: TaskEntry, watcher: Watcher, state: TaskState) {
    watcher.onState?.(state)

    if (!isTerminalStatus(state.status)) return

    entry.watchers.delete(watcher)
    watcher.resolve(state)
  }

  function deliverState(taskId: string, state: TaskState | undefined) {
    const entry = tasks.get(taskId)

    if (!entry || !state) return

    entry.state = state
    entry.done = isTerminalStatus(state.status)

    ;[...entry.watchers].forEach((watcher) => notify(entry, watcher, state))
  }

  function acceptSubscription(data: Record<string, unknown>) {
    const taskId = String(data.task_id)
    const entry = tasks.get(taskId)

    if (entry) entry.subscribed = true

    deliverState(taskId, data.state as TaskState | undefined)
  }

  function failTask(taskId: string, error: Error) {
    const entry = tasks.get(taskId)

    if (!entry) return

    const watchers = [...entry.watchers]

    entry.watchers.clear()
    watchers.forEach((watcher) => watcher.reject(error))
  }

  function failWatchers(error: Error) {
    tasks.forEach((_entry, taskId) => failTask(taskId, error))
  }

  function failPending(error: Error) {
    const waiting = [...pending.values()]

    pending.clear()
    waiting.forEach((entry) => entry.reject(error))
  }

  function trackTask(taskId: string): TaskEntry {
    let entry = tasks.get(taskId)

    if (!entry) {
      entry = { state: null, subscribed: false, done: false, watchers: new Set() }
      tasks.set(taskId, entry)
    }

    return entry
  }

  function releaseUpload(streamId: string) {
    const upload = uploads.get(streamId)

    if (!upload) return

    uploads.delete(streamId)
    upload.reader.cancel().catch(() => {})
  }

  async function send(message: ServerMessage) {
    const open = await openSocket()

    open.send(JSON.stringify(message))
  }

  async function request(
    type: string,
    data?: Record<string, unknown>,
  ): Promise<Record<string, unknown>> {
    const identifier = identify('message')

    const answer = new Promise<Record<string, unknown>>((resolve, reject) => {
      pending.set(identifier, { resolve, reject })
    })

    try {
      await send({ type, id: identifier, data: data ?? {} })
    } catch (sendFailure) {
      pending.delete(identifier)
      throw sendFailure
    }

    return answer
  }

  function resubscribeTasks() {
    tasks.forEach((entry, taskId) => {
      if (entry.done || !entry.watchers.size) return

      entry.subscribed = false

      request('subscribe_task', { task_id: taskId }).catch((subscribeFailure: Error) =>
        failTask(taskId, subscribeFailure),
      )
    })
  }

  async function pushChunk(streamId: string) {
    const upload = uploads.get(streamId)

    if (!upload) return

    let chunk: ReadableStreamReadResult<Uint8Array>

    try {
      chunk = await upload.reader.read()
    } catch (readFailure) {
      uploads.delete(streamId)
      await send({ type: 'stream_abort', data: { id: streamId, reason: String(readFailure) } })
      return
    }

    if (chunk.done) {
      uploads.delete(streamId)
      await send({ type: 'stream_end', data: { id: streamId } })
      return
    }

    const open = await openSocket()

    open.send(encodeChunkFrame(streamId, upload.sequence, chunk.value))
    upload.sequence += 1
  }

  function receive(message: ServerMessage) {
    const data = message.data
    const waiting = message.id != null ? pending.get(message.id) : undefined

    if (waiting && message.id != null) {
      pending.delete(message.id)

      if (message.type === 'error') waiting.reject(messageError(message, 'The request failed.'))
      else waiting.resolve(data ?? {})
    }

    if (!data) return

    if (message.type === 'task_state') deliverState(String(data.task_id), data as TaskState)
    if (message.type === 'task_subscribed') acceptSubscription(data)
    if (message.type === 'stream_pull') void pushChunk(String(data.id))
    if (message.type === 'stream_close') releaseUpload(String(data.id))
  }

  function scheduleReconnect() {
    const unfinished = [...tasks.values()].some((entry) => entry.watchers.size)

    if (!unfinished) return

    if (reconnectAttempt >= RECONNECT_ATTEMPT_LIMIT) {
      failWatchers(new Error('The connection to the server was lost.'))
      return
    }

    const delay = RECONNECT_DELAYS[Math.min(reconnectAttempt, RECONNECT_DELAYS.length - 1)]
    reconnectAttempt += 1

    setTimeout(() => {
      openSocket().catch(() => scheduleReconnect())
    }, delay)
  }

  function openSocket(): Promise<WebSocket> {
    if (socket && socket.readyState === WebSocket.OPEN) return Promise.resolve(socket)
    if (connecting) return connecting

    connecting = new Promise<WebSocket>((resolve, reject) => {
      const opening = new WebSocket(url)
      opening.binaryType = 'arraybuffer'

      opening.onopen = () => {
        socket = opening
        connecting = null
        reconnectAttempt = 0

        resubscribeTasks()
        resolve(opening)
      }

      opening.onmessage = (event: MessageEvent) => {
        if (typeof event.data !== 'string') return

        receive(JSON.parse(event.data) as ServerMessage)
      }

      opening.onclose = () => {
        const wasOpen = socket === opening

        if (wasOpen) socket = null
        if (connecting) connecting = null

        failPending(new Error('The connection to the server was lost.'))

        if (wasOpen) scheduleReconnect()
        else reject(new Error('The server could not be reached.'))
      }
    })

    return connecting
  }

  function streamFile(file: File): StreamVariable {
    const streamId = identify('stream')

    uploads.set(streamId, { reader: file.stream().getReader(), sequence: 0 })

    return {
      __variable__: {
        type: 'stream',
        id: streamId,
        kind: 'bytes',
        content_type: file.type || 'application/octet-stream',
        filename: file.name,
        size: file.size,
      },
    }
  }

  async function runWorkflow(workflowId: string, input: unknown): Promise<StartedTask> {
    const started = (await request('run_workflow', {
      workflow_id: workflowId,
      input,
      subscribe_task: true,
    })) as StartedTask

    trackTask(started.task_id).subscribed = true

    return started
  }

  async function watchTask(taskId: string, onState?: StateListener): Promise<TaskState> {
    const entry = trackTask(taskId)

    if (!entry.subscribed) await request('subscribe_task', { task_id: taskId })

    return new Promise<TaskState>((resolve, reject) => {
      const watcher: Watcher = { onState, resolve, reject }

      entry.watchers.add(watcher)

      if (entry.state) notify(entry, watcher, entry.state)
    })
  }

  async function resumeTask(taskId: string) {
    return request('resume_task', { task_id: taskId })
  }

  return { streamFile, runWorkflow, watchTask, resumeTask }
}
