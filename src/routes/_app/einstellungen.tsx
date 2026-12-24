import { createFileRoute, useNavigate } from '@tanstack/react-router'
import { useEffect, useState } from 'react'
import { useAction } from '../../components/useAction.ts'
import {
  addParent, changePassword, createApiToken, getSettings, importFn, logout, renameChild, revokeApiToken, subscribePush, testPush,
} from '../../fns.ts'
import type { ImportReport } from '../../lib/db.ts'

export const Route = createFileRoute('/_app/einstellungen')({
  loader: () => getSettings(),
  component: Settings,
})

function b64ToBytes(b64: string) {
  const s = atob((b64 + '='.repeat((4 - (b64.length % 4)) % 4)).replace(/-/g, '+').replace(/_/g, '/'))
  return Uint8Array.from(s, (c) => c.charCodeAt(0))
}

function Settings() {
  const s = Route.useLoaderData()
  const nav = useNavigate()
  return (
    <>
      <h1>Einstellungen</h1>
      <ChildName name={s.child.name} />
      <Parents parents={s.parents} me={s.me} />
      <ImportExport count={s.entryCount} />
      <Push vapid={s.vapidPublicKey} />
      <Widget tokens={s.tokens} />
      <Password />
      <h2>Abmelden</h2>
      <p className="muted small">Angemeldet als {s.me}.</p>
      <button className="ghost" onClick={async () => { await logout(); nav({ to: '/login' }) }}>Abmelden</button>
    </>
  )
}

function ChildName({ name }: { name: string }) {
  const { run, error, busy } = useAction()
  const [v, setV] = useState(name)
  return (
    <form onSubmit={(e) => { e.preventDefault(); run(() => renameChild({ data: { name: v } })) }}>
      <label htmlFor="child">Name des Kindes</label>
      <div style={{ display: 'flex', gap: '0.5rem' }}>
        <input id="child" value={v} onChange={(e) => setV(e.target.value)} />
        {v !== name && <button disabled={busy}>Speichern</button>}
      </div>
      {error && <p className="error">{error}</p>}
    </form>
  )
}

function Parents({ parents, me }: { parents: string[]; me: string }) {
  const { run, error, busy } = useAction()
  const [f, setF] = useState({ username: '', password: '' })
  const [done, setDone] = useState(false)
  return (
    <>
      <h2>Eltern</h2>
      <ul className="list">{parents.map((p) => <li key={p}><div>{p}{p === me && <span className="muted small">(du)</span>}</div></li>)}</ul>
      <form onSubmit={(e) => { e.preventDefault(); setDone(false); run(() => addParent({ data: f }), () => { setF({ username: '', password: '' }); setDone(true) }) }}>
        <div className="row2">
          <div><label htmlFor="pu">Benutzername</label><input id="pu" autoCapitalize="none" autoComplete="off" value={f.username} onChange={(e) => setF({ ...f, username: e.target.value })} /></div>
          <div><label htmlFor="pp">Startpasswort</label><input id="pp" type="password" autoComplete="new-password" value={f.password} onChange={(e) => setF({ ...f, password: e.target.value })} /></div>
        </div>
        {error && <p className="error">{error}</p>}
        {done && <p className="ok">Konto angelegt. Das Passwort kann danach selbst geändert werden.</p>}
        <div className="actions" style={{ justifyContent: 'flex-start' }}><button className="ghost" disabled={busy}>Elternteil hinzufügen</button></div>
      </form>
    </>
  )
}

function ImportExport({ count }: { count: number }) {
  const { run, error, busy } = useAction()
  const [report, setReport] = useState<ImportReport | null>(null)
  return (
    <>
      <h2>Daten</h2>
      <p className="muted small">{count} Einträge gespeichert. Die CSV-Datei hat dasselbe Format wie der Import.</p>
      <div className="actions" style={{ justifyContent: 'flex-start' }}>
        <a className="btn ghost" href="/api/export.csv" download>Als CSV exportieren</a>
      </div>
      <label htmlFor="csv">CSV importieren (doppelte Einträge werden übersprungen)</label>
      <input id="csv" type="file" accept=".csv,text/csv" disabled={busy}
        onChange={async (e) => {
          const file = e.target.files?.[0]
          if (!file) return
          const text = await file.text()
          setReport(null)
          run(async () => setReport(await importFn({ data: { text } })))
          e.target.value = ''
        }} />
      {busy && <p className="muted">Importiere …</p>}
      {error && <p className="error">{error}</p>}
      {report && (
        <div role="status">
          <p className="ok">{report.imported} importiert, {report.skipped} übersprungen (schon vorhanden), {report.invalid.length} ungültig.</p>
          {report.invalid.length > 0 && (
            <details open><summary>Ungültige Zeilen</summary>
              <ul className="small">{report.invalid.slice(0, 50).map((i) => <li key={i.line}>Zeile {i.line}: {i.error}</li>)}</ul>
            </details>
          )}
          {report.warnings.length > 0 && (
            <details><summary>{report.warnings.length} Hinweise (importiert, aber nicht für die Vorhersage genutzt)</summary>
              <ul className="small">{report.warnings.map((w) => <li key={w.line}>Zeile {w.line} ({w.start.slice(0, 16).replace('T', ' ')}): {w.warning}</li>)}</ul>
            </details>
          )}
        </div>
      )}
    </>
  )
}

