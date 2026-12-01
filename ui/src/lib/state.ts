import { extractPalette } from '../shared/palette.ts'

export interface Colors {
  primary?: string | null
  secondary?: string | null
  accent?: string | null
  text?: string | null
}

export interface Cover {
  path?: string | null
  url?: string
  data_uri?: string
  colors?: Colors | null
}

export interface Source {
  title?: string | null
  artist?: string | null
  cover?: Cover | null
  colors?: Colors | null
}

export interface Field<T> {
  value: T | null
  default: T | null
}

export interface Track {
  id: string
  source: Field<Source>
  title: Field<string>
  artist: Field<string>
  cover: Field<Cover>
  primary_color: Field<string>
  secondary_color: Field<string>
  accent_color: Field<string>
  text_color: Field<string>
}

export type TrackKey = Exclude<keyof Track, 'id'>

export const COLOR_KEYS = [
  'primary_color',
  'secondary_color',
  'accent_color',
  'text_color',
] as const

export type ColorKey = (typeof COLOR_KEYS)[number]
export type SourceKey = 'source' | 'cover'

export const TRACK_KEYS: readonly TrackKey[] = ['source', 'title', 'artist', 'cover', ...COLOR_KEYS]

type Origin = Source | Cover
type DependentKey = Exclude<TrackKey, 'source'>
type FieldValue<K extends TrackKey> = Track[K] extends Field<infer T> ? T : never

export function field<T>(value?: T | null, initial?: T | null): Field<T> {
  return { value: value ?? null, default: initial ?? null }
}

export function effective<T>(trackField: Field<T>): T | null {
  return trackField.value ?? trackField.default
}

export function isOverridden<T>(trackField: Field<T>): boolean {
  return trackField.value !== null
}

export function createTrack(id: string): Track {
  return {
    id,
    source: field(),
    title: field(),
    artist: field(),
    cover: field(),
    primary_color: field(),
    secondary_color: field(),
    accent_color: field(),
    text_color: field(),
  }
}

export const DEPENDENTS: Record<SourceKey, readonly DependentKey[]> = {
  source: ['title', 'artist', 'cover'],
  cover: COLOR_KEYS,
}

const SOURCES: Record<SourceKey, (track: Track) => Promise<Origin | null>> = {
  source: async (track) => effective(track.source),
  cover: async (track) => {
    const cover = effective(track.cover)

    if (cover && !cover.colors) {
      cover.colors = await extractPalette(cover.data_uri || cover.url || '')
    }

    return cover
  },
}

const DERIVE: { [K in DependentKey]: (origin: Origin | null) => FieldValue<K> | null } = {
  title: (origin) => (origin && 'title' in origin ? (origin.title ?? null) : null),
  artist: (origin) => (origin && 'artist' in origin ? (origin.artist ?? null) : null),
  cover: (origin) => (origin && 'cover' in origin ? (origin.cover ?? null) : null),
  primary_color: (origin) => origin?.colors?.primary ?? null,
  secondary_color: (origin) => origin?.colors?.secondary ?? null,
  accent_color: (origin) => origin?.colors?.accent ?? null,
  text_color: (origin) => origin?.colors?.text ?? null,
}

export function coverIdentity(cover: Cover | null): string | null {
  return cover?.path ?? null
}

function identify(key: DependentKey, value: unknown): unknown {
  if (key === 'cover') return coverIdentity(value as Cover | null)

  return value ?? null
}

function applyDerived<K extends DependentKey>(track: Track, key: K, origin: Origin | null): void {
  const derived: FieldValue<K> | null = DERIVE[key](origin)

  ;(track[key] as Field<FieldValue<K>>).default = derived
}

export async function invalidate(track: Track, sourceKey: TrackKey): Promise<void> {
  if (sourceKey !== 'source' && sourceKey !== 'cover') return

  const origin = await SOURCES[sourceKey](track)

  for (const key of DEPENDENTS[sourceKey]) {
    const before = identify(key, effective<unknown>(track[key]))

    applyDerived(track, key, origin)

    if (identify(key, effective<unknown>(track[key])) !== before) {
      await invalidate(track, key)
    }
  }
}

export async function revert(track: Track, key: TrackKey): Promise<void> {
  track[key].value = null
  await invalidate(track, key)
}

export async function setCover(track: Track, ingested: Cover | null): Promise<void> {
  track.cover.value = ingested
  await invalidate(track, 'cover')
}

export async function setSource(track: Track, resolved: Source | null): Promise<void> {
  track.source.value = resolved
  await invalidate(track, 'source')
}
