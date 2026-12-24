import { mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { openDb, type Db } from '../lib/db.ts'
import { startScheduler } from './push.server.ts'

let db: Db | undefined

export function getDb(): Db {
  if (!db) {
    const dir = process.env.DATA_DIR ?? 'data'
    mkdirSync(dir, { recursive: true })
    db = openDb(join(dir, 'schlummer.db'))
    startScheduler(db)
  }
  return db
}
