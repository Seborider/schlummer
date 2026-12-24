import { Link, Outlet, createFileRoute, redirect, useRouter } from '@tanstack/react-router'
import { useEffect, useState } from 'react'
import { ChartIcon, GearIcon, HomeIcon, ListIcon, PlusIcon } from '../components/icons.tsx'
import { showToast, useToast } from '../components/useAction.ts'
import { getSession } from '../fns.ts'

export const Route = createFileRoute('/_app')({
  beforeLoad: async () => {
    const s = await getSession()
    if (s.needsSetup) throw redirect({ to: '/setup' })
    if (!s.username) throw redirect({ to: '/login' })
  },
  component: () => (
    <>
      <main><Outlet /></main>
      <ToastBar />
      <nav className="tabbar" aria-label="Hauptnavigation">
        <Link to="/" activeOptions={{ exact: true }}><HomeIcon /><span className="sr">Heute</span></Link>
        <Link to="/verlauf" search={{ tage: 7 }}><ListIcon /><span className="sr">Verlauf</span></Link>
        <Link to="/eintrag" search={{}} className="plus"><PlusIcon /><span className="sr">Eintrag hinzufügen</span></Link>
        <Link to="/statistik" search={{ tage: 30 }}><ChartIcon /><span className="sr">Statistik</span></Link>
        <Link to="/einstellungen"><GearIcon /><span className="sr">Einstellungen</span></Link>
      </nav>
    </>
  ),
})

function ToastBar() {
  const t = useToast()
  const router = useRouter()
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    if (!t) return
    const h = setTimeout(() => showToast(null), 5000)
    return () => clearTimeout(h)
  }, [t])
  async function undo(fn: () => Promise<unknown>) {
    setBusy(true)
    try {
      await fn()
      await router.invalidate()
      showToast({ text: 'Gespeichert' })
    } catch (e) {
      showToast({ text: e instanceof Error ? e.message : String(e), error: true })
    } finally {
      setBusy(false)
    }
  }
  return (
    <div className="toast-slot" role="status" aria-live="polite">
      {t && (
        <div className={t.error ? 'toast error' : 'toast'} key={t.id}>
          <span>{t.text}</span>
          {t.undo && <button className="ghost" disabled={busy} onClick={() => undo(t.undo!)}>Rückgängig</button>}
        </div>
      )}
    </div>
  )
}
