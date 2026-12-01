import { describe, expect, it } from 'vitest'

import { banner, hashText, needsInstall, parseVersion, satisfiesMinimum } from './preflight.mjs'

describe('parseVersion', () => {
  it('reads a Node version and an engines range', () => {
    expect(parseVersion('v22.18.0')).toEqual([22, 18, 0])
    expect(parseVersion('>=22.18')).toEqual([22, 18, 0])
    expect(parseVersion('24')).toEqual([24, 0, 0])
  })

  it('returns null for text without a version', () => {
    expect(parseVersion('latest')).toBeNull()
  })
})

describe('satisfiesMinimum', () => {
  it.each([
    ['v22.18.0', true],
    ['v22.18.1', true],
    ['v22.19.0', true],
    ['v23.6.0', true],
    ['v24.14.1', true],
    ['v22.17.9', false],
    ['v22.6.0', false],
    ['v20.19.0', false],
    ['v18.20.4', false],
  ])('treats %s as %s against >=22.18', (version, expected) => {
    expect(satisfiesMinimum(version, '>=22.18')).toBe(expected)
  })

  it('rejects versions it cannot read', () => {
    expect(satisfiesMinimum('unknown', '>=22.18')).toBe(false)
  })
})

describe('needsInstall', () => {
  const lockHash = hashText('{"lockfileVersion":3}')

  it('installs when nothing was installed yet', () => {
    expect(needsInstall(lockHash, null)).toBe(true)
  })

  it('installs when package-lock.json changed since the last install', () => {
    expect(needsInstall(lockHash, hashText('{"lockfileVersion":2}'))).toBe(true)
  })

  it('skips the install when the stored hash matches', () => {
    expect(needsInstall(lockHash, `${lockHash}\n`)).toBe(false)
  })
})

describe('hashText', () => {
  it('hashes text and bytes alike', () => {
    expect(hashText('abc')).toBe(hashText(Buffer.from('abc')))
    expect(hashText('abc')).not.toBe(hashText('abd'))
  })
})

describe('banner', () => {
  it('frames a title and its lines', () => {
    const text = banner('Build failed', ['Fix it.'])

    expect(text.split('\n')).toEqual([
      '',
      '='.repeat(72),
      '  Build failed',
      '  Fix it.',
      '='.repeat(72),
      '',
    ])
  })
})
