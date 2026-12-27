import type { Crop, Layer } from '../../../shared/types'

export interface Size {
  width: number
  height: number
}

export interface Point {
  x: number
  y: number
}

/** Ein gedrehtes Rechteck auf der Leinwand. x und y sind seine Mitte. */
export interface Box extends Size, Point {
  angle: number
}

export const WHOLE: Crop = { x: 0, y: 0, width: 1, height: 1 }

/** Kleiner lässt sich ein Ausschnitt nicht ziehen. */
const MIN_CROP = 0.03
const MIN_LAYER_WIDTH = 0.02
const MAX_LAYER_WIDTH = 50
const SNAP_DEGREES = 4

const clamp = (value: number, min: number, max: number): number =>
  Math.min(max, Math.max(min, value))

export function turn({ x, y }: Point, degrees: number): Point {
  const radians = (degrees * Math.PI) / 180
  const cos = Math.cos(radians)
  const sin = Math.sin(radians)
  return { x: x * cos - y * sin, y: x * sin + y * cos }
}

/** So groß muss ein waagerechtes Rechteck sein, damit dieses gedreht hineinpasst. */
export function outerSize({ width, height }: Size, angle: number): Size {
  const radians = (angle * Math.PI) / 180
  const cos = Math.abs(Math.cos(radians))
  const sin = Math.abs(Math.sin(radians))
  return { width: width * cos + height * sin, height: width * sin + height * cos }
}

/** Winkel zwischen -180 (ausgeschlossen) und 180 Grad */
export function normalizeAngle(angle: number): number {
  const rest = ((angle % 360) + 360) % 360
  return rest > 180 ? rest - 360 : rest
}

export function snapAngle(angle: number): number {
  const right = Math.round(angle / 90) * 90
  return normalizeAngle(Math.abs(angle - right) <= SNAP_DEGREES ? right : angle)
}

/** Lage einer Ebene in Pixeln. `picture` ist die Größe des ganzen Fotos. */
export function layerBox(layer: Layer, picture: Size, canvas: Size): Box {
  const width = layer.width * canvas.width
  const { crop } = layer
  return {
    x: layer.x * canvas.width,
    y: layer.y * canvas.height,
    width,
    height: (width * crop.height * picture.height) / (crop.width * picture.width),
    angle: layer.angle
  }
}

/**
 * Bringt eine Ebene auf die Höhe oder Breite der Leinwand oder so, dass sie ganz zu sehen ist
 * ("contain"). Seitenverhältnis, Drehung und Ausschnitt bleiben. Mittig wird sie nur in der
 * Richtung, in der sie die Leinwand danach genau füllt.
 */
export function fitLayer(
  layer: Layer,
  picture: Size,
  aspect: number,
  mode: 'contain' | 'height' | 'width'
): Layer {
  const canvas = { width: aspect, height: 1 }
  const size = {
    width: layer.crop.width * picture.width,
    height: layer.crop.height * picture.height
  }
  const outer = outerSize(size, layer.angle)
  const across = canvas.width / outer.width
  const down = canvas.height / outer.height
  const scale = { contain: Math.min(across, down), height: down, width: across }[mode]
  return {
    ...layer,
    x: mode === 'height' ? layer.x : 0.5,
    y: mode === 'width' ? layer.y : 0.5,
    width: (size.width * scale) / canvas.width
  }
}

/** Das ganze Foto, so wie es ohne Bearbeitung zu sehen wäre */
export function newLayer(source: string, picture: Size, aspect: number): Layer {
  const layer = { source, crop: WHOLE, x: 0.5, y: 0.5, width: 1, angle: 0 }
  return fitLayer(layer, picture, aspect, 'contain')
}

export function resizeLayer(layer: Layer, factor: number): Layer {
  return { ...layer, width: clamp(layer.width * factor, MIN_LAYER_WIDTH, MAX_LAYER_WIDTH) }
}

/** Ändert den Ausschnitt, ohne dass sich das Foto auf der Leinwand bewegt. */
export function cropLayer(layer: Layer, crop: Crop, picture: Size, canvas: Size): Layer {
  const full = (layer.width * canvas.width) / layer.crop.width
  const middle = (c: Crop): Point => ({ x: c.x + c.width / 2, y: c.y + c.height / 2 })
  const from = middle(layer.crop)
  const to = middle(crop)
  const shift = turn(
    { x: (to.x - from.x) * full, y: ((to.y - from.y) * full * picture.height) / picture.width },
    layer.angle
  )
  return {
    ...layer,
    crop,
    x: layer.x + shift.x / canvas.width,
    y: layer.y + shift.y / canvas.height,
    width: (full * crop.width) / canvas.width
  }
}

