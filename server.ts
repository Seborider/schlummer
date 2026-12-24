// Production entry: serves the built app with srvx. Run: node server.ts (after `vite build`).
import { serve } from 'srvx'
import { staticMiddleware } from 'srvx/static'
// @ts-expect-error built output, no types
import app from './dist/server/server.js'

const port = Number(process.env.PORT ?? 3000)
const hostname = process.env.HOST ?? '127.0.0.1'

serve({
  port,
  hostname,
  middleware: [staticMiddleware({ dir: new URL('./dist/client', import.meta.url).pathname })],
  fetch: (req) => app.fetch(req),
})

// Open the DB and start the push scheduler right away, not on the first visit.
setTimeout(() => fetch(`http://${hostname}:${port}/api/health`).catch((e) => console.error('warm-up failed', e)), 500)
