export type Channels = [number, number, number]

export function toHex(channels: readonly number[]): string {
  return (
    '#' +
    channels
      .map((value) =>
        Math.max(0, Math.min(255, Math.round(value)))
          .toString(16)
          .padStart(2, '0'),
      )
      .join('')
  )
}

export function toChannels(hex: string): Channels {
  const [red, green, blue] = [1, 3, 5].map((offset) => parseInt(hex.slice(offset, offset + 2), 16))

  return [red, green, blue]
}

export function isHex(value: unknown): value is string {
  return typeof value === 'string' && /^#[0-9a-fA-F]{6}$/.test(value)
}
