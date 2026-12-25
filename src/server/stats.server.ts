import { flagAll, localMinutes, ms } from '../lib/csv.ts'
import type { Db } from '../lib/db.ts'
import { buildDays, predict } from '../lib/predict.ts'
import { entriesBetween } from './entries.server.ts'

const DAY = 24 * 3600_000
const MIN = 60_000

export type DayStat = {
  date: string
  wake: number // minutes after midnight
  bed: number | null // minutes after the wake day's midnight (can exceed 1440)
  naps: number
  napMin: number // pauses subtracted
  nightMin: number | null // bed → next wake, minus night wakings
  wakings: number // night wakings ≥ 60 s
  shortWakings: number // < 60 s, probably quick taps
}

export function statsFor(db: Db, childId: number, days: number) {
  const now = Date.now()
  const all = entriesBetween(db, childId, now - (days + 32) * DAY, now + 1)
  const flagged = flagAll(all)
  const clean = all.filter((e) => !flagged.has(e) && e.end !== null)
  const ds = buildDays(clean)
  const out: DayStat[] = []
  ds.forEach((d, i) => {
    if (now - d.wake > days * DAY || d.bed === null) return
    const naps = clean.filter((e) => e.category === 'NAP' && e.start_ms >= d.wake && e.start_ms < d.bed!)
    const next = ds[i + 1]
    const nightWakings = next ? clean.filter((e) => e.category === 'NIGHT_WAKING' && e.start_ms >= d.bed! && e.start_ms < next.wake) : []
    const awake = nightWakings.reduce((t, e) => t + (e.end_ms! - e.start_ms), 0)
    const bedMin = localMinutes(d.bedTs!)
    out.push({
      date: d.wakeTs.slice(0, 10),
      wake: localMinutes(d.wakeTs),
      bed: bedMin < 12 * 60 ? bedMin + 1440 : bedMin,
      naps: naps.length,
      napMin: Math.round(naps.reduce((t, e) => t + (e.end_ms! - e.start_ms) / MIN - (+e.pausedMinutes || 0), 0)),
      nightMin: next && next.wake - d.bed < 16 * 3600_000 ? Math.round((next.wake - d.bed - awake) / MIN) : null,
      wakings: nightWakings.filter((e) => e.end_ms! - e.start_ms >= MIN).length,
      shortWakings: nightWakings.filter((e) => e.end_ms! - e.start_ms < MIN).length,
    })
  })

  // Prediction accuracy over the last (at most) 30 complete days, same method as scripts/backtest.ts.
  const firstNap: number[] = [], bed: number[] = []
  const learned = (ev: typeof all, t: number) => { const p = predict(ev, t); return p.estimate ? [] : p.next }
  for (const d of ds.filter((d) => d.bed !== null && now - d.wake < Math.min(days, 30) * DAY)) {
    const upTo = (t: number) => all.filter((e) => ms(e.start) <= t)
    const p = learned(upTo(d.wake), d.wake + MIN).find((x) => x.kind === 'NAP')
    if (p && d.naps[0]) firstNap.push(Math.abs(p.at - d.naps[0].s) / MIN)
    const lastEnd = d.naps.at(-1)?.e ?? d.wake
    const b = learned(upTo(lastEnd), lastEnd + MIN).find((x) => x.kind === 'BED_TIME')
    if (b) bed.push(Math.abs(b.at - d.bed!) / MIN)
  }
  const mae = (v: number[]) => (v.length ? Math.round(v.reduce((a, b) => a + b, 0) / v.length) : null)
  return { days: out, accuracy: { firstNap: mae(firstNap), bed: mae(bed), n: bed.length } }
}
