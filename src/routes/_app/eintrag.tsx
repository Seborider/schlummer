import { createFileRoute, useNavigate } from '@tanstack/react-router'
import { useState } from 'react'
import { restoreInput, useAction } from '../../components/useAction.ts'
import { deleteEntryFn, getEntry, saveEntryFn } from '../../fns.ts'
import type { Category } from '../../lib/csv.ts'
import { CATEGORY_LABEL, fromInput, localTs, nowTs, toInput } from '../../lib/time.ts'
import { DateTimeWheel } from '../../components/TimeWheel.tsx'

const plusMin = (v: string, min: number) => toInput(localTs(new Date(v).getTime() + min * 60_000))

/** Prefill from a tap on the ring: kategorie, start/end as datetime-local, zurueck = day to return to. */
const PICKABLE: Category[] = ['NAP', 'BED_TIME', 'WOKE_UP', 'NIGHT_WAKING']

type Search = { id?: number; kategorie?: Category; start?: string; end?: string; zurueck?: string }
const INPUT = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/

export const Route = createFileRoute('/_app/eintrag')({
  validateSearch: (s: Record<string, unknown>): Search => {
    const r: Search = {}
    if (Number.isInteger(Number(s.id)) && s.id) r.id = Number(s.id)
    if (PICKABLE.includes(s.kategorie as Category)) r.kategorie = s.kategorie as Category
    if (typeof s.start === 'string' && INPUT.test(s.start)) r.start = s.start
    if (typeof s.end === 'string' && INPUT.test(s.end)) r.end = s.end
    if (typeof s.zurueck === 'string' && /^(heute|\d{4}-\d{2}-\d{2})$/.test(s.zurueck)) r.zurueck = s.zurueck
    return r
  },
  loaderDeps: ({ search }) => ({ id: search.id }),
  loader: ({ deps }) => (deps.id ? getEntry({ data: { id: deps.id } }) : null),
  component: EntryForm,
})

function EntryForm() {
  const entry = Route.useLoaderData()
  const pre = Route.useSearch()
  const nav = useNavigate()
  const { run, error, busy } = useAction()
  const [category, setCategory] = useState<Category>((entry?.category as Category) ?? pre.kategorie ?? 'NAP')
  const [start, setStart] = useState(entry ? toInput(entry.start) : pre.start ?? toInput(nowTs()))
  const [end, setEnd] = useState(entry ? (entry.end && entry.end !== entry.start ? toInput(entry.end) : '') : pre.end ?? '')
  const [fields, setFields] = useState({
    numberOfPauses: entry?.numberOfPauses ?? '',
    pausedMinutes: entry?.pausedMinutes ?? '',
    breastLeftSeconds: entry?.breastLeftSeconds ?? '',
    breastRightSeconds: entry?.breastRightSeconds ?? '',
  })
  const [confirmDelete, setConfirmDelete] = useState(false)
  const choices = entry?.category === 'NURSING' ? [...PICKABLE, 'NURSING' as Category] : PICKABLE
  const back = () =>
    pre.zurueck ? nav({ to: '/', search: pre.zurueck === 'heute' ? {} : { tag: pre.zurueck } }) : nav({ to: entry ? '/verlauf' : '/' })

  function save(e: React.FormEvent) {
    e.preventDefault()
    const startTs = fromInput(start, entry?.start)
    // An unchanged end keeps its exact original string, so an edit never loses precision.
    const endTs = category === 'WOKE_UP' || !end ? null : fromInput(end, entry?.end ?? entry?.start)
    const f: Record<string, string> = {}
    if (category === 'NAP') { f.numberOfPauses = fields.numberOfPauses; f.pausedMinutes = fields.pausedMinutes }
    if (category === 'NURSING') { f.breastLeftSeconds = fields.breastLeftSeconds; f.breastRightSeconds = fields.breastRightSeconds }
    run(() => saveEntryFn({ data: { id: entry?.id, category, start: startTs, end: endTs, fields: f } }), back, { text: 'Gespeichert' })
  }

  const startLabel = category === 'WOKE_UP' ? 'Uhrzeit' : category === 'BED_TIME' ? 'Ins Bett gelegt um' : 'Start'
  // A new start date moves the end along by the same number of days.
  function changeStart(v: string) {
    if (end && v.slice(0, 10) !== start.slice(0, 10)) setEnd(plusMin(end, (Date.parse(v.slice(0, 10)) - Date.parse(start.slice(0, 10))) / 60_000))
    setStart(v)
  }
  const endLabel = category === 'BED_TIME' ? 'Eingeschlafen um (optional)' : category === 'NAP' || category === 'NIGHT_WAKING' ? 'Ende (leer lassen, solange es läuft)' : 'Ende'
  const fieldInput = (k: keyof typeof fields, label: string) => (
    <div>
      <label htmlFor={k}>{label}</label>
      <input id={k} inputMode="decimal" value={fields[k]} onChange={(e) => setFields({ ...fields, [k]: e.target.value })} />
    </div>
  )

  return (
    <form onSubmit={save}>
      <h1>{entry ? 'Eintrag bearbeiten' : 'Neuer Eintrag'}</h1>
      <div className="seg" role="group" aria-label="Art">
        {choices.map((c) => (
          <button type="button" key={c} aria-pressed={category === c} onClick={() => setCategory(c)}>{CATEGORY_LABEL[c]}</button>
        ))}
      </div>
      <label htmlFor="start">{startLabel}</label>
      <DateTimeWheel id="start" label={startLabel} value={start} onChange={changeStart} />
      {category !== 'WOKE_UP' && (
        <>
          <label htmlFor="end">{endLabel}</label>
          {end ? (
            <>
              <DateTimeWheel id="end" label="Ende" value={end} onChange={setEnd} />
              <button type="button" className="quiet" onClick={() => setEnd('')}>Ende entfernen</button>
            </>
          ) : (
            <button type="button" id="end" className="ghost" onClick={() => setEnd(plusMin(start, 30))}>Ende eintragen</button>
          )}
        </>
      )}
      {category === 'NAP' && <div className="row2">{fieldInput('numberOfPauses', 'Unterbrechungen')}{fieldInput('pausedMinutes', 'Davon wach (Min.)')}</div>}
      {category === 'NURSING' && <div className="row2">{fieldInput('breastLeftSeconds', 'Links (Sek.)')}{fieldInput('breastRightSeconds', 'Rechts (Sek.)')}</div>}
      {error && <p className="error" role="alert">{error}</p>}
      <div className="actions" style={{ marginTop: 32 }}>
        <button disabled={busy}>Speichern</button>
        <button type="button" className="quiet" onClick={back}>Abbrechen</button>
      </div>
      {entry && (
        <div className="actions" style={{ marginTop: 40 }}>
          {confirmDelete ? (
            <>
              <button type="button" className="danger" disabled={busy} onClick={() => run(() => deleteEntryFn({ data: { id: entry.id } }), back,
                { text: 'Gelöscht', undo: () => saveEntryFn({ data: restoreInput(entry) }) })}>Endgültig löschen</button>
              <button type="button" className="quiet" onClick={() => setConfirmDelete(false)}>Behalten</button>
            </>
          ) : <button type="button" className="danger" onClick={() => setConfirmDelete(true)}>Eintrag löschen</button>}
        </div>
      )}
    </form>
  )
}
