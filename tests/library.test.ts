import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from 'fs/promises'
import { tmpdir } from 'os'
import { join } from 'path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { Layer } from '../src/shared/types'
import { Library } from '../src/main/library'

let folder: string
let data: string

beforeEach(async () => {
  folder = await mkdtemp(join(tmpdir(), 'diashow-'))
  data = join(folder, 'daten')
  for (const name of ['a.jpg', 'b.MP4', 'c.mp3', 'd.txt']) await writeFile(join(folder, name), name)
})
afterEach(() => rm(folder, { recursive: true, force: true }))

const file = (name: string): string => join(folder, name)

async function reload(): Promise<Library> {
  const library = new Library(data)
  await library.load()
  return library
}

describe('Library', () => {
  it('sortiert Dateien nach Art ein und meldet unbekannte Formate', async () => {
    const library = await reload()
    const { id } = await library.create()
    const result = await library.addPaths(id, ['a.jpg', 'b.MP4', 'c.mp3', 'd.txt'].map(file))
    expect(result.show.items.map((item) => [item.name, item.kind])).toEqual([
      ['a.jpg', 'image'],
      ['b.MP4', 'video']
    ])
    expect(result.show.music.map((track) => track.name)).toEqual(['c.mp3'])
    expect(result.rejected).toEqual(['d.txt'])
    expect(JSON.stringify(result.show)).not.toContain(folder)
  })

  it('liest Ordner in natürlicher Reihenfolge ein', async () => {
    await mkdir(file('urlaub'))
    for (const name of ['bild10.jpg', 'bild2.jpg', '.versteckt.jpg', 'Thumbs.db']) {
      await writeFile(join(file('urlaub'), name), '')
    }
    const library = await reload()
    const { id } = await library.create()
    const { show, rejected } = await library.addPaths(id, [file('urlaub')])
    expect(show.items.map((item) => item.name)).toEqual(['bild2.jpg', 'bild10.jpg'])
    expect(rejected).toEqual([])
  })

  it('behält alles nach einem Neustart', async () => {
    const library = await reload()
    const { id } = await library.create()
    const { show } = await library.addPaths(id, [file('a.jpg'), file('b.MP4')])
    await library.rename(id, '  Sommer  ')
    await library.move(id, 'items', show.items[1].id, 0)
    await library.updateSettings(id, {
      photoSeconds: 999,
      fade: false,
      fadeSeconds: 2,
      musicVolume: 0.3,
      repeat: true,
      syncToMusic: true,
      shuffle: true
    })

    const loaded = await (await reload()).get(id)
    expect(loaded.name).toBe('Sommer')
    expect(loaded.items.map((item) => item.name)).toEqual(['b.MP4', 'a.jpg'])
    expect(loaded.settings).toEqual({
      photoSeconds: 30,
      fade: false,
      fadeSeconds: 2,
      musicVolume: 0.3,
      repeat: true,
      syncToMusic: true,
      shuffle: true
    })
  })

  it('sichert viele gleichzeitige Änderungen vollständig', async () => {
    const library = await reload()
    const { id } = await library.create()
    for (let n = 0; n < 50; n++) void library.rename(id, `Name ${n}`)
    await library.flush()
    expect((await reload()).nameOf(id)).toBe('Name 49')
  })

  it('erkennt verschwundene Dateien und lässt Originale beim Löschen liegen', async () => {
    const library = await reload()
    const { id } = await library.create()
    await library.addPaths(id, [file('a.jpg'), file('b.MP4')])
    await rm(file('a.jpg'))
    expect((await library.get(id)).items.map((item) => item.missing)).toEqual([true, false])
    await library.delete(id)
    expect(library.list()).toEqual([])
    expect(await readFile(file('b.MP4'), 'utf8')).toBe('b.MP4')
  })

  it('gibt nur Pfade von Dateien heraus, die in einer Diashow stecken', async () => {
    const library = await reload()
    const { id } = await library.create()
    const { show } = await library.addPaths(id, [file('a.jpg')])
    expect(library.pathOf(show.items[0].id)).toBe(file('a.jpg'))
    expect(library.pathOf('../../etc/passwd')).toBeNull()
    await library.remove(id, 'items', show.items[0].id)
    expect(library.pathOf(show.items[0].id)).toBeNull()
  })

  it('merkt sich den Takt eines Liedes, bis die Datei ersetzt wird', async () => {
    const library = await reload()
    const { id } = await library.create()
    const { show } = await library.addPaths(id, [file('c.mp3')])
    const track = show.music[0]
    expect(track).not.toHaveProperty('rhythm')
    const rhythm = {
      bpm: 120,
      beats: [0, 0.5],
      meter: 4,
      firstBar: 0,
      changes: []
    } as const
    await library.saveRhythm(id, track.id, { ...rhythm, beats: [0, 0.5], changes: [] })
    expect((await (await reload()).get(id)).music[0].rhythm).toEqual(rhythm)
    expect((await library.readMusic(track.id)).toString()).toBe('c.mp3')

    await writeFile(file('c.mp3'), 'ein anderes Lied')
    expect((await library.get(id)).music[0]).not.toHaveProperty('rhythm')
  })

  it('öffnet Diashows aus der Zeit vor der Taktsteuerung', async () => {
    await mkdir(data)
    const settings = { photoSeconds: 7, fadeSeconds: 1, musicVolume: 1, repeat: true }
    const show = { id: 'alt', name: 'Alt', items: [], music: [], settings }
    await writeFile(join(data, 'library.json'), JSON.stringify({ version: 1, shows: [show] }))
    expect((await (await reload()).get('alt')).settings).toEqual({
      ...settings,
      fade: true,
      syncToMusic: false,
      shuffle: false
    })
  })

  it('lässt die Überblendung aus, wenn ihre Dauer früher auf 0 stand', async () => {
    await mkdir(data)
    const settings = { photoSeconds: 7, fadeSeconds: 0, musicVolume: 1, repeat: true }
    const show = { id: 'alt', name: 'Alt', items: [], music: [], settings }
    await writeFile(join(data, 'library.json'), JSON.stringify({ version: 1, shows: [show] }))
    expect((await (await reload()).get('alt')).settings).toMatchObject({
      fade: false,
      fadeSeconds: 0.5
    })
  })

  it('merkt sich bearbeitete Fotos und räumt unbenutzte weitere Bilder weg', async () => {
    const library = await reload()
    const { id } = await library.create()
    const { show } = await library.addPaths(id, [file('a.jpg')])
    const [item] = show.items
    const [first, second] = await library.addPictures(id, item.id, [
      file('a.jpg'),
      file('b.MP4'),
      file('a.jpg')
    ])
    expect(library.pathOf(second.id)).toBe(file('a.jpg'))
    const crop = { x: 0, y: 0.1, width: 1, height: 0.5 }
    const layer = (source: string): Layer => ({ source, crop, x: 0.5, y: 0.5, width: 1, angle: 90 })
    const photo = { aspect: 1.6, layers: [layer(first.id), layer(item.id)] }
    const saved = await library.savePhoto(id, item.id, photo)
    expect(saved).toMatchObject({ photo, extras: [first] })
    expect(library.pathOf(second.id)).toBeNull()

    const again = await reload()
    expect((await again.get(id)).items).toEqual([saved])
    expect(again.list()[0].covers).toEqual([{ id: item.id, photo }])
    expect(again.allItemPaths()).toHaveLength(2)

    const original = await again.savePhoto(id, item.id, null)
    expect(original).toEqual(item)
    expect(again.pathOf(first.id)).toBeNull()
  })

  it('merkt sich gekürzte Videos', async () => {
    const library = await reload()
    const { id } = await library.create()
    const { show } = await library.addPaths(id, [file('b.MP4')])
    await library.saveTrim(id, show.items[0].id, { start: 1, end: 3.5 })
    expect((await (await reload()).get(id)).items[0].trim).toEqual({ start: 1, end: 3.5 })
    expect(await library.saveTrim(id, show.items[0].id, null)).toEqual(show.items[0])
  })

  it('hebt eine beschädigte Datei auf, statt sie zu überschreiben', async () => {
    await mkdir(data)
    await writeFile(join(data, 'library.json'), '{"version":1,"sho')
    const backup = await new Library(data).load()
    expect(await readFile(backup!, 'utf8')).toBe('{"version":1,"sho')
    expect(await readdir(data)).toHaveLength(1)
  })
})
