import { describe, expect, it } from 'vitest'
import { createApi } from './api.ts'

describe('createApi', () => {
  it('rejects instead of throwing when fileDefaults receives an unreadable file', async () => {
    const api = createApi('/api')
    const broken = {
      get name(): string {
        throw new Error('unreadable file')
      },
    } as File

    let pending: Promise<unknown> | undefined

    expect(() => {
      pending = api.fileDefaults(broken)
    }).not.toThrow()
    await expect(pending).rejects.toThrow('unreadable file')
  })
})
