export function Range({
  name,
  min,
  max,
  step,
  value,
  onChange,
  format,
}: {
  name: string
  min: number
  max: number
  value: number
  step: number
  onChange: (n: number) => void
  format?: (v: number) => string
}) {
  return (
    <label className="range-control">
      <span>
        {name}
        <output>{format?.(value) ?? value}</output>
      </span>
      <input
        type="range"
        aria-label={name}
        min={min}
        max={max}
        step={step}
        value={value}
        style={{ '--v': ((value - min) / (max - min)) * 100 + '%' }}
        onChange={(e) => onChange(Number(e.target.value))}
      />
    </label>
  )
}
