import { useRouter } from '@tanstack/react-router'
import { useState } from 'react'

/** Runs a server call, shows its error message, refreshes loader data afterwards. */
export function useAction() {
  const router = useRouter()
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  async function run(fn: () => Promise<unknown>, after?: () => void) {
    setBusy(true)
    setError(null)
    try {
      await fn()
      await router.invalidate()
      after?.()
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    } finally {
      setBusy(false)
    }
  }
  return { run, error, busy }
}
