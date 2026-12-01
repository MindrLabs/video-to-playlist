import { describe, expect, it } from 'vitest'

import { SCREEN_RATIOS } from '../../shared/constants.ts'
import {
  eclipseLayout,
  hasCjk,
  PROGRESS_HEIGHT,
  PROGRESS_KNOB_RADIUS,
  type Box,
} from './eclipse.ts'

describe('hasCjk', () => {
  it('detects Hangul syllables, jamo and compatibility jamo', () => {
    expect(hasCjk('밤하늘')).toBe(true)
    expect(hasCjk('Midnight 드라이브')).toBe(true)
    expect(hasCjk('ᄀ')).toBe(true)
    expect(hasCjk('ᇿ')).toBe(true)
    expect(hasCjk('ㅋㅋ')).toBe(true)
    expect(hasCjk('가')).toBe(true)
    expect(hasCjk('힣')).toBe(true)
  })

  it('detects Han ideographs, hiragana and katakana', () => {
    expect(hasCjk('夜空')).toBe(true)
    expect(hasCjk('Midnight 夜')).toBe(true)
    expect(hasCjk('よるのうた')).toBe(true)
    expect(hasCjk('ドライブ')).toBe(true)
    expect(hasCjk('ｶﾀｶﾅ')).toBe(true)
    expect(hasCjk('夜のドライブ')).toBe(true)
  })

  it('ignores Latin, accented Latin, Cyrillic and empty text', () => {
    expect(hasCjk('Midnight Drive')).toBe(false)
    expect(hasCjk('Café Noir')).toBe(false)
    expect(hasCjk('Ночь')).toBe(false)
    expect(hasCjk('')).toBe(false)
  })
})

function intersects(first: Box, second: Box): boolean {
  return (
    first.x < second.x + second.width &&
    second.x < first.x + first.width &&
    first.y < second.y + second.height &&
    second.y < first.y + first.height
  )
}

function ringScale(screen: { width: number; height: number }): number {
  return eclipseLayout(screen).coverRadius / 200
}

describe('eclipseLayout', () => {
  it('bleeds a full-size ring off the right edge at 16:9', () => {
    const layout = eclipseLayout({ width: 1280, height: 720 })

    expect(layout.orientation).toBe('landscape')
    expect(layout.centerX).toBe(1180)
    expect(layout.centerY).toBe(360)
    expect(layout.coverRadius).toBe(200)
    expect(layout.innerRadius).toBe(220)
    expect(layout.maxBarLength).toBe(220)
  })

  it('bleeds a full-size ring off the bottom edge at 9:16', () => {
    const layout = eclipseLayout({ width: 720, height: 1280 })

    expect(layout.orientation).toBe('portrait')
    expect(layout.centerX).toBe(360)
    expect(layout.centerY).toBe(1180)
    expect(layout.coverRadius).toBe(200)
  })

  it('scales the ring down to keep the text column at 4:3, 1:1 and 3:4', () => {
    expect(ringScale({ width: 960, height: 720 })).toBeCloseTo(0.794, 2)
    expect(eclipseLayout({ width: 720, height: 720 }).orientation).toBe('landscape')
    expect(ringScale({ width: 720, height: 720 })).toBeCloseTo(0.559, 2)
    expect(eclipseLayout({ width: 720, height: 960 }).orientation).toBe('portrait')
    expect(ringScale({ width: 720, height: 960 })).toBeCloseTo(0.593, 2)
  })

  it('scales the inner radius and bar length with the ring', () => {
    const layout = eclipseLayout({ width: 960, height: 720 })
    const scale = layout.coverRadius / 200

    expect(layout.innerRadius).toBeCloseTo(220 * scale)
    expect(layout.maxBarLength).toBeCloseTo(220 * scale)
  })

  it('bounds the ring with a canvas box clipped to the screen', () => {
    expect(eclipseLayout({ width: 1280, height: 720 }).canvasBox).toEqual({
      x: 740,
      y: 0,
      width: 540,
      height: 720,
    })

    expect(eclipseLayout({ width: 720, height: 1280 }).canvasBox).toEqual({
      x: 0,
      y: 740,
      width: 720,
      height: 540,
    })
  })

  it('places the portrait title at 160 and the progress hairline at 560 across the margins', () => {
    const layout = eclipseLayout({ width: 720, height: 1280 })

    expect(layout.textBox).toMatchObject({ x: 40, y: 160, width: 640 })
    expect(layout.titleSize).toBe(104)
    expect(layout.progressBox).toEqual({
      x: 40 - PROGRESS_KNOB_RADIUS,
      y: 560 - PROGRESS_KNOB_RADIUS,
      width: 640 + 2 * PROGRESS_KNOB_RADIUS,
      height: PROGRESS_HEIGHT,
    })
  })

  it('sizes the landscape title to the text column and ends the progress 40 above the bottom', () => {
    const layout = eclipseLayout({ width: 960, height: 720 })

    expect(layout.textBox.x).toBe(40)
    expect(layout.textBox.width).toBeCloseTo(451.2)
    expect(layout.titleSize).toBeCloseTo((112 * 451.2) / 600)
    expect(layout.textBox.y + layout.textBox.height / 2).toBeCloseTo(360)
    expect(layout.progressBox.y + layout.progressBox.height).toBe(680)
    expect(layout.progressBox.width).toBeCloseTo(451.2 + 2 * PROGRESS_KNOB_RADIUS)
  })

  it('sets Latin titles at 0.88 and CJK titles at 1.05 line height', () => {
    const screen = { width: 1280, height: 720 }

    expect(eclipseLayout(screen).titleLineHeight).toBe(0.88)
    expect(eclipseLayout(screen, { cjk: true }).titleLineHeight).toBe(1.05)
    expect(eclipseLayout(screen, { cjk: true }).textBox.height).toBeCloseTo(
      28 + 18 + 3 * 1.05 * 112,
    )
  })

  for (const [ratio, screen] of Object.entries(SCREEN_RATIOS)) {
    it(`keeps a CJK title block clear of the canvas and progress at ${ratio}`, () => {
      const layout = eclipseLayout(screen, { cjk: true })

      expect(intersects(layout.textBox, layout.canvasBox)).toBe(false)
      expect(intersects(layout.textBox, layout.progressBox)).toBe(false)
      expect(layout.textBox.y).toBeGreaterThanOrEqual(72)
    })

    it(`keeps a Latin title block clear of the progress at ${ratio}`, () => {
      const layout = eclipseLayout(screen)

      expect(intersects(layout.textBox, layout.progressBox)).toBe(false)
    })
  }

  for (const [ratio, screen] of Object.entries(SCREEN_RATIOS)) {
    it(`keeps the text and progress clear of the canvas at ${ratio}`, () => {
      const layout = eclipseLayout(screen)

      expect(intersects(layout.progressBox, layout.canvasBox)).toBe(false)
      expect(intersects(layout.textBox, layout.canvasBox)).toBe(false)
    })

    it(`keeps every box on screen at ${ratio}`, () => {
      const layout = eclipseLayout(screen)

      for (const box of [layout.textBox, layout.progressBox, layout.canvasBox]) {
        expect(box.x).toBeGreaterThanOrEqual(0)
        expect(box.y).toBeGreaterThanOrEqual(0)
        expect(box.x + box.width).toBeLessThanOrEqual(screen.width)
        expect(box.y + box.height).toBeLessThanOrEqual(screen.height)
      }
    })
  }
})
