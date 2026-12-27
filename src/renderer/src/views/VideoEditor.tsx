import { useEffect, useEffectEvent, useRef, useState, type JSX, type PointerEvent } from 'react'
import { MIN_TRIM_SECONDS, type Trim } from '../../../shared/types'
import Icon from '../components/Icon'
import { fileUrl } from '../player/mediaUrl'
import { probeVideo } from '../player/probe'
import type { RetouchProps } from './PhotoEditor'

const STEP = 0.1

/** 1:05,3 */
function clock(seconds: number): string {
  const tenths = Math.round(seconds * 10)
  const rest = String(Math.floor(tenths / 10) % 60).padStart(2, '0')
  return `${Math.floor(tenths / 600)}:${rest},${tenths % 10}`
}

/** Kürzt ein Video am Anfang und am Ende. Die Datei selbst bleibt, wie sie ist. */
export default function VideoEditor(props: RetouchProps): JSX.Element {
  const { item, onCancel, onUnreadable } = props
  const [length, setLength] = useState<number | null>(null)
  const giveUp = useEffectEvent(onUnreadable)

  useEffect(() => {
    let active = true
    void probeVideo(item.id).then((seconds) => {
      if (!active) return
      if (seconds === null || !Number.isFinite(seconds)) giveUp()
      else setLength(seconds)
    })
    return () => {
      active = false
    }
  }, [item.id])

  if (length !== null) return <Cutter {...props} length={length} />
  return (
    <div className="retouch is-video" role="dialog" aria-label="Video kürzen">
      <header>
        <h1>{item.name}</h1>
        <button className="button" onClick={onCancel}>
          Abbrechen
        </button>
      </header>
      <p className="retouch-wait">Video wird geladen …</p>
    </div>
  )
}

