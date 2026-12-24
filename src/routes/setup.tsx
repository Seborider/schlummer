import { createFileRoute, redirect, useNavigate } from '@tanstack/react-router'
import { useState } from 'react'
import { useAction } from '../components/useAction.ts'
import { getSession, setup } from '../fns.ts'

export const Route = createFileRoute('/setup')({
  beforeLoad: async () => { if (!(await getSession()).needsSetup) throw redirect({ to: '/' }) },
  component: Setup,
})

function Setup() {
  const nav = useNavigate()
  const { run, error, busy } = useAction()
  const [f, setF] = useState({ childName: '', username: '', password: '' })
  const field = (k: keyof typeof f, label: string, type = 'text', ac = 'off') => (
    <>
      <label htmlFor={k}>{label}</label>
      <input id={k} type={type} autoComplete={ac} autoCapitalize="none" value={f[k]} onChange={(e) => setF({ ...f, [k]: e.target.value })} />
    </>
  )
  return (
    <main>
      <h1 style={{ marginTop: '8vh' }}>Willkommen</h1>
      <p className="muted">Leg dein Kind und dein Konto an. Das zweite Elternteil fügst du danach in den Einstellungen hinzu.</p>
      <form onSubmit={(e) => { e.preventDefault(); run(() => setup({ data: f }), () => nav({ to: '/' })) }}>
        {field('childName', 'Name des Kindes')}
        {field('username', 'Dein Benutzername', 'text', 'username')}
        {field('password', 'Passwort (mindestens 8 Zeichen)', 'password', 'new-password')}
        {error && <p className="error" role="alert">{error}</p>}
        <div className="actions" style={{ marginTop: '1.5rem' }}><button disabled={busy}>Einrichten</button></div>
      </form>
    </main>
  )
}
