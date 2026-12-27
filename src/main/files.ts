import { open, readdir, stat } from 'fs/promises'
import { basename, extname, join } from 'path'
import type { MediaKind } from '../shared/types'

type FileKind = MediaKind | 'audio'

const TYPES: Record<string, { kind: FileKind; mime: string }> = {
  '.jpg': { kind: 'image', mime: 'image/jpeg' },
  '.jpeg': { kind: 'image', mime: 'image/jpeg' },
  '.png': { kind: 'image', mime: 'image/png' },
  '.webp': { kind: 'image', mime: 'image/webp' },
  '.gif': { kind: 'image', mime: 'image/gif' },
  '.heic': { kind: 'image', mime: 'image/heic' },
  '.heif': { kind: 'image', mime: 'image/heif' },
  '.mp4': { kind: 'video', mime: 'video/mp4' },
  '.m4v': { kind: 'video', mime: 'video/mp4' },
  // Chromium lehnt "video/quicktime" ab, spielt den Inhalt aber als MP4 ab.
  '.mov': { kind: 'video', mime: 'video/mp4' },
  '.webm': { kind: 'video', mime: 'video/webm' },
  '.mp3': { kind: 'audio', mime: 'audio/mpeg' },
  '.m4a': { kind: 'audio', mime: 'audio/mp4' },
  '.wav': { kind: 'audio', mime: 'audio/wav' },
  '.flac': { kind: 'audio', mime: 'audio/flac' },
  '.ogg': { kind: 'audio', mime: 'audio/ogg' }
}

const typeOf = (path: string): (typeof TYPES)[string] | undefined =>
  TYPES[extname(path).toLowerCase()]

export const kindOf = (path: string): FileKind | null => typeOf(path)?.kind ?? null
export const mimeOf = (path: string): string => typeOf(path)?.mime ?? 'application/octet-stream'
export const isHeic = (path: string): boolean => /\.hei[cf]$/i.test(path)

export function extensionsFor(...kinds: FileKind[]): string[] {
  return Object.entries(TYPES)
    .filter(([, type]) => kinds.includes(type.kind))
    .map(([extension]) => extension.slice(1))
}

export async function fileExists(path: string): Promise<boolean> {
  return (await fileStamp(path)) !== null
}

/** Ändert sich, sobald die Datei durch eine andere ersetzt wird. null, wenn sie fehlt. */
export async function fileStamp(path: string): Promise<string | null> {
  const info = await stat(path).catch(() => null)
  return info?.isFile() ? `${info.size}-${Math.round(info.mtimeMs)}` : null
}

/** Prüft an den ersten Bytes, ob wirklich ein Foto in der Datei steckt. */
export async function looksLikeImage(path: string): Promise<boolean> {
  const file = await open(path)
  try {
    const { buffer, bytesRead } = await file.read(Buffer.alloc(12), 0, 12, 0)
    const text = buffer.toString('latin1', 0, bytesRead)
    return (
      text.startsWith('\xff\xd8\xff') ||
      text.startsWith('\x89PNG') ||
      text.startsWith('GIF8') ||
      (text.startsWith('RIFF') && text.endsWith('WEBP')) ||
      text.slice(4, 8) === 'ftyp'
    )
  } finally {
    await file.close()
  }
}

/** Löst Ordner auf und trennt unterstützte Dateien von den übrigen. */
export async function collectFiles(
  paths: string[]
): Promise<{ accepted: { path: string; kind: FileKind }[]; rejected: string[] }> {
  const accepted: { path: string; kind: FileKind }[] = []
  const rejected: string[] = []
  const collator = new Intl.Collator('de', { numeric: true })

  async function visit(path: string, insideFolder: boolean): Promise<void> {
    const info = await stat(path).catch(() => null)
    if (info?.isDirectory()) {
      const names = await readdir(path).catch(() => [])
      for (const name of names.sort(collator.compare)) {
        if (!name.startsWith('.')) await visit(join(path, name), true)
      }
      return
    }
    const kind = info?.isFile() ? kindOf(path) : null
    if (kind) accepted.push({ path, kind })
    // In Ordnern liegt oft Beifang (Thumbs.db usw.), den niemand gemeldet haben will.
    else if (!insideFolder) rejected.push(basename(path))
  }

  for (const path of paths) await visit(path, false)
  return { accepted, rejected }
}

/** Liefert null, wenn kein (verständlicher) Bereich verlangt wird, sonst Bereich oder Fehler. */
export function parseRange(
  header: string | null,
  size: number
): { start: number; end: number } | 'invalid' | null {
  const match = header?.match(/^bytes=(\d*)-(\d*)$/)
  if (!match || (!match[1] && !match[2])) return null
  let start: number
  let end = size - 1
  if (!match[1]) {
    if (Number(match[2]) === 0) return 'invalid'
    start = Math.max(0, size - Number(match[2]))
  } else {
    start = Number(match[1])
    if (match[2]) {
      if (Number(match[2]) < start) return null
      end = Math.min(end, Number(match[2]))
    }
  }
  return start >= size ? 'invalid' : { start, end }
}

const CHUNK_SIZE = 512 * 1024

async function streamFile(
  path: string,
  start: number,
  end: number
): Promise<ReadableStream<Uint8Array<ArrayBuffer>>> {
  const file = await open(path)
  let position = start
  return new ReadableStream(
    {
      async pull(controller) {
        try {
          const wanted = Math.min(CHUNK_SIZE, end - position + 1)
          const buffer = new Uint8Array(Math.max(wanted, 0))
          const { bytesRead } =
            wanted > 0 ? await file.read(buffer, 0, wanted, position) : { bytesRead: 0 }
          if (bytesRead === 0) {
            await file.close()
            controller.close()
            return
          }
          position += bytesRead
          controller.enqueue(buffer.subarray(0, bytesRead))
        } catch (error) {
          await file.close().catch(() => {})
          controller.error(error)
        }
      },
      cancel: () => file.close()
    },
    { highWaterMark: 1 }
  )
}

/** Beantwortet eine Anfrage nach einer Datei, auch in Teilstücken (zum Spulen nötig). */
export async function serveFile(
  path: string,
  rangeHeader: string | null,
  mime = mimeOf(path)
): Promise<Response> {
  const info = await stat(path).catch(() => null)
  if (!info?.isFile()) return new Response(null, { status: 404 })

  const range = parseRange(rangeHeader, info.size)
  if (range === 'invalid') {
    return new Response(null, {
      status: 416,
      headers: { 'Content-Range': `bytes */${info.size}` }
    })
  }
  const { start, end } = range ?? { start: 0, end: info.size - 1 }
  const headers: Record<string, string> = {
    'Content-Type': mime,
    'Content-Length': String(end - start + 1),
    'Accept-Ranges': 'bytes'
  }
  if (range) headers['Content-Range'] = `bytes ${start}-${end}/${info.size}`
  return new Response(await streamFile(path, start, end), { status: range ? 206 : 200, headers })
}
