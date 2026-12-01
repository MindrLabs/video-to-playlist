import type { Api } from './lib/api.ts'

function never<T>(): Promise<T> {
  return new Promise<T>(() => {})
}

export function fakeApi(overrides: Partial<Api> = {}): Api {
  return {
    workflowSchema: () => Promise.reject(new Error('offline')),
    linkDefaults: () => never(),
    fileDefaults: () => never(),
    coverDefaults: () => never(),
    startRender: () => never(),
    watchTask: () => never(),
    resumeTask: () => never(),
    cancelTask: () => never(),
    ...overrides,
  }
}

export interface Deferred<T> {
  promise: Promise<T>
  resolve: (value: T) => void
  reject: (reason: unknown) => void
}

export function deferred<T>(): Deferred<T> {
  let resolve!: (value: T) => void
  let reject!: (reason: unknown) => void

  const promise = new Promise<T>((done, fail) => {
    resolve = done
    reject = fail
  })

  return { promise, resolve, reject }
}
