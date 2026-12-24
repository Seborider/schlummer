import { useRouter } from '@tanstack/react-router'
import { useState, useSyncExternalStore } from 'react'
import { COLUMNS, type Category, type Row } from '../lib/csv.ts'

/** A short confirmation shown above the tab bar. Only ever set after the server answered. */
export type Toast = { text: string; undo?: () => Promise<unknown>; error?: boolean }
let toast: (Toast & { id: number }) | null = null
const subs = new Set<() => void>()
export function showToast(t: Toast | null) {
  toast = t && { ...t, id: Date.now() }
  subs.forEach((f) => f())
}
export const useToast = () =>
  useSyncExternalStore((f) => { subs.add(f); return () => { subs.delete(f) } }, () => toast, () => null)

/** saveEntryFn input that recreates a deleted entry with all its columns. */
export function restoreInput(e: Row & { end: string | null }) {
  const fields: Record<string, string> = {}
  for (const c of COLUMNS) if (!['start', 'end', 'category', 'createdAt', 'updatedAt'].includes(c) && e[c]) fields[c] = e[c]
  return { category: e.category as Category, start: e.start, end: e.end, fields }
}

/** Runs a server call, shows its error message, refreshes loader data afterwards. */
export function useAction() {
  const router = useRouter()
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  async function run(fn: () => Promise<unknown>, after?: () => void, done?: Toast) {
    setBusy(true)
    setError(null)
    try {
      await fn()
      await router.invalidate()
      if (done) showToast(done)
      after?.()
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    } finally {
      setBusy(false)
    }
  }
  return { run, error, busy }
}
