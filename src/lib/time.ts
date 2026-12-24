// Browser-side time helpers. Entries carry their own offset; new ones get the device's current offset.
import { formatLocal, offsetOf } from './csv.ts'

const deviceOffset = (at = Date.now()) => -new Date(at).getTimezoneOffset()
export const nowTs = () => formatLocal(Date.now(), deviceOffset())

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
