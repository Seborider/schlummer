import { test } from 'node:test'
import assert from 'node:assert/strict'
import { predict } from '../src/lib/predict.ts'
import { run } from '../scripts/backtest.ts'

const mae = (v: number[]) => v.reduce((a, b) => a + b, 0) / v.length

test('backtest gate: beats "same as yesterday" in the 1-nap regime', () => {
  const { model, base } = run(undefined, () => true)
  for (const k of ['1. Nickerchen (1 N.)', 'Bett, morgens (1 N.)', 'Bett, nach letztem N. (1 N.)']) {
    assert.ok(mae(model[k]) < mae(base[k]), `${k}: ${mae(model[k]).toFixed(1)} vs baseline ${mae(base[k]).toFixed(1)}`)
  }
})

// Synthetic: 14 identical days, wake 06:30, nap 12:00-13:30, bed 19:00.
const days = Array.from({ length: 14 }, (_, i) => {
  const d = `2026-03-${String(i + 1).padStart(2, '0')}`
  return [
    { start: `${d}T06:30:00.000+01:00`, end: `${d}T06:30:00.000+01:00`, category: 'WOKE_UP' },
    { start: `${d}T12:00:00.000+01:00`, end: `${d}T13:30:00.000+01:00`, category: 'NAP' },
    { start: `${d}T19:00:00.000+01:00`, end: `${d}T19:00:00.000+01:00`, category: 'BED_TIME' },
  ]
}).flat()
const t = (s: string) => Date.parse(`2026-03-15T${s}:00.000+01:00`)
const fmt = (x: number) => new Date(x + 3600_000).toISOString().slice(11, 16)

test('steady day: next nap and bedtime follow the wake windows', () => {
  const p = predict([...days, { start: '2026-03-15T06:30:00.000+01:00', end: '2026-03-15T06:30:00.000+01:00', category: 'WOKE_UP' }], t('07:00'))
  assert.equal(p.state, 'day')
  assert.equal(p.regime, 1)
  assert.deepEqual(p.next.map((n) => [n.kind, fmt(n.at)]), [['NAP', '12:00'], ['BED_TIME', '19:00']])
})

test('woke up later: windows shift, running nap and night state', () => {
  const wake = { start: '2026-03-15T07:30:00.000+01:00', end: '2026-03-15T07:30:00.000+01:00', category: 'WOKE_UP' }
  assert.equal(fmt(predict([...days, wake], t('08:00')).next[0].at), '13:00')
  const nap = { start: '2026-03-15T12:30:00.000+01:00', end: null, category: 'NAP' }
  const p = predict([...days, wake, nap], t('12:45'))
  assert.equal(p.state, 'nap')
  assert.deepEqual(p.next.map((n) => n.kind), ['BED_TIME'])
  assert.equal(fmt(p.napEnd!), '14:00') // typical 1h 30m
  assert.equal(predict([...days, wake, nap], t('14:20')).napEnd, t('14:20')) // overdue: never before now
  const bed = { start: '2026-03-15T19:10:00.000+01:00', end: '2026-03-15T19:10:00.000+01:00', category: 'BED_TIME' }
  assert.equal(predict([...days, wake, { ...nap, end: '2026-03-15T14:00:00.000+01:00' }, bed], t('20:00')).state, 'night')
})

const wakeAt = (hhmm: string, d = '2026-03-15') => ({ start: `${d}T${hhmm}:00.000+01:00`, end: `${d}T${hhmm}:00.000+01:00`, category: 'WOKE_UP' })

test('a wake-up logged today brings a learned nap suggestion', () => {
  const p = predict([...days, wakeAt('06:30')], t('06:35'))
  assert.equal(p.estimate, undefined)
  assert.equal(p.next[0].kind, 'NAP')
})

test('no wake-up today: estimate anchored at the typical wake-up', () => {
  const p = predict(days, t('09:00'))
  assert.equal(p.state, 'unknown')
  assert.equal(p.estimate, true)
  assert.equal(fmt(p.wakeAt!), '06:30')
  assert.deepEqual(p.next.map((n) => [n.kind, fmt(n.at)]), [['NAP', '12:00'], ['BED_TIME', '19:00']])
  assert.match(p.basis, /^Schätzung/)
  assert.equal(predict(days, t('21:00')).next.length, 0) // too late for an unlogged day
})

test('history older than 28 days only: estimate, not a learned prediction', () => {
  const later = Date.parse('2026-05-01T09:00:00.000+02:00')
  const wake = { start: '2026-05-01T06:30:00.000+02:00', end: '2026-05-01T06:30:00.000+02:00', category: 'WOKE_UP' }
  const p = predict([...days, wake], later)
  assert.equal(p.state, 'day')
  assert.equal(p.estimate, true)
  assert.equal(p.next[0].kind, 'NAP')
})

test('flagged wake-up (12:30) still starts the day, as an estimate', () => {
  const p = predict([...days, wakeAt('12:30')], t('12:45'))
  assert.equal(p.state, 'day')
  assert.equal(p.estimate, true)
  assert.ok(p.next.length > 0)
})

test('no history at all: nothing to suggest', () => {
  const p = predict([wakeAt('06:30')], t('07:00'))
  assert.equal(p.state, 'day') // the logged wake-up still counts: the ring shows it
  assert.equal(p.next.length, 0)
  assert.equal(predict([wakeAt('06:30'), { start: '2026-03-15T06:50:00.000+01:00', end: null, category: 'NAP' }], t('07:00')).state, 'nap')
  assert.equal(p.basis, 'Noch zu wenig Verlauf')
})
