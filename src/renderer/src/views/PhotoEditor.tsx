import {
  useCallback,
  useEffect,
  useEffectEvent,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
  type DragEvent,
  type JSX,
  type PointerEvent
} from 'react'
import { moveInList, type Layer, type MediaItem, type Picture } from '../../../shared/types'
import Icon from '../components/Icon'
import Slider from '../components/Slider'
import { useReorder } from '../components/useReorder'
import { Backdrop } from '../player/backdrop'
import {
  contains,
  cropLayer,
  dragCorner,
  dragCrop,
  fitLayer,
  layerBox,
  moveLayer,
  newLayer,
  normalizeAngle,
  reframe,
  resizeLayer,
  sameAspect,
  snapAngle,
  turn,
  WHOLE,
  type Box,
  type Guides,
  type Point,
  type Size
} from '../player/composition'
import { fileUrl, thumbUrl } from '../player/mediaUrl'
import { loadImage } from '../player/picture'
import { useHistory } from './useHistory'

export interface RetouchProps {
  showId: string
  item: MediaItem
  attempt(action: () => Promise<void>): void
  onDone(item: MediaItem): void
  onCancel(): void
  onUnreadable(): void
}

const SNAP_PIXELS = 7
/** Platz um die Leinwand, damit Griffe am Rand erreichbar bleiben */
const MARGIN = 52
const NO_GUIDES: Guides = { x: null, y: null }
const CORNERS: Point[] = [
  { x: -1, y: -1 },
  { x: 1, y: -1 },
  { x: 1, y: 1 },
  { x: -1, y: 1 }
]
const EDGES: Point[] = [
  { x: 0, y: -1 },
  { x: 1, y: 0 },
  { x: 0, y: 1 },
  { x: -1, y: 0 }
]

interface Canvas {
  aspect: number
  layers: Layer[]
}

type Grip = { kind: 'move' } | { kind: 'corner' | 'crop'; side: Point } | { kind: 'rotate' }

type Sizes = Map<string, Size | null>

/** Lädt die Fotos und liefert ihre Größe. null: nicht lesbar */
async function measure(pictures: Picture[]): Promise<Sizes> {
  const entries = pictures.map(async ({ id }) => {
    const image = await loadImage(fileUrl(id))
    return [id, image && { width: image.naturalWidth, height: image.naturalHeight }] as const
  })
  return new Map(await Promise.all(entries))
}

/** Ordnet ein Foto und weitere Bilder auf einer Leinwand im Format des Bildschirms an. */
export default function PhotoEditor(props: RetouchProps): JSX.Element {
  const { showId, item, attempt, onDone, onCancel, onUnreadable } = props
  const [pictures, setPictures] = useState<Picture[]>([item, ...(item.extras ?? [])])
  const [sizes, setSizes] = useState<Sizes>(new Map())
  const [screenAspect, setScreenAspect] = useState<number | null>(null)
  const own = sizes.get(item.id)

  useEffect(() => {
    const ask = (): void => attempt(async () => setScreenAspect(await window.api.canvasAspect()))
    ask()
    return window.api.onScreenChange(ask)
  }, [attempt])

  const [firstLoad] = useState(() => measure(pictures))
  const open = useEffectEvent((found: Sizes) => {
    if (found.get(item.id)) setSizes(found)
    else onUnreadable()
  })
  useEffect(() => {
    let active = true
    void firstLoad.then((found) => active && open(found))
    return () => {
      active = false
    }
  }, [firstLoad])

  const cancel = (): void => {
    onCancel()
    // Verwirft Bilder, die nur zum Ausprobieren auf der Leinwand lagen.
    if (pictures.length > 1 + (item.extras?.length ?? 0)) {
      attempt(async () => void (await window.api.savePhoto(showId, item.id, item.photo ?? null)))
    }
  }

  if (!own || !screenAspect) {
    return (
      <div className="retouch" role="dialog" aria-label="Foto bearbeiten">
        <header>
          <h1>{item.name}</h1>
          <button className="button" onClick={cancel}>
            Abbrechen
          </button>
        </header>
        <p className="retouch-wait">Foto wird geladen …</p>
      </div>
    )
  }

  return (
    <Desk
      {...props}
      own={own}
      screenAspect={screenAspect}
      pictures={pictures}
      sizes={sizes}
      onPictures={async (added) => {
        setPictures((current) => [...current, ...added])
        const found = await measure(added)
        setSizes((current) => new Map([...current, ...found]))
        return found
      }}
      onCancel={cancel}
      onDone={onDone}
    />
  )
}

