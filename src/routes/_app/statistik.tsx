import { Link, createFileRoute } from '@tanstack/react-router'
import { useState } from 'react'
import { getStats } from '../../fns.ts'
import type { DayStat } from '../../server/stats.server.ts'

export const Route = createFileRoute('/_app/statistik')({
  validateSearch: (s: Record<string, unknown>) => ({ tage: [7, 30, 90].includes(Number(s.tage)) ? Number(s.tage) : 30 }),
  loaderDeps: ({ search }) => search,
  loader: ({ deps }) => getStats({ data: { days: deps.tage } }),
  component: Stats,
})

// Validated with the dataviz palette checker against the dark chart surface (#1a1938).
const NIGHT = '#7b78e8'
const NAP = '#c99236'
const WAKE = '#c99236'
const BED = '#ea8f5c'

const hm = (min: number) => `${Math.floor(min / 60)}h ${String(Math.round(min % 60)).padStart(2, '0')}m`
const clockMin = (min: number) => `${String(Math.floor(min / 60) % 24).padStart(2, '0')}:${String(Math.round(min % 60)).padStart(2, '0')}`
const shortDate = (d: string) => new Date(`${d}T12:00:00`).toLocaleDateString('de-DE', { weekday: 'short', day: 'numeric', month: 'numeric' })
const avg = (v: number[]) => (v.length ? v.reduce((a, b) => a + b, 0) / v.length : null)

const VW = 340, VH = 150, PL = 40, PR = 6, PT = 8, PB = 20

type Series = { key: string; color: string; value: (d: DayStat) => number | null }

/** Columns (stacked when several series) or dots. One readout line instead of floating tooltips: tap or hover a day. */
function Chart({ days, series, kind, domain, ticks, fmtTick, readout }: {
  days: DayStat[]; series: Series[]; kind: 'bars' | 'dots'; domain: [number, number]; ticks: number[]
  fmtTick: (v: number) => string; readout: (d: DayStat) => string
}) {
  const [active, setActive] = useState<number | null>(null)
  const n = Math.max(days.length, 1)
  const step = (VW - PL - PR) / n
  const y = (v: number) => PT + (VH - PT - PB) * (1 - (v - domain[0]) / (domain[1] - domain[0]))
  const bw = Math.max(1, step - 2)
  const shown = active ?? days.length - 1
  return (
    <figure style={{ margin: 0 }}>
      <p className="small num" style={{ minHeight: '1.4em', margin: '0 0 0.2rem' }}>
        {days[shown] ? <><span className="muted">{shortDate(days[shown].date)}:</span> {readout(days[shown])}</> : ' '}
      </p>
      <svg className="chart" viewBox={`0 0 ${VW} ${VH}`} onPointerLeave={() => setActive(null)} role="img">
        {ticks.map((t) => (
          <g key={t}>
            <line x1={PL} x2={VW - PR} y1={y(t)} y2={y(t)} stroke="rgb(255 255 255 / 0.07)" />
            <text x={PL - 6} y={y(t) + 4} textAnchor="end" fontSize="10" fill="var(--mist)" className="num">{fmtTick(t)}</text>
          </g>
        ))}
        {days.map((d, i) => {
          const x = PL + i * step + (step - bw) / 2
          let base = domain[0]
          return (
            <g key={d.date} opacity={active === null || active === i ? 1 : 0.45}>
              {series.map((s, si) => {
                const v = s.value(d)
                if (v === null) return null
                if (kind === 'dots') return <circle key={s.key} cx={x + bw / 2} cy={y(v)} r={4} fill={s.color} stroke="#1a1938" strokeWidth="2" />
                const y0 = y(base), y1 = y(base + v)
                base += v
                const top = si === series.length - 1 || series.slice(si + 1).every((t) => !t.value(d))
                const h = Math.max(0, y0 - y1 - (si > 0 ? 2 : 0)) // 2px gap between stacked segments
                return <rect key={s.key} x={x} y={y1} width={bw} height={h} rx={top ? Math.min(2, bw / 2) : 0} fill={s.color} />
              })}
              <rect x={PL + i * step} y={PT} width={step} height={VH - PT - PB} fill="transparent"
                onPointerEnter={() => setActive(i)} onPointerDown={() => setActive(i)} />
            </g>
          )
        })}
        {days.length > 0 && (
          <>
            <text x={PL} y={VH - 5} fontSize="10" fill="var(--mist)">{shortDate(days[0].date)}</text>
            <text x={VW - PR} y={VH - 5} fontSize="10" fill="var(--mist)" textAnchor="end">{shortDate(days.at(-1)!.date)}</text>
          </>
        )}
      </svg>
    </figure>
  )
}

