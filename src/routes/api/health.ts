import { createFileRoute } from '@tanstack/react-router'
import { version } from '../../../package.json'
import { getDb } from '../../server/db.server.ts'

export const Route = createFileRoute('/api/health')({
  server: {
    handlers: {
      GET: () => {
        getDb().prepare('SELECT 1').get() // also starts the push scheduler after a restart
        return Response.json({ ok: true, version })
      },
    },
  },
})
