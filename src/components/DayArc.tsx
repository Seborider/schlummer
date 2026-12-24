// The day as an open ring: wake-up bottom-left, bedtime bottom-right, naps on the ring, the night in the gap below.
// Recorded data is solid; predictions are dotted outlines. Every mark is a ≥44 px tap target.
import type { KeyboardEvent, MouseEvent } from 'react'
import type { Category } from '../lib/csv.ts'
import { clock } from '../lib/time.ts'
import { Dawn, Dusk, NapMoon } from './icons.tsx'

type Nap = { id: number; s: number; e: number | null; label: string }
type Marker = { id?: number; label: string | null; predicted: boolean }
type Props = {
  start: number
  end: number
  /** null on past days: no "now" dot, no live fill. */
  now: number | null
  naps: Nap[]
  predicted: { s: number; e: number }[]
  night: { id: number; s: number; label: string }[]
  nightEnd: number
  wake: Marker
  bed: Marker
  offer: number | null
  onEdit: (category: Category, id?: number) => void
  onEmpty: (at: number) => void
}

const C = 150, R = 112, W = 30, SPAN = 270
// 44 px at the ring's 350 px phone width is ~38 viewBox units.
const HIT = 40, HIT_R = 21
const pt = (deg: number, r: number) => {
  const a = (deg * Math.PI) / 180
  return [C + r * Math.sin(a), C - r * Math.cos(a)] as const
}
const f = (n: number) => n.toFixed(2)
const clamp = (x: number) => Math.min(1, Math.max(0, x))

function arc(a1: number, a2: number, r = R) {
  const [x1, y1] = pt(a1, r), [x2, y2] = pt(a2, r)
  return `M${f(x1)} ${f(y1)}A${r} ${r} 0 ${a2 - a1 > 180 ? 1 : 0} 1 ${f(x2)} ${f(y2)}`
}

/** Outline of a thick arc segment with round ends. */
function capsule(a1: number, a2: number, w = W) {
  const ro = R + w / 2, ri = R - w / 2, c = w / 2
  const large = a2 - a1 > 180 ? 1 : 0
  const [ox1, oy1] = pt(a1, ro), [ox2, oy2] = pt(a2, ro), [ix2, iy2] = pt(a2, ri), [ix1, iy1] = pt(a1, ri)
  return `M${f(ox1)} ${f(oy1)}A${ro} ${ro} 0 ${large} 1 ${f(ox2)} ${f(oy2)}A${c} ${c} 0 0 1 ${f(ix2)} ${f(iy2)}` +
    `A${ri} ${ri} 0 ${large} 0 ${f(ix1)} ${f(iy1)}A${c} ${c} 0 0 1 ${f(ox1)} ${f(oy1)}Z`
}

/** Invisible, focusable tap target around a mark; outlined on keyboard focus. */
function Hit({ label, onAct, children }: { label: string; onAct: () => void; children: React.ReactNode }) {
  const key = (e: KeyboardEvent) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onAct() } }
  return (
    <g role="button" tabIndex={0} aria-label={label} className="hit" onClick={(e) => { e.stopPropagation(); onAct() }} onKeyDown={key}>
      {children}
    </g>
  )
}

