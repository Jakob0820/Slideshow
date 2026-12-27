import type { MediaItem } from '../../../shared/types'
import { Backdrop } from './backdrop'
import { drawLayers } from './composition'
import { fileUrl, thumbUrl } from './mediaUrl'

/** Lädt ein Foto fertig dekodiert. null, wenn es sich nicht anzeigen lässt. */
export function loadImage(
  url: string,
  page: Document = document
): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    const image = page.createElement('img')
    image.onerror = () => resolve(null)
    // Vorab dekodieren, damit später nichts ruckelt.
    image.onload = () =>
      image
        .decode()
        .catch(() => {})
        .then(() => resolve(image.naturalWidth > 0 ? image : null))
    image.src = url
  })
}

const loadThumb = async (id: string): Promise<HTMLImageElement | null> =>
  // Ohne Vorschau vom Betriebssystem zeigen wir das Foto selbst.
  (await loadImage(thumbUrl(id))) ?? loadImage(fileUrl(id))

type EditedPhoto = Pick<MediaItem, 'id' | 'photo'>

/** Lädt alle Fotos einer Leinwand. Fehlt nur ein weiteres, bleibt es weg. */
export async function loadLayers(
  item: EditedPhoto,
  load: (id: string) => Promise<HTMLImageElement | null>
): Promise<Map<string, HTMLImageElement> | null> {
  const pictures = new Map<string, HTMLImageElement>()
  await Promise.all(
    (item.photo?.layers ?? []).map(async ({ source }) => {
      const image = await load(source)
      if (image) pictures.set(source, image)
    })
  )
  return pictures.has(item.id) ? pictures : null
}

/** Zeichnet ein bearbeitetes Foto als kleine Vorschau, mit seinem verschwommenen Hintergrund. */
export async function drawPreview(
  canvas: HTMLCanvasElement,
  item: EditedPhoto,
  width: number
): Promise<boolean> {
  const pictures = await loadLayers(item, loadThumb)
  const context = canvas.getContext('2d')
  if (!pictures || !item.photo || !context) return false
  canvas.width = width
  canvas.height = Math.round(width / item.photo.aspect)
  const backdrop = new Backdrop(document)
  backdrop.draw(pictures.get(item.id)!)
  const { width: w, height: h } = backdrop.element
  const scale = Math.max(canvas.width / w, canvas.height / h)
  context.drawImage(
    backdrop.element,
    (canvas.width - w * scale) / 2,
    (canvas.height - h * scale) / 2,
    w * scale,
    h * scale
  )
  drawLayers(context, canvas, item.photo.layers, pictures)
  return true
}
