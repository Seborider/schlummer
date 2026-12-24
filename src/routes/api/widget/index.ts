import { createFileRoute } from '@tanstack/react-router'
import { apiUser } from '../../../server/auth.server.ts'
import { getDb } from '../../../server/db.server.ts'
import { predictionFor, runningEntry } from '../../../server/entries.server.ts'

/** iOS widget: next nap/bedtime and whether a timer runs. Bearer token from Einstellungen. */
export const Route = createFileRoute('/api/widget/')({
  server: {
    handlers: {
      GET: ({ request }) => {
        const u = apiUser(request)
        if (!u) return new Response('Unauthorized', { status: 401 })
        const db = getDb()
        const child = db.prepare('SELECT name FROM children WHERE id = ?').get(u.child_id) as { name: string }
        const r = runningEntry(db, u.child_id)
        const p = predictionFor(db, u.child_id)
        return Response.json({
          child: child.name,
          state: p.state,
          running: r ? { category: r.category, start: r.start_ms } : null,
          next: p.next[0] ? { kind: p.next[0].kind, at: p.next[0].at, windowStart: p.next[0].windowStart, windowEnd: p.next[0].windowEnd } : null,
          generatedAt: Date.now(),
        })
      },
    },
  },
})
