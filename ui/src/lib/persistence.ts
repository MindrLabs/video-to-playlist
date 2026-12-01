import type { RenderSettings } from '../shared/constants.ts'
import type { Cover, Track } from './state.ts'

export const STATE_STORAGE_KEY = 'video-to-playlist/state'

export interface PersistedState {
  settings: RenderSettings
  tracks: Track[]
  nextId: number
}

function withoutCoverBlob(cover: Cover | null): Cover | null {
  if (!cover) return null

  const rest = { ...cover }
  delete rest.data_uri

  return rest
}

export function save(state: PersistedState): void {
  const tracks = state.tracks.map((track) => ({
    ...track,
    cover: {
      value: withoutCoverBlob(track.cover.value),
      default: withoutCoverBlob(track.cover.default),
    },
  }))

  try {
    localStorage.setItem(
      STATE_STORAGE_KEY,
      JSON.stringify({ settings: state.settings, tracks, nextId: state.nextId }),
    )
  } catch {
    return
  }
}

export function load(): PersistedState | null {
  try {
    const raw = localStorage.getItem(STATE_STORAGE_KEY)

    return raw ? (JSON.parse(raw) as PersistedState) : null
  } catch {
    return null
  }
}
