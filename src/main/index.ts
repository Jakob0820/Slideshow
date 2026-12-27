import { app, BrowserWindow, dialog, ipcMain, nativeTheme } from 'electron'
import { join } from 'path'
import type { ListName, PhotoEdit, PlaybackSettings, Rhythm, Trim } from '../shared/types'
import { Folders } from './folders'
import { HeicConverter } from './heic'
import { Library } from './library'
import { handleMediaRequests, pickFiles, pickPictures, registerMediaScheme } from './media'
import { setUpMenu } from './menu'
import { setUpPlayback } from './playback'
import { downloadFromYouTube } from './youtube'
import { isYouTubeUrl } from '../shared/youtube'

let mainWindow: BrowserWindow | null = null

function createWindow(watch: (window: BrowserWindow) => void): void {
  const window = new BrowserWindow({
    width: 1200,
    height: 800,
    minWidth: 820,
    minHeight: 560,
    show: false,
    backgroundColor: '#1f1f1f',
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
      autoplayPolicy: 'no-user-gesture-required',
      // Das Fenster gibt den Takt vor, auch wenn eine Diashow es verdeckt.
      backgroundThrottling: false
    }
  })
  mainWindow = window
  watch(window)
  window.on('ready-to-show', () => window.show())
  window.on('closed', () => {
    mainWindow = null
  })
  // Die App zeigt nur ihre eigene Oberfläche an.
  window.webContents.on('will-navigate', (event) => event.preventDefault())

  const devUrl = process.env['ELECTRON_RENDERER_URL']
  if (!app.isPackaged && devUrl) window.loadURL(devUrl)
  else window.loadFile(join(__dirname, '../renderer/index.html'))
}

function registerLibraryCalls(library: Library, folders: Folders): void {
  ipcMain.handle('shows:list', () => library.list())
  ipcMain.handle('shows:get', (_, id: string) => library.get(id))
  ipcMain.handle('shows:create', () => library.create())
  ipcMain.handle('shows:rename', (_, id: string, name: string) => library.rename(id, name))
  ipcMain.handle('shows:settings', (_, id: string, settings: PlaybackSettings) =>
    library.updateSettings(id, settings)
  )
  ipcMain.handle('shows:delete', async (_, id: string) => {
    if (!mainWindow) return false
    const { response } = await dialog.showMessageBox(mainWindow, {
      type: 'warning',
      message: `„${library.nameOf(id)}“ löschen?`,
      detail: 'Deine Fotos, Videos und Musikdateien bleiben auf dem Rechner erhalten.',
      buttons: ['Löschen', 'Abbrechen'],
      defaultId: 1,
      cancelId: 1
    })
    if (response !== 0) return false
    await library.delete(id)
    return true
  })
  ipcMain.handle('entries:pick', async (_, id: string, list: ListName) => {
    if (!mainWindow) return null
    const start = await folders.startFor(list === 'music' ? 'music' : 'media')
    const paths = await pickFiles(mainWindow, list, start)
    if (!paths.length) return null
    await folders.remember(paths)
    return library.addPaths(id, paths)
  })
  ipcMain.handle('add-from-youtube', async (event, showId: string, list: ListName, url: string) => {
    if (!isYouTubeUrl(url)) throw new Error('Kein gültiger YouTube-Link')
    const file = await downloadFromYouTube(url, list === 'music', (p) =>
      event.sender.send('yt-progress', p),
    )
    return library.addPaths(showId, [file])
  })
  ipcMain.handle('entries:drop', async (_, id: string, paths: string[]) => {
    await folders.remember(paths)
    return library.addPaths(id, paths)
  })
  ipcMain.handle('entries:move', (_, id: string, list: ListName, entry: string, to: number) =>
    library.move(id, list, entry, to)
  )
  ipcMain.handle('entries:remove', (_, id: string, list: ListName, entry: string) =>
    library.remove(id, list, entry)
  )
  ipcMain.handle('pictures:pick', async (_, id: string, itemId: string) => {
    if (!mainWindow) return null
    const paths = await pickPictures(mainWindow, await folders.startFor('media'))
    if (!paths.length) return null
    await folders.remember(paths)
    return library.addPictures(id, itemId, paths)
  })
  ipcMain.handle('pictures:drop', async (_, id: string, itemId: string, paths: string[]) => {
    await folders.remember(paths)
    return library.addPictures(id, itemId, paths)
  })
  ipcMain.handle('entries:photo', (_, id: string, itemId: string, photo: PhotoEdit | null) =>
    library.savePhoto(id, itemId, photo)
  )
  ipcMain.handle('entries:trim', (_, id: string, itemId: string, trim: Trim | null) =>
    library.saveTrim(id, itemId, trim)
  )
  ipcMain.handle('music:read', (_, trackId: string) => library.readMusic(trackId))
  ipcMain.handle('music:rhythm', (_, id: string, trackId: string, rhythm: Rhythm | null) =>
    library.saveRhythm(id, trackId, rhythm)
  )
}

async function start(): Promise<void> {
  await app.whenReady()
  const dataFolder = app.getPath('userData')
  const library = new Library(dataFolder)
  const heic = new HeicConverter(join(dataFolder, 'heic-cache'))
  const folders = new Folders(dataFolder)
  await folders.load()

  try {
    const backup = await library.load()
    if (backup) {
      dialog.showErrorBox(
        'Deine Diashows konnten nicht gelesen werden',
        `Die Datei war beschädigt. Diashow startet leer. Eine Kopie liegt hier:\n${backup}`
      )
    }
  } catch (error) {
    dialog.showErrorBox('Deine Diashows konnten nicht geladen werden', String(error))
    app.quit()
    return
  }

  // Titelleiste und Dialoge passend zur dunklen Oberfläche
  nativeTheme.themeSource = 'dark'
  setUpMenu()
  handleMediaRequests(library, heic)
  registerLibraryCalls(library, folders)
  const { watch } = setUpPlayback()
  createWindow(watch)
  heic.prune(library.allItemPaths()).catch(() => {})

  app.on('activate', () => {
    if (!mainWindow) createWindow(watch)
  })
  app.on('second-instance', () => {
    if (mainWindow?.isMinimized()) mainWindow.restore()
    mainWindow?.focus()
  })

  let saved = false
  app.on('before-quit', (event) => {
    if (saved) return
    event.preventDefault()
    library
      .flush()
      .catch(() => {})
      .finally(() => {
        saved = true
        // Noch während dieses Ereignisses ginge die Aufforderung verloren, und die App bliebe offen.
        setImmediate(() => app.quit())
      })
  })
}

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit()
})

registerMediaScheme()
// Zwei laufende Apps würden sich gegenseitig die gespeicherten Diashows überschreiben.
if (app.requestSingleInstanceLock()) start()
else app.quit()
