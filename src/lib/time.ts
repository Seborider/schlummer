// Browser-side time helpers. Entries carry their own offset; new ones get the device's current offset.
import { formatLocal, offsetOf } from './csv.ts'

const deviceOffset = (at = Date.now()) => -new Date(at).getTimezoneOffset()
/** Stored-format timestamp for a moment, with the device offset at that moment. */
export const localTs = (ms: number) => formatLocal(ms, deviceOffset(ms))
export const nowTs = () => localTs(Date.now())
/** YYYY-MM-DD on this device. */
export const localDate = (ms = Date.now()) => localTs(ms).slice(0, 10)
/** Calendar arithmetic on YYYY-MM-DD, independent of the timezone. */
export function addDays(date: string, n: number): string {
  const d = new Date(`${date}T12:00:00Z`)
  d.setUTCDate(d.getUTCDate() + n)
  return d.toISOString().slice(0, 10)
}
/** "Heute", "Gestern", otherwise "Mo., 22.12.". */
export function shortDay(date: string, today = localDate()): string {
  if (date === today) return 'Heute'
  if (date === addDays(today, -1)) return 'Gestern'
  return new Date(`${date}T12:00:00`).toLocaleDateString('de-DE', { weekday: 'short', day: '2-digit', month: '2-digit' })
}

/** HH:MM on this device. */
export const clock = (ms: number) => new Date(ms).toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' })
/** HH:MM wall clock of a stored timestamp (where it was logged). */
export const wall = (ts: string) => ts.slice(11, 16)

export function dur(ms: number): string {
  const m = Math.max(0, Math.round(ms / 60_000))
  return m < 60 ? `${m}m` : `${Math.floor(m / 60)}h ${String(m % 60).padStart(2, '0')}m`
}

/** For <input type="datetime-local">: the stored wall clock. */
export const toInput = (ts: string) => ts.slice(0, 16)

/**
 * Back from the input. Unchanged values keep the original string (millis + offset, lossless).
 * Changed values keep the original offset; new values use the device offset for that moment.
 */
export function fromInput(v: string, original?: string | null): string {
  if (original && toInput(original) === v) return original
  const off = original ? offsetOf(original) : deviceOffset(new Date(v).getTime())
  return formatLocal(Date.parse(`${v}:00.000Z`) - off * 60_000, off)
}

export const CATEGORY_LABEL: Record<string, string> = {
  NAP: 'Nickerchen',
  BED_TIME: 'Schlafenszeit',
  WOKE_UP: 'Aufgewacht',
  NIGHT_WAKING: 'Nachts wach',
  NURSING: 'Stillen',
}

export const dayLabel = (date: string) =>
  new Date(`${date}T12:00:00`).toLocaleDateString('de-DE', { weekday: 'long', day: 'numeric', month: 'long' })

/** Angle on the 24-hour dial (12:00 = 0°, 06:00 = -90°, 18:00 = 90°) by the device's wall clock; the next day continues past 180°. DST-safe. */
export function clockAngle(t: number, midnight: number): number {
  const d = new Date(t)
  const days = Math.round((new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime() - midnight) / 86_400_000)
  return (days * 1440 + d.getHours() * 60 + d.getMinutes() + d.getSeconds() / 60 - 720) / 4
}

/** Greeting for the device's hour of day. */
export const greeting = (hour: number) =>
  hour >= 5 && hour < 11 ? 'Guten Morgen' : hour >= 11 && hour < 17 ? 'Guten Tag' : hour >= 17 && hour < 22 ? 'Guten Abend' : 'Gute Nacht'
