import {
  DEFAULT_TRACK_COLORS,
  STYLE_BAND_COUNTS,
  STYLE_COLOR_ROLES,
} from '../../shared/constants.ts'
import { Renderer } from '../common.ts'
import { byId, context2d, smoothstep } from '../helpers.ts'
import { eclipseLayout, hasCjk, type Box, type EclipseLayout } from './eclipse.ts'

const BAND_COUNT = STYLE_BAND_COUNTS.orbit

const SMOOTHING_WINDOW_SECONDS = 0.15
const SUPERSAMPLE = 2

function clock(seconds: number): string {
  const whole = Math.max(0, Math.floor(seconds))
  const minutes = Math.floor(whole / 60)

  return `[${String(minutes).padStart(2, '0')}:${String(whole % 60).padStart(2, '0')}]`
}

function setBox(element: HTMLElement, prefix: string, box: Box): void {
  element.style.setProperty(`--${prefix}-x`, `${box.x}px`)
  element.style.setProperty(`--${prefix}-y`, `${box.y}px`)
  element.style.setProperty(`--${prefix}-width`, `${box.width}px`)
  element.style.setProperty(`--${prefix}-height`, `${box.height}px`)
}

function applyLayout(screenElement: HTMLElement, layout: EclipseLayout): void {
  screenElement.dataset.orientation = layout.orientation

  setBox(screenElement, 'canvas', layout.canvasBox)
  setBox(screenElement, 'text', layout.textBox)
  setBox(screenElement, 'progress', layout.progressBox)

  screenElement.style.setProperty('--cover-x', `${layout.centerX - layout.coverRadius}px`)
  screenElement.style.setProperty('--cover-y', `${layout.centerY - layout.coverRadius}px`)
  screenElement.style.setProperty('--cover-size', `${2 * layout.coverRadius}px`)
  screenElement.style.setProperty('--title-size', `${layout.titleSize}px`)
  screenElement.style.setProperty('--title-line-height', String(layout.titleLineHeight))
}

async function showCover(cover: string | undefined): Promise<void> {
  const coverElement = byId('cover')
  const image = byId<HTMLImageElement>('cover-image')

  if (!cover) {
    coverElement.classList.add('empty')
    return
  }

  image.src = cover

  try {
    await image.decode()
  } catch {
    coverElement.classList.add('empty')
  }
}

async function loadFonts(): Promise<void> {
  if (!document.fonts) return

  await Promise.all([...document.fonts].map((face) => face.load().catch(() => face)))
  await document.fonts.ready
}

async function main(): Promise<void> {
  const context = await Renderer.createHostedContext({
    bandCount: BAND_COUNT,
    colors: Object.fromEntries(
      STYLE_COLOR_ROLES.orbit.map((role) => [role, DEFAULT_TRACK_COLORS[role]]),
    ),
  })

  const screenElement = byId('screen')
  const canvas = byId<HTMLCanvasElement>('ring')
  const canvasContext = context2d(canvas)
  const currentElement = byId('time-current')
  const title = context.properties.title || 'Untitled'
  const layout = eclipseLayout(context.screen, { cjk: hasCjk(title) })

  Renderer.createScreen(context)
  Renderer.applyColors(screenElement, context.colors)
  applyLayout(screenElement, layout)

  const trackIndex = Number(context.properties.track_index) || 0

  byId('position').textContent = `[${String(trackIndex + 1).padStart(2, '0')}]`
  byId('title').textContent = title
  byId('artist').textContent = context.properties.artist || 'Unknown Artist'
  byId('time-total').textContent = clock(context.duration)

  await Promise.all([showCover(context.properties.cover), loadFonts()])

  canvas.width = layout.canvasBox.width
  canvas.height = layout.canvasBox.height

  const canvasView = Renderer.superSample(canvas, SUPERSAMPLE * context.screen.scale)
  const centerX = layout.centerX - layout.canvasBox.x
  const centerY = layout.centerY - layout.canvasBox.y
  const capInset = layout.barWidth / 2

  function drawRing(time: number): void {
    canvasView.apply(canvasContext)
    canvasContext.clearRect(0, 0, canvasView.width, canvasView.height)

    const frame = context.smoothedFrameAt(time, SMOOTHING_WINDOW_SECONDS)

    if (!frame) return

    canvasContext.strokeStyle = context.colors.text ?? DEFAULT_TRACK_COLORS.text
    canvasContext.lineWidth = layout.barWidth
    canvasContext.lineCap = 'round'
    canvasContext.beginPath()

    for (let band = 0; band < context.bandCount; band++) {
      const value = Math.min(1, frame[band] || 0)
      const length =
        layout.minBarLength + smoothstep(value) * (layout.maxBarLength - layout.minBarLength)
      const angle = (band / context.bandCount) * Math.PI * 2 - Math.PI / 2
      const cosine = Math.cos(angle)
      const sine = Math.sin(angle)
      const start = layout.innerRadius + capInset
      const end = layout.innerRadius + length - capInset

      canvasContext.moveTo(centerX + cosine * start, centerY + sine * start)
      canvasContext.lineTo(centerX + cosine * end, centerY + sine * end)
    }

    canvasContext.stroke()
  }

  Renderer.start(context, (time) => {
    currentElement.textContent = clock(time)
    drawRing(time)
  })
}

void main()
