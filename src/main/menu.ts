import { app, Menu, type MenuItemConstructorOptions } from 'electron'

/** macOS braucht ein Menü für Kopieren, Einfügen und Beenden. Windows kommt ohne aus. */
export function setUpMenu(): void {
  const developer: MenuItemConstructorOptions[] = app.isPackaged
    ? []
    : [{ label: 'Entwicklung', submenu: [{ role: 'reload' }, { role: 'toggleDevTools' }] }]

  if (process.platform !== 'darwin') {
    Menu.setApplicationMenu(developer.length ? Menu.buildFromTemplate(developer) : null)
    return
  }
  Menu.setApplicationMenu(
    Menu.buildFromTemplate([
      {
        label: app.name,
        submenu: [
          { role: 'about', label: `Über ${app.name}` },
          { type: 'separator' },
          { role: 'hide', label: `${app.name} ausblenden` },
          { role: 'hideOthers', label: 'Andere ausblenden' },
          { role: 'unhide', label: 'Alle einblenden' },
          { type: 'separator' },
          { role: 'quit', label: `${app.name} beenden` }
        ]
      },
      {
        label: 'Bearbeiten',
        submenu: [
          { role: 'undo', label: 'Widerrufen' },
          { role: 'redo', label: 'Wiederholen' },
          { type: 'separator' },
          { role: 'cut', label: 'Ausschneiden' },
          { role: 'copy', label: 'Kopieren' },
          { role: 'paste', label: 'Einsetzen' },
          { role: 'selectAll', label: 'Alles auswählen' }
        ]
      },
      {
        label: 'Fenster',
        submenu: [
          { role: 'minimize', label: 'Im Dock ablegen' },
          { role: 'close', label: 'Fenster schließen' }
        ]
      },
      ...developer
    ])
  )
}
