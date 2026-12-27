import { mkdtemp, rm, writeFile } from 'fs/promises'
import { tmpdir } from 'os'
import { join } from 'path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { looksLikeImage, parseRange, serveFile } from '../src/main/files'

describe('parseRange', () => {
  it.each([
    ['bytes=0-', { start: 0, end: 99 }],
    ['bytes=10-19', { start: 10, end: 19 }],
    ['bytes=90-500', { start: 90, end: 99 }],
    ['bytes=-10', { start: 90, end: 99 }],
    ['bytes=-500', { start: 0, end: 99 }],
    ['bytes=100-', 'invalid'],
    ['bytes=-0', 'invalid'],
    ['bytes=20-10', null],
    ['bytes=-', null],
    ['quatsch', null],
    [null, null]
  ])('%s', (header, expected) => expect(parseRange(header, 100)).toEqual(expected))
})

describe('serveFile', () => {
  let folder: string
  let path: string
  // Größer als ein einzelnes Teilstück
  const content = Buffer.from(Array.from({ length: 1_300_000 }, (_, i) => i % 251))

  beforeAll(async () => {
    folder = await mkdtemp(join(tmpdir(), 'diashow-'))
    path = join(folder, 'film.mp4')
    await writeFile(path, content)
  })
  afterAll(() => rm(folder, { recursive: true, force: true }))

  const body = async (response: Response): Promise<Buffer> =>
    Buffer.from(await response.arrayBuffer())

  it('liefert die ganze Datei', async () => {
    const response = await serveFile(path, null)
    expect(response.status).toBe(200)
    expect(response.headers.get('Content-Type')).toBe('video/mp4')
    expect((await body(response)).equals(content)).toBe(true)
  })

  it('liefert genau den verlangten Bereich', async () => {
    const response = await serveFile(path, 'bytes=1000-700000')
    expect(response.status).toBe(206)
    expect(response.headers.get('Content-Range')).toBe('bytes 1000-700000/1300000')
    expect(response.headers.get('Content-Length')).toBe('699001')
    expect((await body(response)).equals(content.subarray(1000, 700001))).toBe(true)
  })

  it('verträgt einen Abbruch mitten im Lesen', async () => {
    const reader = (await serveFile(path, null)).body!.getReader()
    await reader.read()
    await expect(reader.cancel()).resolves.toBeUndefined()
  })

  it('meldet unmögliche Bereiche und fehlende Dateien', async () => {
    expect((await serveFile(path, 'bytes=9999999-')).status).toBe(416)
    expect((await serveFile(join(folder, 'weg.mp4'), null)).status).toBe(404)
  })
})

describe('looksLikeImage', () => {
  it.each([
    ['JPG', '\xff\xd8\xff\xe0', true],
    ['PNG', '\x89PNG\r\n', true],
    ['WebP', 'RIFF\x00\x00\x00\x00WEBP', true],
    ['HEIC', '\x00\x00\x00\x18ftypheic', true],
    ['WAV', 'RIFF\x00\x00\x00\x00WAVE', false],
    ['Text', 'kaputt', false],
    ['leer', '', false]
  ])('%s', async (_, bytes, expected) => {
    const folder = await mkdtemp(join(tmpdir(), 'diashow-'))
    await writeFile(join(folder, 'bild'), Buffer.from(bytes, 'latin1'))
    expect(await looksLikeImage(join(folder, 'bild'))).toBe(expected)
    await rm(folder, { recursive: true })
  })
})
