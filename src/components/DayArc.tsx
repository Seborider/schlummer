// The day as an open ring: wake-up bottom-left, bedtime bottom-right, naps as capsules on the ring.
import { clock } from '../lib/time.ts'
import { Dawn, Dusk, NapMoon } from './icons.tsx'

type Span = { s: number; e: number | null }
type Props = {
  start: number
  end: number
  now: number
  naps: Span[]
  predicted: { s: number; e: number }[]
  wakeLabel: string | null
  bedLabel: string | null
  bedPredicted: boolean
}

const C = 150, R = 112, W = 30, SPAN = 270
const pt = (deg: number, r: number) => {
  const a = (deg * Math.PI) / 180
  return [C + r * Math.sin(a), C - r * Math.cos(a)] as const
}
const f = (n: number) => n.toFixed(2)

function arc(a1: number, a2: number, r = R) {
  const [x1, y1] = pt(a1, r), [x2, y2] = pt(a2, r)
  return `M${f(x1)} ${f(y1)}A${r} ${r} 0 ${a2 - a1 > 180 ? 1 : 0} 1 ${f(x2)} ${f(y2)}`
}

/** Outline of a thick arc segment with round ends, so it can get a dotted border. */
function capsule(a1: number, a2: number) {
  const ro = R + W / 2, ri = R - W / 2, c = W / 2
  const large = a2 - a1 > 180 ? 1 : 0
  const [ox1, oy1] = pt(a1, ro), [ox2, oy2] = pt(a2, ro), [ix2, iy2] = pt(a2, ri), [ix1, iy1] = pt(a1, ri)
  return `M${f(ox1)} ${f(oy1)}A${ro} ${ro} 0 ${large} 1 ${f(ox2)} ${f(oy2)}A${c} ${c} 0 0 1 ${f(ix2)} ${f(iy2)}` +
    `A${ri} ${ri} 0 ${large} 0 ${f(ix1)} ${f(iy1)}A${c} ${c} 0 0 1 ${f(ox1)} ${f(oy1)}Z`
}

export function DayArc({ start, end, now, naps, predicted, wakeLabel, bedLabel, bedPredicted }: Props) {
  const ang = (t: number) => -SPAN / 2 + SPAN * Math.min(1, Math.max(0, (t - start) / Math.max(1, end - start)))
  const nowA = ang(now)
  const [wx, wy] = pt(-SPAN / 2, R), [bx, by] = pt(SPAN / 2, R)
  const [nx, ny] = pt(nowA, R)
  const label = (deg: number, text: string, key: string) => {
    const [x, y] = pt(deg, R + W / 2 + 15)
    return (
      <text key={key} x={x} y={y + 5} textAnchor={Math.abs(deg) < 12 ? 'middle' : deg < 0 ? 'end' : 'start'}
        fill="var(--lilac)" fontSize="13" fontWeight="600" className="num">{text}</text>
    )
  }
  return (
    <svg viewBox="0 0 300 300" role="img" aria-label="Tagesverlauf">
      <path d={arc(-SPAN / 2, SPAN / 2)} stroke="var(--ring)" strokeWidth={W} strokeLinecap="round" fill="none" />
      {now > start && <path d={arc(-SPAN / 2, nowA)} stroke="rgb(164 162 248 / 0.10)" strokeWidth={W} strokeLinecap="round" fill="none" />}
      {naps.map((n, i) => {
        const a1 = ang(n.s), a2 = Math.max(ang(n.e ?? now), a1 + 3)
        return <path key={i} d={arc(a1, a2)} stroke="var(--lilac)" strokeOpacity={n.e ? 0.5 : 0.9} strokeWidth={W - 10} strokeLinecap="round" fill="none" />
      })}
      {predicted.map((p, i) => {
        const a1 = ang(p.s), a2 = Math.max(ang(p.e), a1 + 4)
        const [mx, my] = pt((a1 + a2) / 2, R)
        return (
          <g key={`p${i}`}>
            <path d={capsule(a1, a2)} fill="var(--capsule)" stroke="var(--lilac)" strokeWidth="2.2" strokeDasharray="0 6" strokeLinecap="round" />
            <svg x={mx - 11} y={my - 11} width="22" height="22" style={{ color: 'var(--lilac)' }}><NapMoon /></svg>
            {label(a1, clock(p.s), `l1${i}`)}
            {a2 - a1 > 22 && label(a2, clock(p.e), `l2${i}`)}
          </g>
        )
      })}
      {now > start && now < end && <circle cx={nx} cy={ny} r="4.5" fill="#fff" />}

      <circle cx={wx} cy={wy} r="21" fill="var(--night)" stroke="var(--dawn)" strokeWidth="2.5" />
      <svg x={wx - 12} y={wy - 13} width="24" height="24" style={{ color: 'var(--dawn)' }}><Dawn size={24} /></svg>
      {wakeLabel && <text x={wx} y={wy + 44} textAnchor="middle" fill="var(--dawn)" fontSize="17" className="num">{wakeLabel}</text>}

      <circle cx={bx} cy={by} r="21" fill="var(--night)" stroke="var(--ember)" strokeWidth="2.5" strokeDasharray={bedPredicted ? '0 5.5' : undefined} strokeLinecap="round" />
      <svg x={bx - 12} y={by - 13} width="24" height="24" style={{ color: 'var(--ember)' }}><Dusk size={24} /></svg>
      {bedLabel && <text x={bx} y={by + 44} textAnchor="middle" fill="var(--ember)" fontSize="17" className="num">{bedLabel}</text>}
    </svg>
  )
}
