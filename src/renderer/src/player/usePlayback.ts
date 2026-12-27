import { useCallback, useEffect, useRef, useState } from 'react'
import type { Slideshow } from '../../../shared/types'
import { PlaybackEngine } from './engine'

export interface PlayerWindow {
  name: string
  window: Window
  /** Das Bild, mit dem dieses Fenster beginnt. null: das erste freie */
  startId: string | null
}

interface Running {
  engine: PlaybackEngine
  show: Slideshow
  players: PlayerWindow[]
}

type VolumeListener = (showId: string, volume: number) => void

export interface Playback {
  running: Running | null
  /** Öffnet ein weiteres Fenster. Läuft gerade eine andere Diashow, endet sie. */
  play(show: Slideshow, startId: string | null): void
  /** Übernimmt Änderungen, falls diese Diashow gerade läuft. */
  update(show: Slideshow): void
  close(name: string): void
  stop(showId: string): void
  setVolume(volume: number): void
  /** Meldet, wenn die Lautstärke in einem Diashow-Fenster geändert wurde. */
  onVolume(listener: VolumeListener): () => void
}

/** Verwaltet die laufende Diashow und ihre Fenster. */
export function usePlayback(): Playback {
  const [running, setRunning] = useState<Running | null>(null)
  const current = useRef<Running | null>(null)
  const opened = useRef(0)
  const listeners = useRef(new Set<VolumeListener>())

  const set = useCallback((next: Running | null) => {
    current.current = next
    setRunning(next)
  }, [])

  const end = useCallback(() => {
    if (!current.current) return
    const { engine, players } = current.current
    set(null)
    engine.dispose()
    for (const player of players) player.window.close()
  }, [set])

  const play = useCallback(
    (show: Slideshow, startId: string | null) => {
      if (current.current?.show.id !== show.id || !current.current.engine.canJoin) end()
      const name = `diashow-${++opened.current}`
      const window_ = window.open('about:blank', name)
      if (!window_) throw new Error('Das Fenster für die Diashow ließ sich nicht öffnen.')
      const engine = current.current?.engine ?? new PlaybackEngine(show)
      engine.update(show)
      const players = current.current?.players ?? []
      set({ engine, show, players: [...players, { name, window: window_, startId }] })
    },
    [end, set]
  )

  const update = useCallback(
    (show: Slideshow) => {
      if (current.current?.show.id !== show.id || current.current.show === show) return
      current.current.engine.update(show)
      set({ ...current.current, show })
    },
    [set]
  )

  const close = useCallback(
    (name: string) => {
      const player = current.current?.players.find((entry) => entry.name === name)
      if (!current.current || !player) return
      const players = current.current.players.filter((entry) => entry !== player)
      if (!players.length) return end()
      set({ ...current.current, players })
      player.window.close()
    },
    [end, set]
  )

  const stop = useCallback(
    (showId: string) => {
      if (current.current?.show.id === showId) end()
    },
    [end]
  )

  const setVolume = useCallback(
    (musicVolume: number) => {
      if (!current.current) return
      const { show } = current.current
      update({ ...show, settings: { ...show.settings, musicVolume } })
      for (const listener of listeners.current) listener(show.id, musicVolume)
    },
    [update]
  )

  const onVolume = useCallback((listener: VolumeListener) => {
    listeners.current.add(listener)
    return () => void listeners.current.delete(listener)
  }, [])

  useEffect(() => window.api.onPlayerClosed(close), [close])

  return { running, play, update, close, stop, setVolume, onVolume }
}
