import { COLUMNS, isLocalTs, ms, validateRow, type Category, type Row } from '../lib/csv.ts'
import type { Db } from '../lib/db.ts'
import { predict } from '../lib/predict.ts'

export type Entry = Row & { id: number; end: string | null; start_ms: number; end_ms: number | null }
export type EntryInput = { id?: number; category: Category; start: string; end: string | null; fields?: Partial<Row> }

const TIMED: Category[] = ['NAP', 'NIGHT_WAKING', 'NURSING']
const DAY = 24 * 3600_000

export function entriesBetween(db: Db, childId: number, from: number, to: number): Entry[] {
  return (db.prepare(`SELECT * FROM entries WHERE child_id = ? AND start_ms >= ? AND start_ms < ? ORDER BY start_ms`)
    .all(childId, from, to) as Entry[]).map((e) => ({ ...e }))
}

export const runningEntry = (db: Db, childId: number) =>
  (db.prepare(`SELECT * FROM entries WHERE child_id = ? AND "end" IS NULL`).get(childId) as Entry | undefined) ?? null

export function predictionFor(db: Db, childId: number, now = Date.now()) {
  // A year of history: the "Schätzung" fallback needs days older than the 28-day window.
  return predict(entriesBetween(db, childId, now - 400 * DAY, now + 1), now)
}

function friendly(e: unknown): never {
  const msg = e instanceof Error ? e.message : String(e)
  if (msg.includes('entries.start_ms')) throw new Error('Es gibt schon einen Eintrag dieser Art mit derselben Startzeit')
  if (msg.includes('UNIQUE')) throw new Error('Es läuft bereits ein Timer')
  throw e
}

/** Create or update an entry. Validated with exactly the CSV import rules. */
export function saveEntry(db: Db, childId: number, input: EntryInput): number {
  const old = input.id
    ? (db.prepare('SELECT * FROM entries WHERE id = ? AND child_id = ?').get(input.id, childId) as Entry | undefined)
    : undefined
  if (input.id && !old) throw new Error('Eintrag nicht gefunden')
  const nowUtc = new Date().toISOString()
  const pointEvent = input.category === 'WOKE_UP' || (input.category === 'BED_TIME' && !input.end)
  const end = pointEvent ? input.start : input.end
  if (end === null && !TIMED.includes(input.category)) throw new Error('Ende fehlt')
  const row: Row = {
    ...(Object.fromEntries(COLUMNS.map((c) => [c, ''])) as Row),
    ...(old ? Object.fromEntries(COLUMNS.map((c) => [c, old[c] ?? ''])) : {}),
    ...input.fields,
    category: input.category,
    start: input.start,
    end: end ?? input.start, // validated as zero-length while a timer runs
    createdAt: old?.createdAt ?? nowUtc,
    updatedAt: old ? nowUtc : '',
  }
  const v = validateRow(COLUMNS.map((c) => row[c]))
  if ('error' in v) throw new Error(v.error)
  const values = COLUMNS.map((c) => (c === 'end' && end === null ? null : row[c]))
  try {
    if (old) {
      db.prepare(`UPDATE entries SET ${COLUMNS.map((c) => `"${c}" = ?`).join(', ')} WHERE id = ? AND child_id = ?`)
        .run(...values, old.id, childId)
      return old.id
    }
    return Number(db.prepare(`INSERT INTO entries (child_id, ${COLUMNS.map((c) => `"${c}"`).join(', ')})
      VALUES (?, ${COLUMNS.map(() => '?').join(', ')})`).run(childId, ...values).lastInsertRowid)
  } catch (e) { friendly(e) }
}

export function stopRunning(db: Db, childId: number, endTs: string) {
  const r = runningEntry(db, childId)
  if (!r) throw new Error('Kein Timer läuft')
  if (!isLocalTs(endTs) || ms(endTs) < r.start_ms) throw new Error('Ende liegt vor Start')
  // Like the source app: createdAt of a timed entry is when it was finished.
  db.prepare(`UPDATE entries SET "end" = ?, "createdAt" = ? WHERE id = ?`).run(endTs, new Date().toISOString(), r.id)
}

export const deleteEntry = (db: Db, childId: number, id: number) =>
  db.prepare('DELETE FROM entries WHERE id = ? AND child_id = ?').run(id, childId)