/**
 * Zieht am Rahmen des Ausschnitts. Die Seiten sind -1, 0 oder 1: { x: 1, y: 0 } ist die rechte
 * Kante, { x: 0, y: 0 } verschiebt den ganzen Rahmen.
 */
export function dragCrop(crop: Crop, side: Point, by: Point): Crop {
  const axis = (start: number, size: number, which: number, delta: number): [number, number] => {
    if (which === 0) return [clamp(start + delta, 0, 1 - size), size]
    if (which > 0) return [start, clamp(size + delta, MIN_CROP, 1 - start)]
    const next = clamp(start + delta, 0, start + size - MIN_CROP)
    return [next, start + size - next]
  }
  const moves = side.x === 0 && side.y === 0
  const [x, width] = moves || side.x ? axis(crop.x, crop.width, side.x, by.x) : [crop.x, crop.width]
  const [y, height] =
    moves || side.y ? axis(crop.y, crop.height, side.y, by.y) : [crop.y, crop.height]
  return { x, y, width, height }
}

export function boxCorner(box: Box, side: Point): Point {
  const offset = turn({ x: (side.x * box.width) / 2, y: (side.y * box.height) / 2 }, box.angle)
  return { x: box.x + offset.x, y: box.y + offset.y }
}

type Range = [from: number, to: number]

/** Die Ränder eines Bildes, waagerecht und senkrecht */
function rangesOf(box: Box): { x: Range; y: Range } {
  const { width, height } = outerSize(box, box.angle)
  return {
    x: [box.x - width / 2, box.x + width / 2],
    y: [box.y - height / 2, box.y + height / 2]
  }
}

const meet = (a: Range, b: Range, slack: number): boolean =>
  Math.min(...a) <= Math.max(...b) + slack && Math.min(...b) <= Math.max(...a) + slack

/**
 * Sichtbare Ränder anderer Bilder in einer Richtung, aber nur von Bildern, die auf gleicher Höhe
 * liegen und berührt werden können. Schräge haben keinen Rand, an den sich etwas anlegen ließe.
 */
function edgesNearby(
  others: Box[],
  axis: 'x' | 'y',
  across: Range,
  length: number,
  slack: number
): number[] {
  return others
    .filter((other) => other.angle % 90 === 0)
    .map(rangesOf)
    .filter((ranges) => meet(ranges[axis === 'x' ? 'y' : 'x'], across, slack))
    .flatMap((ranges) => ranges[axis])
    .filter((edge) => edge > 0 && edge < length)
}

/** Zieht an einer Ecke. Die gegenüberliegende bleibt stehen, das Seitenverhältnis auch. */
export function dragCorner(
  layer: Layer,
  picture: Size,
  canvas: Size,
  corner: Point,
  pointer: Point,
  snapDistance: number,
  others: Box[] = []
): { layer: Layer; guides: Guides } {
  const box = layerBox(layer, picture, canvas)
  const fixed = boxCorner(box, { x: -corner.x, y: -corner.y })
  const moving = boxCorner(box, corner)
  const line = { x: moving.x - fixed.x, y: moving.y - fixed.y }
  const along = (pointer.x - fixed.x) * line.x + (pointer.y - fixed.y) * line.y
  let factor = along / (line.x ** 2 + line.y ** 2)

  const guides: Guides = { x: null, y: null }

  // Gerade Bilder rasten mit der gezogenen Ecke an Rand und Mitte der Leinwand ein und an den
  // Rändern anderer Bilder.
  if (layer.angle % 90 === 0) {
    const reached = { x: fixed.x + line.x * factor, y: fixed.y + line.y * factor }
    const nearby = (axis: 'x' | 'y', across: Range, length: number): number[] =>
      edgesNearby(others, axis, across, length, snapDistance)
    const alongX = nearby('x', [fixed.y, reached.y], canvas.width)
    const alongY = nearby('y', [fixed.x, reached.x], canvas.height)
    const targets = [
      ...[0, canvas.width / 2, canvas.width, ...alongX].map((edge) => ({
        axis: 'x' as const,
        edge,
        factor: (edge - fixed.x) / line.x,
        length: line.x
      })),
      ...[0, canvas.height / 2, canvas.height, ...alongY].map((edge) => ({
        axis: 'y' as const,
        edge,
        factor: (edge - fixed.y) / line.y,
        length: line.y
      }))
    ]
    const near = targets
      .map((target) => ({ ...target, off: Math.abs((target.factor - factor) * target.length) }))
      .filter((target) => target.factor > 0 && target.off <= snapDistance)
      .sort((a, b) => a.off - b.off)[0]
    if (near) {
      factor = near.factor
      guides[near.axis] = near.edge
    }
  }

  const resized = resizeLayer(layer, Math.max(factor, 0.0001))
  const real = resized.width / layer.width
  return {
    layer: {
      ...resized,
      x: (fixed.x + (line.x * real) / 2) / canvas.width,
      y: (fixed.y + (line.y * real) / 2) / canvas.height
    },
    guides
  }
}

