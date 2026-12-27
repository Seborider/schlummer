import { test } from 'node:test'
import assert from 'node:assert/strict'
import { formatLocal } from '../src/lib/csv.ts'
import { openDb } from '../src/lib/db.ts'
import { predictionFor, saveEntry, skipNap } from '../src/server/entries.server.ts'
import { tick } from '../src/server/push.server.ts'
import { newChild } from './helpers.ts'

const H = 3600_000
const ts = (ms: number) => formatLocal(ms, 60)

test('push: one notification ~30 min before the predicted nap and bedtime, never twice', async () => {
  const db = openDb(':memory:')
  const c = newChild(db)
  // 14 days: wake 06:30, nap 12:00–13:30, bed 19:00 (+01:00).
  const day0 = Date.parse('2026-03-01T00:00:00.000+01:00')
  for (let i = 0; i < 14; i++) {
    const d = day0 + i * 24 * H
    saveEntry(db, c, { category: 'WOKE_UP', start: ts(d + 6.5 * H), end: null })
    saveEntry(db, c, { category: 'NAP', start: ts(d + 12 * H), end: ts(d + 13.5 * H) })
    saveEntry(db, c, { category: 'BED_TIME', start: ts(d + 19 * H), end: null })
  }
  const today = day0 + 14 * 24 * H
  saveEntry(db, c, { category: 'WOKE_UP', start: ts(today + 6.5 * H), end: null })

  const sent: string[] = []
  const send = async (_db: unknown, _h: number, title: string, body: string) => { sent.push(`${title}: ${body}`) }
  await tick(db, today + 10 * H, send) // nap 2 h away
  assert.deepEqual(sent, [])
  await tick(db, today + 11.5 * H + 60_000, send) // 29 min before
  assert.deepEqual(sent, ['Bald Nickerchen: Nickerchen in ca. 29 Min (um 12:00)'])
  await tick(db, today + 11.5 * H + 120_000, send) // still in the window
  assert.equal(sent.length, 1)

  saveEntry(db, c, { category: 'NAP', start: ts(today + 12 * H), end: ts(today + 13.5 * H) })
  await tick(db, today + 18.5 * H + 60_000, send)
  assert.equal(sent.length, 2)
  assert.match(sent[1], /^Bald Schlafenszeit: Schlafenszeit in ca\. 29 Min \(um 19:00\)$/)
})

test('skip: a skipped nap leaves the suggestions and sends no push; undo brings it back', async () => {
  const db = openDb(':memory:')
  const c = newChild(db)
  const day0 = Date.parse('2026-03-01T00:00:00.000+01:00')
  for (let i = 0; i < 14; i++) {
    const d = day0 + i * 24 * H
    saveEntry(db, c, { category: 'WOKE_UP', start: ts(d + 6.5 * H), end: null })
    saveEntry(db, c, { category: 'NAP', start: ts(d + 12 * H), end: ts(d + 13.5 * H) })
    saveEntry(db, c, { category: 'BED_TIME', start: ts(d + 19 * H), end: null })
  }
  const today = day0 + 14 * 24 * H
  saveEntry(db, c, { category: 'WOKE_UP', start: ts(today + 6.5 * H), end: null })
  const now = today + 11.5 * H + 60_000
  const kinds = () => predictionFor(db, c, now).next.map((n) => n.kind)
  assert.deepEqual(kinds(), ['NAP', 'BED_TIME'])
  skipNap(db, c, 0, false, now)
  assert.deepEqual(kinds(), ['BED_TIME'])
  const sent: string[] = []
  await tick(db, now, async (_d, _h, title) => { sent.push(title) })
  assert.deepEqual(sent, [])
  skipNap(db, c, 0, true, now)
  assert.deepEqual(kinds(), ['NAP', 'BED_TIME'])
})
