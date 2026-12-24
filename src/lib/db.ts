import { DatabaseSync } from 'node:sqlite'
import { COLUMNS, checkHeader, flagAll, parseCsv, toCsv, validateRow, type Row } from './csv.ts'

const csvCols = COLUMNS.map((c) => `"${c}"`).join(', ')
const csvColDefs = COLUMNS.filter((c) => !['start', 'end', 'category'].includes(c))
  .map((c) => `"${c}" TEXT NOT NULL DEFAULT ''`)
  .join(',\n    ')

// Append only. Index + 1 is PRAGMA user_version.
const MIGRATIONS = [
  `CREATE TABLE households (id INTEGER PRIMARY KEY, name TEXT NOT NULL, created_at TEXT NOT NULL);
  CREATE TABLE users (id INTEGER PRIMARY KEY, household_id INTEGER NOT NULL REFERENCES households(id),
    username TEXT NOT NULL UNIQUE, pw_hash TEXT NOT NULL, created_at TEXT NOT NULL);
  CREATE TABLE tokens (hash TEXT PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    kind TEXT NOT NULL CHECK (kind IN ('session','api')), label TEXT NOT NULL DEFAULT '', expires_at INTEGER);
  CREATE TABLE children (id INTEGER PRIMARY KEY, household_id INTEGER NOT NULL REFERENCES households(id),
    name TEXT NOT NULL, created_at TEXT NOT NULL);
  CREATE TABLE entries (
    id INTEGER PRIMARY KEY,
    child_id INTEGER NOT NULL REFERENCES children(id) ON DELETE CASCADE,
    "start" TEXT NOT NULL,
    "end" TEXT,
    "category" TEXT NOT NULL CHECK ("category" IN ('NAP','WOKE_UP','BED_TIME','NIGHT_WAKING','NURSING')),
    ${csvColDefs},
    start_ms INTEGER GENERATED ALWAYS AS (CAST(unixepoch("start",'subsec') * 1000 AS INTEGER)) STORED,
    end_ms INTEGER GENERATED ALWAYS AS (CAST(unixepoch("end",'subsec') * 1000 AS INTEGER)) STORED,
    UNIQUE (child_id, start_ms, "category"));
  CREATE UNIQUE INDEX one_running ON entries(child_id) WHERE "end" IS NULL;
  CREATE INDEX entries_child_start ON entries(child_id, start_ms);
  CREATE TABLE push_subs (id INTEGER PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    endpoint TEXT NOT NULL UNIQUE, p256dh TEXT NOT NULL, auth TEXT NOT NULL);
  CREATE TABLE push_sent (child_id INTEGER NOT NULL, kind TEXT NOT NULL, day TEXT NOT NULL, PRIMARY KEY (child_id, kind, day));
  CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);`,
]

export type Db = DatabaseSync

export function openDb(file: string): Db {
  const db = new DatabaseSync(file)
  db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000;')
  const v = (db.prepare('PRAGMA user_version').get() as { user_version: number }).user_version
  for (let i = v; i < MIGRATIONS.length; i++) tx(db, () => db.exec(`${MIGRATIONS[i]}\nPRAGMA user_version = ${i + 1};`))
  return db
}

export function tx<T>(db: Db, fn: () => T): T {
  db.exec('BEGIN IMMEDIATE')
  try { const r = fn(); db.exec('COMMIT'); return r } catch (e) { db.exec('ROLLBACK'); throw e }
}

export type ImportReport = {
  imported: number
  skipped: number
  invalid: { line: number; error: string }[]
  warnings: { line: number; start: string; category: string; warning: string }[]
}

/** Imports a CSV export. Dedupe on (child, start instant, category). All or nothing. */
export function importCsv(db: Db, childId: number, text: string): ImportReport {
  const [header, ...lines] = parseCsv(text)
  const headerError = checkHeader(header)
  if (headerError) throw new Error(headerError)
  const report: ImportReport = { imported: 0, skipped: 0, invalid: [], warnings: [] }
  const valid: { row: Row; line: number }[] = []
  lines.forEach((f, i) => {
    if (f.length === 1 && f[0] === '') return // blank line
    const v = validateRow(f)
    if ('error' in v) report.invalid.push({ line: i + 2, error: v.error })
    else valid.push({ row: v.row, line: i + 2 })
  })
  const ins = db.prepare(`INSERT INTO entries (child_id, ${csvCols}) VALUES (?, ${COLUMNS.map(() => '?').join(', ')})
    ON CONFLICT (child_id, start_ms, "category") DO NOTHING`)
  tx(db, () => {
    for (const { row } of valid) {
      if (ins.run(childId, ...COLUMNS.map((c) => row[c])).changes) report.imported++
      else report.skipped++
    }
  })
  const flags = flagAll(valid.map((v) => v.row))
  for (const { row, line } of valid) {
    const w = flags.get(row)
    if (w) report.warnings.push({ line, start: row.start, category: row.category, warning: w })
  }
  return report
}

/** Same columns, order and line format as the source export. Running timers (no end) are left out. */
export function exportCsv(db: Db, childId: number): string {
  const rows = db.prepare(`SELECT ${csvCols} FROM entries WHERE child_id = ? AND "end" IS NOT NULL ORDER BY "start", id`)
    .all(childId) as Row[]
  return toCsv([COLUMNS, ...rows.map((r) => COLUMNS.map((c) => r[c]))])
}
