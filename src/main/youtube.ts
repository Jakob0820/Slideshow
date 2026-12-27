import { app } from 'electron'
import { join } from 'path'
import { findProgram, programFolders } from './programs'
import { YouTubeDownloader } from './youtubeDownloader'

/** Das mitgelieferte yt-dlp, sonst ein installiertes */
function findYtDlp(): string {
  const mac = process.platform === 'darwin'
  const bundled = app.isPackaged
    ? join(process.resourcesPath, 'bin')
    : join(app.getAppPath(), 'resources', 'bin', mac ? 'mac' : 'win')
  const path =
    findProgram(mac ? 'yt-dlp_macos' : 'yt-dlp', [bundled]) ??
    findProgram('yt-dlp', programFolders())
  if (!path) throw new Error('Für YouTube-Links fehlt das Programm „yt-dlp“ auf diesem Rechner.')
  return path
}

/** Lädt den Link herunter und gibt den Pfad der fertigen Datei zurück. */
export async function downloadFromYouTube(
  url: string,
  asAudio: boolean,
  onProgress: (percent: number) => void
): Promise<string> {
  const downloader = new YouTubeDownloader({
    ytDlpPath: findYtDlp(),
    ffmpegPath: findProgram('ffmpeg', programFolders()) ?? undefined,
    // yt-dlp braucht JavaScript. Die App bringt es mit und verhält sich damit wie Node.
    jsRuntime: `node:${process.execPath}`,
    env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' }
  })
  // Dauerhaft ablegen: Die Diashow merkt sich nur, wo die Datei liegt.
  const outDir = join(app.getPath('userData'), 'youtube')
  return asAudio
    ? downloader.downloadAudio(url, { outDir, onProgress })
    : downloader.downloadMp4(url, { outDir, onProgress })
}
