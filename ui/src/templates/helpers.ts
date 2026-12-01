export function byId<T extends HTMLElement>(id: string): T {
  const element = document.getElementById(id)

  if (!element) throw new Error(`missing element #${id}`)

  return element as T
}

export function context2d(canvas: HTMLCanvasElement): CanvasRenderingContext2D {
  const context = canvas.getContext('2d')

  if (!context) throw new Error('2d canvas context unavailable')

  return context
}

export function smoothstep(value: number): number {
  return value * value * (3 - 2 * value)
}
