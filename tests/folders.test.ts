import { mkdir, mkdtemp, rm, writeFile } from 'fs/promises'
import { tmpdir } from 'os'
import { join } from 'path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { Folders } from '../src/main/folders'

let root: string
let photos: string
let songs: string

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), 'diashow-'))
  photos = join(root, 'Fotos')
  songs = join(root, 'Lieder')
  await mkdir(photos)
  await mkdir(songs)
})
afterEach(() => rm(root, { recursive: true, force: true }))

const open = async (): Promise<Folders> => {
  const folders = new Folders(root)
  await folders.load()
  return folders
}

describe('Folders', () => {
  it('merkt sich Fotos und Musik getrennt, auch nach einem Neustart', async () => {
    const folders = await open()
    expect(await folders.startFor('media')).toBeUndefined()
    await folders.remember([join(photos, 'a.jpg'), join(photos, 'b.mp4')])
    await folders.remember([join(songs, 'c.mp3')])
    const later = await open()
    expect(await later.startFor('media')).toBe(photos)
    expect(await later.startFor('music')).toBe(songs)
  })

  it('merkt sich einen hineingezogenen Ordner selbst', async () => {
    const folders = await open()
    await folders.remember([photos])
    expect(await folders.startFor('media')).toBe(photos)
  })

  it('übergeht gelöschte Ordner und unlesbare Angaben', async () => {
    const folders = await open()
    await folders.remember([join(photos, 'a.jpg')])
    await rm(photos, { recursive: true })
    expect(await folders.startFor('media')).toBeUndefined()
    for (const text of ['kaputt', 'null', '{"media":5}']) {
      await writeFile(join(root, 'folders.json'), text)
      expect(await (await open()).startFor('media')).toBeUndefined()
    }
  })
})