function Cutter(props: RetouchProps & { length: number }): JSX.Element {
  const { showId, item, length, attempt, onDone, onCancel } = props
  const shortest = Math.min(MIN_TRIM_SECONDS, length)
  const [trim, setTrim] = useState<Trim>(() => {
    const end = Math.min(item.trim?.end ?? length, length)
    return { start: Math.min(item.trim?.start ?? 0, end - shortest), end }
  })
  const [time, setTime] = useState(trim.start)
  const [playing, setPlaying] = useState(false)
  const video = useRef<HTMLVideoElement>(null)
  const bar = useRef<HTMLDivElement>(null)

  /** Rundet auf Zehntel, erreicht aber genau das Ende der Datei. */
  const round = (seconds: number): number =>
    seconds > length - STEP / 2 ? length : Math.max(0, Math.round(seconds / STEP) * STEP)

  function seek(seconds: number): void {
    setTime(seconds)
    // Genau am Ende der Datei zeigen manche Videos kein Bild mehr.
    video.current!.currentTime = Math.min(seconds, length - 0.03)
  }

  function setSide(side: keyof Trim, seconds: number): void {
    video.current!.pause()
    const wanted = round(seconds)
    const next =
      side === 'start'
        ? Math.max(0, Math.min(wanted, trim.end - shortest))
        : Math.min(length, Math.max(wanted, trim.start + shortest))
    setTrim({ ...trim, [side]: next })
    seek(next)
  }

  function toggle(): void {
    const element = video.current!
    if (!element.paused) return element.pause()
    if (element.currentTime >= trim.end - 0.05 || element.currentTime < trim.start - 0.01) {
      seek(trim.start)
    }
    void element.play().catch(() => {})
  }
  const onSpace = useEffectEvent(toggle)

  const onFrame = useEffectEvent(() => {
    const element = video.current!
    if (element.paused) return
    setTime(Math.min(element.currentTime, trim.end))
    if (element.currentTime >= trim.end) element.pause()
  })
  useEffect(() => {
    if (!playing) return
    let request = requestAnimationFrame(function run() {
      onFrame()
      request = requestAnimationFrame(run)
    })
    return () => cancelAnimationFrame(request)
  }, [playing])

  useEffect(() => {
    const onKey = (event: KeyboardEvent): void => {
      if (event.key !== ' ' || (event.target as HTMLElement).closest('button')) return
      event.preventDefault()
      if (!event.repeat) onSpace()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  /** @param from Bisheriger Wert, damit der Griff nicht springt, wenn man ihn am Rand anfasst */
  function track(
    event: PointerEvent,
    from: number | null,
    onMove: (seconds: number) => void
  ): void {
    if (event.button !== 0) return
    event.stopPropagation()
    const box = bar.current!.getBoundingClientRect()
    const at = (clientX: number): number =>
      Math.min(1, Math.max(0, (clientX - box.left) / box.width)) * length
    const offset = from === null ? 0 : from - at(event.clientX)
    const move = (next: globalThis.PointerEvent): void => onMove(at(next.clientX) + offset)
    const end = (): void => {
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', end)
      window.removeEventListener('pointercancel', end)
    }
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', end)
    window.addEventListener('pointercancel', end)
  }

  function save(): void {
    const whole = trim.start < STEP / 2 && trim.end > length - STEP / 2
    attempt(async () => onDone(await window.api.saveTrim(showId, item.id, whole ? null : trim)))
  }

  const percent = (seconds: number): string => `${(100 * seconds) / length}%`

  return (
    <div className="retouch is-video" role="dialog" aria-label="Video kürzen">
      <header>
        <h1>{item.name}</h1>
        <button
          className="text-button"
          onClick={() => {
            video.current!.pause()
            setTrim({ start: 0, end: length })
            seek(0)
          }}
        >
          Zurücksetzen
        </button>
        <button className="button" onClick={onCancel}>
          Abbrechen
        </button>
        <button className="button primary" onClick={save}>
          Fertig
        </button>
      </header>
      <div className="film">
        <video
          ref={video}
          src={fileUrl(item.id)}
          muted
          preload="auto"
          disablePictureInPicture
          onLoadedMetadata={() => seek(trim.start)}
          onPlay={() => setPlaying(true)}
          onPause={() => setPlaying(false)}
        />
      </div>
      <div className="cutter">
        <button
          className="lamp"
          aria-label={playing ? 'Pause' : 'Ausschnitt abspielen'}
          onClick={toggle}
        >
          <Icon name={playing ? 'pause' : 'play'} />
        </button>
        <div
          className="timeline"
          ref={bar}
          onPointerDown={(event) => {
            const box = event.currentTarget.getBoundingClientRect()
            video.current!.pause()
            seek(((event.clientX - box.left) / box.width) * length)
            track(event, null, seek)
          }}
        >
          <span
            className="kept"
            style={{ left: percent(trim.start), width: percent(trim.end - trim.start) }}
          />
          <span className="playhead" style={{ left: percent(time) }} />
          {(['start', 'end'] as const).map((side) => (
            <span
              key={side}
              className={`trim-handle is-${side}`}
              style={{ left: percent(trim[side]) }}
              role="slider"
              tabIndex={0}
              aria-label={side === 'start' ? 'Anfang' : 'Ende'}
              aria-valuemin={0}
              aria-valuemax={length}
              aria-valuenow={trim[side]}
              aria-valuetext={clock(trim[side])}
              onPointerDown={(event) =>
                track(event, trim[side], (seconds) => setSide(side, seconds))
              }
              onKeyDown={(event) => {
                const step = { ArrowLeft: -STEP, ArrowRight: STEP }[event.key]
                if (!step) return
                event.preventDefault()
                setSide(side, trim[side] + step)
              }}
            />
          ))}
        </div>
        <dl>
          <div>
            <dt>Anfang</dt>
            <dd>{clock(trim.start)}</dd>
          </div>
          <div>
            <dt>Neue Länge</dt>
            <dd>{clock(trim.end - trim.start)}</dd>
          </div>
          <div>
            <dt>Ende</dt>
            <dd>{clock(trim.end)}</dd>
          </div>
        </dl>
      </div>
    </div>
  )
}
