import { useCallback, useLayoutEffect, useRef, useState, type DragEvent } from 'react'
import { useStore } from '../store/useStore.ts'
import { TrackRow } from './TrackRow.tsx'

export function TrackList() {
  const tracks = useStore((state) => state.tracks)
  const style = useStore((state) => state.settings.style)
  const selectedId = useStore((state) => state.selectedId)
  const moveTrack = useStore((state) => state.moveTrack)
  const moveTrackTo = useStore((state) => state.moveTrackTo)
  const [draggedId, setDraggedId] = useState<string | null>(null)
  const [dropTargetId, setDropTargetId] = useState<string | null>(null)
  const grips = useRef(new Map<string, HTMLButtonElement>())
  const focusAfterMove = useRef<string | null>(null)

  useLayoutEffect(() => {
    const id = focusAfterMove.current

    if (id == null) return

    focusAfterMove.current = null
    grips.current.get(id)?.focus()
  }, [tracks])

  const registerGrip = useCallback((id: string, grip: HTMLButtonElement | null) => {
    if (grip) grips.current.set(id, grip)
    else grips.current.delete(id)
  }, [])

  function move(id: string, offset: number) {
    const to = tracks.findIndex((track) => track.id === id) + offset

    if (to < 0 || to >= tracks.length) return

    focusAfterMove.current = id
    moveTrack(id, offset)
  }

  function endDrag() {
    setDraggedId(null)
    setDropTargetId(null)
  }

  function dragOver(event: DragEvent<HTMLOListElement>) {
    if (draggedId == null) return

    event.preventDefault()

    const target =
      event.target instanceof Element ? event.target.closest<HTMLElement>('.track') : null
    const targetId = target?.dataset.id ?? null

    setDropTargetId(targetId !== draggedId ? targetId : null)
  }

  function drop(event: DragEvent<HTMLOListElement>) {
    if (draggedId == null) return

    event.preventDefault()

    if (dropTargetId != null) moveTrackTo(draggedId, dropTargetId)

    setDropTargetId(null)
  }

  return (
    <ol
      className="tracks"
      aria-label="곡. 위에서 아래 순서로 이어 붙어요"
      onDragOver={dragOver}
      onDrop={drop}
    >
      {tracks.map((track, index) => (
        <TrackRow
          key={track.id}
          track={track}
          index={index}
          style={style}
          isSelected={track.id === selectedId}
          isDragging={track.id === draggedId}
          isDropTarget={track.id === dropTargetId}
          registerGrip={registerGrip}
          onMove={move}
          onDragStart={setDraggedId}
          onDragEnd={endDrag}
        />
      ))}
    </ol>
  )
}
