import {
  DEFAULT_TRACK_COLORS,
  STYLE_BAND_COUNTS,
  STYLE_COLOR_ROLES,
} from '../../shared/constants.ts'
import { Renderer } from '../common.ts'
import { byId, context2d, smoothstep } from '../helpers.ts'

const BAND_COUNT = STYLE_BAND_COUNTS.stacked

const BLOCK_ROW_COUNT = 14
const BLOCK_HEIGHT_EM = 0.75
const BLOCK_GAP_EM = 0.18
const SMOOTHING_WINDOW_SECONDS = 0.18
const PEAK_LOOKBACK_SECONDS = 1.2
const PEAK_FALL_PER_SECOND = 0.9
const SUPERSAMPLE = 2

function litRowCount(value: number): number {
  return Math.round(smoothstep(Math.min(1, value)) * BLOCK_ROW_COUNT)
}

async function main(): Promise<void> {
  const context = await Renderer.createHostedContext({
    bandCount: BAND_COUNT,
    colors: Object.fromEntries(
      STYLE_COLOR_ROLES.stacked.map((role) => [role, DEFAULT_TRACK_COLORS[role]]),
    ),
  })

  const screenElement = byId('screen')
  const canvas = byId<HTMLCanvasElement>('eq')
  const canvasContext = context2d(canvas)

  Renderer.createScreen(context)
  Renderer.applyColors(screenElement, context.colors)

  byId('title').textContent = context.properties.title || 'Untitled'
  byId('artist').textContent = context.properties.artist || 'Unknown Artist'

  if (document.fonts) await document.fonts.ready

  const content = byId('content')
  const contentStyle = getComputedStyle(content)
  const anchor = parseFloat(getComputedStyle(canvas).fontSize)

  const columnSpan =
    content.clientWidth -
    parseFloat(contentStyle.paddingLeft) -
    parseFloat(contentStyle.paddingRight)

  const gap = BLOCK_GAP_EM * anchor
  const blockWidth = (columnSpan - (context.bandCount - 1) * gap) / context.bandCount
  const blockHeight = BLOCK_HEIGHT_EM * anchor
  const columnSlot = blockWidth + gap
  const rowSlot = blockHeight + gap

  canvas.width = Math.round(columnSpan)
  canvas.height = Math.round(BLOCK_ROW_COUNT * blockHeight + (BLOCK_ROW_COUNT - 1) * gap)

  const canvasView = Renderer.superSample(canvas, SUPERSAMPLE * context.screen.scale)

  const peakStep = 1 / context.fps

  function peakRowCountsAt(time: number): number[] {
    const peaks: number[] = new Array(context.bandCount).fill(0)

    for (let offset = 0; offset <= PEAK_LOOKBACK_SECONDS; offset += peakStep) {
      const frame = context.smoothedFrameAt(time - offset, SMOOTHING_WINDOW_SECONDS)

      if (!frame) continue

      const fallen = offset * PEAK_FALL_PER_SECOND

      for (let band = 0; band < context.bandCount; band++) {
        peaks[band] = Math.max(peaks[band], (frame[band] || 0) - fallen)
      }
    }

    return peaks.map(litRowCount)
  }

  function drawBlock(column: number, row: number): void {
    canvasContext.fillRect(
      column * columnSlot,
      canvasView.height - (row + 1) * rowSlot + gap,
      blockWidth,
      blockHeight,
    )
  }

  Renderer.start(context, (time) => {
    canvasView.apply(canvasContext)
    canvasContext.clearRect(0, 0, canvasView.width, canvasView.height)

    const frame = context.smoothedFrameAt(time, SMOOTHING_WINDOW_SECONDS)
    const peaks = frame ? peakRowCountsAt(time) : null

    canvasContext.fillStyle = context.colors.accent ?? DEFAULT_TRACK_COLORS.accent

    for (let band = 0; band < context.bandCount; band++) {
      const column = context.bandCount - 1 - band
      const lit = frame ? litRowCount(frame[band] || 0) : 0
      const peak = peaks ? peaks[band] : 0

      for (let row = 0; row < BLOCK_ROW_COUNT; row++) {
        if (row < lit || (peak > lit && row === peak - 1)) drawBlock(column, row)
      }
    }
  })
}

void main()
