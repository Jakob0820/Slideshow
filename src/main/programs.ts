import { accessSync, constants, statSync } from 'fs'
import { delimiter, join } from 'path'

// Über Dock oder Finder gestartet, kennt die App die Ordner von Homebrew nicht.
const HOMEBREW = ['/opt/homebrew/bin', '/usr/local/bin']

/** Ordner, in denen installierte Programme liegen können */
export function programFolders(): string[] {
  const known = (process.env.PATH ?? '').split(delimiter).filter(Boolean)
  if (process.platform !== 'win32') return [...known, ...HOMEBREW]
  // Frisch mit winget installiert, steht der Ordner oft erst nach dem Abmelden im PATH.
  const local = process.env.LOCALAPPDATA
  return local ? [...known, join(local, 'Microsoft', 'WinGet', 'Links')] : known
}

/** Der volle Pfad des ersten passenden Programms. null, wenn es nirgends liegt. */
export function findProgram(name: string, folders: string[]): string | null {
  const file = process.platform === 'win32' ? `${name}.exe` : name
  for (const folder of folders) {
    const path = join(folder, file)
    try {
      accessSync(path, constants.X_OK)
      if (statSync(path).isFile()) return path
    } catch {
      // Hier liegt es nicht.
    }
  }
  return null
}
