import { readFile, stat, writeFile } from 'fs/promises'
import { dirname, join } from 'path'
import { kindOf } from './files'

type Purpose = 'media' | 'music'

const isFolder = async (path: string): Promise<boolean> =>
  stat(path).then(
    (found) => found.isDirectory(),
    () => false
  )

/** Merkt sich, woher zuletzt Dateien kamen, damit die Auswahl dort wieder beginnt. */
export class Folders {
  private readonly file: string
  private last: Partial<Record<Purpose, string>> = {}

  constructor(dataFolder: string) {
    this.file = join(dataFolder, 'folders.json')
  }

  async load(): Promise<void> {
    try {
      const data: unknown = JSON.parse(await readFile(this.file, 'utf8'))
      if (!data || typeof data !== 'object') return
      const { media, music } = data as Record<string, unknown>
      if (typeof media === 'string') this.last.media = media
      if (typeof music === 'string') this.last.music = music
    } catch {
      // Noch nichts gemerkt oder unlesbar: Die Auswahl beginnt, wo das Betriebssystem möchte.
    }
  }

  /** undefined: noch nichts gemerkt, oder den Ordner gibt es gerade nicht */
  async startFor(purpose: Purpose): Promise<string | undefined> {
    const folder = this.last[purpose]
    return folder && (await isFolder(folder)) ? folder : undefined
  }

  /** Die hinzugefügten Dateien. Musik liegt meist woanders und zählt deshalb getrennt. */
  async remember(paths: string[]): Promise<void> {
    const next = { ...this.last }
    for (const path of paths) {
      const kind = kindOf(path)
      if (kind) next[kind === 'audio' ? 'music' : 'media'] = dirname(path)
      else if (await isFolder(path)) next.media = path
    }
    if (next.media === this.last.media && next.music === this.last.music) return
    this.last = next
    // Nur eine Annehmlichkeit, daran darf das Hinzufügen nicht scheitern.
    await writeFile(this.file, JSON.stringify(next), 'utf8').catch(() => {})
  }
}
