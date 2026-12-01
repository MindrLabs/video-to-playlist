import { expect, test, type Page } from '@playwright/test'
import { pathToFileURL } from 'node:url'
import { resolve } from 'node:path'

import { STYLE_BAND_COUNTS, type StyleKey } from '../src/shared/constants.ts'
import type { RendererProperties } from '../src/templates/common.ts'

const STYLES = Object.keys(STYLE_BAND_COUNTS) as StyleKey[]

const BAND_COUNT = 64
const FRAME_RATE = 30
const DURATION = 3

function buildFrames(): number[][] {
  return Array.from({ length: FRAME_RATE * DURATION }, (_, frame) =>
    Array.from(
      { length: BAND_COUNT },
      (_, band) => Math.abs(Math.sin(frame * 0.21 + band * 0.37)) * Math.pow(0.97, band),
    ),
  )
}

const FIXTURE: RendererProperties = {
  title: 'Midnight Drive 밤하늘',
  artist: 'The Night Owls',
  track_index: 3,
  colors: { primary: '#2f6f9f', secondary: '#dfe8ef', accent: '#f2a33a', text: '#14202b' },
  spectrum: {
    frames: buildFrames(),
    frame_rate: FRAME_RATE,
    band_count: BAND_COUNT,
    duration: DURATION,
  },
  width: 1280,
  height: 720,
}

function baselineFixture(style: StyleKey): RendererProperties {
  const bandCount = STYLE_BAND_COUNTS[style]

  return {
    ...FIXTURE,
    title: '밤하늘 Drive',
    artist: 'The Night Owls',
    spectrum: {
      ...FIXTURE.spectrum,
      frames: buildFrames().map((frame) => frame.slice(0, bandCount)),
      band_count: bandCount,
    },
  }
}

function builtUrl(style: string): string {
  return pathToFileURL(resolve(import.meta.dirname, '..', 'dist', 'templates', `${style}.html`))
    .href
}

async function openTemplate(
  page: Page,
  url: string,
  props: RendererProperties = FIXTURE,
): Promise<void> {
  await page.addInitScript((props) => {
    window.__renderer = { props }
  }, props)
  await page.goto(url)
  await page.waitForFunction(() => window.__renderer?.ready === true)
  await page.evaluate(() => document.fonts.ready)
}

for (const style of STYLES) {
  test.describe(style, () => {
    test('loads from file without network and renders frame zero', async ({ page }) => {
      const requested: string[] = []
      const errors: string[] = []

      page.on('request', (request) => {
        if (!request.url().startsWith('data:')) requested.push(request.url())
      })

      page.on('pageerror', (error) => errors.push(error.message))

      await openTemplate(page, builtUrl(style))

      expect(await page.evaluate(() => typeof window.render)).toBe('function')
      await page.evaluate(() => window.render?.(0))

      expect(errors).toEqual([])
      expect(requested).toEqual([builtUrl(style)])
    })

    test('matches the frame zero baseline at 1280x720', async ({ page }) => {
      await openTemplate(page, builtUrl(style), baselineFixture(style))
      await page.evaluate(() => window.render?.(0))

      await expect(page).toHaveScreenshot(`${style}-frame-0.png`, { fullPage: false })
    })
  })
}

const ORBIT_SCREENS = [
  { ratio: '16:9', width: 1280, height: 720 },
  { ratio: '9:16', width: 720, height: 1280 },
] as const

test.describe('orbit', () => {
  async function titleLineHeight(page: Page): Promise<number> {
    return page
      .locator('#title')
      .evaluate((element) => parseFloat(getComputedStyle(element).lineHeight))
  }

  test('sets a Hangul title at 1.05 line height', async ({ page }) => {
    await openTemplate(page, builtUrl('orbit'))

    expect(await titleLineHeight(page)).toBeCloseTo(1.05 * 112)
  })

  test('sets a Japanese title at 1.05 line height', async ({ page }) => {
    await openTemplate(page, builtUrl('orbit'), { ...FIXTURE, title: '夜のドライブ' })

    expect(await titleLineHeight(page)).toBeCloseTo(1.05 * 112)
  })

  test('sets a Latin title at 0.88 line height', async ({ page }) => {
    await openTemplate(page, builtUrl('orbit'), { ...FIXTURE, title: 'Midnight Drive' })

    expect(await titleLineHeight(page)).toBeCloseTo(0.88 * 112)
  })

  for (const { ratio, width, height } of ORBIT_SCREENS) {
    test.describe(ratio, () => {
      test.use({ viewport: { width, height } })

      test('keeps the progress clear of the canvas', async ({ page }) => {
        await openTemplate(page, builtUrl('orbit'), { ...FIXTURE, width, height })

        const progress = await page.locator('#progress').boundingBox()
        const ring = await page.locator('#ring').boundingBox()

        expect(progress).not.toBeNull()
        expect(ring).not.toBeNull()

        const overlaps =
          progress!.x < ring!.x + ring!.width &&
          ring!.x < progress!.x + progress!.width &&
          progress!.y < ring!.y + ring!.height &&
          ring!.y < progress!.y + progress!.height

        expect(overlaps).toBe(false)
      })
    })
  }
})