function Push({ vapid }: { vapid: string }) {
  const { run, error, busy } = useAction()
  const [on, setOn] = useState(false)
  const [supported, setSupported] = useState(true)
  useEffect(() => setSupported('serviceWorker' in navigator && 'PushManager' in window), [])
  async function enable() {
    const reg = await navigator.serviceWorker.register('/sw.js')
    if ((await Notification.requestPermission()) !== 'granted') throw new Error('Benachrichtigungen sind für diese App nicht erlaubt (iOS-Einstellungen → Mitteilungen).')
    const sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64ToBytes(vapid) })
    await subscribePush({ data: sub.toJSON() })
    setOn(true)
  }
  return (
    <>
      <h2>Erinnerungen</h2>
      <p className="muted small">30 Minuten vor dem nächsten Nickerchen und der Schlafenszeit, an beide Eltern.</p>
      {!supported ? (
        <p className="muted small">Auf dem iPhone geht das nur aus der installierten App: in Safari Teilen → „Zum Home-Bildschirm“, dann hier aktivieren.</p>
      ) : (
        <div className="actions" style={{ justifyContent: 'flex-start' }}>
          <button className="ghost" disabled={busy} onClick={() => run(enable)}>{on ? 'Aktiviert' : 'Auf diesem Gerät aktivieren'}</button>
          <button className="quiet" disabled={busy} onClick={() => run(() => testPush())}>Test senden</button>
        </div>
      )}
      {error && <p className="error">{error}</p>}
    </>
  )
}

function Widget({ tokens }: { tokens: { id: string; label: string; username: string }[] }) {
  const { run, error, busy } = useAction()
  const [label, setLabel] = useState('')
  const [fresh, setFresh] = useState<string | null>(null)
  return (
    <>
      <h2>iPhone-Widget</h2>
      <p className="muted small">Erzeuge einen Schlüssel und füge ihn zusammen mit der Adresse dieser Seite in der Schlummer-iOS-App ein.</p>
      <ul className="list">
        {tokens.map((t) => (
          <li key={t.id}><div><span className="grow">{t.label} <span className="muted small">({t.username})</span></span>
            <button className="quiet" disabled={busy} onClick={() => run(() => revokeApiToken({ data: { id: t.id } }))}>Widerrufen</button></div></li>
        ))}
      </ul>
      <form onSubmit={(e) => { e.preventDefault(); run(async () => setFresh(await createApiToken({ data: { label } })), () => setLabel('')) }}>
        <label htmlFor="tl">Bezeichnung, z. B. „iPhone Anna“</label>
        <div style={{ display: 'flex', gap: '0.5rem' }}>
          <input id="tl" value={label} onChange={(e) => setLabel(e.target.value)} />
          <button disabled={busy || !label.trim()}>Erzeugen</button>
        </div>
      </form>
      {fresh && (
        <>
          <p className="ok">Schlüssel erzeugt. Er wird nur jetzt angezeigt:</p>
          <p className="token">{fresh}</p>
          <p className="muted small">Server-Adresse: {location.origin}</p>
        </>
      )}
      {error && <p className="error">{error}</p>}
    </>
  )
}

function Password() {
  const { run, error, busy } = useAction()
  const [f, setF] = useState({ old: '', password: '' })
  const [done, setDone] = useState(false)
  return (
    <form onSubmit={(e) => { e.preventDefault(); setDone(false); run(() => changePassword({ data: f }), () => { setF({ old: '', password: '' }); setDone(true) }) }}>
      <h2>Passwort ändern</h2>
      <div className="row2">
        <div><label htmlFor="po">Aktuell</label><input id="po" type="password" autoComplete="current-password" value={f.old} onChange={(e) => setF({ ...f, old: e.target.value })} /></div>
        <div><label htmlFor="pn">Neu</label><input id="pn" type="password" autoComplete="new-password" value={f.password} onChange={(e) => setF({ ...f, password: e.target.value })} /></div>
      </div>
      {error && <p className="error">{error}</p>}
      {done && <p className="ok">Passwort geändert.</p>}
      <div className="actions" style={{ justifyContent: 'flex-start' }}><button className="ghost" disabled={busy}>Passwort ändern</button></div>
    </form>
  )
}
