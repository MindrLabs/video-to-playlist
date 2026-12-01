import type { Api } from '../lib/api.ts'
import {
  DEPENDENTS,
  coverIdentity,
  TRACK_KEYS,
  effective,
  invalidate,
  setCover,
  setSource,
  type Cover,
  type Field,
  type Source,
  type SourceKey,
  type Track,
  type TrackKey,
} from '../lib/state.ts'

export const SOURCE_FAILURES = {
  link: '링크 정보를 읽지 못했어요. 로그인이 필요한 사이트면 영상을 만들 때 로그인 창이 열려요.',
  file: '파일을 읽지 못했어요. 오디오나 비디오 파일인지 확인해 주세요.',
  cover: '커버 이미지를 읽지 못했어요. PNG, JPEG, WebP 파일로 다시 올려 주세요.',
} as const

export interface TrackSource extends Source {
  kind?: 'link' | 'file'
  url?: string
  name?: string
  path?: string | null
}

export interface SourcesOptions {
  api: Pick<Api, 'linkDefaults' | 'fileDefaults' | 'coverDefaults'>
  read: (trackId: string) => Track | null
  write: (track: Track) => void
  onPendingChange: () => void
  onFailure: (message: string) => void
}

export interface Sources {
  resolveLink: (trackId: string, link: string) => Promise<void>
  resolveFile: (trackId: string, file: File) => Promise<void>
  resolveCover: (trackId: string, file: File) => Promise<void>
  forget: (trackId: string) => void
  isPending: (trackId: string) => boolean
}

const DERIVED_KEYS: Record<SourceKey, readonly TrackKey[]> = {
  source: TRACK_KEYS,
  cover: ['cover', ...DEPENDENTS.cover],
}

function merge(latest: Track, draft: Track, own: SourceKey): Track {
  const fields = TRACK_KEYS.map((key): [TrackKey, Field<unknown>] => [
    key,
    {
      value: key === own ? draft[key].value : latest[key].value,
      default: DERIVED_KEYS[own].includes(key) ? draft[key].default : latest[key].default,
    },
  ])

  return { id: latest.id, ...Object.fromEntries(fields) } as Track
}

export function createSources({
  api,
  read,
  write,
  onPendingChange,
  onFailure,
}: SourcesOptions): Sources {
  const sourceTokens = new Map<string, number>()
  const coverTokens = new Map<string, number>()
  const pending = new Set<string>()

  function nextToken(tokens: Map<string, number>, trackId: string): () => boolean {
    const token = (tokens.get(trackId) ?? 0) + 1

    tokens.set(trackId, token)

    return () => tokens.get(trackId) === token
  }

  async function apply(
    trackId: string,
    isCurrent: () => boolean,
    own: SourceKey,
    step: (draft: Track) => Promise<void>,
  ): Promise<void> {
    const latest = read(trackId)

    if (!latest) return

    const draft = structuredClone(latest)
    await step(draft)

    const current = read(trackId)

    if (!current || !isCurrent()) return

    const merged = merge(current, draft, own)

    if (coverIdentity(effective(merged.cover)) === coverIdentity(effective(draft.cover))) {
      write(merged)
      return
    }

    const rederived = structuredClone(merged)
    await invalidate(rederived, 'cover')

    const settled = read(trackId)

    if (settled && isCurrent()) write(merge(settled, rederived, own))
  }

  async function resolveSource(
    trackId: string,
    placeholder: TrackSource,
    fetchDefaults: () => Promise<unknown>,
    failure: string,
  ): Promise<void> {
    const isCurrent = nextToken(sourceTokens, trackId)

    pending.add(trackId)
    onPendingChange()

    await apply(trackId, isCurrent, 'source', (draft) => setSource(draft, placeholder))

    try {
      const resolved = (await fetchDefaults()) as TrackSource | null

      if (isCurrent()) {
        await apply(trackId, isCurrent, 'source', (draft) =>
          setSource(draft, { ...resolved, ...placeholder }),
        )
      }
    } catch {
      if (isCurrent()) onFailure(failure)
    }

    if (!isCurrent()) return

    pending.delete(trackId)
    onPendingChange()
  }

  async function resolveCover(trackId: string, file: File): Promise<void> {
    const isCurrent = nextToken(coverTokens, trackId)

    try {
      const ingested = (await api.coverDefaults(file)) as Cover | null

      if (isCurrent()) {
        await apply(trackId, isCurrent, 'cover', (draft) => setCover(draft, ingested))
      }
    } catch {
      if (isCurrent()) onFailure(SOURCE_FAILURES.cover)
    }
  }

  function forget(trackId: string): void {
    sourceTokens.delete(trackId)
    coverTokens.delete(trackId)

    if (pending.delete(trackId)) onPendingChange()
  }

  return {
    resolveLink: (trackId, link) =>
      resolveSource(
        trackId,
        { kind: 'link', url: link },
        () => api.linkDefaults(link),
        SOURCE_FAILURES.link,
      ),
    resolveFile: (trackId, file) =>
      resolveSource(
        trackId,
        { kind: 'file', name: file.name },
        () => api.fileDefaults(file),
        SOURCE_FAILURES.file,
      ),
    resolveCover,
    forget,
    isPending: (trackId) => pending.has(trackId),
  }
}
