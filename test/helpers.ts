import { readdirSync } from 'node:fs'
import { join } from 'node:path'
import type { Db } from '../src/lib/db.ts'

const root = join(import.meta.dirname, '..')
// The real export lives in the repo root (git-ignored: it is private family data).
export const fixturePath =
  process.env.NAPPER_FIXTURE ?? join(root, readdirSync(root).find((f) => /^logs-.*\.csv$/.test(f)) ?? 'missing-fixture.csv')

export function newChild(db: Db): number {
  const now = new Date().toISOString()
  const h = db.prepare('INSERT INTO households (name, created_at) VALUES (?, ?)').run('Test', now).lastInsertRowid
  return Number(db.prepare('INSERT INTO children (household_id, name, created_at) VALUES (?, ?, ?)').run(h, 'Kind', now).lastInsertRowid)
}
