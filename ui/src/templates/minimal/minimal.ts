import {
  DEFAULT_TRACK_COLORS,
  STYLE_BAND_COUNTS,
  STYLE_COLOR_ROLES,
} from '../../shared/constants.ts'
import { Renderer } from '../common.ts'
import { byId, context2d, smoothstep } from '../helpers.ts'

const BAND_COUNT = STYLE_BAND_COUNTS.minimal

const BAR_WIDTH_EM = 0.1
const BAR_GAP_EM = 0.05
const BAR_MIN_HEIGHT_EM = 0.1
const SMOOTHING_WINDOW_SECONDS = 0.3
const SUPERSAMPLE = 2

async function main(): Promise<void> {
  const context = await Renderer.createHostedContext({
    bandCount: BAND_COUNT,
    colors: Object.fromEntries(
      STYLE_COLOR_ROLES.minimal.map((role) => [role, DEFAULT_TRACK_COLORS[role]]),
    ),
  })

  const coverElement = byId<HTMLImageElement>('cover')
  const artistElement = byId('artist')
  const canvas = byId<HTMLCanvasElement>('eq')
  const canvasContext = context2d(canvas)

  Renderer.createScreen(context)
  Renderer.applyColors(byId('screen'), context.colors)

  byId('title').textContent = context.properties.title || 'Untitled'
  artistElement.textContent = context.properties.artist || 'Unknown Artist'

  coverElement.src = context.properties.cover || Renderer.BLANK_IMAGE

  if (!context.properties.cover) coverElement.classList.add('empty')

  if (document.fonts) await document.fonts.ready

  const canvasStyle = getComputedStyle(canvas)
  const anchor = parseFloat(canvasStyle.fontSize)

  const barFill = canvasStyle.getPropertyValue('--muted').trim()
  const barWidth = BAR_WIDTH_EM * anchor
  const slot = barWidth + BAR_GAP_EM * anchor
  const barMinHeight = BAR_MIN_HEIGHT_EM * anchor

  const artistStyle = getComputedStyle(artistElement)
  canvasContext.font = `${artistStyle.fontWeight} ${artistStyle.fontSize} ${artistStyle.fontFamily}`

  const capHeight = canvasContext.measureText('H').actualBoundingBoxAscent

  canvas.width = Math.round(
    context.bandCount * barWidth + (context.bandCount - 1) * BAR_GAP_EM * anchor,
  )
  canvas.height = Math.round(capHeight)

  const canvasView = Renderer.superSample(canvas, SUPERSAMPLE * context.screen.scale)

  Renderer.start(context, (time) => {
    canvasView.apply(canvasContext)
    canvasContext.clearRect(0, 0, canvasView.width, canvasView.height)

    const frame = context.smoothedFrameAt(time, SMOOTHING_WINDOW_SECONDS)

    if (!frame) return

    canvasContext.fillStyle = barFill

    for (let band = 0; band < context.bandCount; band++) {
      const value = Math.min(1, frame[band] || 0)
      const barHeight = Math.max(barMinHeight, smoothstep(value) * canvasView.height)

      canvasContext.fillRect(
        (context.bandCount - 1 - band) * slot,
        canvasView.height - barHeight,
        barWidth,
        barHeight,
      )
    }
  })
}

void main()
