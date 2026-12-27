import { MIN_TRIM_SECONDS, type Crop, type Layer, type PhotoEdit, type Trim } from '../shared/types'

const isNumber = (value: unknown): value is number =>
  typeof value === 'number' && Number.isFinite(value)

const within = (value: unknown, min: number, max: number): value is number =>
  isNumber(value) && value >= min && value <= max

/** Rundungsfehler beim Zuschneiden sollen kein Foto verwerfen. */
const SLACK = 1e-6

function cleanCrop(crop: Partial<Crop> | undefined): Crop | null {
  const { x, y, width, height } = crop ?? {}
  if (!within(x, -SLACK, 1) || !within(y, -SLACK, 1)) return null
  if (!within(width, 0.001, 1 + SLACK) || !within(height, 0.001, 1 + SLACK)) return null
  if (x + width > 1 + SLACK || y + height > 1 + SLACK) return null
  return { x, y, width, height }
}

function cleanLayer(layer: Partial<Layer>): Layer | null {
  const { source, x, y, width, angle } = layer
  const crop = cleanCrop(layer.crop)
  if (!crop || typeof source !== 'string') return null
  if (!within(x, -100, 100) || !within(y, -100, 100)) return null
  if (!within(width, 0.0001, 100) || !within(angle, -360, 360)) return null
  return { source, crop, x, y, width, angle }
}

/** Liefert undefined, wenn die Bearbeitung unbrauchbar ist. Dann gilt das Original. */
export function cleanPhoto(
  photo: Partial<PhotoEdit> | undefined,
  ownId: string,
  extraIds: string[]
): PhotoEdit | undefined {
  if (!photo || !within(photo.aspect, 0.1, 10) || !Array.isArray(photo.layers)) return undefined
  const open = new Set([ownId, ...extraIds])
  const layers = photo.layers.flatMap((input) => {
    const layer = cleanLayer(input ?? {})
    return layer && open.delete(layer.source) ? [layer] : []
  })
  return open.has(ownId) ? undefined : { aspect: photo.aspect, layers }
}

export function cleanTrim(trim: Partial<Trim> | null | undefined): Trim | undefined {
  const { start, end } = trim ?? {}
  if (!isNumber(start) || !isNumber(end) || start < 0) return undefined
  return end - start < MIN_TRIM_SECONDS - SLACK ? undefined : { start, end }
}
