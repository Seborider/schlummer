// The day as a 24-hour dial: every entry sits at its clock time, the night in the open gap below.
// Recorded data is solid; predictions are dotted outlines. Every mark is a ≥44 px tap target.
import type { KeyboardEvent, MouseEvent, ReactNode } from 'react'
import type { Category } from '../lib/csv.ts'
import { clock, clockAngle, dur } from '../lib/time.ts'
import { Dawn, Dusk, NapMoon } from './icons.tsx'

type Nap = { id: number; s: number; e: number | null; label: string }
/** at: where the marker sits; null = not known yet (drawn at the ring's end, no time). */
type Marker = { id?: number; at: number | null; label: string | null; predicted: boolean }
type Props = {
  /** Local midnight of the shown day: the dial's 00:00. */
  midnight: number
  /** Start of the live "awake so far" fill (today's wake-up); null: no fill. */
  start: number | null
  /** null on past days: no "now" dot, no live fill. */
  now: number | null
  naps: Nap[]
  predicted: { s: number; e: number; slot?: number }[]
  /** Predicted naps are a fallback estimate: drawn fainter. */
  estimate?: boolean
  night: { id: number; s: number; label: string }[]
  wake: Marker
  bed: Marker
  offer: number | null
  /** Expected end of the running nap: drawn dotted from now on. */
  napEnd: number | null
  onEdit: (category: Category, id?: number) => void
  onEmpty: (at: number) => void
  onPredicted: (slot: number) => void
}

// A 24-hour dial: 12:00 on top, 06:00 left, 18:00 right; the open gap at the bottom is 21:00–03:00.
const C = 150, R = 104, W = 30, SPAN = 270
const DEG_PER_MIN = 360 / 1440
// 44 px at the ring's 350 px phone width is ~38 viewBox units.
const HIT = 40, HIT_R = 21
const pt = (deg: number, r: number) => {
  const a = (deg * Math.PI) / 180
  return [C + r * Math.sin(a), C - r * Math.cos(a)] as const
}
const f = (n: number) => n.toFixed(2)
/** Same direction, within (-180, 180]: for single points after midnight. */
const norm = (a: number) => ((((a + 180) % 360) + 360) % 360) - 180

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

