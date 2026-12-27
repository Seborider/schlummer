// All server functions of the app. Handlers run on the server only; every private one calls requireUser().
import { createServerFn } from '@tanstack/react-start'
import { getRequest } from '@tanstack/react-start/server'
import { CATEGORIES, COLUMNS, isLocalTs, type Category, type Row } from './lib/csv.ts'
import { importCsv } from './lib/db.ts'
import { clearSessionCookie, currentUser, hashPw, newToken, requireUser, setSessionCookie, throttle, verifyPw } from './server/auth.server.ts'
import { getDb } from './server/db.server.ts'
import { deleteEntry, entriesBetween, predictionFor, runningEntry, saveEntry, skipNap, stopRunning, type EntryInput } from './server/entries.server.ts'
import { saveSubscription, sendToHousehold, vapidPublicKey } from './server/push.server.ts'
import { statsFor } from './server/stats.server.ts'

const DAY = 24 * 3600_000

// --- input guards (trust boundary) ---
function str(v: unknown, name: string, max = 200): string {
  if (typeof v !== 'string' || !v.trim() || v.length > max) throw new Error(`${name} fehlt oder ist zu lang`)
  return v.trim()
}
function ts(v: unknown): string {
  if (typeof v !== 'string' || !isLocalTs(v)) throw new Error('Ungültige Zeitangabe')
  return v
}
const num = (v: unknown, name: string) => {
  if (typeof v !== 'number' || !Number.isFinite(v)) throw new Error(`${name} ungültig`)
  return v
}
const obj = (v: unknown) => (v && typeof v === 'object' ? (v as Record<string, unknown>) : {})
const cat = (v: unknown, allowed: readonly Category[] = CATEGORIES) => {
  if (!allowed.includes(v as Category)) throw new Error('Ungültige Kategorie')
  return v as Category
}

// --- auth / setup ---
export const getSession = createServerFn({ method: 'GET' }).handler(() => {
  const db = getDb()
  const needsSetup = !db.prepare('SELECT 1 FROM users LIMIT 1').get()
  const u = currentUser()
  return { needsSetup, username: u?.username ?? null }
})

export const setup = createServerFn({ method: 'POST' })
  .validator((d: unknown) => ({ username: str(obj(d).username, 'Benutzername', 50), password: str(obj(d).password, 'Passwort'), childName: str(obj(d).childName, 'Name des Kindes', 50) }))
  .handler(({ data }) => {
    const db = getDb()
    if (db.prepare('SELECT 1 FROM users LIMIT 1').get()) throw new Error('Bereits eingerichtet')
    if (data.password.length < 8) throw new Error('Passwort: mindestens 8 Zeichen')
    const now = new Date().toISOString()
    const h = db.prepare('INSERT INTO households (name, created_at) VALUES (?, ?)').run('Familie', now).lastInsertRowid
    const u = db.prepare('INSERT INTO users (household_id, username, pw_hash, created_at) VALUES (?, ?, ?, ?)').run(h, data.username, hashPw(data.password), now).lastInsertRowid
    db.prepare('INSERT INTO children (household_id, name, created_at) VALUES (?, ?, ?)').run(h, data.childName, now)
    setSessionCookie(newToken(db, Number(u), 'session'))
  })

export const login = createServerFn({ method: 'POST' })
  .validator((d: unknown) => ({ username: str(obj(d).username, 'Benutzername', 50), password: str(obj(d).password, 'Passwort') }))
  .handler(({ data }) => {
    throttle(data.username)
    const db = getDb()
    const u = db.prepare('SELECT id, pw_hash FROM users WHERE username = ?').get(data.username) as { id: number; pw_hash: string } | undefined
    // Always run scrypt so response time does not reveal whether the user exists.
    const ok = verifyPw(data.password, u?.pw_hash ?? 'scrypt$AAAAAAAAAAAAAAAAAAAAAA==$AA==')
    if (!u || !ok) throw new Error('Benutzername oder Passwort falsch')
    setSessionCookie(newToken(db, u.id, 'session'))
  })

export const logout = createServerFn({ method: 'POST' }).handler(() => clearSessionCookie())

