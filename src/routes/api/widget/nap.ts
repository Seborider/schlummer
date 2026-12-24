import { createFileRoute } from '@tanstack/react-router'
import { isLocalTs, ms } from '../../../lib/csv.ts'
import { apiUser } from '../../../server/auth.server.ts'
import { getDb } from '../../../server/db.server.ts'
import { runningEntry, saveEntry, stopRunning } from '../../../server/entries.server.ts'

/** POST {action: 'start'|'stop', at: '2026-12-24T13:05:00.000+01:00'} — the device sends its own local time + offset. */
export const Route = createFileRoute('/api/widget/nap')({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const u = apiUser(request)
        if (!u) return new Response('Unauthorized', { status: 401 })
        const body = (await request.json().catch(() => ({}))) as { action?: string; at?: string }
        if (typeof body.at !== 'string' || !isLocalTs(body.at) || Math.abs(ms(body.at) - Date.now()) > 5 * 60_000)
          return Response.json({ error: 'at fehlt oder weicht mehr als 5 Minuten ab' }, { status: 400 })
        const db = getDb()
        try {
          if (body.action === 'start') saveEntry(db, u.child_id, { category: 'NAP', start: body.at, end: null })
          else if (body.action === 'stop') {
            if (runningEntry(db, u.child_id)?.category !== 'NAP') throw new Error('Kein Nickerchen läuft')
            stopRunning(db, u.child_id, body.at)
          } else return Response.json({ error: 'action muss start oder stop sein' }, { status: 400 })
        } catch (e) {
          return Response.json({ error: (e as Error).message }, { status: 409 })
        }
        return Response.json({ ok: true })
      },
    },
  },
})
