import { useState, type DragEvent } from 'react'
import { COLOR_KEYS, effective, type Track } from '../lib/state.ts'
import {
  DEFAULT_TRACK_COLORS,
  STYLE_COLOR_ROLES,
  type ColorRole,
  type StyleKey,
} from '../shared/constants.ts'
import { capitalize } from '../shared/text.ts'
import { useStore, type TextKey } from '../store/useStore.ts'
import type { TrackSource } from './sources.ts'

const COLOR_ROLES = COLOR_KEYS.map((key) => {
  const role = key.slice(0, -'_color'.length) as ColorRole

  return { role, key, label: capitalize(role) }
})

const UNUSED_ROLE_SUFFIX = ' · 이 스타일에서는 안 쓰여요'

export interface TrackRowProps {
  track: Track
  index: number
  style: StyleKey
  isSelected: boolean
  isDragging: boolean
  isDropTarget: boolean
  registerGrip: (id: string, grip: HTMLButtonElement | null) => void
  onMove: (id: string, offset: number) => void
  onDragStart: (id: string) => void
  onDragEnd: () => void
}

function sourceLabel(source: TrackSource | null): string {
  if (!source) return ''
  if (source.kind === 'file') return source.name || ''

  try {
    return new URL(source.url ?? '').hostname.replace(/^www\./, '')
  } catch {
    return source.url || ''
  }
}

function classes(...names: (string | false)[]): string {
  return names.filter(Boolean).join(' ')
}

export function TrackRow({
  track,
  index,
  style,
  isSelected,
  isDragging,
  isDropTarget,
  registerGrip,
  onMove,
  onDragStart,
  onDragEnd,
}: TrackRowProps) {
  const isPending = useStore((state) => state.pendingIds.includes(track.id))
  const select = useStore((state) => state.select)
  const setText = useStore((state) => state.setText)
  const commitText = useStore((state) => state.commitText)
  const setColor = useStore((state) => state.setColor)
  const setCoverFile = useStore((state) => state.setCoverFile)
  const removeTrack = useStore((state) => state.removeTrack)
  const [draggable, setDraggable] = useState(false)

  const position = String(index + 1).padStart(2, '0')
  const name = `${position}번 곡`
  const roles = STYLE_COLOR_ROLES[style]
  const coverUrl = effective(track.cover)?.url || null

  function textInput(key: TextKey, className: string, label: string, placeholder: string) {
    return (
      <input
        className={classes('inline-input', className, track[key].value == null && 'is-default')}
        type="text"
        value={effective(track[key]) ?? ''}
        placeholder={placeholder}
        aria-label={`${name} ${label}`}
        title={
          key === 'title' ? sourceLabel(effective(track.source) as TrackSource | null) : undefined
        }
        onChange={(event) => setText(track.id, key, event.target.value)}
        onBlur={(event) => commitText(track.id, key, event.target.value)}
      />
    )
  }

  function startDrag(event: DragEvent<HTMLLIElement>) {
    if (event.target !== event.currentTarget) return

    if (event.dataTransfer) {
      event.dataTransfer.effectAllowed = 'move'
      event.dataTransfer.setData('text/plain', track.id)
    }

    onDragStart(track.id)
  }

  return (
    <li
      className={classes(
        'track',
        isSelected && 'is-selected',
        isDragging && 'is-dragging',
        isDropTarget && 'is-drop-target',
      )}
      data-id={track.id}
      draggable={draggable}
      onFocus={() => select(track.id)}
      onPointerDown={() => select(track.id)}
      onPointerUp={() => setDraggable(false)}
      onPointerCancel={() => setDraggable(false)}
      onDragStart={startDrag}
      onDragEnd={() => {
        setDraggable(false)
        onDragEnd()
      }}
    >
      <button
        ref={(grip) => registerGrip(track.id, grip)}
        type="button"
        className="grip"
        aria-label={`${name} 순서 바꾸기. 끌거나 위·아래 화살표`}
        onPointerDown={() => setDraggable(true)}
        onKeyDown={(event) => {
          if (event.key !== 'ArrowUp' && event.key !== 'ArrowDown') return

          event.preventDefault()
          onMove(track.id, event.key === 'ArrowUp' ? -1 : 1)
        }}
      >
        {position}
      </button>
      <label
        className={classes('cover', coverUrl != null && 'has-image')}
        style={coverUrl ? { backgroundImage: `url("${coverUrl}")` } : undefined}
        title={coverUrl ? '커버 바꾸기' : '커버 넣기'}
      >
        <span className="visually-hidden">{name + (coverUrl ? ' 커버 바꾸기' : ' 커버 넣기')}</span>
        <input
          className="visually-hidden"
          type="file"
          accept="image/*"
          onChange={(event) => {
            const file = event.target.files?.[0]

            event.target.value = ''

            if (file) setCoverFile(track.id, file)
          }}
        />
      </label>
      {textInput('title', 'is-title', '제목', isPending ? '불러오는 중…' : '제목')}
      {textInput('artist', 'is-artist', '아티스트', '아티스트')}
      <div className="swatches" role="group" aria-label={`${name} 색`}>
        {COLOR_ROLES.map(({ role, key, label }) => {
          const isUsed = roles.includes(role)
          const described = label + (isUsed ? '' : UNUSED_ROLE_SUFFIX)

          return (
            <label
              key={role}
              className={classes('swatch', !isUsed && 'is-unused')}
              title={described}
            >
              <input
                type="color"
                aria-label={`${name} ${described}`}
                value={effective(track[key]) || DEFAULT_TRACK_COLORS[role]}
                onChange={(event) => setColor(track.id, key, event.target.value)}
              />
            </label>
          )
        })}
      </div>
      <button
        type="button"
        className="icon-button"
        aria-label={`${name} 빼기`}
        onClick={() => removeTrack(track.id)}
      >
        <svg
          width="16"
          height="16"
          viewBox="0 0 16 16"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.6"
          strokeLinecap="round"
          aria-hidden="true"
        >
          <path d="M4 4l8 8M12 4l-8 8" />
        </svg>
      </button>
    </li>
  )
}
