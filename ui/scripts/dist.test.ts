import { existsSync } from 'node:fs'
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'

import { buildAndReplace, type BuildDirectories } from './dist.ts'

let root: string
let directories: BuildDirectories

async function writeBuild(directory: string, content: string): Promise<void> {
  await mkdir(join(directory, 'templates'), { recursive: true })
  await writeFile(join(directory, 'index.html'), content)
  await writeFile(join(directory, 'templates', 'minimal.html'), content)
}

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), 'dist-test-'))
  directories = {
    target: join(root, 'dist'),
    staging: join(root, 'cache', 'dist-build'),
    backup: join(root, 'cache', 'dist-previous'),
  }
  await writeBuild(directories.target, 'previous')
})

afterEach(async () => {
  await rm(root, { recursive: true, force: true })
})

describe('buildAndReplace', () => {
  it('swaps a successful build into the target', async () => {
    await buildAndReplace(directories, (outDir) => writeBuild(outDir, 'next'))

    expect(await readFile(join(directories.target, 'index.html'), 'utf8')).toBe('next')
    expect(await readFile(join(directories.target, 'templates', 'minimal.html'), 'utf8')).toBe(
      'next',
    )
    expect(existsSync(directories.staging)).toBe(false)
    expect(existsSync(directories.backup)).toBe(false)
  })

  it('keeps the previous target when the build fails halfway', async () => {
    const failure = new Error('template build failed')

    await expect(
      buildAndReplace(directories, async (outDir) => {
        await mkdir(outDir, { recursive: true })
        await writeFile(join(outDir, 'index.html'), 'half')
        throw failure
      }),
    ).rejects.toBe(failure)

    expect(await readFile(join(directories.target, 'index.html'), 'utf8')).toBe('previous')
    expect(await readFile(join(directories.target, 'templates', 'minimal.html'), 'utf8')).toBe(
      'previous',
    )
    expect(existsSync(directories.staging)).toBe(false)
  })

  it('builds into a fresh staging directory', async () => {
    await writeBuild(directories.staging, 'stale')
    await writeFile(join(directories.staging, 'leftover.txt'), 'stale')

    await buildAndReplace(directories, (outDir) => writeBuild(outDir, 'next'))

    expect(existsSync(join(directories.target, 'leftover.txt'))).toBe(false)
  })

  it('creates the target when there was no previous build', async () => {
    await rm(directories.target, { recursive: true })

    await buildAndReplace(directories, (outDir) => writeBuild(outDir, 'first'))

    expect(await readFile(join(directories.target, 'index.html'), 'utf8')).toBe('first')
  })

  it('restores the previous target when the swap fails', async () => {
    await expect(
      buildAndReplace(directories, async () => {
        await mkdir(join(root, 'cache'), { recursive: true })
      }),
    ).rejects.toThrow()

    expect(await readFile(join(directories.target, 'index.html'), 'utf8')).toBe('previous')
    expect(existsSync(directories.backup)).toBe(false)
  })
})