export function DayArc({ start, end, now, naps, predicted, night, nightEnd, wake, bed, offer, onEdit, onEmpty }: Props) {
  const ang = (t: number) => -SPAN / 2 + SPAN * clamp((t - start) / Math.max(1, end - start))
  // The night after bedtime fills the gap between the two markers.
  const nightAng = (t: number) => 152 + 56 * clamp((t - end) / Math.max(1, nightEnd - end))
  const [wx, wy] = pt(-SPAN / 2, R), [bx, by] = pt(SPAN / 2, R)
  const label = (deg: number, text: string, key: string, fill = 'var(--lilac)') => {
    const [x, y] = pt(deg, R + W / 2 + 14)
    return (
      <text key={key} x={x} y={y + 4} textAnchor={Math.abs(deg) < 12 ? 'middle' : deg < 0 ? 'end' : 'start'}
        fill={fill} fontSize="12" fontWeight="600" className="num">{text}</text>
    )
  }

  function pick(e: MouseEvent<SVGPathElement>) {
    const box = e.currentTarget.ownerSVGElement!.getBoundingClientRect()
    const x = ((e.clientX - box.left) / box.width) * 300 - C, y = ((e.clientY - box.top) / box.height) * 300 - C
    const deg = (Math.atan2(x, -y) * 180) / Math.PI
    if (Math.abs(deg) > SPAN / 2) return
    const at = start + ((deg + SPAN / 2) / SPAN) * (end - start)
    onEmpty(Math.round(at / 300_000) * 300_000) // 5-minute steps
  }

  return (
    <svg viewBox="0 0 300 300" role="group" aria-label="Tagesverlauf">
      <path d={arc(-SPAN / 2, SPAN / 2)} stroke="var(--ring)" strokeWidth={W} strokeLinecap="round" fill="none" />
      {now !== null && now > start && <path d={arc(-SPAN / 2, ang(now))} stroke="rgb(164 162 248 / 0.10)" strokeWidth={W} strokeLinecap="round" fill="none" />}
      {/* Empty parts of the ring: pointer only; keyboard users add entries with the plus button. */}
      <path d={arc(-SPAN / 2, SPAN / 2)} stroke="transparent" strokeWidth={HIT + 4} fill="none" className="ring-hit" onClick={pick} />

      {predicted.map((p, i) => {
        const a1 = ang(p.s), a2 = Math.max(ang(p.e), a1 + 4)
        const [mx, my] = pt((a1 + a2) / 2, R)
        return (
          <g key={`p${i}`} pointerEvents="none">
            <path d={capsule(a1, a2)} fill="var(--capsule)" stroke="var(--lilac)" strokeWidth="2.2" strokeDasharray="0 6" strokeLinecap="round" />
            <svg x={mx - 11} y={my - 11} width="22" height="22" style={{ color: 'var(--lilac)' }}><NapMoon /></svg>
            {label(a1, clock(p.s), `l1${i}`)}
            {a2 - a1 > 22 && label(a2, clock(p.e), `l2${i}`)}
          </g>
        )
      })}

      {naps.map((n) => {
        const a1 = ang(n.s), a2 = Math.max(ang(n.e ?? now ?? n.s), a1 + 3)
        // The tap target is at least ~20° (≈44 px) long even for a short nap.
        const pad = Math.max(0, (20 - (a2 - a1)) / 2)
        return (
          <Hit key={n.id} label={`${n.label} bearbeiten`} onAct={() => onEdit('NAP', n.id)}>
            <path d={arc(a1, a2)} stroke="var(--lilac)" strokeOpacity={n.e ? 0.6 : 0.95} strokeWidth={W - 10} strokeLinecap="round" fill="none" />
            <path d={capsule(a1 - pad, a2 + pad, HIT)} fill="transparent" className="hit-area" />
            {n.e === null && (
              // Set along the ring so it never sticks out sideways. ponytail: upside down for naps in the last ~45° of the day.
              <>
                <path id={`run${n.id}`} d={arc(a1 - 2, a1 + 120, R + W / 2 + 6)} fill="none" />
                <text fill="var(--ink)" fontSize="12" fontWeight="600" className="num"><textPath href={`#run${n.id}`}>{n.label}</textPath></text>
              </>
            )}
          </Hit>
        )
      })}

      {night.map((n) => {
        const a = nightAng(n.s)
        const [x1, y1] = pt(a, R - 8), [x2, y2] = pt(a, R + 8), [cx, cy] = pt(a, R)
        return (
          <Hit key={n.id} label={`${n.label} bearbeiten`} onAct={() => onEdit('NIGHT_WAKING', n.id)}>
            <line x1={x1} y1={y1} x2={x2} y2={y2} stroke="var(--mist)" strokeWidth="3" strokeLinecap="round" />
            <circle cx={cx} cy={cy} r={HIT_R} fill="transparent" className="hit-area" />
          </Hit>
        )
      })}

      {now !== null && now > start && now < end && <circle cx={pt(ang(now), R)[0]} cy={pt(ang(now), R)[1]} r="4.5" fill="#fff" pointerEvents="none" />}
      {offer !== null && <circle cx={pt(ang(offer), R)[0]} cy={pt(ang(offer), R)[1]} r="7" fill="var(--ink)" stroke="var(--night)" strokeWidth="3" pointerEvents="none" />}

      <Hit label={wake.id ? `Aufgewacht um ${wake.label} bearbeiten` : 'Aufwachen eintragen'} onAct={() => onEdit('WOKE_UP', wake.id)}>
        <circle cx={wx} cy={wy} r="21" fill="var(--night)" stroke="var(--dawn)" strokeWidth="2.5" strokeDasharray={wake.predicted ? '0 5.5' : undefined} strokeLinecap="round" />
        <svg x={wx - 12} y={wy - 13} width="24" height="24" style={{ color: 'var(--dawn)' }}><Dawn size={24} /></svg>
        {wake.label && <text x={wx} y={wy + 42} textAnchor="middle" fill="var(--dawn)" fontSize="15" className="num">{wake.label}</text>}
        <circle cx={wx} cy={wy} r={HIT_R + 3} fill="transparent" className="hit-area" />
      </Hit>

      <Hit label={bed.id ? `Schlafenszeit um ${bed.label} bearbeiten` : 'Schlafenszeit eintragen'} onAct={() => onEdit('BED_TIME', bed.id)}>
        <circle cx={bx} cy={by} r="21" fill="var(--night)" stroke="var(--ember)" strokeWidth="2.5" strokeDasharray={bed.predicted ? '0 5.5' : undefined} strokeLinecap="round" />
        <svg x={bx - 12} y={by - 13} width="24" height="24" style={{ color: 'var(--ember)' }}><Dusk size={24} /></svg>
        {bed.label && <text x={bx} y={by + 42} textAnchor="middle" fill="var(--ember)" fontSize="15" className="num">{bed.label}</text>}
        <circle cx={bx} cy={by} r={HIT_R + 3} fill="transparent" className="hit-area" />
      </Hit>
    </svg>
  )
}
