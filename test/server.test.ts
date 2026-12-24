import { test } from 'node:test'
import assert from 'node:assert/strict'
import { exportCsv, openDb } from '../src/lib/db.ts'
import { hashPw, newToken, userFromToken, verifyPw } from '../src/server/auth.server.ts'
import { deleteEntry, runningEntry, saveEntry, stopRunning } from '../src/server/entries.server.ts'
import { newChild } from './helpers.ts'

test('passwords: scrypt round-trip, wrong password rejected', () => {
  const h = hashPw('richtig-123')
  assert.ok(verifyPw('richtig-123', h))
  assert.ok(!verifyPw('falsch-123', h))
})

test('tokens resolve to the right household and child; api tokens are not sessions', () => {
  const db = openDb(':memory:')
  const childA = newChild(db), childB = newChild(db)
  const hh = (c: number) => (db.prepare('SELECT household_id h FROM children WHERE id = ?').get(c) as { h: number }).h
  const user = (h: number, name: string) => Number(db.prepare(`INSERT INTO users (household_id, username, pw_hash, created_at) VALUES (?, ?, 'x', '')`).run(h, name).lastInsertRowid)
  const a = user(hh(childA), 'a'), b = user(hh(childB), 'b')
  const sa = newToken(db, a, 'session'), api = newToken(db, b, 'api')
  assert.equal(userFromToken(db, sa, 'session')?.child_id, childA)
  assert.equal(userFromToken(db, api, 'api')?.child_id, childB)
  assert.equal(userFromToken(db, api, 'session'), null)
  assert.equal(userFromToken(db, 'nonsense', 'session'), null)
})

test('entries are scoped to their child: another household cannot edit or delete', () => {
  const db = openDb(':memory:')
  const a = newChild(db), b = newChild(db)
  const id = saveEntry(db, a, { category: 'NAP', start: '2026-12-24T12:00:00.000+01:00', end: '2026-12-24T13:30:00.000+01:00' })
  assert.throws(() => saveEntry(db, b, { id, category: 'NAP', start: '2026-12-24T12:00:00.000+01:00', end: null }), /nicht gefunden/)
  deleteEntry(db, b, id)
  assert.equal((db.prepare('SELECT count(*) n FROM entries').get() as { n: number }).n, 1)
})

test('timer: one running per child, stop writes CSV-exact end, export skips running', () => {
  const db = openDb(':memory:')
  const c = newChild(db)
  saveEntry(db, c, { category: 'NAP', start: '2026-12-24T12:00:00.000+01:00', end: null })
  assert.throws(() => saveEntry(db, c, { category: 'NIGHT_WAKING', start: '2026-12-24T12:05:00.000+01:00', end: null }), /läuft bereits/)
  assert.equal(exportCsv(db, c).split('\r\n').length, 1) // header only
  assert.throws(() => stopRunning(db, c, '2026-12-24T11:00:00.000+01:00'), /vor Start/)
  stopRunning(db, c, '2026-12-24T13:15:42.123+01:00')
  assert.equal(runningEntry(db, c), null)
  const line = exportCsv(db, c).split('\r\n')[1]
  assert.match(line, /^2026-12-24T12:00:00\.000\+01:00,2026-12-24T13:15:42\.123\+01:00,NAP,/)
})

test('point events: WOKE_UP end = start; duplicate start+category rejected', () => {
  const db = openDb(':memory:')
  const c = newChild(db)
  saveEntry(db, c, { category: 'WOKE_UP', start: '2026-12-24T06:30:00.000+01:00', end: null })
  assert.throws(() => saveEntry(db, c, { category: 'WOKE_UP', start: '2026-12-24T06:30:00.000+01:00', end: null }), /derselben Startzeit/)
  assert.match(exportCsv(db, c), /2026-12-24T06:30:00\.000\+01:00,2026-12-24T06:30:00\.000\+01:00,WOKE_UP/)
})