interface DeskProps extends RetouchProps {
  own: Size
  screenAspect: number
  pictures: Picture[]
  sizes: Sizes
  onPictures(added: Picture[]): Promise<Sizes>
}

function Desk(props: DeskProps): JSX.Element {
  const { showId, item, own, screenAspect, pictures, sizes, attempt } = props
  const { onPictures, onDone, onCancel } = props
  const { value, change, replace, undo, canUndo } = useHistory<Canvas>(
    item.photo ?? { aspect: screenAspect, layers: [newLayer(item.id, own, screenAspect)] }
  )
  const { aspect, layers } = value
  /** null: nichts ausgewählt, die Leinwand ist ohne Rahmen zu sehen */
  const [selected, setSelected] = useState<string | null>(item.id)
  const [cropping, setCropping] = useState(false)
  const [guides, setGuides] = useState(NO_GUIDES)
  const [angleShown, setAngleShown] = useState(false)
  const [fileOver, setFileOver] = useState(false)
  const stage = useRef<HTMLDivElement>(null)
  const board = useRef<HTMLDivElement>(null)
  const [space, setSpace] = useState<Size>({ width: 0, height: 0 })
  const gesture = useRef(0)

  // Auf einem anderen Bildschirm: die bisherige Anordnung mittig in dessen Format einpassen
  useEffect(
    () =>
      replace((current) =>
        sameAspect(current.aspect, screenAspect)
          ? current
          : {
              aspect: screenAspect,
              layers: reframe(current.layers, current.aspect, screenAspect)
            }
      ),
    [replace, screenAspect]
  )

  useLayoutEffect(() => {
    const measure = (): void => {
      const { clientWidth, clientHeight } = stage.current!
      setSpace({ width: clientWidth, height: clientHeight })
    }
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(stage.current!)
    return () => observer.disconnect()
  }, [])

  const width = Math.max(
    50,
    Math.min(space.width - 2 * MARGIN, (space.height - 2 * MARGIN) * aspect)
  )
  const canvas: Size = { width, height: width / aspect }
  const layer = layers.find((entry) => entry.source === selected)
  const picture = layer && sizes.get(layer.source)

  const changeLayer = useCallback(
    (next: (current: Layer) => Layer, tag?: string, open?: boolean, id = selected) =>
      change(
        (current) => ({
          ...current,
          layers: current.layers.map((entry) => (entry.source === id ? next(entry) : entry))
        }),
        tag && `${tag}-${id}`,
        open
      ),
    [change, selected]
  )

  function select(id: string | null): void {
    if (id !== selected) setCropping(false)
    setSelected(id)
  }

  function removeLayer(id: string | null): void {
    if (id === null || id === item.id) return
    change((current) => ({
      ...current,
      layers: current.layers.filter((entry) => entry.source !== id)
    }))
    if (id === selected) select(item.id)
  }

  const [loading, setLoading] = useState(false)

  /** Neue Fotos kommen nach vorn, sobald ihre Größe bekannt ist. */
  async function receive(added: Picture[]): Promise<void> {
    if (!added.length) return
    setLoading(true)
    const found = await onPictures(added)
    setLoading(false)
    const readable = added.filter(({ id }) => found.get(id))
    if (readable.length) {
      change((current) => {
        const fresh = readable.map(({ id }, index) => {
          const small = resizeLayer(newLayer(id, found.get(id)!, current.aspect), 0.5)
          // Etwas versetzt, damit mehrere nicht genau übereinander liegen
          const shift = (index % 5) * 0.04
          return { ...small, x: 0.5 + shift, y: 0.5 + shift }
        })
        return { ...current, layers: [...current.layers, ...fresh] }
      })
      select(readable.at(-1)!.id)
    }
    const broken = added.filter(({ id }) => !found.get(id))
    if (broken.length) {
      throw new Error(`Nicht lesbar: ${broken.map(({ name }) => name).join(', ')}`)
    }
  }
  const addPictures = (): void =>
    attempt(async () => await receive((await window.api.pickPictures(showId, item.id)) ?? []))

  function save(): void {
    const [only] = layers
    const original = newLayer(item.id, own, aspect)
    const untouched =
      layers.length === 1 &&
      only.angle === 0 &&
      Object.entries(WHOLE).every(
        ([key, side]) => Math.abs(only.crop[key as keyof typeof WHOLE] - side) < 1e-6
      ) &&
      (['x', 'y', 'width'] as const).every((key) => Math.abs(only[key] - original[key]) < 1e-4)
    // Ein unverändertes Foto passt sich weiterhin jedem Bildschirm an.
    const photo = untouched ? null : value
    attempt(async () => onDone(await window.api.savePhoto(showId, item.id, photo)))
  }

  /** Zeiger in Pixeln der Leinwand */
  function pointOf(event: { clientX: number; clientY: number }): Point {
    const box = board.current!.getBoundingClientRect()
    return { x: event.clientX - box.left, y: event.clientY - box.top }
  }

  /** Außerhalb der Leinwand ist kein Bild zu sehen, auch wenn eines darüber hinausragt. */
  function topLayerAt(point: Point): string | undefined {
    if (point.x < 0 || point.y < 0 || point.x > canvas.width || point.y > canvas.height) return
    return layers.findLast((entry) => {
      const size = sizes.get(entry.source)
      return size && contains(layerBox(entry, size, canvas), point)
    })?.source
  }

  /** Verfolgt die Maus vom Drücken bis zum Loslassen. */
  function track(
    event: PointerEvent,
    onMove: (point: Point, moved: boolean, event: globalThis.PointerEvent) => void,
    onEnd?: (moved: boolean) => void
  ): void {
    const from = pointOf(event)
    let moved = false
    const move = (next: globalThis.PointerEvent): void => {
      const point = pointOf(next)
      moved ||= Math.hypot(point.x - from.x, point.y - from.y) > 3
      onMove(point, moved, next)
    }
    const end = (): void => {
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', end)
      window.removeEventListener('pointercancel', end)
      setGuides(NO_GUIDES)
      setAngleShown(false)
      onEnd?.(moved)
    }
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', end)
    window.addEventListener('pointercancel', end)
  }

  function grab(event: PointerEvent, grip: Grip, id = selected): void {
    const layer = layers.find((entry) => entry.source === id)
    const picture = layer && sizes.get(layer.source)
    if (event.button !== 0 || !layer || !picture) return
    event.stopPropagation()
    const from = pointOf(event)
    const tag = `drag${++gesture.current}`
    const put = (next: Layer): void => changeLayer(() => next, tag, true, id)
    const show = (result: { layer: Layer; guides: Guides }): void => {
      setGuides(result.guides)
      put(result.layer)
    }
    // Ein Klick ohne Ziehen wählt, was an dieser Stelle zuoberst liegt, daneben nichts.
    const pickTop = (moved: boolean): void => {
      if (!moved) select(topLayerAt(from) ?? null)
    }
    const box = layerBox(layer, picture, canvas)
    const others = layers.flatMap((entry) => {
      const size = entry.source === id ? null : sizes.get(entry.source)
      return size ? [layerBox(entry, size, canvas)] : []
    })

    if (grip.kind === 'move') {
      track(
        event,
        (point, moved) => {
          if (!moved) return
          const by = { x: point.x - from.x, y: point.y - from.y }
          show(moveLayer(layer, picture, canvas, by, SNAP_PIXELS, others))
        },
        pickTop
      )
    } else if (grip.kind === 'corner') {
      track(event, (point) =>
        show(dragCorner(layer, picture, canvas, grip.side, point, SNAP_PIXELS, others))
      )
    } else if (grip.kind === 'rotate') {
      const start = directionOf(box, from)
      track(
        event,
        (point, moved) => {
          if (!moved) return
          setAngleShown(true)
          put({ ...layer, angle: snapAngle(layer.angle + directionOf(box, point) - start) })
        },
        pickTop
      )
    } else {
      const whole = layerBox(cropLayer(layer, WHOLE, picture, canvas), picture, canvas)
      track(event, (point) => {
        const by = turn({ x: point.x - from.x, y: point.y - from.y }, -layer.angle)
        const part = { x: by.x / whole.width, y: by.y / whole.height }
        put(cropLayer(layer, dragCrop(layer.crop, grip.side, part), picture, canvas))
      })
    }
  }

  function onStagePointerDown(event: PointerEvent): void {
    if (event.button !== 0) return
    // Der abgedunkelte Teil gehört beim Zuschneiden noch zum Bild.
    if (cropping && (event.target as HTMLElement).closest('.crop-rest')) return
    const top = topLayerAt(pointOf(event)) ?? null
    select(top)
    if (top && !cropping) grab(event, { kind: 'move' }, top)
  }

  const onWheel = useEffectEvent((event: WheelEvent) => {
    event.preventDefault()
    if (cropping || !layer) return
    changeLayer((entry) => resizeLayer(entry, Math.exp(-event.deltaY * 0.004)), 'wheel')
  })
  useEffect(() => {
    const element = stage.current!
    // React meldet das Mausrad passiv an, dann ließe sich das Zoomen der Seite nicht verhindern.
    const listener = (event: WheelEvent): void => onWheel(event)
    element.addEventListener('wheel', listener, { passive: false })
    return () => element.removeEventListener('wheel', listener)
  }, [])

  const onKey = useEffectEvent((event: KeyboardEvent) => {
    if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'z' && !event.shiftKey) {
      event.preventDefault()
      setCropping(false)
      return undo()
    }
    const target = event.target as HTMLElement
    if (event.altKey || event.metaKey || event.ctrlKey || target.closest('input')) return
    if (!layer) return
    const step = event.shiftKey ? 10 : 1
    const nudge = {
      ArrowLeft: { x: -step, y: 0 },
      ArrowRight: { x: step, y: 0 },
      ArrowUp: { x: 0, y: -step },
      ArrowDown: { x: 0, y: step }
    }[event.key]
    if (nudge) {
      if (cropping) return
      changeLayer(
        (entry) => ({
          ...entry,
          x: entry.x + nudge.x / canvas.width,
          y: entry.y + nudge.y / canvas.height
        }),
        'keys'
      )
    } else if (/^[+=]$/.test(event.key) && !cropping) {
      changeLayer((entry) => resizeLayer(entry, 1.02), 'plus')
    } else if (event.key === '-' && !cropping) {
      changeLayer((entry) => resizeLayer(entry, 1 / 1.02), 'plus')
    } else if (/^(Delete|Backspace)$/.test(event.key)) removeLayer(selected)
    else if (/^(Escape|Enter)$/.test(event.key) && cropping) setCropping(false)
    else if (event.key === 'Escape') select(null)
    else return
    event.preventDefault()
  })
  useEffect(() => {
    const listener = (event: KeyboardEvent): void => onKey(event)
    window.addEventListener('keydown', listener)
    return () => window.removeEventListener('keydown', listener)
  }, [])

  // Die Liste zeigt die vorderste Ebene oben, gespeichert ist die unterste zuerst.
  const listed = [...layers].reverse()
  const rowProps = useReorder(layers.length, 'column', (from, to) => {
    const last = layers.length - 1
    change((current) => ({
      ...current,
      layers: moveInList(current.layers, last - from, last - to)
    }))
  })

  const box = layer && picture ? layerBox(layer, picture, canvas) : null
  const fit = layer && picture && fitLayer(layer, picture, aspect, 'contain')
  const percent = layer && fit ? Math.round((layer.width / fit.width) * 100) : 100
  const nameOf = (id: string): string => pictures.find((entry) => entry.id === id)?.name ?? ''

  return (
    <div
      className={`retouch ${fileOver ? 'is-target' : ''}`}
      role="dialog"
      aria-label="Foto bearbeiten"
      onPointerDown={(event) => {
        // Die Leinwand entscheidet selbst, Bedienelemente behalten die Auswahl.
        const target = event.target as HTMLElement
        if (!target.closest('.workspace, section, button')) select(null)
      }}
      onDragOver={(event: DragEvent) => {
        if (!event.dataTransfer.types.includes('Files')) return
        event.preventDefault()
        setFileOver(true)
      }}
      onDragLeave={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setFileOver(false)
      }}
      onDrop={(event) => {
        setFileOver(false)
        const files = [...event.dataTransfer.files]
        if (!files.length) return
        event.preventDefault()
        attempt(
          async () => await receive(await window.api.addDroppedPictures(showId, item.id, files))
        )
      }}
    >
      <header>
        <h1>{item.name}</h1>
        <button
          className="text-button has-icon"
          title="Rückgängig"
          aria-label="Rückgängig"
          disabled={!canUndo}
          onClick={undo}
        >
          <Icon name="undo" />
        </button>
        <button
          className="text-button"
          onClick={() => {
            change(() => ({ aspect, layers: [newLayer(item.id, own, aspect)] }))
            select(item.id)
            setCropping(false)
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

      <div className="workspace" ref={stage} onPointerDown={onStagePointerDown}>
        <div className="board" ref={board} style={{ width: canvas.width, height: canvas.height }}>
          <div className="board-content">
            <Blur id={item.id} />
            {layers.map((entry) => {
              const size = sizes.get(entry.source)
              if (!size) return null
              return <Shown key={entry.source} layer={entry} size={size} canvas={canvas} />
            })}
          </div>
          {box && layer && picture && cropping && (
            <>
              <div
                className="crop-rest"
                style={place(layerBox(cropLayer(layer, WHOLE, picture, canvas), picture, canvas))}
              >
                <img src={fileUrl(layer.source)} alt="" draggable={false} />
              </div>
              <div
                className="frame is-crop"
                style={place(box)}
                onPointerDown={(event) => grab(event, { kind: 'crop', side: { x: 0, y: 0 } })}
              >
                <Clip layer={layer} />
                {[...CORNERS, ...EDGES].map((side) => (
                  <Handle
                    key={`${side.x} ${side.y}`}
                    side={side}
                    angle={layer.angle}
                    onGrab={(event) => grab(event, { kind: 'crop', side })}
                  />
                ))}
              </div>
            </>
          )}
          {box && layer && !cropping && (
            <div
              className="frame"
              style={place(box)}
              onPointerDown={(event) => grab(event, { kind: 'move' })}
            >
              {CORNERS.map((side) => (
                <span
                  key={`turn ${side.x} ${side.y}`}
                  className="turn-zone"
                  title="Drehen"
                  style={{
                    left: `${50 + side.x * 50}%`,
                    top: `${50 + side.y * 50}%`,
                    scale: `${side.x} ${side.y}`,
                    cursor: turnCursor(side, layer.angle)
                  }}
                  onPointerDown={(event) => grab(event, { kind: 'rotate' })}
                />
              ))}
              {CORNERS.map((side) => (
                <Handle
                  key={`${side.x} ${side.y}`}
                  side={side}
                  angle={layer.angle}
                  onGrab={(event) => grab(event, { kind: 'corner', side })}
                />
              ))}
              {angleShown && (
                <output className="angle" style={{ rotate: `${-layer.angle}deg` }}>
                  {Math.round(layer.angle)}°
                </output>
              )}
            </div>
          )}
          {guides.x !== null && <span className="guide is-upright" style={{ left: guides.x }} />}
          {guides.y !== null && <span className="guide" style={{ top: guides.y }} />}
        </div>
      </div>

      <aside>
        <section aria-labelledby="layers-heading">
          <h2 id="layers-heading">Ebenen</h2>
          <ol className="layers">
            {listed.map((entry, index) => {
              const { className, onKeyDown, ...reorder } = rowProps(index)
              const name = nameOf(entry.source)
              const unreadable = sizes.get(entry.source) === null
              const place = index === 0 ? 'ganz vorn' : `Ebene ${index + 1} von vorn`
              return (
                <li
                  key={entry.source}
                  className={`${className} ${entry.source === selected ? 'is-selected' : ''}`}
                  tabIndex={0}
                  aria-label={`${name}, ${place}. Mit Alt und Pfeiltasten verschieben.`}
                  aria-current={entry.source === selected}
                  onClick={() => select(entry.source)}
                  onKeyDown={(event) => {
                    if (event.key === 'Enter' && event.target === event.currentTarget) {
                      select(entry.source)
                    } else onKeyDown?.(event)
                  }}
                  {...reorder}
                >
                  <Thumb id={entry.source} />
                  <span className="file-name" title={name}>
                    {name}
                    {unreadable && <span className="problem">Nicht lesbar</span>}
                  </span>
                  {entry.source !== item.id && (
                    <button
                      className="remove"
                      aria-label={`${name} von der Leinwand entfernen`}
                      onClick={(event) => {
                        event.stopPropagation()
                        removeLayer(entry.source)
                      }}
                    >
                      <Icon name="close" />
                    </button>
                  )}
                </li>
              )
            })}
          </ol>
          <button className="button" disabled={loading} onClick={addPictures}>
            {loading ? 'Wird geladen …' : 'Bild hinzufügen'}
          </button>
        </section>

        {layer && picture && (
          <section aria-labelledby="layer-heading">
            <h2 id="layer-heading">Ausgewähltes Bild</h2>
            <div className="choices">
              {(['height', 'width'] as const).map((mode) => (
                <button
                  key={mode}
                  className="button is-wide"
                  disabled={cropping}
                  onClick={() => changeLayer((entry) => fitLayer(entry, picture, aspect, mode))}
                >
                  {mode === 'height' ? 'Auf Höhe strecken' : 'Auf Breite strecken'}
                </button>
              ))}
              <button
                className={`button ${cropping ? 'primary' : ''}`}
                title={cropping ? 'Zuschnitt übernehmen' : 'Zuschneiden'}
                aria-label="Zuschneiden"
                aria-pressed={cropping}
                onClick={() => setCropping(!cropping)}
              >
                <Icon name="crop" />
              </button>
              <button
                className="button"
                title="Um 90° drehen"
                aria-label="Um 90° drehen"
                disabled={cropping}
                onClick={() =>
                  changeLayer((entry) => ({ ...entry, angle: normalizeAngle(entry.angle + 90) }))
                }
              >
                <Icon name="turn" />
              </button>
            </div>
            <Slider
              label="Größe"
              value={percent}
              display={`${percent} %`}
              min={5}
              max={400}
              step={1}
              disabled={cropping}
              onChange={(next) =>
                changeLayer((entry) => ({ ...entry, width: (fit!.width * next) / 100 }), 'size')
              }
            />
          </section>
        )}
      </aside>
    </div>
  )
}

