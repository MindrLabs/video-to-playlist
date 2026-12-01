import { createHash } from 'node:crypto'

const VERSION = /(\d+)(?:\.(\d+))?(?:\.(\d+))?/

export function parseVersion(text) {
  const match = VERSION.exec(String(text))

  if (!match) return null

  return [Number(match[1]), Number(match[2] ?? 0), Number(match[3] ?? 0)]
}

export function satisfiesMinimum(version, minimum) {
  const actual = parseVersion(version)
  const required = parseVersion(minimum)

  if (!actual || !required) return false

  for (let index = 0; index < 3; index++) {
    if (actual[index] !== required[index]) return actual[index] > required[index]
  }

  return true
}

export function hashText(text) {
  return createHash('sha256').update(text).digest('hex')
}

export function needsInstall(lockHash, installedHash) {
  return installedHash == null || installedHash.trim() !== lockHash
}

export function banner(title, lines = []) {
  const rule = '='.repeat(72)

  return ['', rule, `  ${title}`, ...lines.map((line) => `  ${line}`), rule, ''].join('\n')
}
