import { useEffect, useState, type RefObject } from 'react'
import type { RatioKey, StyleKey } from '../shared/constants.ts'
import { PREVIEW_MESSAGES } from '../shared/preview-protocol.ts'
import type { TrackColors } from '../store/useStore.ts'

export type PreviewCover = string | null

export interface PreviewProperties {
  style: StyleKey
  ratio: RatioKey
  width: number
  height: number
  bandCount: number
  fps: number
  title: string
  artist: string
  track_index: number
  cover: PreviewCover
  colors: TrackColors
}

export type PreviewChange = 'reload' | 'text' | 'colors'

export const TEXT_RELOAD_DELAY_MILLISECONDS = 300

interface PreviewSession {
  update: (frame: HTMLIFrameElement, properties: PreviewProperties) => void
  reset: () => void
  frameReady: (frame: HTMLIFrameElement) => void
  dispose: () => void
}

function textDiffers(current: PreviewProperties, next: PreviewProperties): boolean {
  return current.title !== next.title || current.artist !== next.artist
}

export function classifyChange(
  current: PreviewProperties | null,
  next: PreviewProperties,
): PreviewChange {
  if (!current) return 'reload'

  if (
    current.style !== next.style ||
    current.ratio !== next.ratio ||
    current.track_index !== next.track_index ||
    current.bandCount !== next.bandCount ||
    current.fps !== next.fps ||
    current.cover !== next.cover
  ) {
    return 'reload'
  }

  return textDiffers(current, next) ? 'text' : 'colors'
}

function createPreviewSession(reloadFrame: () => void): PreviewSession {
  let current: PreviewProperties | null = null
  let latest: PreviewProperties | null = null
  let pending: PreviewProperties | null = null
  let ready = false
  let textReload: ReturnType<typeof setTimeout> | null = null

  function cancelTextReload() {
    if (textReload === null) return

    clearTimeout(textReload)
    textReload = null
  }

  function load(next: PreviewProperties) {
    const replacesLoadedFrame = current !== null

    cancelTextReload()
    ready = false
    pending = next
    current = next

    if (replacesLoadedFrame) reloadFrame()
  }

  function scheduleTextReload() {
    cancelTextReload()

    textReload = setTimeout(() => {
      textReload = null

      if (latest) load(latest)
    }, TEXT_RELOAD_DELAY_MILLISECONDS)
  }

  return {
    update(frame, properties) {
      const previous = latest
      const change = classifyChange(current, properties)

      latest = properties

      if (change === 'reload') {
        load(properties)
        return
      }

      if (pending) {
        cancelTextReload()
        pending = properties
        current = properties
        return
      }

      if (change === 'colors') {
        cancelTextReload()
      } else if (textReload === null || !previous || textDiffers(previous, properties)) {
        scheduleTextReload()
      }

      if (ready) {
        frame.contentWindow?.postMessage(
          { type: PREVIEW_MESSAGES.colors, colors: properties.colors },
          '*',
        )
      }
    },

    reset() {
      cancelTextReload()
      current = null
      latest = null
      pending = null
      ready = false
    },

    frameReady(frame) {
      ready = true

      if (!pending) return

      frame.contentWindow?.postMessage(
        { type: PREVIEW_MESSAGES.properties, properties: pending },
        '*',
      )
      pending = null
    },

    dispose: cancelTextReload,
  }
}

export function usePreview(
  frameRef: RefObject<HTMLIFrameElement | null>,
  properties: PreviewProperties | null,
): number {
  const [generation, setGeneration] = useState(0)
  const [session] = useState(() => createPreviewSession(() => setGeneration((count) => count + 1)))

  useEffect(() => {
    function onMessage(event: MessageEvent) {
      const frame = frameRef.current

      if (!frame || event.source !== frame.contentWindow) return
      if (event.data?.type !== PREVIEW_MESSAGES.ready) return

      session.frameReady(frame)
    }

    window.addEventListener('message', onMessage)

    return () => window.removeEventListener('message', onMessage)
  }, [frameRef, session])

  useEffect(() => () => session.dispose(), [session])

  useEffect(() => {
    const frame = frameRef.current

    if (!properties || !frame) {
      session.reset()
      return
    }

    session.update(frame, properties)
  }, [frameRef, properties, session])

  return generation
}
