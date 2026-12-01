export interface Box {
  x: number
  y: number
  width: number
  height: number
}

export type Orientation = 'landscape' | 'portrait'

export interface EclipseLayout {
  orientation: Orientation
  centerX: number
  centerY: number
  coverRadius: number
  innerRadius: number
  maxBarLength: number
  barWidth: number
  minBarLength: number
  titleSize: number
  titleLineHeight: number
  textBox: Box
  progressBox: Box
  canvasBox: Box
}

const MARGIN = 40
const TEXT_MAX_WIDTH = 600
const TEXT_WIDTH_RATIO = 0.47
const RING_REACH = 540
const RING_CENTER_INSET = 100
const RING_OUTER_RADIUS = 440
const PORTRAIT_RESERVED_HEIGHT = 640

const COVER_RADIUS = 200
const INNER_RADIUS = 220
const MAX_BAR_LENGTH = 220
const MIN_BAR_LENGTH = 12
const BAR_WIDTH = 6

const LANDSCAPE_TITLE_SIZE = 112
const PORTRAIT_TITLE_SIZE = 104
const TITLE_LINE_HEIGHT = 0.88
const CJK_TITLE_LINE_HEIGHT = 1.05
const TITLE_MAX_LINES = 3
const CJK = /[\p{Script=Hangul}\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/u
const ARTIST_LINE_HEIGHT = 28
const TITLE_GAP = 18
const PORTRAIT_TEXT_TOP = 160

export const PROGRESS_KNOB_RADIUS = 6
export const PROGRESS_HEIGHT = 36
const PORTRAIT_PROGRESS_TOP = 560

export function hasCjk(text: string): boolean {
  return CJK.test(text)
}

function textBlockHeight(titleSize: number, lineHeight: number): number {
  return ARTIST_LINE_HEIGHT + TITLE_GAP + TITLE_MAX_LINES * lineHeight * titleSize
}

function createProgressBox(left: number, top: number, width: number): Box {
  return {
    x: left - PROGRESS_KNOB_RADIUS,
    y: top - PROGRESS_KNOB_RADIUS,
    width: width + 2 * PROGRESS_KNOB_RADIUS,
    height: PROGRESS_HEIGHT,
  }
}

function clippedSquare(
  centerX: number,
  centerY: number,
  radius: number,
  screen: { width: number; height: number },
): Box {
  const left = Math.max(0, Math.floor(centerX - radius))
  const top = Math.max(0, Math.floor(centerY - radius))
  const right = Math.min(screen.width, Math.ceil(centerX + radius))
  const bottom = Math.min(screen.height, Math.ceil(centerY + radius))

  return { x: left, y: top, width: right - left, height: bottom - top }
}

export function eclipseLayout(
  screen: { width: number; height: number },
  options: { cjk?: boolean } = {},
): EclipseLayout {
  const { width, height } = screen
  const orientation: Orientation = width >= height ? 'landscape' : 'portrait'
  const titleLineHeight = options.cjk ? CJK_TITLE_LINE_HEIGHT : TITLE_LINE_HEIGHT

  let scale: number
  let centerX: number
  let centerY: number
  let titleSize: number
  let textBox: Box
  let progressBox: Box

  if (orientation === 'landscape') {
    const textWidth = Math.min(TEXT_MAX_WIDTH, TEXT_WIDTH_RATIO * width)

    titleSize = (LANDSCAPE_TITLE_SIZE * textWidth) / TEXT_MAX_WIDTH

    const textHeight = textBlockHeight(titleSize, titleLineHeight)

    scale = Math.min(1, (width - 2 * MARGIN - textWidth) / RING_REACH)
    centerX = width - RING_CENTER_INSET * scale
    centerY = height / 2
    textBox = { x: MARGIN, y: (height - textHeight) / 2, width: textWidth, height: textHeight }
    progressBox = createProgressBox(
      MARGIN,
      height - MARGIN - PROGRESS_HEIGHT + PROGRESS_KNOB_RADIUS,
      textWidth,
    )
  } else {
    const textWidth = width - 2 * MARGIN

    scale = Math.min(1, (height - PORTRAIT_RESERVED_HEIGHT) / RING_REACH)
    centerX = width / 2
    centerY = height - RING_CENTER_INSET * scale
    titleSize = PORTRAIT_TITLE_SIZE
    textBox = {
      x: MARGIN,
      y: PORTRAIT_TEXT_TOP,
      width: textWidth,
      height: textBlockHeight(PORTRAIT_TITLE_SIZE, titleLineHeight),
    }
    progressBox = createProgressBox(MARGIN, PORTRAIT_PROGRESS_TOP, textWidth)
  }

  return {
    orientation,
    centerX,
    centerY,
    coverRadius: COVER_RADIUS * scale,
    innerRadius: INNER_RADIUS * scale,
    maxBarLength: MAX_BAR_LENGTH * scale,
    barWidth: BAR_WIDTH * scale,
    minBarLength: MIN_BAR_LENGTH * scale,
    titleSize,
    titleLineHeight,
    textBox,
    progressBox,
    canvasBox: clippedSquare(centerX, centerY, RING_OUTER_RADIUS * scale, screen),
  }
}