// --- today ---
export const getHome = createServerFn({ method: 'GET' })
  .validator((d: unknown): { tag?: string } => {
    const tag = obj(d).tag
    if (tag === undefined) return {}
    if (typeof tag !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(tag) || Number.isNaN(Date.parse(tag))) throw new Error('Ungültiges Datum')
    // The device decides what "today" is; +1 day covers every timezone ahead of the server.
    if (Date.parse(tag) > Date.now() + DAY) throw new Error('Dieser Tag liegt in der Zukunft')
    return { tag }
  })
  .handler(({ data }) => {
    const u = requireUser()
    const db = getDb()
    const now = Date.now()
    // A past day: its wall-clock date in any timezone, plus the night after it (until the next wake-up).
    const from = data.tag ? Date.parse(data.tag) - 14 * 3600_000 : now - 36 * 3600_000
    const to = data.tag ? Math.min(now + 1, Date.parse(data.tag) + 2 * DAY + 14 * 3600_000) : now + 1
    const child = db.prepare('SELECT id, name FROM children WHERE id = ?').get(u.child_id) as { id: number; name: string }
    return {
      now,
      child: { ...child },
      running: runningEntry(db, u.child_id),
      recent: entriesBetween(db, u.child_id, from, to),
      prediction: predictionFor(db, u.child_id, now),
    }
  })

export const startTimer = createServerFn({ method: 'POST' })
  .validator((d: unknown) => ({ category: cat(obj(d).category, ['NAP', 'NIGHT_WAKING']), at: ts(obj(d).at) }))
  .handler(({ data }) => {
    const u = requireUser()
    saveEntry(getDb(), u.child_id, { category: data.category, start: data.at, end: null })
  })

export const stopTimer = createServerFn({ method: 'POST' })
  .validator((d: unknown) => ({ at: ts(obj(d).at) }))
  .handler(({ data }) => stopRunning(getDb(), requireUser().child_id, data.at))

export const logEvent = createServerFn({ method: 'POST' })
  .validator((d: unknown) => ({ category: cat(obj(d).category, ['WOKE_UP', 'BED_TIME']), at: ts(obj(d).at) }))
  .handler(({ data }) => {
    const u = requireUser()
    const db = getDb()
    // Morning wake-up ends a running night-waking timer.
    if (data.category === 'WOKE_UP' && runningEntry(db, u.child_id)?.category === 'NIGHT_WAKING') stopRunning(db, u.child_id, data.at)
    saveEntry(db, u.child_id, { category: data.category, start: data.at, end: null })
  })

export const skipNapFn = createServerFn({ method: 'POST' })
  .validator((d: unknown) => ({ slot: Math.min(20, Math.max(0, Math.trunc(num(obj(d).slot, 'slot')))), undo: obj(d).undo === true }))
  .handler(({ data }) => {
    const u = requireUser()
    skipNap(getDb(), u.child_id, data.slot, data.undo)
  })

// --- entries ---
export const getEntry = createServerFn({ method: 'GET' })
  .validator((d: unknown) => num(obj(d).id, 'id'))
  .handler(({ data }) => {
    const u = requireUser()
    const e = getDb().prepare('SELECT * FROM entries WHERE id = ? AND child_id = ?').get(data, u.child_id)
    if (!e) throw new Error('Eintrag nicht gefunden')
    return { ...(e as Row & { id: number; end: string | null }) }
  })

export const saveEntryFn = createServerFn({ method: 'POST' })
  .validator((d: unknown): EntryInput => {
    const o = obj(d)
    const fields: Partial<Row> = {}
    for (const [k, v] of Object.entries(obj(o.fields))) {
      if (!(COLUMNS as readonly string[]).includes(k) || ['start', 'end', 'category', 'createdAt', 'updatedAt'].includes(k)) continue
      if (typeof v !== 'string' || v.length > 500) throw new Error(`${k} ungültig`)
      fields[k as keyof Row] = v
    }
    return {
      id: o.id === undefined ? undefined : num(o.id, 'id'),
      category: cat(o.category),
      start: ts(o.start),
      end: o.end === null || o.end === '' || o.end === undefined ? null : ts(o.end),
      fields,
    }
  })
  .handler(({ data }) => saveEntry(getDb(), requireUser().child_id, data))

export const deleteEntryFn = createServerFn({ method: 'POST' })
  .validator((d: unknown) => num(obj(d).id, 'id'))
  .handler(({ data }) => { deleteEntry(getDb(), requireUser().child_id, data) })

export const listEntries = createServerFn({ method: 'GET' })
  .validator((d: unknown) => ({ before: num(obj(d).before, 'before'), days: Math.min(num(obj(d).days, 'days'), 400) }))
  .handler(({ data }) => {
    const u = requireUser()
    return entriesBetween(getDb(), u.child_id, data.before - data.days * DAY, data.before)
  })

export const getStats = createServerFn({ method: 'GET' })
  .validator((d: unknown) => Math.min(num(obj(d).days, 'days'), 365))
  .handler(({ data }) => statsFor(getDb(), requireUser().child_id, data))

