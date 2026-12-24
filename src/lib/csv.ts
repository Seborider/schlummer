// CSV format of the existing log export. Columns, order and formats are fixed: do not add any.
export const COLUMNS = [
  'start', 'end', 'category', 'overallHappiness', 'babyMoodOnWakeUp', 'babyMoodOnSleep',
  'diaperWeight', 'diaperContent', 'breastLeftSeconds', 'breastRightSeconds', 'amountPumpedLeft',
  'amountPumpedRight', 'feedingAmount', 'temperature', 'bottleFeedingType', 'medicineName', 'comment',
  'numberOfPauses', 'pausedMinutes', 'units', 'howBabySlept', 'howBabyWoke', 'timeToFallAsleep',
  'createdAt', 'updatedAt',
] as const
export type Col = (typeof COLUMNS)[number]
export type Row = Record<Col, string>

export const CATEGORIES = ['NAP', 'WOKE_UP', 'BED_TIME', 'NIGHT_WAKING', 'NURSING'] as const
export type Category = (typeof CATEGORIES)[number]

const LOCAL_TS = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}([+-])(\d{2}):(\d{2})$/
const UTC_TS = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/
const NUM_COLS: Col[] = ['babyMoodOnWakeUp', 'breastLeftSeconds', 'breastRightSeconds', 'numberOfPauses', 'pausedMinutes']

/** Offset in minutes of a local timestamp like 2025-01-31T00:35:56.000+01:00. */
export function offsetOf(ts: string): number {
  const m = LOCAL_TS.exec(ts)
  if (!m) throw new Error(`bad timestamp ${ts}`)
  return (m[1] === '-' ? -1 : 1) * (+m[2] * 60 + +m[3])
}

/** Format an instant in the given offset, exactly like the CSV: YYYY-MM-DDTHH:mm:ss.SSS±HH:MM */
export function formatLocal(ms: number, offsetMin: number): string {
  const iso = new Date(ms + offsetMin * 60_000).toISOString().slice(0, 23)
  const a = Math.abs(offsetMin)
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${iso}${offsetMin < 0 ? '-' : '+'}${pad(Math.floor(a / 60))}:${pad(a % 60)}`
}

/** Strict: the string must re-format to itself, which rejects 2025-02-30 and friends. */
export function isLocalTs(s: string): boolean {
  return LOCAL_TS.test(s) && formatLocal(Date.parse(s), offsetOf(s)) === s
}
const isUtcTs = (s: string) => UTC_TS.test(s) && new Date(Date.parse(s)).toISOString() === s

export const ms = (ts: string) => Date.parse(ts)
/** Wall-clock hour/minutes/date where the entry was logged (its own offset). */
export const localHour = (ts: string) => +ts.slice(11, 13)
export const localMinutes = (ts: string) => +ts.slice(11, 13) * 60 + +ts.slice(14, 16)
export const localDate = (ts: string) => ts.slice(0, 10)

/** RFC 4180: quotes, doubled quotes, CRLF or LF, optional BOM and trailing newline. */
export function parseCsv(text: string): string[][] {
  if (text.charCodeAt(0) === 0xfeff) text = text.slice(1)
  const rows: string[][] = []
  let row: string[] = [], field = '', q = false
  for (let i = 0; i < text.length; i++) {
    const c = text[i]
    if (q) {
      if (c === '"' && text[i + 1] === '"') { field += '"'; i++ }
      else if (c === '"') q = false
      else field += c
    } else if (c === '"') q = true
    else if (c === ',') { row.push(field); field = '' }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i++
      row.push(field); rows.push(row); row = []; field = ''
    } else field += c
  }
  if (field !== '' || row.length) { row.push(field); rows.push(row) }
  return rows
}

const quote = (f: string) => (/[",\r\n]/.test(f) ? `"${f.replaceAll('"', '""')}"` : f)
/** Same shape as the source export: CRLF, no trailing newline. */
export const toCsv = (rows: readonly (readonly string[])[]) => rows.map((r) => r.map(quote).join(',')).join('\r\n')

export function checkHeader(h: string[] | undefined): string | null {
  return h && h.length === COLUMNS.length && h.every((c, i) => c === COLUMNS[i])
    ? null
    : `Kopfzeile passt nicht. Erwartet: ${COLUMNS.join(',')}`
}

export function validateRow(f: string[]): { row: Row } | { error: string } {
  if (f.length !== COLUMNS.length) return { error: `${f.length} statt ${COLUMNS.length} Felder` }
  const row = Object.fromEntries(COLUMNS.map((c, i) => [c, f[i]])) as Row
  if (!(CATEGORIES as readonly string[]).includes(row.category)) return { error: `unbekannte Kategorie "${row.category}"` }
  if (!isLocalTs(row.start)) return { error: `ungültiger Start "${row.start}"` }
  if (!isLocalTs(row.end)) return { error: `ungültiges Ende "${row.end}"` }
  if (ms(row.end) < ms(row.start)) return { error: 'Ende liegt vor Start' }
  if (!isUtcTs(row.createdAt)) return { error: `ungültiges createdAt "${row.createdAt}"` }
  if (row.updatedAt !== '' && !isUtcTs(row.updatedAt)) return { error: `ungültiges updatedAt "${row.updatedAt}"` }
  // The source export has decimals (1608.507) and spreadsheet-escaped negatives ('-1): accept, store verbatim.
  for (const c of NUM_COLS) if (row[c] !== '' && !/^'?-?\d+(\.\d+)?$/.test(row[c])) return { error: `${c} ist keine Zahl: "${row[c]}"` }
  return { row }
}

type Timed = { start: string; end: string | null; category: string }

/** Plausibility warnings: such rows are stored and exported, but left out of the prediction. */
export function flagRow(r: Timed): string | null {
  const h = localHour(r.start)
  if (r.category === 'WOKE_UP' && (h < 3 || h >= 12)) return `Aufwachen um ${r.start.slice(11, 16)} ist ungewöhnlich`
  if (r.category === 'BED_TIME' && h < 16) return `Schlafenszeit um ${r.start.slice(11, 16)} ist ungewöhnlich`
  if (r.category === 'NAP' && r.end && ms(r.end) - ms(r.start) > 5 * 3600_000) return 'Nickerchen länger als 5 h'
  return null
}

/** Index → warning for every row, including same-category overlaps. */
export function flagAll<T extends Timed>(rows: T[]): Map<T, string> {
  const out = new Map<T, string>()
  for (const r of rows) { const f = flagRow(r); if (f) out.set(r, f) }
  const lastEnd = new Map<string, number>()
  for (const r of [...rows].sort((a, b) => ms(a.start) - ms(b.start))) {
    if (!r.end) continue
    const prev = lastEnd.get(r.category)
    if (prev !== undefined && ms(r.start) < prev && !out.has(r)) out.set(r, 'überschneidet sich mit vorherigem Eintrag')
    lastEnd.set(r.category, Math.max(prev ?? 0, ms(r.end)))
  }
  return out
}
