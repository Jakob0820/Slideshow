import { randomUUID } from 'crypto'
import { mkdir, readFile, rename, writeFile } from 'fs/promises'
import { basename, join } from 'path'
import {
  DEFAULT_SETTINGS,
  LIMITS,
  moveInList,
  type AddResult,
  type ListName,
  type MediaItem,
  type MediaKind,
  type PhotoEdit,
  type Picture,
  type PlaybackSettings,
  type Rhythm,
  type ShowSummary,
  type Slideshow,
  type Trim
} from '../shared/types'
import { cleanPhoto, cleanTrim } from './edits'
import { collectFiles, fileExists, fileStamp } from './files'

interface StoredFile {
  id: string
  name: string
  path: string
}

interface StoredItem extends StoredFile {
  kind: MediaKind
  photo?: PhotoEdit
  extras?: StoredFile[]
  trim?: Trim
}

interface StoredTrack extends StoredFile {
  /** Ergebnis der Takterkennung und die Fassung der Datei, für die es gilt */
  analysis?: { stamp: string; rhythm: Rhythm | null }
}

interface StoredShow {
  id: string
  name: string
  items: StoredItem[]
  music: StoredTrack[]
  settings: PlaybackSettings
}

interface StoredLibrary {
  version: 1
  shows: StoredShow[]
}

const clamp = (value: unknown, min: number, max: number, fallback: number): number =>
  typeof value === 'number' && Number.isFinite(value)
    ? Math.min(max, Math.max(min, value))
    : fallback

function cleanSettings(input: Partial<PlaybackSettings> | undefined): PlaybackSettings {
  const { photoSeconds, fadeSeconds } = LIMITS
  return {
    photoSeconds: clamp(
      input?.photoSeconds,
      photoSeconds.min,
      photoSeconds.max,
      DEFAULT_SETTINGS.photoSeconds
    ),
    // Früher schaltete die Dauer 0 die Überblendung aus.
    fade: input?.fade ?? input?.fadeSeconds !== 0,
    fadeSeconds: clamp(
      input?.fadeSeconds,
      fadeSeconds.min,
      fadeSeconds.max,
      DEFAULT_SETTINGS.fadeSeconds
    ),
    musicVolume: clamp(input?.musicVolume, 0, 1, DEFAULT_SETTINGS.musicVolume),
    repeat: input?.repeat === true,
    syncToMusic: input?.syncToMusic === true,
    shuffle: input?.shuffle === true
  }
}

/** Prüft die Bearbeitung und behält nur die weiteren Fotos, die auf der Leinwand liegen. */
function tidyItem(item: StoredItem): StoredItem {
  const extras = item.extras ?? []
  const photo =
    item.kind === 'image'
      ? cleanPhoto(
          item.photo,
          item.id,
          extras.map(({ id }) => id)
        )
      : undefined
  const used = extras.filter(({ id }) => photo?.layers.some((layer) => layer.source === id))
  return { ...item, photo, extras: used.length ? used : undefined, trim: cleanTrim(item.trim) }
}

const describeFile = async ({ id, name, path }: StoredFile): Promise<Picture> => ({
  id,
  name,
  missing: !(await fileExists(path))
})

async function describeItem(item: StoredItem): Promise<MediaItem> {
  const { kind, photo, extras, trim } = item
  return {
    ...(await describeFile(item)),
    kind,
    ...(photo && { photo }),
    ...(extras && { extras: await Promise.all(extras.map(describeFile)) }),
    ...(trim && { trim })
  }
}

/** Alle Diashows dieses Rechners. Gespeichert werden nur Verweise auf die Originaldateien. */
export class Library {
  private shows: StoredShow[] = []
  private readonly file: string
  private writing: Promise<void> | null = null
  private dirty = false

  constructor(private readonly folder: string) {
    this.file = join(folder, 'library.json')
  }