/** Richtung von der Mitte des Bildes zum Zeiger, in Grad */
const directionOf = (box: Point, point: Point): number =>
  (Math.atan2(point.y - box.y, point.x - box.x) * 180) / Math.PI

/** Ein gebogener Doppelpfeil, der sich um die Ecke legt */
function turnCursor(side: Point, angle: number): string {
  const degrees = Math.round(directionOf({ x: 0, y: 0 }, side) + angle + 90)
  const line = 'M4 15.5C7.5 9.5 16.5 9.5 20 15.5M3.5 10.5v5.5H9M20.5 10.5v5.5H15'
  const stroke = (color: string, width: number): string =>
    `<path d='${line}' stroke='${color}' stroke-width='${width}'/>`
  const svg =
    `<svg xmlns='http://www.w3.org/2000/svg' width='24' height='24' fill='none'>` +
    `<g transform='rotate(${degrees} 12 12)'>${stroke('#000', 4)}${stroke('#fff', 2)}</g></svg>`
  return `url("data:image/svg+xml,${encodeURIComponent(svg)}") 12 12, grab`
}

const place = ({ x, y, width, height, angle }: Box): CSSProperties => ({
  left: x - width / 2,
  top: y - height / 2,
  width,
  height,
  rotate: `${angle}deg`
})

