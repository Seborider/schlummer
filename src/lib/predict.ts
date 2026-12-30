// Explainable sleep prediction: weighted medians of wake windows per position in the day,
// for the current nap count ("regime"), recent days weighted more. Pure: no I/O.
import { flagAll, formatLocal, localMinutes, ms, offsetOf } from './csv.ts'

export type Ev = { start: string; end: string | null; category: string }
export type Next = { kind: 'NAP' | 'BED_TIME'; at: number; windowStart: number; windowEnd: number; expectedEnd?: number }
export type Prediction = {
  state: 'day' | 'night' | 'nap' | 'unknown'
  regime: number
  next: Next[]
  /** While a nap runs: when it is expected to end (never before now). */
  napEnd?: number
  basis: string
  /** Not learned from today's regime: a fallback from all history (never shown as a learned prediction). */
  estimate?: true
  /** Estimated wake-up when none is logged today; the ring starts there. */
  wakeAt?: number
}

const H = 3600_000
const DAY = 24 * H
const HALF_LIFE_DAYS = 4
const LOOKBACK_DAYS = 28
const SAMPLE_DAYS = 14
/** Weight of the wake-window estimate vs. the clock-time estimate for bedtime. Chosen by scripts/backtest.ts on the first half of the data. */
export const BED_ALPHA = 0.5

export type Day = { wake: number; wakeTs: string; naps: { s: number; e: number | null }[]; bed: number | null; bedTs: string | null }

/** Group events into days: WOKE_UP → naps → BED_TIME. */
export function buildDays(events: Ev[]): Day[] {
  const days: Day[] = []
  let cur: Day | null = null
  for (const e of [...events].sort((a, b) => ms(a.start) - ms(b.start))) {
    if (e.category === 'WOKE_UP') { cur = { wake: ms(e.start), wakeTs: e.start, naps: [], bed: null, bedTs: null }; days.push(cur) }
    else if (!cur || cur.bed !== null) continue
    else if (e.category === 'NAP') cur.naps.push({ s: ms(e.start), e: e.end ? ms(e.end) : null })
    else if (e.category === 'BED_TIME') { cur.bed = ms(e.start); cur.bedTs = e.start }
  }
  return days
}

const complete = (d: Day) =>
  d.bed !== null && d.bed - d.wake > 6 * H && d.bed - d.wake < 18 * H &&
  d.naps.every((n) => n.e !== null && n.s >= d.wake && n.e <= d.bed!)

/** Wake windows (ms): wake→nap1, nap1 end→nap2, …, last nap end→bed. */
export function windows(d: Day): number[] {
  const w: number[] = []
  let last = d.wake
  for (const n of d.naps) { w.push(n.s - last); last = n.e! }
  w.push(d.bed! - last)
  return w
}

/** Weighted quantile; samples [value, weight]. */
export function wq(samples: [number, number][], q: number): number {
  const s = [...samples].sort((a, b) => a[0] - b[0])
  const total = s.reduce((t, x) => t + x[1], 0)
  let acc = 0
  for (const [v, w] of s) { acc += w; if (acc >= total * q) return v }
  return s[s.length - 1][0]
}

const weight = (ref: number, t: number) => 0.5 ** ((ref - t) / DAY / HALF_LIFE_DAYS)

/** Nap count: weighted mode of the last 7 complete days, the latest day counting double. */
export function regimeOf(days: Day[]): number {
  const last = days.filter(complete).slice(-7)
  const votes = new Map<number, number>()
  last.forEach((d, i) => votes.set(d.naps.length, (votes.get(d.naps.length) ?? 0) + (i === last.length - 1 ? 2 : 1)))
  let best = 0, bestV = -1
  for (const [n, v] of votes) if (v > bestV || (v === bestV && n < best)) { best = n; bestV = v }
  return best
}

type Stats = { ww: [number, number][][]; dur: [number, number][][]; bedClock: [number, number][] }

