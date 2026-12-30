import { useEffect, useRef } from 'react'

const ITEM = 44 // px per row; three rows visible, the middle one is the value
const pad = (n: number) => String(n).padStart(2, '0')

/** One scroll wheel 0…count-1 (native scroll-snap). Keyboard: arrow keys, like a spin button. */
function Wheel({ count, value, onChange, label }: { count: number; value: number; onChange: (v: number) => void; label: string }) {
  const ref = useRef<HTMLDivElement>(null)
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined)
  useEffect(() => {
    const el = ref.current
    if (el && Math.round(el.scrollTop / ITEM) !== value) el.scrollTop = value * ITEM
  }, [value])
  const settle = () => {
    clearTimeout(timer.current)
    // ponytail: debounced scroll instead of `scrollend`, which older iOS Safari lacks.
    timer.current = setTimeout(() => {
      const v = Math.min(count - 1, Math.max(0, Math.round(ref.current!.scrollTop / ITEM)))
      if (v !== value) onChange(v)
    }, 120)
  }
  const key = (e: React.KeyboardEvent) => {
    const d = e.key === 'ArrowUp' ? -1 : e.key === 'ArrowDown' ? 1 : 0
    if (!d) return
    e.preventDefault()
    onChange((value + d + count) % count)
  }
  return (
    <div ref={ref} className="wheel" onScroll={settle} tabIndex={0} onKeyDown={key}
      role="spinbutton" aria-label={label} aria-valuemin={0} aria-valuemax={count - 1} aria-valuenow={value} aria-valuetext={pad(value)}>
      {Array.from({ length: count }, (_, i) => (
        <div key={i} className={i === value ? 'on' : undefined} onClick={() => ref.current?.scrollTo({ top: i * ITEM, behavior: 'smooth' })}>{pad(i)}</div>
      ))}
    </div>
  )
}

/** Date (small, native picker) + time (two wheels) for a datetime-local string "YYYY-MM-DDTHH:MM". */
export function DateTimeWheel({ id, value, onChange, label }: { id: string; value: string; onChange: (v: string) => void; label: string }) {
  const date = value.slice(0, 10), h = Number(value.slice(11, 13)), m = Number(value.slice(14, 16))
  const set = (d: string, hh: number, mm: number) => onChange(`${d}T${pad(hh)}:${pad(mm)}`)
  return (
    <div className="dtw">
      <input id={id} type="date" required aria-label={`${label}: Datum`} value={date} onChange={(e) => e.target.value && set(e.target.value, h, m)} />
      <div className="wheels">
        <Wheel count={24} value={h} onChange={(v) => set(date, v, m)} label={`${label}: Stunde`} />
        <span aria-hidden="true">:</span>
        <Wheel count={60} value={m} onChange={(v) => set(date, h, v)} label={`${label}: Minute`} />
      </div>
    </div>
  )
}
