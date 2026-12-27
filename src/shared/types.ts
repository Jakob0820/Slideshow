export type MediaKind = 'image' | 'video'
export type ListName = 'items' | 'music'

/** Was die App aus einem Lied herausgehört hat. Alle Zeiten in Sekunden. */
export interface Rhythm {
  bpm: number
  beats: number[]
  /** Schläge pro Takt */
  meter: 3 | 4
  /** Index des ersten Schlags, der einen Takt beginnt */
  firstBar: number
  /** Deutliche Wechsel in der Musik */
  changes: number[]
}

export interface PlaybackSettings {
  /** Anzeigedauer pro Foto in Sekunden */
  photoSeconds: number
  /** Bilder überblenden statt hart zu wechseln */
  fade: boolean
  /** Dauer der Überblendung in Sekunden */
  fadeSeconds: number
  /** 0 bis 1 */
  musicVolume: number
  repeat: boolean
  /** Bilder im Takt der Musik wechseln */
  syncToMusic: boolean
  /** Bilder in zufälliger Reihenfolge zeigen */
  shuffle: boolean
}

/** Die Oberfläche kennt nur IDs und Namen, nie die Pfade der Dateien. */
interface Entry {
  id: string
  name: string
  missing: boolean
}

/** Ein Ausschnitt, als Anteile von 0 bis 1 des ganzen Fotos */
export interface Crop {
  x: number
  y: number
  width: number
  height: number
}

/** Ein Foto auf der Leinwand. Alle Maße gelten unabhängig von der Auflösung. */
export interface Layer {
  /** ID der Datei: der Eintrag selbst oder eines seiner zusätzlichen Fotos */
  source: string
  crop: Crop
  /** Mitte des Ausschnitts, als Anteil der Leinwand */
  x: number
  y: number
  /** Breite des Ausschnitts, als Anteil der Leinwandbreite */
  width: number
  /** Grad im Uhrzeigersinn */
  angle: number
}

/** Ein bearbeitetes Foto */
export interface PhotoEdit {
  /** Breite durch Höhe der Leinwand */
  aspect: number
  /** Die unterste Ebene zuerst */
  layers: Layer[]
}

/** Ein gekürztes Video: Anfang und Ende in Sekunden */
export interface Trim {
  start: number
  end: number
}

export type Picture = Entry

export interface MediaItem extends Entry {
  kind: MediaKind
  photo?: PhotoEdit
  /** Weitere Fotos auf der Leinwand */
  extras?: Picture[]
  trim?: Trim
}

export interface MusicTrack extends Entry {
  /** Fehlt, solange das Lied nicht analysiert ist. null: kein klarer Takt */
  rhythm?: Rhythm | null
}

export interface Slideshow {
  id: string
  name: string
  items: MediaItem[]
  music: MusicTrack[]
  settings: PlaybackSettings
}

export interface ShowSummary {
  id: string
  name: string
  photoCount: number
  videoCount: number
  musicCount: number
  /** Die ersten Einträge, als Vorschau in der Übersicht */
  covers: Pick<MediaItem, 'id' | 'photo'>[]
}

export interface AddResult {
  show: Slideshow
  added: number
  /** Namen der Dateien, deren Format nicht unterstützt wird */
  rejected: string[]
}

export interface DiashowApi {
  listShows(): Promise<ShowSummary[]>
  getShow(id: string): Promise<Slideshow>
  createShow(): Promise<Slideshow>
  renameShow(id: string, name: string): Promise<void>
  /** Fragt vorher nach. Liefert false, wenn abgebrochen wurde. */
  deleteShow(id: string): Promise<boolean>
  pickFiles(showId: string, list: ListName): Promise<AddResult | null>
  addFromYouTube: (showId: string, list: ListName, url: string) => ReturnType<DiashowApi['pickFiles']>
  onYouTubeProgress: (cb: (percent: number) => void) => () => void
  addDroppedFiles(showId: string, files: File[]): Promise<AddResult>
  moveEntry(showId: string, list: ListName, entryId: string, toIndex: number): Promise<void>
  removeEntry(showId: string, list: ListName, entryId: string): Promise<void>
  /** Fügt weitere Fotos für die Leinwand eines Eintrags hinzu. null: abgebrochen */
  pickPictures(showId: string, itemId: string): Promise<Picture[] | null>
  addDroppedPictures(showId: string, itemId: string, files: File[]): Promise<Picture[]>
  /** null stellt das Original wieder her. Nicht mehr benutzte weitere Fotos fallen weg. */
  savePhoto(showId: string, itemId: string, photo: PhotoEdit | null): Promise<MediaItem>
  saveTrim(showId: string, itemId: string, trim: Trim | null): Promise<MediaItem>
  /** Breite durch Höhe einer bildschirmfüllenden Diashow, dort wo die App gerade liegt */
  canvasAspect(): Promise<number>
  /** Meldet, wenn die App auf einen Bildschirm mit anderem Format gewandert sein könnte. */
  onScreenChange(callback: () => void): () => void
  updateSettings(showId: string, settings: PlaybackSettings): Promise<void>
  /** Der Inhalt einer Musikdatei, um ihren Takt zu erkennen */
  readMusic(trackId: string): Promise<Uint8Array<ArrayBuffer>>
  saveRhythm(showId: string, trackId: string, rhythm: Rhythm | null): Promise<void>
  /** Wartet, bis ein geöffnetes Diashow-Fenster den Bildschirm ausfüllt. */
  playerReady(name: string): Promise<void>
  toggleFullscreen(name: string): Promise<void>
  /** Meldet, wenn ein Diashow-Fenster geschlossen wurde. */
  onPlayerClosed(callback: (name: string) => void): () => void
}

export const DEFAULT_SETTINGS: PlaybackSettings = {
  photoSeconds: 5,
  fade: true,
  fadeSeconds: 1,
  musicVolume: 0.7,
  repeat: false,
  syncToMusic: false,
  shuffle: false
}

/** Kürzer darf ein Video nicht werden. */
export const MIN_TRIM_SECONDS = 0.5

export const LIMITS = {
  photoSeconds: { min: 1, max: 30 },
  fadeSeconds: { min: 0.5, max: 3 }
} as const

/** Verschiebt ein Element an seine neue Position (Index nach dem Entfernen). */
export function moveInList<T>(list: readonly T[], from: number, to: number): T[] {
  const copy = [...list]
  const [entry] = copy.splice(from, 1)
  copy.splice(Math.max(0, Math.min(to, copy.length)), 0, entry)
  return copy
}