// --- settings ---
export const getSettings = createServerFn({ method: 'GET' }).handler(() => {
  const u = requireUser()
  const db = getDb()
  return {
    me: u.username,
    child: { ...(db.prepare('SELECT id, name FROM children WHERE id = ?').get(u.child_id) as { id: number; name: string }) },
    parents: (db.prepare('SELECT username FROM users WHERE household_id = ? ORDER BY id').all(u.household_id) as { username: string }[]).map((p) => p.username),
    tokens: (db.prepare(`SELECT substr(t.hash, 1, 12) AS id, t.label, u.username FROM tokens t JOIN users u ON u.id = t.user_id
      WHERE t.kind = 'api' AND u.household_id = ?`).all(u.household_id) as { id: string; label: string; username: string }[]).map((t) => ({ ...t })),
    vapidPublicKey: vapidPublicKey(db),
    entryCount: (db.prepare('SELECT count(*) AS n FROM entries WHERE child_id = ?').get(u.child_id) as { n: number }).n,
  }
})

export const renameChild = createServerFn({ method: 'POST' })
  .validator((d: unknown) => str(obj(d).name, 'Name', 50))
  .handler(({ data }) => { getDb().prepare('UPDATE children SET name = ? WHERE id = ?').run(data, requireUser().child_id) })

export const addParent = createServerFn({ method: 'POST' })
  .validator((d: unknown) => ({ username: str(obj(d).username, 'Benutzername', 50), password: str(obj(d).password, 'Passwort') }))
  .handler(({ data }) => {
    const u = requireUser()
    if (data.password.length < 8) throw new Error('Passwort: mindestens 8 Zeichen')
    try {
      getDb().prepare('INSERT INTO users (household_id, username, pw_hash, created_at) VALUES (?, ?, ?, ?)')
        .run(u.household_id, data.username, hashPw(data.password), new Date().toISOString())
    } catch { throw new Error('Benutzername ist schon vergeben') }
  })

export const changePassword = createServerFn({ method: 'POST' })
  .validator((d: unknown) => ({ old: str(obj(d).old, 'Altes Passwort'), password: str(obj(d).password, 'Neues Passwort') }))
  .handler(({ data }) => {
    const u = requireUser()
    const db = getDb()
    const row = db.prepare('SELECT pw_hash FROM users WHERE id = ?').get(u.id) as { pw_hash: string }
    if (!verifyPw(data.old, row.pw_hash)) throw new Error('Altes Passwort falsch')
    if (data.password.length < 8) throw new Error('Passwort: mindestens 8 Zeichen')
    db.prepare('UPDATE users SET pw_hash = ? WHERE id = ?').run(hashPw(data.password), u.id)
  })

export const createApiToken = createServerFn({ method: 'POST' })
  .validator((d: unknown) => str(obj(d).label, 'Bezeichnung', 50))
  .handler(({ data }) => newToken(getDb(), requireUser().id, 'api', data))

export const revokeApiToken = createServerFn({ method: 'POST' })
  .validator((d: unknown) => str(obj(d).id, 'id', 12))
  .handler(({ data }) => {
    const u = requireUser()
    getDb().prepare(`DELETE FROM tokens WHERE kind = 'api' AND substr(hash, 1, 12) = ?
      AND user_id IN (SELECT id FROM users WHERE household_id = ?)`).run(data, u.household_id)
  })

export const importFn = createServerFn({ method: 'POST' })
  .validator((d: unknown) => str(obj(d).text, 'Datei', 20_000_000))
  .handler(({ data }) => importCsv(getDb(), requireUser().child_id, data))

export const subscribePush = createServerFn({ method: 'POST' })
  .validator((d: unknown) => {
    const o = obj(d), keys = obj(o.keys)
    const endpoint = str(o.endpoint, 'endpoint', 1000)
    if (!endpoint.startsWith('https://')) throw new Error('endpoint ungültig')
    return { endpoint, keys: { p256dh: str(keys.p256dh, 'p256dh', 200), auth: str(keys.auth, 'auth', 100) } }
  })
  .handler(({ data }) => {
    const u = requireUser()
    saveSubscription(getDb(), u.id, new URL(getRequest().headers.get('origin')!).origin, data)
  })

export const testPush = createServerFn({ method: 'POST' }).handler(async () => {
  const u = requireUser()
  await sendToHousehold(getDb(), u.household_id, 'Test', 'Benachrichtigungen funktionieren 🌙')
})

