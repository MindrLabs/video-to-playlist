import { act, fireEvent, render, screen, within } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { App } from '../App.tsx'
import { deferred, fakeApi } from '../test-fakes.ts'

function list() {
  return screen.getByRole('list', { name: '곡. 위에서 아래 순서로 이어 붙어요' })
}

function rows() {
  return within(list()).queryAllByRole('listitem')
}

function order() {
  return rows().map((row) => row.dataset.id)
}

function grip(position: string) {
  return screen.getByRole('button', { name: `${position}번 곡 순서 바꾸기. 끌거나 위·아래 화살표` })
}

function addLinks(text: string) {
  const input = screen.getByLabelText('곡 링크로 추가')
  fireEvent.change(input, { target: { value: text } })
  fireEvent.keyDown(input, { key: 'Enter' })
}

function renderApp(api = fakeApi()) {
  return render(<App api={api} />)
}

describe('TrackList', () => {
  it('adds one numbered row per link and clears the field', () => {
    renderApp()

    addLinks('https://a.example/1 https://b.example/2')

    expect(rows().map((row) => within(row).getAllByRole('button')[0].textContent)).toEqual([
      '01',
      '02',
    ])
    expect(screen.getByLabelText('곡 링크로 추가')).toHaveValue('')
    expect(screen.getByLabelText('02번 곡 제목')).toHaveAttribute('placeholder', '불러오는 중…')
    expect(screen.getByLabelText('02번 곡 아티스트')).toHaveAttribute('placeholder', '아티스트')
    expect(rows()[1]).toHaveClass('track', 'is-selected')
  })

  it('adds links pasted into the field', () => {
    renderApp()

    fireEvent.paste(screen.getByLabelText('곡 링크로 추가'), {
      clipboardData: { getData: () => 'https://a.example https://b.example' },
    })

    expect(order()).toEqual(['t1', 't2'])
  })

  it('keeps an invalid link in the field and shows why', () => {
    renderApp()

    addLinks('not-a-link')

    expect(order()).toEqual([])
    expect(screen.getByLabelText('곡 링크로 추가')).toHaveValue('not-a-link')
    expect(screen.getByRole('status')).toHaveTextContent(
      'http:// 나 https:// 로 시작하는 링크를 넣어 주세요.',
    )
    expect(screen.getByRole('status')).toHaveClass('is-error')
  })

  it('renumbers the remaining rows after a removal', () => {
    renderApp()
    addLinks('https://a.example/1 https://b.example/2')

    fireEvent.click(screen.getByRole('button', { name: '01번 곡 빼기' }))

    expect(order()).toEqual(['t2'])
    expect(grip('01')).toHaveTextContent('01')
  })

  it('moves a row up with ArrowUp on its grip and keeps the grip focused', () => {
    renderApp()
    addLinks('https://a.example/1 https://b.example/2')

    fireEvent.keyDown(grip('02'), { key: 'ArrowUp' })

    expect(order()).toEqual(['t2', 't1'])
    expect(grip('01')).toHaveFocus()

    fireEvent.keyDown(grip('01'), { key: 'ArrowDown' })
    expect(order()).toEqual(['t1', 't2'])
  })

  it('drops a dragged row before the target row', () => {
    renderApp()
    addLinks('https://a.example/1 https://b.example/2 https://c.example/3')
    const [a, , c] = rows()

    fireEvent.pointerDown(grip('01'))
    expect(a).toHaveAttribute('draggable', 'true')
    fireEvent.dragStart(a)
    expect(a).toHaveClass('is-dragging')
    fireEvent.dragOver(within(c).getByLabelText('03번 곡 제목'))
    expect(c).toHaveClass('is-drop-target')
    fireEvent.drop(c)

    expect(order()).toEqual(['t2', 't1', 't3'])
    expect(rows().some((row) => row.classList.contains('is-drop-target'))).toBe(false)

    fireEvent.dragEnd(rows()[1])
    expect(rows()[1]).not.toHaveClass('is-dragging')
    expect(rows()[1]).toHaveAttribute('draggable', 'false')
  })

  it('resets the draggable flag when the pointer is released or cancelled', () => {
    renderApp()
    addLinks('https://a.example/1')
    const [row] = rows()

    fireEvent.pointerDown(grip('01'))
    expect(row).toHaveAttribute('draggable', 'true')
    fireEvent.pointerUp(grip('01'))
    expect(row).toHaveAttribute('draggable', 'false')

    fireEvent.pointerDown(grip('01'))
    fireEvent.pointerCancel(grip('01'))
    expect(row).toHaveAttribute('draggable', 'false')
  })

  it('marks colour roles the style does not use', () => {
    renderApp()
    addLinks('https://a.example/1')

    const swatch = (label: string) => screen.getByLabelText(`01번 곡 ${label}`).closest('.swatch')

    expect(screen.getByRole('group', { name: '01번 곡 색' })).toBeInTheDocument()
    expect(swatch('Primary')).not.toHaveClass('is-unused')
    expect(swatch('Text · 이 스타일에서는 안 쓰여요')).toHaveClass('is-unused')
    expect(swatch('Accent · 이 스타일에서는 안 쓰여요')).toHaveAttribute(
      'title',
      'Accent · 이 스타일에서는 안 쓰여요',
    )
    expect(screen.getByLabelText('01번 곡 Primary')).toHaveValue('#f7f7f8')

    fireEvent.click(screen.getByRole('button', { name: 'Stacked' }))

    expect(swatch('Text')).not.toHaveClass('is-unused')
    expect(swatch('Secondary · 이 스타일에서는 안 쓰여요')).toHaveClass('is-unused')
  })

  it('overrides a colour from its swatch', () => {
    renderApp()
    addLinks('https://a.example/1')

    fireEvent.input(screen.getByLabelText('01번 곡 Primary'), { target: { value: '#123456' } })

    expect(screen.getByLabelText('01번 곡 Primary')).toHaveValue('#123456')
  })

  it('edits a title in place and reverts an emptied one to its default', async () => {
    const link = deferred<unknown>()
    renderApp(fakeApi({ linkDefaults: () => link.promise }))
    addLinks('https://www.a.example/1')
    await act(async () => link.resolve({ title: 'Remote' }))
    const title = screen.getByLabelText('01번 곡 제목')

    expect(title).toHaveValue('Remote')
    expect(title).toHaveClass('inline-input', 'is-title', 'is-default')
    expect(title).toHaveAttribute('title', 'a.example')
    expect(title).toHaveAttribute('placeholder', '제목')

    fireEvent.focus(title)
    fireEvent.blur(title)
    expect(title).toHaveValue('Remote')
    expect(title).toHaveClass('is-default')

    fireEvent.change(title, { target: { value: 'Mine' } })
    expect(title).toHaveValue('Mine')
    expect(title).not.toHaveClass('is-default')
    fireEvent.blur(title)
    expect(title).toHaveValue('Mine')
    expect(title).not.toHaveClass('is-default')

    fireEvent.change(title, { target: { value: '' } })
    expect(title).toHaveValue('')
    fireEvent.blur(title)
    expect(title).toHaveValue('Remote')
    expect(title).toHaveClass('is-default')
  })

  it('shows the picked cover on the row', async () => {
    const cover = deferred<unknown>()
    renderApp(fakeApi({ coverDefaults: () => cover.promise }))
    addLinks('https://a.example/1')
    const label = screen.getByTitle('커버 넣기')

    expect(within(label).getByText('01번 곡 커버 넣기')).toBeInTheDocument()
    fireEvent.change(label.querySelector('input[type="file"]')!, {
      target: { files: [new File(['x'], 'c.png', { type: 'image/png' })] },
    })
    await act(async () =>
      cover.resolve({ path: '/c.png', url: 'blob:c', colors: { primary: '#101010' } }),
    )

    expect(label).toHaveClass('cover', 'has-image')
    expect(label).toHaveAttribute('title', '커버 바꾸기')
    expect(label.style.backgroundImage).toBe('url("blob:c")')
    expect(screen.getByLabelText('01번 곡 Primary')).toHaveValue('#101010')
  })

  it('adds files picked from the upload control', () => {
    renderApp()

    fireEvent.change(screen.getByLabelText('파일 올리기'), {
      target: { files: [new File(['a'], 'a.mp3', { type: 'audio/mpeg' })] },
    })

    expect(order()).toEqual(['t1'])
  })

  it('enables the render button only with tracks and asks to wait while pending', () => {
    renderApp()
    const button = screen.getByRole('button', { name: '영상 만들기' })

    expect(button).toBeDisabled()
    addLinks('https://a.example/1')
    expect(button).toBeEnabled()

    fireEvent.click(button)
    expect(screen.getByRole('status')).toHaveTextContent(
      '곡 정보를 불러오는 중이에요. 끝나면 다시 눌러 주세요.',
    )
  })

  it('restores the saved tracks on reload', () => {
    const first = renderApp()
    addLinks('https://a.example/1 https://b.example/2')
    first.unmount()

    renderApp()

    expect(order()).toEqual(['t1', 't2'])
    expect(rows()[0]).toHaveClass('is-selected')
  })
})
