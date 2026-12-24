import { createFileRoute, useNavigate } from '@tanstack/react-router'
import { useState } from 'react'
import { useAction } from '../components/useAction.ts'
import { login } from '../fns.ts'

export const Route = createFileRoute('/login')({ component: Login })

function Login() {
  const nav = useNavigate()
  const { run, error, busy } = useAction()
  const [f, setF] = useState({ username: '', password: '' })
  return (
    <main>
      <h1 className="center" style={{ marginTop: '18vh' }}>Schlummer</h1>
      <form onSubmit={(e) => { e.preventDefault(); run(() => login({ data: f }), () => nav({ to: '/' })) }}>
        <label htmlFor="u">Benutzername</label>
        <input id="u" autoComplete="username" autoCapitalize="none" value={f.username} onChange={(e) => setF({ ...f, username: e.target.value })} />
        <label htmlFor="p">Passwort</label>
        <input id="p" type="password" autoComplete="current-password" value={f.password} onChange={(e) => setF({ ...f, password: e.target.value })} />
        {error && <p className="error" role="alert">{error}</p>}
        <div className="actions" style={{ marginTop: '1.5rem' }}><button disabled={busy}>Anmelden</button></div>
      </form>
    </main>
  )
}
