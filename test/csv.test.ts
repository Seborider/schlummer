import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { COLUMNS, formatLocal, isLocalTs, parseCsv, toCsv } from '../src/lib/csv.ts'
import { exportCsv, importCsv, openDb } from '../src/lib/db.ts'
import { fixturePath, newChild } from './helpers.ts'

const fixture = readFileSync(fixturePath, 'utf8')
const sha = (s: string) => createHash('sha256').update(s).digest('hex')

test('real file: import, re-import, byte-identical export', () => {
  const db = openDb(':memory:')
  const child = newChild(db)
  const r1 = importCsv(db, child, fixture)
  assert.equal(r1.imported, 3052)
  assert.equal(r1.skipped, 0)
  assert.deepEqual(r1.invalid, [])
  const r2 = importCsv(db, child, fixture)
  assert.deepEqual([r2.imported, r2.skipped, r2.invalid.length], [0, 3052, 0])
  assert.equal(sha(exportCsv(db, child)), sha(fixture))
})

test('real file: plausibility warnings are exactly the known anomalies', () => {
  const db = openDb(':memory:')
  const { warnings } = importCsv(db, newChild(db), fixture)
  const byKind = (k: string) => warnings.filter((w) => w.warning.includes(k)).map((w) => `${w.category} ${w.start}`)
  assert.deepEqual(byKind('Aufwachen um'), [
    'WOKE_UP 2025-05-27T18:58:12.763-07:00',
    'WOKE_UP 2025-06-07T21:14:45.000+02:00',
  ])
  assert.deepEqual(byKind('Schlafenszeit um'), [
    'BED_TIME 2025-02-01T00:50:00.000+01:00',
    'BED_TIME 2025-02-03T00:57:00.000+01:00',
  ])
  assert.deepEqual(byKind('überschneidet'), [
    'NAP 2025-09-07T10:43:20.394+02:00',
  ])
  assert.deepEqual(byKind('länger als 5 h'), ['NAP 2025-02-06T15:57:15.000+01:00'])
})

test('invalid rows are reported with line and reason, valid ones still imported', () => {
  const db = openDb(':memory:')
  const child = newChild(db)
  const ok = '2025-01-31T08:00:00.000+01:00,2025-01-31T09:00:00.000+01:00,NAP' + ','.repeat(21) + '2025-01-31T09:00:00.000Z,'
  const bad = [
    ok.replace(',NAP,', ',SNACK,'), // category
    ok.replace('2025-01-31T08:00:00.000+01:00', '2025-02-30T08:00:00.000+01:00'), // impossible date
    ok.replace('2025-01-31T08:00:00.000+01:00', '2025-01-31T08:00:00+01:00'), // no millis
    ok.replace('2025-01-31T09:00:00.000+01:00', '2025-01-31T07:00:00.000+01:00'), // end < start
    ok.slice(0, -1), // 24 fields
    ok.replace(/^(([^,]*,){18})/, '$1abc'), // pausedMinutes not a number
  ]
  const r = importCsv(db, child, toCsv([COLUMNS, parseCsv(ok)[0], ...bad.map((b) => parseCsv(b)[0])]))
  assert.equal(r.imported, 1)
  assert.deepEqual(r.invalid.map((i) => i.line), [3, 4, 5, 6, 7, 8])
  assert.match(r.invalid[0].error, /Kategorie/)
  assert.match(r.invalid[1].error, /Start/)
  assert.match(r.invalid[3].error, /vor Start/)
  assert.match(r.invalid[4].error, /24 statt 25/)
  assert.match(r.invalid[5].error, /pausedMinutes/)
})

test('real file: odd numeric values survive verbatim', () => {
  const db = openDb(':memory:')
  importCsv(db, newChild(db), fixture)
  const v = db.prepare(`SELECT "breastLeftSeconds" l, "breastRightSeconds" r FROM entries WHERE "start" IN (?, ?) ORDER BY "start"`)
    .all('2025-02-01T04:03:51.000+01:00', '2025-03-10T10:22:33.000+01:00')
  assert.deepEqual(v.map((x) => ({ ...x })), [{ l: '1608.507', r: '2120' }, { l: '1382', r: "'-1" }])
})

test('wrong header rejects the whole file', () => {
  const db = openDb(':memory:')
  assert.throws(() => importCsv(db, newChild(db), 'start,end\r\n'), /Kopfzeile/)
})

test('quoted fields and LF/BOM input round-trip', () => {
  const rows = [['a,b', 'x"y', ''], ['1', '2', '3']]
  assert.deepEqual(parseCsv('﻿' + toCsv(rows).replaceAll('\r\n', '\n') + '\n'), rows)
})

test('formatLocal matches the CSV format incl. negative offsets', () => {
  const s = '2025-04-29T15:18:00.123-07:00'
  assert.equal(formatLocal(Date.parse(s), -420), s)
  assert.ok(isLocalTs(s))
})

test('day navigation: calendar arithmetic and labels', async () => {
  const { addDays, shortDay } = await import('../src/lib/time.ts')
  assert.equal(addDays('2026-12-31', 1), '2027-01-01')
  assert.equal(addDays('2026-03-01', -1), '2026-02-28')
  assert.equal(addDays('2026-03-29', 1), '2026-03-30') // DST switch in Europe
  assert.equal(shortDay('2026-12-24', '2026-12-24'), 'Heute')
  assert.equal(shortDay('2026-12-23', '2026-12-24'), 'Gestern')
  assert.equal(shortDay('2026-12-22', '2026-12-24'), 'Di., 22.12.')
})

test('24h dial: a nap at 10:00 sits at 10 on the clock, also on DST days', async () => {
  const { clockAngle } = await import('../src/lib/time.ts')
  const at = (s: string) => new Date(s).getTime() // device-local wall time
  for (const day of ['2026-12-24', '2026-03-29', '2026-10-25']) {
    const m = at(`${day}T00:00`)
    assert.equal(clockAngle(at(`${day}T12:00`), m), 0)
    assert.equal(clockAngle(at(`${day}T06:00`), m), -90)
    assert.equal(clockAngle(at(`${day}T10:00`), m), -30)
    assert.equal(clockAngle(at(`${day}T21:00`), m), 135)
  }
  assert.equal(clockAngle(at('2026-12-25T02:00'), at('2026-12-24T00:00')), 210) // the night after continues past 180°
})

test('greeting follows the time of day', async () => {
  const { greeting } = await import('../src/lib/time.ts')
  assert.deepEqual([4, 5, 10, 11, 16, 17, 21, 22, 0].map(greeting),
    ['Gute Nacht', 'Guten Morgen', 'Guten Morgen', 'Guten Tag', 'Guten Tag', 'Guten Abend', 'Guten Abend', 'Gute Nacht', 'Gute Nacht'])
})
