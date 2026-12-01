import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { App } from './App.tsx'
import { fakeApi } from './test-fakes.ts'

describe('App', () => {
  it('shows the brand and the render button', () => {
    render(<App api={fakeApi()} />)
    expect(screen.getByText('Mindr')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: '영상 만들기' })).toBeInTheDocument()
  })

  it('offers the four setting groups with their options', () => {
    render(<App api={fakeApi()} />)
    const style = screen.getByRole('group', { name: '스타일' })
    expect(
      within(style)
        .getAllByRole('button')
        .map((button) => button.textContent),
    ).toEqual(['Minimal', 'Refined', 'Monochrome', 'Stacked', 'Orbit'])
    const ratio = screen.getByRole('group', { name: '비율' })
    expect(
      within(ratio)
        .getAllByRole('button')
        .map((button) => button.textContent),
    ).toEqual(['16:9', '4:3', '1:1', '3:4', '9:16'])
    const resolution = screen.getByRole('group', { name: '해상도' })
    expect(
      within(resolution)
        .getAllByRole('button')
        .map((button) => button.textContent),
    ).toEqual(['720p', '1080p', '1440p'])
    const fps = screen.getByRole('group', { name: '초당 프레임' })
    expect(
      within(fps)
        .getAllByRole('button')
        .map((button) => button.textContent),
    ).toEqual(['24fps', '30fps', '60fps'])
  })

  it('keeps the selection per group', () => {
    render(<App api={fakeApi()} />)
    const ratio = screen.getByRole('group', { name: '비율' })
    expect(within(ratio).getByRole('button', { name: '16:9' })).toHaveAttribute(
      'aria-pressed',
      'true',
    )
    fireEvent.click(within(ratio).getByRole('button', { name: '9:16' }))
    expect(within(ratio).getByRole('button', { name: '9:16' })).toHaveAttribute(
      'aria-pressed',
      'true',
    )
    expect(within(ratio).getByRole('button', { name: '16:9' })).toHaveAttribute(
      'aria-pressed',
      'false',
    )
  })

  it('snaps the resolution to the first option of a new ratio', () => {
    render(<App api={fakeApi()} />)
    const resolution = screen.getByRole('group', { name: '해상도' })
    fireEvent.click(within(resolution).getByRole('button', { name: '1440p' }))
    expect(within(resolution).getByRole('button', { name: '1440p' })).toHaveAttribute(
      'aria-pressed',
      'true',
    )

    fireEvent.click(screen.getByRole('button', { name: '1:1' }))

    expect(within(resolution).getByRole('button', { name: '720p' })).toHaveAttribute(
      'aria-pressed',
      'true',
    )
  })

  it('offers the style and fps options the workflow declares', async () => {
    render(
      <App
        api={fakeApi({
          workflowSchema: async () => ({
            input: [
              { name: 'style', subtype: 'minimal,orbit' },
              { name: 'fps', subtype: '30,60' },
            ],
          }),
        })}
      />,
    )

    const style = screen.getByRole('group', { name: '스타일' })
    await waitFor(() =>
      expect(
        within(style)
          .getAllByRole('button')
          .map((button) => button.textContent),
      ).toEqual(['Minimal', 'Orbit']),
    )
    const fps = screen.getByRole('group', { name: '초당 프레임' })
    expect(
      within(fps)
        .getAllByRole('button')
        .map((button) => button.textContent),
    ).toEqual(['30fps', '60fps'])
  })

  it('adds media files dropped onto the window', () => {
    render(<App api={fakeApi()} />)

    fireEvent.drop(window, {
      dataTransfer: {
        types: ['Files'],
        files: [
          new File(['a'], 'a.mp3', { type: 'audio/mpeg' }),
          new File(['b'], 'b.txt', { type: 'text/plain' }),
        ],
      },
    })

    expect(screen.getAllByRole('listitem')).toHaveLength(1)
  })

  it('shows the track list, the add-track field and the empty preview', () => {
    render(<App api={fakeApi()} />)
    expect(
      screen.getByRole('list', { name: '곡. 위에서 아래 순서로 이어 붙어요' }),
    ).toBeInTheDocument()
    expect(screen.getByPlaceholderText('https://www.youtube.com/watch?v=…')).toBeInTheDocument()
    expect(screen.getByLabelText('곡 링크로 추가')).toBeInTheDocument()
    expect(screen.getByText('곡을 추가하면 여기서 미리 볼 수 있어요')).toBeInTheDocument()
  })
})
