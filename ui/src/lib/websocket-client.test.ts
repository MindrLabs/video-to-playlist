import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  createWebSocketClient,
  encodeChunkFrame,
  isTerminalStatus,
  socketUrlFor,
} from './websocket-client.ts'

class FakeWebSocket {
  static readonly CONNECTING = 0
  static readonly OPEN = 1
  static readonly CLOSING = 2
  static readonly CLOSED = 3
  static instances: FakeWebSocket[] = []

  readyState = FakeWebSocket.CONNECTING
  binaryType = 'blob'
  sent: (string | Uint8Array)[] = []
  onopen: (() => void) | null = null
  onmessage: ((event: { data: unknown }) => void) | null = null
  onclose: (() => void) | null = null

  constructor(readonly url: string) {
    FakeWebSocket.instances.push(this)
  }

  send(data: string | Uint8Array) {
    this.sent.push(data)
  }

  open() {
    this.readyState = FakeWebSocket.OPEN
    this.onopen?.()
  }

  receive(message: unknown) {
    this.onmessage?.({ data: JSON.stringify(message) })
  }

  close() {
    this.readyState = FakeWebSocket.CLOSED
    this.onclose?.()
  }

  sentMessages() {
    return this.sent
      .filter((entry): entry is string => typeof entry === 'string')
      .map(
        (entry) =>
          JSON.parse(entry) as { type: string; id?: string; data: Record<string, unknown> },
      )
  }
}

describe('socketUrlFor', () => {
  it('swaps http for ws and appends /ws', () => {
    expect(socketUrlFor('http://h/api')).toBe('ws://h/api/ws')
  })

  it('swaps https for wss', () => {
    expect(socketUrlFor('https://h/api')).toBe('wss://h/api/ws')
  })

  it('resolves a relative base against the page location', () => {
    expect(socketUrlFor('/api')).toBe(`ws://${location.host}/api/ws`)
  })
})

describe('isTerminalStatus', () => {
  it('recognises terminal statuses case-insensitively', () => {
    expect(isTerminalStatus('Completed')).toBe(true)
    expect(isTerminalStatus('failed')).toBe(true)
    expect(isTerminalStatus('CANCELLED')).toBe(true)
  })

  it('rejects running statuses', () => {
    expect(isTerminalStatus('running')).toBe(false)
  })
})

describe('encodeChunkFrame', () => {
  it('lays out id length, id, sequence and payload', () => {
    const frame = encodeChunkFrame('s-1', 7, new Uint8Array([1, 2, 3]))
    const view = new DataView(frame.buffer)

    expect(frame.length).toBe(2 + 3 + 4 + 3)
    expect(view.getUint16(0)).toBe(3)
    expect([...frame.slice(2, 5)]).toEqual([...new TextEncoder().encode('s-1')])
    expect(view.getUint32(5)).toBe(7)
    expect([...frame.slice(9)]).toEqual([1, 2, 3])
  })
})

describe('createWebSocketClient', () => {
  beforeEach(() => {
    FakeWebSocket.instances = []
    vi.stubGlobal('WebSocket', FakeWebSocket)
    vi.useFakeTimers()
  })

  afterEach(() => {
    vi.useRealTimers()
    vi.unstubAllGlobals()
  })

  it('reconnects and resubscribes to watched tasks', async () => {
    const client = createWebSocketClient('ws://h/api/ws')
    const watching = client.watchTask('task-1')

    expect(FakeWebSocket.instances).toHaveLength(1)
    const first = FakeWebSocket.instances[0]
    first.open()
    await vi.advanceTimersByTimeAsync(0)

    const [subscribe] = first.sentMessages()
    expect(subscribe.type).toBe('subscribe_task')
    first.receive({
      type: 'task_subscribed',
      id: subscribe.id,
      data: { task_id: 'task-1', state: { task_id: 'task-1', status: 'running' } },
    })
    await vi.advanceTimersByTimeAsync(0)

    first.close()
    await vi.advanceTimersByTimeAsync(250)

    expect(FakeWebSocket.instances).toHaveLength(2)
    const second = FakeWebSocket.instances[1]
    second.open()
    await vi.advanceTimersByTimeAsync(0)

    const resubscribe = second.sentMessages()
    expect(resubscribe).toHaveLength(1)
    expect(resubscribe[0].type).toBe('subscribe_task')
    expect(resubscribe[0].data).toEqual({ task_id: 'task-1' })

    second.receive({
      type: 'task_state',
      data: { task_id: 'task-1', status: 'Completed', output: { ok: true } },
    })

    await expect(watching).resolves.toMatchObject({ status: 'Completed' })
  })

  it('reports intermediate states to the listener', async () => {
    const client = createWebSocketClient('ws://h/api/ws')
    const states: string[] = []
    const watching = client.watchTask('task-2', (state) => states.push(state.status))

    const socket = FakeWebSocket.instances[0]
    socket.open()
    await vi.advanceTimersByTimeAsync(0)

    const [subscribe] = socket.sentMessages()
    socket.receive({
      type: 'task_subscribed',
      id: subscribe.id,
      data: { task_id: 'task-2', state: { task_id: 'task-2', status: 'running' } },
    })
    await vi.advanceTimersByTimeAsync(0)
    socket.receive({
      type: 'task_state',
      data: { task_id: 'task-2', status: 'failed', error: 'x' },
    })

    await expect(watching).resolves.toMatchObject({ status: 'failed' })
    expect(states).toEqual(['running', 'failed'])
  })
})
