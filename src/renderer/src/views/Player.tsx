import { useEffect, useEffectEvent, useRef, useState, type JSX } from 'react'
import { createPortal } from 'react-dom'
import Icon from '../components/Icon'
import type { PlaybackEngine } from '../player/engine'
import { copyStyles, setTitle } from '../player/page'
import { Screen } from '../player/screen'
import type { PlayerWindow } from '../player/usePlayback'

/** So lange ohne Bewegung gilt die Maus als ruhend */
const STILL_MS = 200

interface Props {
  engine: PlaybackEngine
  player: PlayerWindow
  title: string
  /** null, wenn die Diashow keine Musik hat */
  volume: number | null
  onVolumeChange(volume: number): void
  onExit(notice?: string): void
}

/** Zeigt die Diashow in ihrem eigenen Fenster an, gesteuert vom Hauptfenster aus. */
export default function Player(props: Props): JSX.Element | null {
  const { player, title } = props
  const page = player.window.document
  const [styled, setStyled] = useState(false)

  useEffect(() => setTitle(page, title), [page, title])

  useEffect(() => {
    let active = true
    void copyStyles(page).then(() => active && setStyled(true))
    return () => {
      active = false
    }
  }, [page])

  return styled ? createPortal(<Stage {...props} />, page.body) : null
}

function Stage({ engine, player, title, volume, onVolumeChange, onExit }: Props): JSX.Element {
  const { name, startId, window: view } = player
  const stage = useRef<HTMLDivElement>(null)
  const bar = useRef<HTMLDivElement>(null)
  const [paused, setPaused] = useState(false)
  const [position, setPosition] = useState<{ index: number; count: number } | null>(null)
  const [controls, setControls] = useState(false)

  const exit = useEffectEvent(onExit)

  useEffect(() => {
    const screen = new Screen(stage.current!, {
      onSlide: (index, count) => setPosition({ index, count }),
      onPausedChange: setPaused,
      onEnd: (reason) =>
        exit(
          reason === 'nothing-playable'
            ? 'Keine der Dateien lässt sich abspielen. Der Editor zeigt, woran es liegt.'
            : undefined
        )
    })
    let active = true
    const begin = (): void => {
      if (active) void engine.join(screen, startId)
    }
    // Auch ohne Vollbild soll die Diashow laufen.
    window.api.playerReady(name).then(begin, begin)

    const onKey = (event: KeyboardEvent): void => {
      const action = {
        ' ': () => !event.repeat && engine.togglePause(),
        ArrowRight: () => engine.next(),
        ArrowLeft: () => engine.previous(),
        Escape: () => exit()
      }[event.key]
      if (!action) return
      event.preventDefault()
      action()
    }
    view.addEventListener('keydown', onKey)

    return () => {
      active = false
      view.removeEventListener('keydown', onKey)
      engine.leave(screen)
    }
  }, [engine, name, startId, view])

  // Leiste und Mauszeiger verschwinden, sobald die Maus stillsteht und nicht auf der Leiste liegt.
  useEffect(() => {
    let timeout: ReturnType<typeof setTimeout>
    let last: { x: number; y: number } | null = null
    const hide = (): void => setControls(false)

    const onMouse = (event: MouseEvent): void => {
      const { clientX: x, clientY: y } = event
      // Chromium meldet auch bei ruhender Maus Bewegungen, wenn sich das Bild darunter ändert.
      const still = event.type === 'mousemove' && (!last || (last.x === x && last.y === y))
      last = { x, y }
      if (still) return
      clearTimeout(timeout)
      setControls(true)
      const box = bar.current!.getBoundingClientRect()
      const onBar = x >= box.left && x <= box.right && y >= box.top && y <= box.bottom
      // Beim Ziehen des Reglers darf die Maus die Leiste verlassen.
      if (!onBar && event.buttons === 0) timeout = setTimeout(hide, STILL_MS)
    }
    const root = view.document.documentElement
    view.addEventListener('mousemove', onMouse)
    view.addEventListener('mouseup', onMouse)
    root.addEventListener('mouseleave', hide)
    return () => {
      view.removeEventListener('mousemove', onMouse)
      view.removeEventListener('mouseup', onMouse)
      root.removeEventListener('mouseleave', hide)
      clearTimeout(timeout)
    }
  }, [view])

  return (
    <div className={`player ${controls ? '' : 'is-idle'}`} role="dialog" aria-label={title}>
      <div className="stage" ref={stage} />
      {/* Kein Fokus auf den Knöpfen, sonst löst die Leertaste doppelt aus. */}
      <div
        className="player-controls"
        ref={bar}
        onMouseDown={(event) => {
          // Der Regler braucht den Mausklick, sonst lässt er sich nicht ziehen.
          if ((event.target as Element).tagName !== 'INPUT') event.preventDefault()
        }}
      >
        <button tabIndex={-1} aria-label="Zurück" onClick={() => engine.previous()}>
          <Icon name="previous" />
        </button>
        <button
          tabIndex={-1}
          aria-label={paused ? 'Weiter abspielen' : 'Pause'}
          onClick={() => engine.togglePause()}
        >
          <Icon name={paused ? 'play' : 'pause'} />
        </button>
        <button tabIndex={-1} aria-label="Vor" onClick={() => engine.next()}>
          <Icon name="next" />
        </button>
        {volume !== null && (
          <label className="player-volume">
            <Icon name="volume" />
            <input
              type="range"
              min={0}
              max={100}
              step={5}
              tabIndex={-1}
              aria-label="Lautstärke der Musik"
              value={Math.round(volume * 100)}
              onChange={(event) => onVolumeChange(Number(event.target.value) / 100)}
            />
          </label>
        )}
        {position && (
          <span className="player-position">
            {position.index + 1} von {position.count}
          </span>
        )}
        <button
          tabIndex={-1}
          aria-label="Vollbild ein oder aus"
          onClick={() => void window.api.toggleFullscreen(name)}
        >
          <Icon name="fullscreen" />
        </button>
        <button tabIndex={-1} aria-label="Diashow beenden" onClick={() => onExit()}>
          <Icon name="close" />
        </button>
      </div>
    </div>
  )
}