/** Das Foto, in seinem Rahmen so verschoben, dass nur der Ausschnitt zu sehen ist */
function Clip({ layer }: { layer: Layer }): JSX.Element {
  const { crop, source } = layer
  return (
    <span className="clip">
      <img
        src={fileUrl(source)}
        alt=""
        draggable={false}
        style={{
          width: `${100 / crop.width}%`,
          height: `${100 / crop.height}%`,
          left: `${(-100 * crop.x) / crop.width}%`,
          top: `${(-100 * crop.y) / crop.height}%`
        }}
      />
    </span>
  )
}

function Shown({ layer, size, canvas }: { layer: Layer; size: Size; canvas: Size }): JSX.Element {
  return (
    <div className="layer" data-source={layer.source} style={place(layerBox(layer, size, canvas))}>
      <Clip layer={layer} />
    </div>
  )
}

function Handle({
  side,
  angle,
  onGrab
}: {
  side: Point
  angle: number
  onGrab(event: PointerEvent): void
}): JSX.Element {
  const direction = (Math.atan2(side.y, side.x) * 180) / Math.PI + angle
  const cursors = ['ew-resize', 'nwse-resize', 'ns-resize', 'nesw-resize']
  const cursor = cursors[((Math.round(direction / 45) % 4) + 4) % 4]
  return (
    <span
      className="handle"
      style={{ left: `${50 + side.x * 50}%`, top: `${50 + side.y * 50}%`, cursor }}
      onPointerDown={onGrab}
    />
  )
}

/** Derselbe verschwommene Hintergrund wie in der Diashow */
function Blur({ id }: { id: string }): JSX.Element {
  const host = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const backdrop = new Backdrop(document)
    const parent = host.current!
    parent.append(backdrop.element)
    void loadImage(fileUrl(id)).then((image) => image && backdrop.draw(image))
    return () => backdrop.element.remove()
  }, [id])
  return <div className="board-blur" ref={host} />
}

function Thumb({ id }: { id: string }): JSX.Element {
  const [url, setUrl] = useState<string | null>(thumbUrl(id))
  return (
    <span className="thumb">
      {url && (
        <img
          src={url}
          alt=""
          draggable={false}
          onError={() => setUrl(url === thumbUrl(id) ? fileUrl(id) : null)}
        />
      )}
    </span>
  )
}
