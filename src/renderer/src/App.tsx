import { useCallback, useEffect, useState, type JSX } from 'react'
import type { Slideshow } from '../../shared/types'
import Editor from './views/Editor'
import Library from './views/Library'
import Player from './views/Player'
import { usePlayback } from './player/usePlayback'

export default function App(): JSX.Element {
  const [open, setOpen] = useState<{ show: Slideshow; isNew: boolean } | null>(null)
  const playback = usePlayback()
  const [message, setMessage] = useState<string | null>(null)

  useEffect(() => {
    if (!message) return
    const timeout = setTimeout(() => setMessage(null), 7000)
    return () => clearTimeout(timeout)
  }, [message])

  /** Führt eine Aktion aus und zeigt Fehler an, statt sie zu verschlucken. */
  const attempt = useCallback((action: () => Promise<void>) => {
    action().catch((error: unknown) => {
      const text = error instanceof Error ? error.message : String(error)
      setMessage(text.replace(/^Error invoking remote method '[^']+': (Error: )?/, ''))
    })
  }, [])

  const { running, play, update, close, stop, setVolume, onVolume } = playback
  const startPlaying = (show: Slideshow, startId: string | null): void =>
    attempt(async () => play(show, startId))

  function changeVolume(volume: number): void {
    if (!running) return
    const { id, settings } = running.show
    setVolume(volume)
    attempt(() => window.api.updateSettings(id, { ...settings, musicVolume: volume }))
  }

  return (
    <>
      <div className="background">
        {open ? (
          <Editor
            key={open.show.id}
            initial={open.show}
            isNew={open.isNew}
            attempt={attempt}
            notify={setMessage}
            onBack={() => setOpen(null)}
            onPlay={startPlaying}
            onChange={update}
            onVolume={onVolume}
          />
        ) : (
          <Library
            attempt={attempt}
            onOpen={(show, isNew) => setOpen({ show, isNew })}
            onPlay={(show) => startPlaying(show, null)}
            onDelete={stop}
          />
        )}
      </div>
      <div className="message" role="status">
        {message && <p>{message}</p>}
      </div>
      {running?.players.map((player) => (
        <Player
          key={player.name}
          engine={running.engine}
          player={player}
          title={running.show.name}
          volume={running.show.music.length ? running.show.settings.musicVolume : null}
          onVolumeChange={changeVolume}
          onExit={(notice) => {
            close(player.name)
            if (notice) setMessage(notice)
          }}
        />
      ))}
    </>
  )
}
