import { useCallback, useEffect, useState } from 'react'

export type AsyncState<T> =
  | { status: 'loading' }
  | { status: 'error'; error: Error }
  | { status: 'ok'; data: T }

/**
 * Runs `load(key)` whenever `key` changes, or on `reload()`, cancelling the
 * previous call. A `null` key means "nothing to load". `load` must be stable
 * (a module-level function), or it is called again on every render.
 */
export function useAsync<T>(
  key: string | null,
  load: (key: string, signal: AbortSignal) => Promise<T>,
): [AsyncState<T> | null, () => void] {
  const [attempt, setAttempt] = useState(0)
  // Results are tagged with the request they belong to, so a stale one is
  // never shown and "loading" needs no state update of its own.
  const [result, setResult] = useState<{ request: string; state: AsyncState<T> } | null>(null)
  const request = key === null ? null : `${attempt}\u0000${key}`

  useEffect(() => {
    if (key === null || request === null) return
    const controller = new AbortController()
    load(key, controller.signal).then(
      (data) => setResult({ request, state: { status: 'ok', data } }),
      (error: unknown) => {
        if (controller.signal.aborted) return
        const err = error instanceof Error ? error : new Error(String(error))
        setResult({ request, state: { status: 'error', error: err } })
      },
    )
    return () => controller.abort()
  }, [key, request, load])

  const reload = useCallback(() => setAttempt((n) => n + 1), [])
  if (request === null) return [null, reload]
  return [result?.request === request ? result.state : { status: 'loading' }, reload]
}