function Stats() {
  const { days, accuracy } = Route.useLoaderData()
  const { tage } = Route.useSearch()
  const total = (d: DayStat) => (d.nightMin ?? 0) + d.napMin
  const withNight = days.filter((d) => d.nightMin !== null)
  const avgTotal = avg(withNight.map(total))
  const avgBed = avg(days.map((d) => d.bed!).filter(Boolean))
  const avgNaps = avg(days.map((d) => d.naps))
  const maxSleep = Math.max(16 * 60, ...days.map(total))
  const wakes = days.map((d) => d.wake), beds = days.map((d) => d.bed!)
  const pad = (v: number[], fallback: [number, number]): [number, number] =>
    v.length ? [Math.floor((Math.min(...v) - 30) / 60) * 60, Math.ceil((Math.max(...v) + 30) / 60) * 60] : fallback
  const wakeDom = pad(wakes, [300, 540]), bedDom = pad(beds, [1080, 1320])
  const hourTicks = ([a, b]: [number, number]) => Array.from({ length: (b - a) / 60 + 1 }, (_, i) => a + i * 60).filter((_, i, arr) => arr.length <= 5 || i % 2 === 0)
  const maxWakings = Math.max(3, ...days.map((d) => d.wakings))

  return (
    <>
      <h1>Statistik</h1>
      <div className="seg" role="group" aria-label="Zeitraum">
        {[7, 30, 90].map((t) => (
          <Link key={t} to="/statistik" search={{ tage: t }} className="btn" style={{ padding: '0.45rem 0.9rem', fontWeight: 500, ...(t === tage ? {} : { background: 'rgb(255 255 255 / 0.05)', color: 'var(--mist)' }) }}>{t} Tage</Link>
        ))}
      </div>

      {days.length === 0 ? <p className="muted" style={{ marginTop: '1.5rem' }}>Für diesen Zeitraum gibt es noch keine vollständigen Tage.</p> : (
        <>
          <div className="kpis" style={{ marginTop: '1.25rem' }}>
            <div><b>{avgTotal !== null ? hm(avgTotal) : '–'}</b><span>Schlaf pro Tag</span></div>
            <div><b>{avgNaps !== null ? avgNaps.toFixed(1).replace('.', ',') : '–'}</b><span>Nickerchen pro Tag</span></div>
            <div><b>{avgBed !== null ? clockMin(avgBed) : '–'}</b><span>Schlafenszeit im Schnitt</span></div>
          </div>

          <h2>Schlaf pro Tag</h2>
          <Chart days={days} kind="bars" domain={[0, Math.ceil(maxSleep / 120) * 120]} ticks={[0, 240, 480, 720, Math.ceil(maxSleep / 120) * 120].filter((t, i, a) => a.indexOf(t) === i)}
            fmtTick={(v) => `${v / 60}h`}
            series={[{ key: 'night', color: NIGHT, value: (d) => d.nightMin }, { key: 'nap', color: NAP, value: (d) => d.napMin }]}
            readout={(d) => `${d.nightMin !== null ? hm(total(d)) : '–'} gesamt · Nacht ${d.nightMin !== null ? hm(d.nightMin) : '–'} · Nickerchen ${hm(d.napMin)}`} />
          <div className="legend"><span><i style={{ background: NIGHT }} />Nacht (ohne Wachphasen)</span><span><i style={{ background: NAP }} />Nickerchen (ohne Pausen)</span></div>

          <h2>Nickerchen pro Tag</h2>
          <Chart days={days} kind="bars" domain={[0, Math.max(2, ...days.map((d) => d.naps))]} ticks={Array.from({ length: Math.max(2, ...days.map((d) => d.naps)) + 1 }, (_, i) => i)}
            fmtTick={String} series={[{ key: 'n', color: NIGHT, value: (d) => d.naps }]}
            readout={(d) => `${d.naps} Nickerchen, zusammen ${hm(d.napMin)}`} />

          <h2>Aufwachen am Morgen</h2>
          <Chart days={days} kind="dots" domain={wakeDom} ticks={hourTicks(wakeDom)} fmtTick={clockMin}
            series={[{ key: 'w', color: WAKE, value: (d) => d.wake }]} readout={(d) => `aufgewacht um ${clockMin(d.wake)}`} />

          <h2>Schlafenszeit</h2>
          <Chart days={days} kind="dots" domain={bedDom} ticks={hourTicks(bedDom)} fmtTick={clockMin}
            series={[{ key: 'b', color: BED, value: (d) => d.bed }]} readout={(d) => `ins Bett um ${clockMin(d.bed!)}`} />

          <h2>Nächtliches Aufwachen</h2>
          <Chart days={days} kind="bars" domain={[0, maxWakings]} ticks={Array.from({ length: maxWakings + 1 }, (_, i) => i).filter((i) => maxWakings <= 4 || i % Math.ceil(maxWakings / 4) === 0)} fmtTick={String}
            series={[{ key: 'nw', color: NIGHT, value: (d) => (d.nightMin === null ? null : d.wakings) }]}
            readout={(d) => (d.nightMin === null ? 'Nacht noch nicht abgeschlossen' : `${d.wakings}× wach${d.shortWakings ? `, dazu ${d.shortWakings} kurze Einträge unter 1 Minute` : ''}`)} />

          <h2>Wie gut war die Vorhersage?</h2>
          <p className="muted small">
            {accuracy.n ? <>In den letzten {accuracy.n} Tagen lag die Schlafenszeit im Schnitt <b className="num" style={{ color: 'var(--ink)' }}>{accuracy.bed} Minuten</b> daneben (vorhergesagt nach dem letzten Nickerchen){accuracy.firstNap !== null && <>, das erste Nickerchen <b className="num" style={{ color: 'var(--ink)' }}>{accuracy.firstNap} Minuten</b> (vorhergesagt beim Aufwachen)</>}.</> : 'Noch zu wenige Tage für eine Auswertung.'}
          </p>

          <details style={{ marginTop: '1.5rem' }}>
            <summary className="muted">Als Tabelle</summary>
            <table className="small num" style={{ width: '100%', borderCollapse: 'collapse', marginTop: '0.5rem' }}>
              <thead><tr className="muted"><th align="left">Tag</th><th>Auf</th><th>Bett</th><th>Nickerchen</th><th>Nacht</th><th>Wach</th></tr></thead>
              <tbody>{[...days].reverse().map((d) => (
                <tr key={d.date} style={{ borderTop: '1px solid var(--line)' }}>
                  <td>{shortDate(d.date)}</td><td align="center">{clockMin(d.wake)}</td><td align="center">{clockMin(d.bed!)}</td>
                  <td align="center">{d.naps} · {hm(d.napMin)}</td><td align="center">{d.nightMin !== null ? hm(d.nightMin) : '–'}</td><td align="center">{d.nightMin !== null ? d.wakings : '–'}</td>
                </tr>
              ))}</tbody>
            </table>
          </details>
        </>
      )}
    </>
  )
}