function stats(days: Day[], n: number, ref: number, lookback: number): Stats {
  const done = days.filter(complete).filter((d) => ref - d.wake < lookback * DAY)
  const same = done.filter((d) => d.naps.length === n).slice(-SAMPLE_DAYS)
  const ww: [number, number][][] = Array.from({ length: n + 1 }, () => [])
  const dur: [number, number][][] = Array.from({ length: n }, () => [])
  for (const d of same) {
    const w = weight(ref, d.wake)
    windows(d).forEach((x, i) => ww[i].push([x, w]))
    d.naps.forEach((x, i) => dur[i].push([x.e! - x.s, w]))
  }
  // Bedtime clock time does not depend much on nap count: use every recent day. Minutes after the wake day's midnight.
  const bedClock = done.slice(-SAMPLE_DAYS).map((d) => {
    const m = localMinutes(d.bedTs!)
    return [m < 12 * 60 ? m + 1440 : m, weight(ref, d.wake)] as [number, number]
  })
  return { ww, dur, bedClock }
}

/** Stats for n naps; during a nap-count transition borrow the nearest regime that has recent days. */
function statsNear(past: Day[], n: number, ref: number, lookback: number): Stats | null {
  for (const m of [n, n - 1, n + 1, n - 2, n + 2, n - 3, n + 3]) {
    if (m < 0) continue
    const s = stats(past, m, ref, lookback)
    if (!s.ww[0].length) continue
    if (m === n) return s
    return {
      ww: Array.from({ length: n + 1 }, (_, i) => (i === n || m === 0 ? s.ww[m] : s.ww[Math.min(i, m - 1)])),
      dur: Array.from({ length: n }, (_, i) => (m === 0 ? [] : s.dur[Math.min(i, m - 1)])),
      bedClock: s.bedClock,
    }
  }
  return null
}

const fmtDur = (x: number) => `${Math.floor(x / H)}h${String(Math.round((x % H) / 60000)).padStart(2, '0')}`

export function predict(all: Ev[], now: number, alpha = BED_ALPHA): Prediction {
  const upto = all.filter((e) => ms(e.start) <= now)
  const recent = upto.filter((e) => now - ms(e.start) < (LOOKBACK_DAYS + 2) * DAY)
  const flagged = flagAll(recent)
  const days = buildDays(recent.filter((e) => !flagged.has(e)))
  const empty = (state: Prediction['state'], basis: string): Prediction => ({ state, regime: regimeOf(days), next: [], basis })
  const fresh = (d: Day | undefined): d is Day => !!d && now - d.wake <= 20 * H
  // A flagged wake-up (e.g. 12:30) is left out of learning, but it still starts today.
  const raw = buildDays(recent).at(-1)
  const today = fresh(days.at(-1)) ? days.at(-1) : fresh(raw) ? raw : undefined
  if (today && today.bed !== null) return empty('night', 'Nachtschlaf')
  if (today && today === days.at(-1)) {
    const learned = forecast(today, days.slice(0, -1), now, alpha, LOOKBACK_DAYS)
    if (learned) return learned
  }

  // Fallback ("Schätzung"): the last complete days of all history, whatever their age.
  const flaggedAll = flagAll(upto)
  const hist = buildDays(upto.filter((e) => !flaggedAll.has(e)))
  let anchor = today
  if (!anchor) {
    // No wake-up today: anchor at the typical wake-up clock time. ponytail: off by an hour on DST-switch days.
    const done = hist.filter(complete).slice(-SAMPLE_DAYS)
    if (!done.length) return empty('unknown', 'Noch zu wenig Verlauf')
    const off = offsetOf(done.at(-1)!.wakeTs)
    const midnight = Math.floor((now + off * 60000) / DAY) * DAY - off * 60000
    const wake = midnight + wq(done.map((d) => [localMinutes(d.wakeTs), weight(now, d.wake)]), 0.5) * 60000
    // Late in an unlogged day an estimate for it is useless.
    if (now - wake > 14 * H) return empty('unknown', 'Noch kein Aufwachen heute eingetragen')
    anchor = { wake, wakeTs: formatLocal(wake, off), naps: [], bed: null, bedTs: null }
  }
  const a = anchor
  const est = forecast(a, hist.filter((d) => d.wake < a.wake), now, alpha, Infinity)
  // A logged day stays a day (or a running nap) even with nothing to learn from yet.
  if (!est) return empty(!today ? 'unknown' : today.naps.some((n) => n.e === null) ? 'nap' : 'day', 'Noch zu wenig Verlauf')
  return { ...est, estimate: true, basis: `Schätzung · ${est.basis}`, ...(today ? {} : { state: 'unknown' as const, wakeAt: a.wake }) }
}

