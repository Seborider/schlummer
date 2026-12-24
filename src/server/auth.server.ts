import { createHash, randomBytes, scryptSync, timingSafeEqual } from 'node:crypto'
import { deleteCookie, getCookie, getRequest, setCookie } from '@tanstack/react-start/server'
import type { Db } from '../lib/db.ts'
import { getDb } from './db.server.ts'

export type User = { id: number; username: string; household_id: number; child_id: number | null }

const SESSION_MS = 90 * 24 * 3600_000
const sha = (t: string) => createHash('sha256').update(t).digest('hex')

export function hashPw(pw: string): string {
  const salt = randomBytes(16)
  return `scrypt$${salt.toString('base64')}$${scryptSync(pw, salt, 64).toString('base64')}`
}

export function verifyPw(pw: string, stored: string): boolean {
  const [, salt, hash] = stored.split('$')
  const want = Buffer.from(hash ?? '', 'base64')
  const got = scryptSync(pw, Buffer.from(salt ?? '', 'base64'), 64)
  return want.length === got.length && timingSafeEqual(want, got)
}

export function newToken(db: Db, userId: number, kind: 'session' | 'api', label = ''): string {
  const t = randomBytes(32).toString('base64url')
  db.prepare('INSERT INTO tokens (hash, user_id, kind, label, expires_at) VALUES (?, ?, ?, ?, ?)')
    .run(sha(t), userId, kind, label, kind === 'session' ? Date.now() + SESSION_MS : null)
  return t
}

export function userFromToken(db: Db, token: string | undefined, kind: 'session' | 'api'): User | null {
  if (!token) return null
  const hash = sha(token)
  const u = db.prepare(`SELECT u.id, u.username, u.household_id,
      (SELECT id FROM children c WHERE c.household_id = u.household_id ORDER BY id LIMIT 1) AS child_id
    FROM tokens t JOIN users u ON u.id = t.user_id
    WHERE t.hash = ? AND t.kind = ? AND (t.expires_at IS NULL OR t.expires_at > ?)`).get(hash, kind, Date.now()) as User | undefined
  if (u && kind === 'session') db.prepare('UPDATE tokens SET expires_at = ? WHERE hash = ?').run(Date.now() + SESSION_MS, hash)
  return u ? { ...u } : null
}

export function setSessionCookie(token: string) {
  setCookie('sid', token, {
    httpOnly: true, sameSite: 'lax', path: '/', maxAge: SESSION_MS / 1000,
    secure: process.env.NODE_ENV === 'production',
  })
}

export const clearSessionCookie = () => {
  const t = getCookie('sid')
  if (t) getDb().prepare('DELETE FROM tokens WHERE hash = ?').run(sha(t))
  deleteCookie('sid', { path: '/' })
}

export const currentUser = () => userFromToken(getDb(), getCookie('sid'), 'session')

/** Session user for server functions. Mutations also get an Origin check (CSRF). */
export function requireUser(): User & { child_id: number } {
  const req = getRequest()
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    const origin = req.headers.get('origin')
    if (!origin || new URL(origin).host !== req.headers.get('host')) throw new Error('Ungültige Herkunft der Anfrage')
  }
  const u = currentUser()
  if (!u) throw new Error('Nicht angemeldet')
  if (u.child_id === null) throw new Error('Noch kein Kind angelegt')
  return u as User & { child_id: number }
}

/** Bearer token (iOS widget). */
export function apiUser(req: Request): (User & { child_id: number }) | null {
  const m = /^Bearer (.+)$/.exec(req.headers.get('authorization') ?? '')
  const u = userFromToken(getDb(), m?.[1], 'api')
  return u && u.child_id !== null ? (u as User & { child_id: number }) : null
}

// ponytail: in-memory login throttle, resets on restart; fine for two users.
const attempts = new Map<string, { n: number; until: number }>()
export function throttle(username: string) {
  const a = attempts.get(username)
  if (a && a.until > Date.now() && a.n >= 5) throw new Error('Zu viele Versuche, bitte eine Minute warten')
  if (!a || a.until <= Date.now()) attempts.set(username, { n: 1, until: Date.now() + 60_000 })
  else a.n++
}
