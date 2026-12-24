import { Link, createFileRoute } from '@tanstack/react-router'
import { CATEGORY_ICON } from '../../components/icons.tsx'
import { listEntries } from '../../fns.ts'
import { flagAll } from '../../lib/csv.ts'
import { CATEGORY_LABEL, dayLabel, dur, wall } from '../../lib/time.ts'

export const Route = createFileRoute('/_app/verlauf')({
  validateSearch: (s: Record<string, unknown>) => ({ tage: Math.min(Math.max(Number(s.tage) || 7, 7), 400) }),
  loaderDeps: ({ search }) => search,
  loader: ({ deps }) => listEntries({ data: { before: Date.now() + 60_000, days: deps.tage } }),
  component: History,
})

function History() {
  const entries = Route.useLoaderData()
  const { tage } = Route.useSearch()
  const flags = flagAll(entries)
  const byDay = new Map<string, typeof entries>()
  for (const e of [...entries].reverse()) {
    const d = e.start.slice(0, 10)
    byDay.set(d, [...(byDay.get(d) ?? []), e])
  }
  return (
    <>
      <h1>Verlauf</h1>
      {entries.length === 0 && <p className="muted">Noch keine Einträge. Leg mit dem Plus los oder importiere eine CSV-Datei in den Einstellungen.</p>}
      {[...byDay].map(([day, list]) => (
        <section key={day}>
          <h2 className="day-head">{dayLabel(day)}</h2>
          <ul className="list">
            {list.map((e) => {
              const Icon = CATEGORY_ICON[e.category]
              const timed = e.end !== e.start
              return (
                <li key={e.id}>
                  <Link to="/eintrag" search={{ id: e.id }}>
                    <Icon />
                    <span className="grow">
                      {CATEGORY_LABEL[e.category]}
                      {flags.has(e) && <span className="warn"><br />{flags.get(e)}</span>}
                    </span>
                    <span className="num muted">
                      {wall(e.start)}{e.end === null ? ' – läuft' : timed ? `–${wall(e.end)}` : ''}
                      {e.end !== null && timed && <span className="small"> · {dur(e.end_ms! - e.start_ms)}</span>}
                    </span>
                  </Link>
                </li>
              )
            })}
          </ul>
        </section>
      ))}
      {tage < 400 && (
        <div className="actions" style={{ marginTop: '1.5rem' }}>
          <Link className="btn ghost" to="/verlauf" search={{ tage: tage * 2 }}>Ältere Einträge zeigen</Link>
        </div>
      )}
    </>
  )
}
