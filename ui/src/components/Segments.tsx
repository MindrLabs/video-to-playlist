interface SegmentOption<T> {
  value: T
  label: string
}

interface SegmentsProps<T> {
  label: string
  options: SegmentOption<T>[]
  selected: T
  onPick: (value: T) => void
  disabled?: boolean
}

export function Segments<T extends string | number>({
  label,
  options,
  selected,
  onPick,
  disabled = false,
}: SegmentsProps<T>) {
  return (
    <div className="segments" role="group" aria-label={label}>
      {options.map((option) => (
        <button
          key={option.value}
          type="button"
          className="segment"
          aria-pressed={option.value === selected}
          disabled={disabled}
          onClick={() => onPick(option.value)}
        >
          {option.label}
        </button>
      ))}
    </div>
  )
}
