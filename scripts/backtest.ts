// Backtest: predict day N only from data before that moment, compare with what happened.
// Usage: node scripts/backtest.ts [file.csv] [--alpha]
import { readFileSync } from 'node:fs'
import { checkHeader, localMinutes, ms, parseCsv, validateRow } from '../src/lib/csv.ts'
import { buildDays, predict as predictFull, type Day, type Ev } from '../src/lib/predict.ts'
import { fixturePath } from '../test/helpers.ts'

const file = process.argv.slice(2).find((a) => !a.startsWith('--')) ?? fixturePath
const [header, ...lines] = parseCsv(readFileSync(file, 'utf8'))
if (checkHeader(header)) throw new Error(checkHeader(header)!)
const events: Ev[] = lines.flatMap((f) => { const v = validateRow(f); return 'row' in v ? [v.row] : [] })
  .sort((a, b) => ms(a.start) - ms(b.start))

const MIN = 60_000
const complete = (d: Day) => d.bed !== null && d.naps.every((n) => n.e !== null)
const midnight = (d: Day) => d.wake - localMinutes(d.wakeTs) * MIN
const upTo = (t: number) => events.filter((e) => ms(e.start) <= t)
// Only learned predictions count: estimates are a display fallback.
const predict = (ev: Ev[], t: number, a?: number) => { const p = predictFull(ev, t, a); return p.estimate ? { ...p, next: [] } : p }

type Errs = Record<string, number[]>
export function run(alpha: number | undefined, dayFilter: (d: Day, i: number, all: Day[]) => boolean) {
  const days = buildDays(events)
  const model: Errs = {}, base: Errs = {}
  const add = (e: Errs, k: string, v: number) => (e[k] ??= []).push(Math.abs(v) / MIN)
  days.forEach((d, i) => {
    if (i < 14 || !complete(d) || !dayFilter(d, i, days)) return
    const tag = `${d.naps.length} N.`
    const morning = predict(upTo(d.wake), d.wake + MIN, alpha)
    const firstNap = morning.next.find((x) => x.kind === 'NAP')
    if (d.naps.length && firstNap) add(model, `1. Nickerchen (${tag})`, firstNap.at - d.naps[0].s)
    const bedM = morning.next.find((x) => x.kind === 'BED_TIME')
    if (bedM) add(model, `Bett, morgens (${tag})`, bedM.at - d.bed!)
    const lastEnd = d.naps.length ? d.naps.at(-1)!.e! : d.wake
    const bedE = predict(upTo(lastEnd), lastEnd + MIN, alpha).next.find((x) => x.kind === 'BED_TIME')
    if (bedE) add(model, `Bett, nach letztem N. (${tag})`, bedE.at - d.bed!)
    for (let k = 1; k < d.naps.length; k++) {
      const p = predict(upTo(d.naps[k - 1].e!), d.naps[k - 1].e! + MIN, alpha).next.find((x) => x.kind === 'NAP')
      if (p) add(model, `nächstes N., online (${tag})`, p.at - d.naps[k].s)
    }
    // Baseline: same clock times as the previous complete day.
    const prev = days.slice(0, i).reverse().find(complete)
    if (!prev) return
    const shift = midnight(d) - midnight(prev)
    if (d.naps.length && prev.naps.length) add(base, `1. Nickerchen (${tag})`, prev.naps[0].s + shift - d.naps[0].s)
    add(base, `Bett, morgens (${tag})`, prev.bed! + shift - d.bed!)
    add(base, `Bett, nach letztem N. (${tag})`, prev.bed! + shift - d.bed!)
    for (let k = 1; k < d.naps.length && k < prev.naps.length; k++) add(base, `nächstes N., online (${tag})`, prev.naps[k].s + shift - d.naps[k].s)
  })
  return { model, base }
}

const mae = (v: number[]) => v.reduce((a, b) => a + b, 0) / v.length
const p90 = (v: number[]) => [...v].sort((a, b) => a - b)[Math.floor(v.length * 0.9)]

function table(title: string, { model, base }: { model: Errs; base: Errs }) {
  console.log(`\n${title}`)
  console.log('Ziel'.padEnd(34), 'n'.padStart(4), 'MAE'.padStart(6), 'P90'.padStart(6), '| gestern MAE'.padStart(13))
  for (const k of Object.keys(model).sort()) {
    const m = model[k], b = base[k] ?? []
    const flag = b.length && mae(m) < mae(b) ? '✓' : '✗'
    console.log(k.padEnd(34), String(m.length).padStart(4), mae(m).toFixed(0).padStart(6), p90(m).toFixed(0).padStart(6),
      `| ${b.length ? mae(b).toFixed(0) : '-'}`.padStart(13), flag)
  }
}

if (import.meta.main) {
  if (process.argv.includes('--alpha')) {
    // Choose BED_ALPHA on the first half of the data only.
    const half = (d: Day, i: number, all: Day[]) => i < all.length / 2
    for (const a of [0, 0.25, 0.5, 0.75, 1]) {
      const { model } = run(a, half)
      const bed = Object.entries(model).filter(([k]) => k.startsWith('Bett, nach')).flatMap(([, v]) => v)
      const bedM = Object.entries(model).filter(([k]) => k.startsWith('Bett, morgens')).flatMap(([, v]) => v)
      console.log(`alpha=${a}  Bett nach letztem N. MAE=${mae(bed).toFixed(1)}  Bett morgens MAE=${mae(bedM).toFixed(1)}`)
    }
  } else {
    table('Alle Tage (Minuten Abweichung)', run(undefined, () => true))
    const last = events.at(-1)!
    table('Letzte 365 Tage', run(undefined, (d) => ms(last.start) - d.wake < 365 * 86400_000))
  }
}
