import { Button } from '../components/Button.tsx'
import { RENDER_MESSAGES, outputFileName, type RenderController } from './useRender.ts'

type Tone = 'warning' | 'danger' | 'success' | null

function toneOf(kind: RenderController['view']['kind']): Tone {
  if (kind === 'waiting') return 'warning'
  if (kind === 'done') return 'success'
  if (kind === 'failed' || kind === 'disconnected') return 'danger'

  return null
}

export function RenderPanel({ render }: { render: RenderController }) {
  const { view, resume, cancel, close } = render
  const tone = toneOf(view.kind)

  function content() {
    switch (view.kind) {
      case 'hidden':
        return null
      case 'running':
        return (
          <>
            <p className="render-message">{RENDER_MESSAGES.running}</p>
            <div className="render-actions">
              <Button variant="outline" onClick={() => void cancel()}>
                취소
              </Button>
            </div>
          </>
        )
      case 'cancelling':
        return <p className="render-message">{RENDER_MESSAGES.cancelling}</p>
      case 'resuming':
        return <p className="render-message">{RENDER_MESSAGES.resuming}</p>
      case 'waiting':
        return (
          <>
            <p className="render-message">{view.message}</p>
            <div className="render-actions">
              <Button variant="primary" onClick={() => void resume()}>
                계속하기
              </Button>
              <Button variant="outline" onClick={() => void cancel()}>
                취소
              </Button>
            </div>
          </>
        )
      case 'done':
        return (
          <>
            <p className="render-message">{RENDER_MESSAGES.done}</p>
            <video className="render-video" controls src={view.output.url} />
            <div className="render-actions">
              <a
                className="button button-primary"
                href={view.output.url}
                download={outputFileName(view.output)}
              >
                MP4 내려받기
              </a>
              <Button variant="outline" onClick={close}>
                닫기
              </Button>
            </div>
          </>
        )
      default:
        return (
          <>
            <p className="render-message">{RENDER_MESSAGES[view.kind]}</p>
            <div className="render-actions">
              <Button variant="outline" onClick={close}>
                닫기
              </Button>
            </div>
          </>
        )
    }
  }

  return (
    <section
      className={tone ? `render-panel is-${tone}` : 'render-panel'}
      aria-live="polite"
      hidden={view.kind === 'hidden'}
    >
      {content()}
    </section>
  )
}
