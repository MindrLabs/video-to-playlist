import { useEffect } from 'react'
import { Button } from './components/Button.tsx'
import { Segments } from './components/Segments.tsx'
import { AddTrack } from './features/AddTrack.tsx'
import { Preview } from './features/Preview.tsx'
import { RenderPanel } from './features/RenderPanel.tsx'
import { isRenderBusy, useRender, type RenderController } from './features/useRender.ts'
import { TrackList } from './features/TrackList.tsx'
import type { Api } from './lib/api.ts'
import { RESOLUTIONS, SCREEN_RATIOS, type RatioKey } from './shared/constants.ts'
import { capitalize } from './shared/text.ts'
import { StoreContext, storeFor, useStore } from './store/useStore.ts'

const RATIO_OPTIONS = (Object.keys(SCREEN_RATIOS) as RatioKey[]).map((ratio) => ({
  value: ratio,
  label: ratio,
}))

function resolutionOptions(ratio: RatioKey) {
  return RESOLUTIONS[ratio].map(([width, height]) => ({
    value: `${width}x${height}`,
    label: `${Math.min(width, height)}p`,
  }))
}

function Header({ start }: { start: RenderController['start'] }) {
  const settings = useStore((state) => state.settings)
  const styles = useStore((state) => state.styles)
  const fpsOptions = useStore((state) => state.fpsOptions)
  const busy = useStore((state) => state.busy)
  const hasTracks = useStore((state) => state.tracks.length > 0)
  const setStyle = useStore((state) => state.setStyle)
  const setRatio = useStore((state) => state.setRatio)
  const setResolution = useStore((state) => state.setResolution)
  const setFps = useStore((state) => state.setFps)
  const requestRender = useStore((state) => state.requestRender)

  return (
    <header className="app-header">
      <div className="wrap">
        <span className="brand">Mindr</span>
        <Segments
          label="스타일"
          options={styles.map((style) => ({ value: style, label: capitalize(style) }))}
          selected={settings.style}
          onPick={setStyle}
          disabled={busy}
        />
        <Segments
          label="비율"
          options={RATIO_OPTIONS}
          selected={settings.ratio}
          onPick={setRatio}
          disabled={busy}
        />
        <Segments
          label="해상도"
          options={resolutionOptions(settings.ratio)}
          selected={`${settings.width}x${settings.height}`}
          onPick={(resolution) => {
            const [width, height] = resolution.split('x').map(Number)
            setResolution(width, height)
          }}
          disabled={busy}
        />
        <Segments
          label="초당 프레임"
          options={fpsOptions.map((fps) => ({ value: fps, label: `${fps}fps` }))}
          selected={settings.fps}
          onPick={setFps}
          disabled={busy}
        />
        <Button
          variant="primary"
          disabled={busy || !hasTracks}
          onClick={() => requestRender(start)}
        >
          {busy ? '만드는 중…' : '영상 만들기'}
        </Button>
      </div>
    </header>
  )
}

function StatusLine() {
  const status = useStore((state) => state.status)

  return (
    <p className={status?.isError ? 'status is-error' : 'status'} role="status" hidden={!status}>
      {status?.message ?? ''}
    </p>
  )
}

export function App({ api }: { api: Api }) {
  const store = storeFor(api)
  const render = useRender({ api })
  const { view, reattach } = render
  const busy = isRenderBusy(view)

  useEffect(() => {
    void store.getState().adoptWorkflowSchema()
  }, [store])

  useEffect(() => {
    void reattach()
  }, [reattach])

  useEffect(() => {
    store.getState().setBusy(busy)
  }, [store, busy])

  return (
    <StoreContext.Provider value={store}>
      <Header start={render.start} />
      <main className="wrap app-main">
        <div className="track-column">
          <RenderPanel render={render} />
          <TrackList />
          <AddTrack />
          <StatusLine />
        </div>
        <Preview />
      </main>
    </StoreContext.Provider>
  )
}
