import { existsSync } from 'node:fs'
import { mkdir, rename, rm } from 'node:fs/promises'
import { dirname } from 'node:path'

export interface BuildDirectories {
  target: string
  staging: string
  backup: string
}

async function remove(path: string): Promise<void> {
  await rm(path, { recursive: true, force: true })
}

export async function replaceDirectory({ target, staging, backup }: BuildDirectories) {
  await remove(backup)
  await mkdir(dirname(backup), { recursive: true })

  const hadTarget = existsSync(target)

  if (hadTarget) await rename(target, backup)

  try {
    await rename(staging, target)
  } catch (error) {
    if (hadTarget) await rename(backup, target)

    throw error
  }

  await remove(backup)
}

export async function buildAndReplace(
  directories: BuildDirectories,
  build: (outDir: string) => Promise<void>,
): Promise<void> {
  await remove(directories.staging)

  try {
    await build(directories.staging)
    await replaceDirectory(directories)
  } finally {
    await remove(directories.staging)
  }
}
