import { dialog, nativeImage, protocol, type BrowserWindow } from 'electron'
import type { ListName } from '../shared/types'
import { extensionsFor, isHeic, kindOf, looksLikeImage, serveFile } from './files'
import type { HeicConverter } from './heic'
import type { Library } from './library'

const notFound = (): Response => new Response(null, { status: 404 })

/** Muss vor dem Start der App aufgerufen werden. */
export function registerMediaScheme(): void {
  protocol.registerSchemesAsPrivileged([
    { scheme: 'media', privileges: { standard: true, secure: true, stream: true } }
  ])
}

/**
 * media://file/<id>   die Datei selbst (HEIC als JPG)
 * media://thumb/<id>  kleine Vorschau, vom Betriebssystem erzeugt
 */
export function handleMediaRequests(library: Library, heic: HeicConverter): void {
  protocol.handle('media', async (request) => {
    const url = new URL(request.url)
    const path = library.pathOf(url.pathname.slice(1))
    if (!path) return notFound()
    try {
      if (url.host === 'thumb') return await serveThumbnail(path)
      if (url.host !== 'file') return notFound()
      if (isHeic(path)) return await serveFile(await heic.toJpeg(path), null)
      return await serveFile(path, request.headers.get('Range'))
    } catch {
      return notFound()
    }
  })
}

async function serveThumbnail(path: string): Promise<Response> {
  // Für kaputte Fotos liefert macOS sonst ein Platzhalter-Symbol.
  if (kindOf(path) === 'image' && !(await looksLikeImage(path))) return notFound()
  const image = await nativeImage.createThumbnailFromPath(path, { width: 480, height: 480 })
  if (image.isEmpty()) return notFound()
  const transparent = /\.(png|webp|gif)$/i.test(path)
  const data = transparent ? image.toPNG() : image.toJPEG(85)
  return new Response(new Uint8Array(data), {
    headers: { 'Content-Type': transparent ? 'image/png' : 'image/jpeg' }
  })
}

export async function pickPictures(
  window: BrowserWindow,
  startFolder: string | undefined
): Promise<string[]> {
  const { filePaths } = await dialog.showOpenDialog(window, {
    title: 'Bild hinzufügen',
    defaultPath: startFolder,
    buttonLabel: 'Hinzufügen',
    properties: ['openFile', 'multiSelections'],
    filters: [{ name: 'Fotos', extensions: extensionsFor('image') }]
  })
  return filePaths
}

export async function pickFiles(
  window: BrowserWindow,
  list: ListName,
  startFolder: string | undefined
): Promise<string[]> {
  const music = list === 'music'
  const { filePaths } = await dialog.showOpenDialog(window, {
    title: music ? 'Musik hinzufügen' : 'Fotos und Videos hinzufügen',
    defaultPath: startFolder,
    buttonLabel: 'Hinzufügen',
    properties: ['openFile', 'multiSelections'],
    filters: [
      music
        ? { name: 'Musik', extensions: extensionsFor('audio') }
        : { name: 'Fotos und Videos', extensions: extensionsFor('image', 'video') }
    ]
  })
  return filePaths.filter((path) => (kindOf(path) === 'audio') === music)
}