export function DayArc({ midnight, start, now, naps, predicted, estimate, night, wake, bed, offer, napEnd, onEdit, onEmpty, onPredicted }: Props) {
  const ang = (t: number) => clockAngle(t, midnight)
  const label = (deg: number, text: string, key: string, fill = 'var(--lilac)', r = R + W / 2 + 10) => {
    const [px, y] = pt(deg, r)
    const anchor = Math.abs(deg) < 12 || Math.abs(deg) > 168 ? 'middle' : deg < 0 ? 'end' : 'start'
    // Near 06:00 / 18:00 a label would run off the phone screen: keep its outer edge within the page padding.
    const x = anchor === 'end' ? Math.max(px, 20) : anchor === 'start' ? Math.min(px, 280) : px
    return (
      <text key={key} x={x} y={y + 4} textAnchor={anchor}
        fill={fill} fontSize="12" fontWeight="600" className="num" pointerEvents="none">{text}</text>
    )
  }

  // Time labels outside the ring. Recorded naps first, then predictions; a label that would touch
  // an earlier one or a wake/bed marker is left out. ponytail: clock() uses the device's timezone.
  const MIN_GAP = 14
  // Sunrise and sunset markers always sit at the ring's two bottom ends, their times underneath (fixed visual anchors).
  const wAng = -SPAN / 2
  const bAng = SPAN / 2
  const taken: number[] = []
  const texts: ReactNode[] = []
  const put = (deg: number, text: string, key: string, fill?: string, r?: number) => {
    if (taken.some((a) => Math.abs(a - deg) < MIN_GAP)) return false
    taken.push(deg)
    texts.push(label(deg, text, key, fill, r))
    return true
  }
  taken.push(wAng, bAng)
  for (const n of naps) {
    const a1 = ang(n.s), a2 = n.e === null ? a1 : ang(n.e)
    // A short nap's two times would touch: one label "start–end" at its middle instead.
    if (n.e !== null && a2 - a1 < MIN_GAP) put((a1 + a2) / 2, `${clock(n.s)}–${clock(n.e)}`, `r${n.id}`)
    else {
      put(a1, clock(n.s), `r1${n.id}`)
      if (n.e !== null) put(a2, clock(n.e), `r2${n.id}`)
    }
  }
  if (napEnd !== null && now !== null && napEnd > now + 60_000) put(ang(napEnd), clock(napEnd), 'napEnd')
  predicted.forEach((p, i) => {
    const a1 = ang(p.s), a2 = Math.max(ang(p.e), a1 + 4)
    put(a1, clock(p.s), `l1${i}`)
    put(a2, clock(p.e), `l2${i}`)
  })

  function pick(e: MouseEvent<SVGPathElement>) {
    const box = e.currentTarget.ownerSVGElement!.getBoundingClientRect()
    const x = ((e.clientX - box.left) / box.width) * 300 - C, y = ((e.clientY - box.top) / box.height) * 300 - C
    const deg = (Math.atan2(x, -y) * 180) / Math.PI
    if (Math.abs(deg) > SPAN / 2) return
    // ponytail: plain minutes after midnight, an hour off on the DST-switch day.
    const at = midnight + (deg / DEG_PER_MIN + 720) * 60_000
    onEmpty(Math.round(at / 300_000) * 300_000) // 5-minute steps
  }

  /** Wake-up / bedtime: a circle on the ring at its time (its time label is one of the texts above). */
  const marker = (m: Marker, deg: number, cat: 'WOKE_UP' | 'BED_TIME') => {
    const [x, y] = pt(deg, R)
    const color = cat === 'WOKE_UP' ? 'var(--dawn)' : 'var(--ember)'
    const name = cat === 'WOKE_UP' ? 'Aufgewacht' : 'Schlafenszeit'
    return (
      <Hit label={m.id ? `${name} um ${m.label} bearbeiten` : `${cat === 'WOKE_UP' ? 'Aufwachen' : 'Schlafenszeit'} eintragen`} onAct={() => onEdit(cat, m.id)}>
        <circle cx={x} cy={y} r="19" fill="var(--night)" stroke={color} strokeWidth="2.5" strokeDasharray={m.predicted ? '0 5.5' : undefined} strokeLinecap="round" />
        <svg x={x - 11} y={y - 12} width="22" height="22" style={{ color }}>{cat === 'WOKE_UP' ? <Dawn size={22} /> : <Dusk size={22} />}</svg>
        {m.label && <text x={x} y={y + 36} textAnchor="middle" fill={color} fontSize="12" fontWeight="600" className="num">{m.label}</text>}
        <circle cx={x} cy={y} r={HIT_R + 3} fill="transparent" className="hit-area" />
      </Hit>
    )
  }

  return (
    <svg viewBox="0 0 300 300" role="group" aria-label="Tagesverlauf (24 Stunden, 12 Uhr oben)">
      <path d={arc(-SPAN / 2, SPAN / 2)} stroke="var(--ring)" strokeWidth={W} strokeLinecap="round" fill="none" />
      {/* Clock face: ticks every 3 hours, only 12 labelled (6 and 18 would collide with the centre text);
          the 12 gives way to a nap duration next to it. */}
      {[3, 6, 9, 12, 15, 18, 21].map((h) => {
        const deg = (h * 60 - 720) * DEG_PER_MIN
        const [x1, y1] = pt(deg, R - W / 2 + 2), [x2, y2] = pt(deg, R - W / 2 + 6), [tx, ty] = pt(deg, R - W / 2 - 9)
        return (
          <g key={h} pointerEvents="none" opacity="0.55">
            <line x1={x1} y1={y1} x2={x2} y2={y2} stroke="var(--mist)" strokeWidth="1.5" strokeLinecap="round" />
            {h === 12 && !naps.some((n) => n.e !== null && Math.abs((ang(n.s) + ang(n.e)) / 2) < 28) && <text x={tx} y={ty + 3.5} textAnchor="middle" fill="var(--mist)" fontSize="10" className="num">{h}</text>}
          </g>
        )
      })}
      {/* Awake so far: from the (pinned) sunrise icon to now. */}
      {now !== null && start !== null && now > start && <path d={arc(-SPAN / 2, ang(now))} stroke="rgb(164 162 248 / 0.10)" strokeWidth={W} strokeLinecap="round" fill="none" />}
      {/* Empty parts of the ring: pointer only; keyboard users add entries with the plus button. */}
      <path d={arc(-SPAN / 2, SPAN / 2)} stroke="transparent" strokeWidth={HIT + 4} fill="none" className="ring-hit" onClick={pick} />

      {predicted.map((p, i) => {
        const a1 = ang(p.s), a2 = Math.max(ang(p.e), a1 + 4)
        const [mx, my] = pt((a1 + a2) / 2, R)
        const body = (
          <g opacity={estimate ? 0.6 : 1}>
            <path d={capsule(a1, a2)} fill="var(--capsule)" stroke="var(--lilac)" strokeWidth="2.2" strokeDasharray="0 6" strokeLinecap="round" />
            <svg x={mx - 11} y={my - 11} width="22" height="22" style={{ color: 'var(--lilac)' }} pointerEvents="none"><NapMoon /></svg>
          </g>
        )
        return p.slot === undefined ? <g key={`p${i}`} pointerEvents="none">{body}</g> : (
          <Hit key={`p${i}`} label={`Vorgeschlagenes Nickerchen um ${clock(p.s)}`} onAct={() => onPredicted(p.slot!)}>{body}</Hit>
        )
      })}

      {napEnd !== null && now !== null && napEnd > now + 60_000 && (
        <path d={capsule(ang(now), Math.max(ang(napEnd), ang(now) + 4))} fill="var(--capsule)" stroke="var(--lilac)" strokeWidth="2.2"
          strokeDasharray="0 6" strokeLinecap="round" pointerEvents="none" opacity={estimate ? 0.6 : 1} />
      )}
      {naps.map((n) => {
        const a1 = ang(n.s), a2 = Math.max(ang(n.e ?? now ?? n.s), a1 + 3)
        // The tap target is at least ~20° (≈44 px) long even for a short nap.
        const pad = Math.max(0, (20 - (a2 - a1)) / 2)
        // A running nap: a cloud where it began, the segment grows to now. A finished one: the span, cloud in the middle.
        const [ix, iy] = pt(n.e === null ? a1 : (a1 + a2) / 2, R)
        return (
          <Hit key={n.id} label={`${n.label} bearbeiten`} onAct={() => onEdit('NAP', n.id)}>
            <path d={arc(a1, a2)} stroke="var(--lilac)" strokeOpacity={n.e ? 0.6 : 0.95} strokeWidth={W - 10} strokeLinecap="round" fill="none" />
            {n.e === null && <circle cx={ix} cy={iy} r="13" fill="var(--night)" stroke="var(--lilac)" strokeWidth="2" />}
            {(n.e === null || a2 - a1 > 12) && (
              <svg x={ix - 9} y={iy - 9} width="18" height="18" style={{ color: n.e === null ? 'var(--lilac)' : 'var(--night)' }}><NapMoon size={18} /></svg>
            )}
            {n.e !== null && (() => {
              // The finished nap's duration, just inside the ring at its middle.
              const [tx, ty] = pt((a1 + a2) / 2, R - W / 2 - 17)
              return <text x={tx} y={ty + 4} textAnchor="middle" fill="var(--mist)" fontSize="11" fontWeight="600" className="num" pointerEvents="none">{dur(n.e - n.s)}</text>
            })()}
            <path d={capsule(a1 - pad, a2 + pad, HIT)} fill="transparent" className="hit-area" />
          </Hit>
        )
      })}

      {night.map((n) => {
        const a = norm(ang(n.s))
        const [x1, y1] = pt(a, R - 8), [x2, y2] = pt(a, R + 8), [cx, cy] = pt(a, R)
        return (
          <Hit key={n.id} label={`${n.label} bearbeiten`} onAct={() => onEdit('NIGHT_WAKING', n.id)}>
            <line x1={x1} y1={y1} x2={x2} y2={y2} stroke="var(--mist)" strokeWidth="3" strokeLinecap="round" />
            <circle cx={cx} cy={cy} r={HIT_R} fill="transparent" className="hit-area" />
          </Hit>
        )
      })}

      {texts}

      {now !== null && <circle cx={pt(norm(ang(now)), R)[0]} cy={pt(norm(ang(now)), R)[1]} r="4.5" fill="#fff" pointerEvents="none" />}
      {offer !== null && <circle cx={pt(ang(offer), R)[0]} cy={pt(ang(offer), R)[1]} r="7" fill="var(--ink)" stroke="var(--night)" strokeWidth="3" pointerEvents="none" />}

      {marker(wake, wAng, 'WOKE_UP')}
      {marker(bed, bAng, 'BED_TIME')}
    </svg>
  )
}
