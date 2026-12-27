import { useCallback, useRef, useState } from 'react'

/** So lange gelten gleichartige kleine Schritte (Mausrad, Tasten, Regler) als eine Änderung. */
const PAUSE_MS = 700

export interface History<T> {
  value: T
  /**
   * @param tag  Änderungen mit demselben Kennzeichen lassen sich nur gemeinsam widerrufen
   * @param open Ob die Änderung noch läuft, etwa solange die Maustaste gedrückt ist
   */
  change(next: (current: T) => T, tag?: string, open?: boolean): void
  /** Ändert den Stand, ohne dass sich das widerrufen lässt. */
  replace(next: (current: T) => T): void
  undo(): void
  canUndo: boolean
}

export function useHistory<T>(initial: T): History<T> {
  const [state, setState] = useState<{ value: T; past: T[] }>({ value: initial, past: [] })
  const last = useRef<{ tag: string; time: number; open: boolean } | null>(null)

  const change = useCallback((next: (current: T) => T, tag?: string, open = false) => {
    const now = performance.now()
    const before = last.current
    const joined = tag && before?.tag === tag && (before.open || now - before.time < PAUSE_MS)
    last.current = tag ? { tag, time: now, open } : null
    setState(({ value, past }) => {
      const changed = next(value)
      if (changed === value) return { value, past }
      return { value: changed, past: joined ? past : [...past.slice(-99), value] }
    })
  }, [])

  const replace = useCallback(
    (next: (current: T) => T) =>
      setState(({ value, past }) => ({ value: next(value), past: past.map(next) })),
    []
  )

  const undo = useCallback(() => {
    last.current = null
    setState(({ value, past }) =>
      past.length ? { value: past.at(-1)!, past: past.slice(0, -1) } : { value, past }
    )
  }, [])

  return { value: state.value, change, replace, undo, canUndo: state.past.length > 0 }
}
