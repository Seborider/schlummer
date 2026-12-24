import * as webpush from 'web-push'
import { formatLocal, offsetOf } from '../lib/csv.ts'
import type { Db } from '../lib/db.ts'
import { entriesBetween, predictionFor } from './entries.server.ts'

const LEAD_MS = 30 * 60_000

function setting(db: Db, key: string): string | undefined {
  return (db.prepare('SELECT value FROM settings WHERE key = ?').get(key) as { value: string } | undefined)?.value
}
const setSetting = (db: Db, key: string, value: string) =>
  db.prepare('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value').run(key, value)

export function vapidPublicKey(db: Db): string {
  let pub = setting(db, 'vapid_public')
  if (!pub) {
    const k = webpush.generateVAPIDKeys()
    setSetting(db, 'vapid_public', k.publicKey)
    setSetting(db, 'vapid_private', k.privateKey)
    pub = k.publicKey
  }
  return pub
}

export function saveSubscription(db: Db, userId: number, origin: string, sub: { endpoint: string; keys: { p256dh: string; auth: string } }) {
  // Apple rejects VAPID subjects like mailto:x@localhost; the app's own https origin is accepted.
  setSetting(db, 'vapid_subject', origin)
  db.prepare(`INSERT INTO push_subs (user_id, endpoint, p256dh, auth) VALUES (?, ?, ?, ?)
    ON CONFLICT (endpoint) DO UPDATE SET user_id = excluded.user_id, p256dh = excluded.p256dh, auth = excluded.auth`)
    .run(userId, sub.endpoint, sub.keys.p256dh, sub.keys.auth)
}

export async function sendToHousehold(db: Db, householdId: number, title: string, body: string) {
  const subs = db.prepare(`SELECT s.* FROM push_subs s JOIN users u ON u.id = s.user_id WHERE u.household_id = ?`)
    .all(householdId) as { id: number; endpoint: string; p256dh: string; auth: string }[]
  const opts = {
    vapidDetails: { subject: setting(db, 'vapid_subject') ?? 'https://localhost', publicKey: vapidPublicKey(db), privateKey: setting(db, 'vapid_private')! },
    TTL: 1800,
  }
  for (const s of subs) {
    try {
      await webpush.sendNotification({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, JSON.stringify({ title, body }), opts)
    } catch (e) {
      const code = (e as { statusCode?: number }).statusCode
      if (code === 404 || code === 410) db.prepare('DELETE FROM push_subs WHERE id = ?').run(s.id)
      else console.error('push failed', code, (e as Error).message)
    }
  }
}

/** One check: notify ~30 min before the next predicted nap or bedtime, once per event and day. */
export async function tick(db: Db, now = Date.now(), send = sendToHousehold) {
  const children = db.prepare('SELECT id, household_id FROM children').all() as { id: number; household_id: number }[]
  for (const c of children) {
    const p = predictionFor(db, c.id, now)
    const next = p.next[0]
    if (!next || next.at - now > LEAD_MS || next.at - now < 5 * 60_000) continue
    const recent = entriesBetween(db, c.id, now - 24 * 3600_000, now + 1)
    const wake = recent.findLast((e) => e.category === 'WOKE_UP')
    if (!wake) continue
    const napsToday = recent.filter((e) => e.category === 'NAP' && e.start_ms >= wake.start_ms).length
    const key = next.kind === 'NAP' ? `NAP${napsToday + 1}` : 'BED_TIME'
    const day = wake.start.slice(0, 10)
    if (!db.prepare('INSERT OR IGNORE INTO push_sent (child_id, kind, day) VALUES (?, ?, ?)').run(c.id, key, day).changes) continue
    const at = formatLocal(next.at, offsetOf(wake.start)).slice(11, 16)
    const mins = Math.round((next.at - now) / 60_000)
    await send(db, c.household_id, next.kind === 'NAP' ? 'Bald Nickerchen' : 'Bald Schlafenszeit',
      `${next.kind === 'NAP' ? 'Nickerchen' : 'Schlafenszeit'} in ca. ${mins} Min (um ${at})`)
  }
}

let started = false
export function startScheduler(db: Db) {
  if (started || process.env.NODE_ENV === 'test') return
  started = true
  setInterval(() => tick(db).catch((e) => console.error('push tick', e)), 60_000).unref()
}
