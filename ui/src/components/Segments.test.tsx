import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { Segments } from './Segments.tsx'

const options = [
  { value: 'a', label: 'A' },
  { value: 'b', label: 'B' },
  { value: 'c', label: 'C' },
  { value: 'd', label: 'D' },
]

describe('Segments', () => {
  it('renders a labelled group with one button per option', () => {
    render(<Segments label="스타일" options={options} selected="a" onPick={() => {}} />)
    const group = screen.getByRole('group', { name: '스타일' })
    expect(group.querySelectorAll('button')).toHaveLength(4)
  })

  it('marks only the selected option as pressed', () => {
    render(<Segments label="x" options={options} selected="b" onPick={() => {}} />)
    expect(screen.getByRole('button', { name: 'B' })).toHaveAttribute('aria-pressed', 'true')
    expect(screen.getByRole('button', { name: 'A' })).toHaveAttribute('aria-pressed', 'false')
  })

  it('calls onPick with the value of the clicked option', () => {
    const onPick = vi.fn()
    render(<Segments label="x" options={options} selected="a" onPick={onPick} />)
    fireEvent.click(screen.getByRole('button', { name: 'C' }))
    expect(onPick).toHaveBeenCalledExactlyOnceWith('c')
  })

  it('disables every button when disabled', () => {
    const onPick = vi.fn()
    render(<Segments label="x" options={options} selected="a" onPick={onPick} disabled />)
    const buttons = screen.getAllByRole('button')
    expect(buttons.every((button) => button.hasAttribute('disabled'))).toBe(true)
    fireEvent.click(buttons[2])
    expect(onPick).not.toHaveBeenCalled()
  })
})