export interface Guides {
  /** Lage der Hilfslinien in Pixeln, null: nichts eingerastet */
  x: number | null
  y: number | null
}

/**
 * Verschiebt eine Ebene. Ränder und Mitte rasten an Rändern und Mitte der Leinwand ein, Ränder
 * auch an denen anderer Bilder.
 */
export function moveLayer(
  layer: Layer,
  picture: Size,
  canvas: Size,
  by: Point,
  snapDistance: number,
  others: Box[] = []
): { layer: Layer; guides: Guides } {
  const box = layerBox(layer, picture, canvas)
  const outer = outerSize(box, box.angle)
  const moved = rangesOf({ ...box, x: box.x + by.x, y: box.y + by.y })
  const axis = (
    middle: number,
    size: number,
    length: number,
    edges: number[]
  ): [number, number | null] => {
    const pairs = [
      [middle, length / 2],
      [middle - size / 2, 0],
      [middle + size / 2, length],
      [middle - size / 2, length / 2],
      [middle + size / 2, length / 2],
      ...edges.flatMap((edge) => [
        [middle - size / 2, edge],
        [middle + size / 2, edge]
      ])
    ]
    let best: { off: number; line: number } | null = null
    for (const [edge, line] of pairs) {
      const off = line - edge
      if (Math.abs(off) <= snapDistance && (!best || Math.abs(off) < Math.abs(best.off))) {
        best = { off, line }
      }
    }
    return best ? [middle + best.off, best.line] : [middle, null]
  }
  const alongX = edgesNearby(others, 'x', moved.y, canvas.width, snapDistance)
  const alongY = edgesNearby(others, 'y', moved.x, canvas.height, snapDistance)
  const [x, guideX] = axis(box.x + by.x, outer.width, canvas.width, alongX)
  const [y, guideY] = axis(box.y + by.y, outer.height, canvas.height, alongY)
  return {
    layer: { ...layer, x: x / canvas.width, y: y / canvas.height },
    guides: { x: guideX, y: guideY }
  }
}

export function contains(box: Box, point: Point): boolean {
  const local = turn({ x: point.x - box.x, y: point.y - box.y }, -box.angle)
  return Math.abs(local.x) <= box.width / 2 && Math.abs(local.y) <= box.height / 2
}

export const sameAspect = (a: number, b: number): boolean => Math.abs(a / b - 1) < 0.002

/** Passt eine Anordnung mittig in eine Leinwand mit anderem Format ein. */
export function reframe(layers: Layer[], from: number, to: number): Layer[] {
  if (sameAspect(from, to)) return layers
  const across = Math.min(1, from / to)
  const down = Math.min(1, to / from)
  return layers.map((layer) => ({
    ...layer,
    x: 0.5 + (layer.x - 0.5) * across,
    y: 0.5 + (layer.y - 0.5) * down,
    width: layer.width * across
  }))
}

/** Zeichnet alle Ebenen, deren Foto geladen ist, von unten nach oben. */
export function drawLayers(
  context: CanvasRenderingContext2D,
  canvas: Size,
  layers: Layer[],
  pictures: Map<string, HTMLImageElement>
): void {
  context.imageSmoothingQuality = 'high'
  for (const layer of layers) {
    const image = pictures.get(layer.source)
    if (!image) continue
    const natural = { width: image.naturalWidth, height: image.naturalHeight }
    const box = layerBox(layer, natural, canvas)
    const { crop } = layer
    context.save()
    context.translate(box.x, box.y)
    context.rotate((box.angle * Math.PI) / 180)
    context.drawImage(
      image,
      crop.x * natural.width,
      crop.y * natural.height,
      crop.width * natural.width,
      crop.height * natural.height,
      -box.width / 2,
      -box.height / 2,
      box.width,
      box.height
    )
    context.restore()
  }
}
