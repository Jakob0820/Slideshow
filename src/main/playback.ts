import { BrowserWindow, ipcMain, powerSaveBlocker, screen, type Display } from 'electron'

interface Player {
  window: BrowserWindow
  /** Bildschirm, den das Fenster ganz ausfüllt oder gleich ausfüllen wird */
  covers: number | null
  /** Erfüllt, sobald die Vollbild-Animation vorbei ist */
  ready: Promise<void>
}

const PLAYER_NAME = /^diashow-\d+$/

const keyOf = ({ id, bounds }: Display): string => `${id}-${bounds.width}x${bounds.height}`

/** Höher ist eine Menüleiste nur neben einer Kameraaussparung. */
const NOTCH_MENU_BAR = 32

/** Das Format eines Vollbildfensters. Neben der Kamera eines MacBooks zeigt macOS darin nichts. */
function expectedAspect({ bounds, workArea, internal }: Display): number {
  const menuBar = workArea.y - bounds.y
  const hidden =
    process.platform === 'darwin' && internal && menuBar >= NOTCH_MENU_BAR ? menuBar : 0
  return bounds.width / (bounds.height - hidden)
}

/** Die Fenster der laufenden Diashow. Geöffnet und gesteuert werden sie vom Hauptfenster. */
export function setUpPlayback(): { watch: (mainWindow: BrowserWindow) => void } {
  const players = new Map<string, Player>()
  /** Tatsächliches Format im Vollbild, sobald es einmal zu sehen war */
  const measured = new Map<string, number>()
  let blocker: number | null = null
  /** macOS verschluckt einen Vollbildwechsel, während ein anderer läuft. */
  let lastSwitch: Promise<void> = Promise.resolve()

  function updateSleep(): void {
    if (players.size && blocker === null) {
      blocker = powerSaveBlocker.start('prevent-display-sleep')
    } else if (!players.size && blocker !== null) {
      powerSaveBlocker.stop(blocker)
      blocker = null
    }
  }

  function setFullScreen(window: BrowserWindow, on: boolean): Promise<void> {
    const change = (): Promise<void> =>
      new Promise((resolve) => {
        if (window.isDestroyed() || window.isFullScreen() === on) return resolve()
        const done = (): void => {
          clearTimeout(timeout)
          resolve()
        }
        // Ganz selten übergeht macOS den Wunsch. Ein zweiter Versuch genügt dann.
        const retry = (): void => {
          timeout = setTimeout(done, 2000)
          if (!window.isDestroyed()) window.setFullScreen(on)
        }
        let timeout = setTimeout(retry, 2000)
        if (on) window.once('enter-full-screen', done)
        else window.once('leave-full-screen', done)
        window.once('closed', done)
        window.setFullScreen(on)
      })
    lastSwitch = lastSwitch.then(change)
    return lastSwitch
  }

  /** Ein Bildschirm ohne Diashow. Der mit dem Hauptfenster kommt zuletzt an die Reihe. */
  function freeDisplay(main: Display): Display | null {
    const covered = [...players.values()].map((player) => player.covers)
    const free = screen.getAllDisplays().filter(({ id }) => !covered.includes(id))
    return free.find(({ id }) => id !== main.id) ?? free[0] ?? null
  }

  function addPlayer(name: string, window: BrowserWindow, mainWindow: BrowserWindow): void {
    const main = screen.getDisplayMatching(mainWindow.getBounds())
    const free = freeDisplay(main)
    const { workArea } = free ?? main
    // Sind alle Bildschirme belegt, liegen weitere Fenster leicht versetzt übereinander.
    const offset = free ? 0 : (players.size % 5) * 32
    const width = Math.round(workArea.width * 0.6)
    const height = Math.round(workArea.height * 0.6)
    window.setBounds({
      x: Math.round(workArea.x + (workArea.width - width) / 2) + offset,
      y: Math.round(workArea.y + (workArea.height - height) / 2) + offset,
      width,
      height
    })

    const player: Player = { window, covers: free?.id ?? null, ready: Promise.resolve() }
    players.set(name, player)
    updateSleep()
    window.on('enter-full-screen', () => {
      const display = screen.getDisplayMatching(window.getBounds())
      player.covers = display.id
      const { width, height } = window.getContentBounds()
      measured.set(keyOf(display), width / height)
    })
    window.on('leave-full-screen', () => {
      player.covers = null
    })
    window.on('closed', () => {
      players.delete(name)
      updateSleep()
      if (!mainWindow.isDestroyed()) mainWindow.webContents.send('player:closed', name)
    })
    window.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
    window.webContents.on('will-navigate', (event) => event.preventDefault())
    window.show()
    if (free) player.ready = setFullScreen(window, true)
  }

  ipcMain.handle('canvas:aspect', (event) => {
    const window = BrowserWindow.fromWebContents(event.sender)
    if (!window) return 16 / 9
    const display = screen.getDisplayMatching(window.getBounds())
    return measured.get(keyOf(display)) ?? expectedAspect(display)
  })
  ipcMain.handle('player:ready', (_, name: string) => players.get(name)?.ready)
  ipcMain.handle('player:fullscreen', async (_, name: string) => {
    const window = players.get(name)?.window
    if (window) await setFullScreen(window, !window.isFullScreen())
  })

  return {
    watch(mainWindow) {
      const { webContents } = mainWindow
      const announce = (): void => {
        if (!mainWindow.isDestroyed()) webContents.send('canvas:changed')
      }
      mainWindow.on('moved', announce)
      screen.on('display-metrics-changed', announce)
      screen.on('display-removed', announce)
      webContents.setWindowOpenHandler(({ url, frameName }) => {
        if (url !== 'about:blank' || !PLAYER_NAME.test(frameName)) return { action: 'deny' }
        return {
          action: 'allow',
          overrideBrowserWindowOptions: {
            show: false,
            minWidth: 480,
            minHeight: 300,
            backgroundColor: '#000000'
          }
        }
      })
      webContents.on('did-create-window', (window, { frameName }) =>
        addPlayer(frameName, window, mainWindow)
      )
      // Musik und Takt kommen aus dem Hauptfenster. Ohne es stünden die Diashows still.
      mainWindow.on('closed', () => {
        screen.off('display-metrics-changed', announce)
        screen.off('display-removed', announce)
        for (const { window } of [...players.values()]) window.destroy()
      })
    }
  }
}