/** Learned forecast for today from past days within `lookback` days; null without usable history. */
function forecast(today: Day, past: Day[], now: number, alpha: number, lookback: number): Prediction | null {
  const done = today.naps.filter((n) => n.e !== null).length
  const running = today.naps.find((n) => n.e === null)
  const n = Math.max(regimeOf(past), done + (running ? 1 : 0))
  const st = statsNear(past, n, now, lookback)
  if (!st) return null

  const med = (s: [number, number][], q = 0.5) => wq(s, q)
  const next: Next[] = []
  let lastEnd: number
  let lastSpread: [number, number] = [0, 0] // accumulated uncertainty of earlier predicted events
  let napEnd: number | undefined
  if (running) {
    const i = today.naps.indexOf(running)
    const d: [number, number][] = st.dur[i]?.length ? st.dur[i] : st.dur.flat().length ? st.dur.flat() : [[H, 1]]
    lastEnd = Math.max(now, running.s + med(d))
    lastSpread = [running.s + med(d, 0.25) - lastEnd, running.s + med(d, 0.75) - lastEnd]
    napEnd = lastEnd
  } else lastEnd = today.naps.length ? today.naps.at(-1)!.e! : today.wake

  for (let i = done + (running ? 1 : 0); i < n; i++) {
    const w = st.ww[i], d = st.dur[i]
    if (!w.length || !d.length) break
    const at = Math.max(now, lastEnd + med(w))
    next.push({ kind: 'NAP', at, windowStart: lastEnd + med(w, 0.25) + lastSpread[0], windowEnd: lastEnd + med(w, 0.75) + lastSpread[1], expectedEnd: at + med(d) })
    lastSpread = [lastSpread[0] + med(w, 0.25) - med(w) + med(d, 0.25) - med(d), lastSpread[1] + med(w, 0.75) - med(w) + med(d, 0.75) - med(d)]
    lastEnd = at + med(d)
  }

  const wBed = st.ww[n]
  const midnight = today.wake - localMinutes(today.wakeTs) * 60000
  const byWindow = lastEnd + med(wBed)
  const byClock = st.bedClock.length ? midnight + med(st.bedClock) * 60000 : byWindow
  const bed = Math.max(now, alpha * byWindow + (1 - alpha) * byClock)
  const spread = (q: number) => alpha * (med(wBed, q) - med(wBed)) + (1 - alpha) * (st.bedClock.length ? (med(st.bedClock, q) - med(st.bedClock)) * 60000 : 0)
  next.push({ kind: 'BED_TIME', at: bed, windowStart: bed + spread(0.25) + lastSpread[0] * alpha, windowEnd: bed + spread(0.75) + lastSpread[1] * alpha })

  const ww = st.ww[Math.min(done + (running ? 1 : 0), n)]
  const r = Math.round
  return {
    state: running ? 'nap' : 'day',
    regime: n,
    ...(napEnd ? { napEnd: r(napEnd) } : {}),
    next: next.map((x) => ({ ...x, at: r(x.at), windowStart: r(x.windowStart), windowEnd: r(x.windowEnd), ...(x.expectedEnd ? { expectedEnd: r(x.expectedEnd) } : {}) })),
    basis: `${n} Nickerchen/Tag · typisches Wachfenster ${fmtDur(med(ww))} (gewichteter Median der letzten ${ww.length} Tage)`,
  }
}
