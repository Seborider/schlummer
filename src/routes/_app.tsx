import { Link, Outlet, createFileRoute, redirect } from '@tanstack/react-router'
import { ChartIcon, GearIcon, HomeIcon, ListIcon, PlusIcon } from '../components/icons.tsx'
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
