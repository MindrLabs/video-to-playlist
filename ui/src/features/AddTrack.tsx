import { useEffect, useRef } from 'react'
import { useStore } from '../store/useStore.ts'

export function AddTrack() {
  const addLinks = useStore((state) => state.addLinks)
  const addFiles = useStore((state) => state.addFiles)
  const linkInput = useRef<HTMLInputElement>(null)

  useEffect(() => {
    function dragOver(event: DragEvent) {
      if (event.dataTransfer?.types.includes('Files')) event.preventDefault()
    }

    function drop(event: DragEvent) {
      if (!event.dataTransfer?.files.length) return

      event.preventDefault()
      addFiles(event.dataTransfer.files)
    }

    window.addEventListener('dragover', dragOver)
    window.addEventListener('drop', drop)

    return () => {
      window.removeEventListener('dragover', dragOver)
      window.removeEventListener('drop', drop)
    }
  }, [addFiles])

  function submit(text: string) {
    if (addLinks(text) && linkInput.current) linkInput.current.value = ''
  }

  return (
    <div className="add-track">
      <span className="add-mark" aria-hidden="true">
        <svg
          width="16"
          height="16"
          viewBox="0 0 16 16"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.6"
          strokeLinecap="round"
        >
          <path d="M8 3v10M3 8h10" />
        </svg>
      </span>
      <div className="add-field">
        <input
          ref={linkInput}
          type="url"
          placeholder="https://www.youtube.com/watch?v=…"
          aria-label="곡 링크로 추가"
          onKeyDown={(event) => {
            if (event.key !== 'Enter') return

            event.preventDefault()
            submit(event.currentTarget.value)
          }}
          onPaste={(event) => {
            const text = event.clipboardData?.getData('text') ?? ''

            if (!text.trim()) return

            event.preventDefault()
            submit(text)
          }}
        />
        <label className="upload" title="파일 올리기">
          <svg
            width="16"
            height="16"
            viewBox="0 0 16 16"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.6"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
          >
            <path d="M8 11V3M4.5 6.5 8 3l3.5 3.5M3 13h10" />
          </svg>
          <span className="visually-hidden">파일 올리기</span>
          <input
            className="visually-hidden"
            type="file"
            accept="audio/*,video/*"
            multiple
            onChange={(event) => {
              if (event.target.files) addFiles(event.target.files)

              event.target.value = ''
            }}
          />
        </label>
      </div>
    </div>
  )
}
