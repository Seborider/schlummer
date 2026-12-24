import { createFileRoute } from '@tanstack/react-router'
import { exportCsv } from '../../lib/db.ts'
import { currentUser } from '../../server/auth.server.ts'
import { getDb } from '../../server/db.server.ts'

export const Route = createFileRoute('/api/export.csv')({
  server: {
    handlers: {
      GET: () => {
        const u = currentUser()
        if (!u?.child_id) return new Response('Nicht angemeldet', { status: 401 })
        const db = getDb()
        const range = db.prepare('SELECT min("start") a, max("start") b FROM entries WHERE child_id = ?').get(u.child_id) as { a: string | null; b: string | null }
        const name = range.a ? `logs-${range.a.slice(0, 10)}-${range.b!.slice(0, 10)}.csv` : 'logs.csv'
        return new Response(exportCsv(db, u.child_id), {
          headers: { 'content-type': 'text/csv; charset=utf-8', 'content-disposition': `attachment; filename="${name}"` },
        })
      },
    },
  },
})
