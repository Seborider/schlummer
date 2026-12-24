// CSV export of every child from the command line (used by the nightly backup).
// Usage: DATA_DIR=/var/lib/schlummer node scripts/export.ts <out-dir>
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { exportCsv, openDb } from '../src/lib/db.ts'

const out = process.argv[2] ?? 'export'
const db = openDb(join(process.env.DATA_DIR ?? 'data', 'schlummer.db'))
mkdirSync(out, { recursive: true })
for (const c of db.prepare('SELECT id, name FROM children').all() as { id: number; name: string }[]) {
  writeFileSync(join(out, `${c.id}-${c.name.replace(/[^\p{L}\p{N}_-]/gu, '_')}.csv`), exportCsv(db, c.id))
}