  /** Liefert den Pfad der Sicherung, falls die Datei beschädigt war. */
  async load(): Promise<string | null> {
    let text: string
    try {
      text = await readFile(this.file, 'utf8')
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null
      throw error
    }
    try {
      const data = JSON.parse(text) as StoredLibrary
      if (data.version !== 1) throw new Error('Unbekannte Version')
      this.shows = data.shows.map((show) => ({
        id: show.id,
        name: show.name,
        items: show.items.map(tidyItem),
        music: [...show.music],
        settings: cleanSettings(show.settings)
      }))
      return null
    } catch {
      // Beschädigte Datei aufheben statt überschreiben.
      this.shows = []
      const backup = join(this.folder, `library-beschaedigt-${Date.now()}.json`)
      await rename(this.file, backup)
      return backup
    }
  }

  list(): ShowSummary[] {
    return this.shows.map((show) => ({
      id: show.id,
      name: show.name,
      photoCount: show.items.filter((item) => item.kind === 'image').length,
      videoCount: show.items.filter((item) => item.kind === 'video').length,
      musicCount: show.music.length,
      covers: show.items.slice(0, 4).map(({ id, photo }) => ({ id, photo }))
    }))
  }

  async get(id: string): Promise<Slideshow> {
    const show = this.find(id)
    const [items, music] = await Promise.all([
      Promise.all(show.items.map(describeItem)),
      Promise.all(
        show.music.map(async ({ id, name, path, analysis }) => {
          const stamp = await fileStamp(path)
          const current = analysis && analysis.stamp === stamp
          return { id, name, missing: !stamp, ...(current && { rhythm: analysis.rhythm }) }
        })
      )
    ])
    return { id: show.id, name: show.name, items, music, settings: show.settings }
  }

  async create(): Promise<Slideshow> {
    const taken = new Set(this.shows.map((show) => show.name))
    let name = 'Neue Diashow'
    for (let n = 2; taken.has(name); n++) name = `Neue Diashow ${n}`
    const show: StoredShow = {
      id: randomUUID(),
      name,
      items: [],
      music: [],
      settings: { ...DEFAULT_SETTINGS }
    }
    this.shows.unshift(show)
    await this.save()
    return this.get(show.id)
  }

  nameOf(id: string): string {
    return this.find(id).name
  }

  async rename(id: string, name: string): Promise<void> {
    const trimmed = name.trim().slice(0, 200)
    if (!trimmed) return
    this.find(id).name = trimmed
    await this.save()
  }

  async delete(id: string): Promise<void> {
    this.shows = this.shows.filter((show) => show.id !== id)
    await this.save()
  }

  async addPaths(id: string, paths: string[]): Promise<AddResult> {
    const { accepted, rejected } = await collectFiles(paths)
    const show = this.find(id)
    for (const { path, kind } of accepted) {
      const file = { id: randomUUID(), name: basename(path), path }
      if (kind === 'audio') show.music.push(file)
      else show.items.push({ ...file, kind })
    }
    if (accepted.length) await this.save()
    return { show: await this.get(id), added: accepted.length, rejected }
  }

  async move(id: string, list: ListName, entryId: string, toIndex: number): Promise<void> {
    const show = this.find(id)
    const from = show[list].findIndex((entry) => entry.id === entryId)
    if (from < 0) return
    if (list === 'items') show.items = moveInList(show.items, from, toIndex)
    else show.music = moveInList(show.music, from, toIndex)
    await this.save()
  }

  async remove(id: string, list: ListName, entryId: string): Promise<void> {
    const show = this.find(id)
    if (list === 'items') show.items = show.items.filter((entry) => entry.id !== entryId)
    else show.music = show.music.filter((entry) => entry.id !== entryId)
    await this.save()
  }

  /** Nimmt weitere Fotos für die Leinwand auf. Alles andere wird übergangen. */
  async addPictures(id: string, itemId: string, paths: string[]): Promise<Picture[]> {
    const { accepted } = await collectFiles(paths)
    const added = accepted
      .filter(({ kind }) => kind === 'image')
      .map(({ path }) => ({ id: randomUUID(), name: basename(path), path }))
    const item = this.findItem(id, itemId)
    if (added.length) {
      item.extras = [...(item.extras ?? []), ...added]
      await this.save()
    }
    return Promise.all(added.map(describeFile))
  }

