import { createFileRoute, useNavigate } from '@tanstack/react-router'
import { useState } from 'react'
import { useAction } from '../../components/useAction.ts'
import { deleteEntryFn, getEntry, saveEntryFn } from '../../fns.ts'
import type { Category } from '../../lib/csv.ts'
import { CATEGORY_LABEL, fromInput, nowTs, toInput } from '../../lib/time.ts'

type Search = { id?: number }

export const Route = createFileRoute('/_app/eintrag')({
  validateSearch: (s: Record<string, unknown>): Search => (Number.isInteger(Number(s.id)) && s.id ? { id: Number(s.id) } : {}),
  loaderDeps: ({ search }) => search,
  loader: ({ deps }) => (deps.id ? getEntry({ data: { id: deps.id } }) : null),
  component: EntryForm,
})

const PICKABLE: Category[] = ['NAP', 'BED_TIME', 'WOKE_UP', 'NIGHT_WAKING']

function EntryForm() {
  const entry = Route.useLoaderData()
  const nav = useNavigate()
  const { run, error, busy } = useAction()
  const [category, setCategory] = useState<Category>((entry?.category as Category) ?? 'NAP')
  const [start, setStart] = useState(toInput(entry?.start ?? nowTs()))
  const [end, setEnd] = useState(entry?.end && entry.end !== entry.start ? toInput(entry.end) : '')
  const [fields, setFields] = useState({
    numberOfPauses: entry?.numberOfPauses ?? '',
    pausedMinutes: entry?.pausedMinutes ?? '',
    breastLeftSeconds: entry?.breastLeftSeconds ?? '',
    breastRightSeconds: entry?.breastRightSeconds ?? '',
  })
  const [confirmDelete, setConfirmDelete] = useState(false)
  const choices = entry?.category === 'NURSING' ? [...PICKABLE, 'NURSING' as Category] : PICKABLE
  const back = () => nav({ to: entry ? '/verlauf' : '/' })

  function save(e: React.FormEvent) {
    e.preventDefault()
    const startTs = fromInput(start, entry?.start)
    // An unchanged end keeps its exact original string, so an edit never loses precision.
    const endTs = category === 'WOKE_UP' || !end ? null : fromInput(end, entry?.end ?? entry?.start)
    const f: Record<string, string> = {}
    if (category === 'NAP') { f.numberOfPauses = fields.numberOfPauses; f.pausedMinutes = fields.pausedMinutes }
    if (category === 'NURSING') { f.breastLeftSeconds = fields.breastLeftSeconds; f.breastRightSeconds = fields.breastRightSeconds }
    run(() => saveEntryFn({ data: { id: entry?.id, category, start: startTs, end: endTs, fields: f } }), back)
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
      <label htmlFor="start">{category === 'WOKE_UP' ? 'Uhrzeit' : category === 'BED_TIME' ? 'Ins Bett gelegt um' : 'Start'}</label>
      <input id="start" type="datetime-local" required value={start} onChange={(e) => setStart(e.target.value)} />
      {category !== 'WOKE_UP' && (
        <>
          <label htmlFor="end">{endLabel}</label>
          <input id="end" type="datetime-local" value={end} onChange={(e) => setEnd(e.target.value)} />
        </>
      )}
      {category === 'NAP' && <div className="row2">{fieldInput('numberOfPauses', 'Unterbrechungen')}{fieldInput('pausedMinutes', 'Davon wach (Min.)')}</div>}
      {category === 'NURSING' && <div className="row2">{fieldInput('breastLeftSeconds', 'Links (Sek.)')}{fieldInput('breastRightSeconds', 'Rechts (Sek.)')}</div>}
      {error && <p className="error" role="alert">{error}</p>}
      <div className="actions" style={{ marginTop: '1.75rem' }}>
        <button disabled={busy}>Speichern</button>
        <button type="button" className="quiet" onClick={back}>Abbrechen</button>
      </div>
      {entry && (
        <div className="actions" style={{ marginTop: '2.5rem' }}>
          {confirmDelete
            ? <button type="button" className="danger" disabled={busy} onClick={() => run(() => deleteEntryFn({ data: { id: entry.id } }), back)}>Endgültig löschen</button>
            : <button type="button" className="quiet" onClick={() => setConfirmDelete(true)}>Eintrag löschen</button>}
        </div>
      )}
    </form>
  )
}
