import {
  DEFAULT_TRACK_COLORS,
  STYLE_BAND_COUNTS,
  STYLE_COLOR_ROLES,
} from '../../shared/constants.ts'
import { isHex, toChannels, toHex } from '../../shared/hex.ts'
import { Renderer } from '../common.ts'
import { byId, context2d, smoothstep } from '../helpers.ts'

const BAND_COUNT = STYLE_BAND_COUNTS.monochrome

const BAR_WIDTH_EM = 0.18
const BAR_GAP_EM = 0.16
const BAR_MIN_HEIGHT_EM = 0.16
const SMOOTHING_WINDOW_SECONDS = 0.3
const SUPERSAMPLE = 2

function maximizeVividness(color: string): string {
  const hex = String(color).trim()

  if (!isHex(hex)) return color

  const channels = toChannels(hex)
  const highest = Math.max(...channels)
  const lowest = Math.min(...channels)

  if (highest === lowest) return color

  return toHex(channels.map((component) => (255 * (component - lowest)) / (highest - lowest)))
}

async function main(): Promise<void> {
  const context = await Renderer.createHostedContext({
    bandCount: BAND_COUNT,
    colors: Object.fromEntries(
      STYLE_COLOR_ROLES.monochrome.map((role) => [role, DEFAULT_TRACK_COLORS[role]]),
    ),
  })

  const screenElement = byId('screen')
  const coverElement = byId<HTMLImageElement>('cover')
  const titleElement = byId('title')
  const canvas = byId<HTMLCanvasElement>('eq')
  const canvasContext = context2d(canvas)

  Renderer.createScreen(context)
  Renderer.applyColors(screenElement, context.colors)

  titleElement.textContent = context.properties.title || 'Untitled'
  byId('artist').textContent = context.properties.artist || 'Unknown Artist'

  coverElement.src = context.properties.cover || Renderer.BLANK_IMAGE

  if (!context.properties.cover) coverElement.classList.add('empty')

  if (document.fonts) await document.fonts.ready

  const canvasStyle = getComputedStyle(canvas)
  const anchor = parseFloat(canvasStyle.fontSize)

  const barWidth = BAR_WIDTH_EM * anchor
  const slot = barWidth + BAR_GAP_EM * anchor
  const barMinHeight = BAR_MIN_HEIGHT_EM * anchor

  const captionLineHeight = parseFloat(getComputedStyle(titleElement).lineHeight)

  canvas.width = Math.round(
    context.bandCount * barWidth + (context.bandCount - 1) * BAR_GAP_EM * anchor,
  )
  canvas.height = Math.round(captionLineHeight)

  const canvasView = Renderer.superSample(canvas, SUPERSAMPLE * context.screen.scale)

  const barFill = getComputedStyle(screenElement).color

  let lastPrimary: string | null | undefined = null

  Renderer.start(context, (time) => {
    if (context.colors.primary !== lastPrimary) {
      lastPrimary = context.colors.primary
      screenElement.style.setProperty(
        '--primary-vivid',
        maximizeVividness(lastPrimary ?? DEFAULT_TRACK_COLORS.primary),
      )
    }

    canvasView.apply(canvasContext)
    canvasContext.clearRect(0, 0, canvasView.width, canvasView.height)

    const frame = context.smoothedFrameAt(time, SMOOTHING_WINDOW_SECONDS)

    if (!frame) return

    canvasContext.fillStyle = barFill

    for (let band = 0; band < context.bandCount; band++) {
      const value = Math.min(1, frame[band] || 0)
      const barHeight = Math.max(barMinHeight, smoothstep(value) * canvasView.height)

      canvasContext.fillRect((context.bandCount - 1 - band) * slot, 0, barWidth, barHeight)
    }
  })
}

void main()