  async savePhoto(id: string, itemId: string, photo: PhotoEdit | null): Promise<MediaItem> {
    const item = this.findItem(id, itemId)
    Object.assign(item, tidyItem({ ...item, photo: photo ?? undefined }))
    await this.save()
    return describeItem(item)
  }

  async saveTrim(id: string, itemId: string, trim: Trim | null): Promise<MediaItem> {
    const item = this.findItem(id, itemId)
    item.trim = cleanTrim(trim)
    await this.save()
    return describeItem(item)
  }

  async updateSettings(id: string, settings: PlaybackSettings): Promise<void> {
    this.find(id).settings = cleanSettings(settings)
    await this.save()
  }

  async readMusic(trackId: string): Promise<Buffer> {
    const track = this.shows.flatMap((show) => show.music).find(({ id }) => id === trackId)
    if (!track) throw new Error('Dieses Musikstück gibt es nicht mehr.')
    return readFile(track.path)
  }

  async saveRhythm(id: string, trackId: string, rhythm: Rhythm | null): Promise<void> {
    const track = this.find(id).music.find((entry) => entry.id === trackId)
    const stamp = track && (await fileStamp(track.path))
    // Das Lied kann während der Analyse entfernt worden sein.
    if (!stamp) return
    track.analysis = { stamp, rhythm }
    await this.save()
  }

  /** Nur Dateien, die in einer Diashow stecken, sind überhaupt erreichbar. */
  pathOf(entryId: string): string | null {
    for (const show of this.shows) {
      const entry =
        show.items
          .flatMap((item) => [item, ...(item.extras ?? [])])
          .find((file) => file.id === entryId) ?? show.music.find((track) => track.id === entryId)
      if (entry) return entry.path
    }
    return null
  }

  allItemPaths(): string[] {
    return this.shows
      .flatMap((show) => show.items)
      .flatMap((item) => [item.path, ...(item.extras ?? []).map((extra) => extra.path)])
  }

  /** Wartet, bis alles auf der Festplatte ist. */
  async flush(): Promise<void> {
    while (this.writing) await this.writing
  }

  private find(id: string): StoredShow {
    const show = this.shows.find((candidate) => candidate.id === id)
    if (!show) throw new Error('Diese Diashow gibt es nicht mehr.')
    return show
  }

  private findItem(id: string, itemId: string): StoredItem {
    const item = this.find(id).items.find((entry) => entry.id === itemId)
    if (!item) throw new Error('Dieses Bild gibt es nicht mehr.')
    return item
  }

  /** Schreibt nacheinander; schnelle Änderungen (Regler) werden zusammengefasst. */
  private save(): Promise<void> {
    this.dirty = true
    this.writing ??= this.writeUntilClean().finally(() => {
      this.writing = null
    })
    return this.writing
  }

  private async writeUntilClean(): Promise<void> {
    while (this.dirty) {
      this.dirty = false
      const data: StoredLibrary = { version: 1, shows: this.shows }
      const text = JSON.stringify(data)
      await mkdir(this.folder, { recursive: true })
      // Erst daneben schreiben, dann umbenennen: So bleibt nie eine halbe Datei zurück.
      const temporary = `${this.file}.tmp`
      await writeFile(temporary, text, 'utf8')
      await renameWithRetry(temporary, this.file)
    }
  }
}

/** Unter Windows sperren Virenscanner die Zieldatei manchmal für einen Moment. */
async function renameWithRetry(from: string, to: string): Promise<void> {
  for (let attempt = 1; ; attempt++) {
    try {
      return await rename(from, to)
    } catch (error) {
      const code = (error as NodeJS.ErrnoException).code ?? ''
      if (attempt >= 5 || !['EPERM', 'EACCES', 'EBUSY'].includes(code)) throw error
      await new Promise((resolve) => setTimeout(resolve, attempt * 50))
    }
  }
}
