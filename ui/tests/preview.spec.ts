import { expect, test } from '@playwright/test'

const STORAGE_KEY = 'video-to-playlist/state'

const PERSISTED = {
  settings: { style: 'minimal', ratio: '16:9', width: 1280, height: 720, fps: 30 },
  nextId: 2,
  tracks: [
    {
      id: 't1',
      source: { value: null, default: null },
      title: { value: 'Midnight Drive', default: null },
      artist: { value: 'The Night Owls', default: null },
      cover: { value: null, default: null },
      primary_color: { value: null, default: null },
      secondary_color: { value: null, default: null },
      accent_color: { value: null, default: null },
      text_color: { value: null, default: null },
    },
  ],
}

test('the preview frame loads the style template and the template signals ready', async ({
  page,
}) => {
  await page.addInitScript(([key, state]) => localStorage.setItem(key, state), [
    STORAGE_KEY,
    JSON.stringify(PERSISTED),
  ] as const)

  await page.route('**/api/**', (route) => route.fulfill({ status: 404, body: '' }))

  await page.goto('/')

  const frameElement = page.locator('iframe.preview-frame')

  await expect(frameElement).toHaveAttribute('src', '/templates/minimal.html')

  const frame = page.frameLocator('iframe.preview-frame')

  await expect(frame.locator('#screen')).toBeAttached()
  await expect
    .poll(() =>
      frameElement.evaluate(
        (element) => (element as HTMLIFrameElement).contentWindow?.__renderer?.ready ?? false,
      ),
    )
    .toBe(true)
})
