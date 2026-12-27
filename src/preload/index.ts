import { contextBridge, ipcRenderer, webUtils } from 'electron'
import type { DiashowApi, ListName } from '../shared/types'

/** Nur echte, hierher gezogene Dateien haben einen Pfad. Text aus der Oberfläche nicht. */
const pathsOf = (files: File[]): string[] =>
  files.map((file) => webUtils.getPathForFile(file)).filter(Boolean)

const api: DiashowApi = {
  listShows: () => ipcRenderer.invoke('shows:list'),
  getShow: (id) => ipcRenderer.invoke('shows:get', id),
  createShow: () => ipcRenderer.invoke('shows:create'),
  renameShow: (id, name) => ipcRenderer.invoke('shows:rename', id, name),
  deleteShow: (id) => ipcRenderer.invoke('shows:delete', id),
  pickFiles: (showId, list) => ipcRenderer.invoke('entries:pick', showId, list),
  addDroppedFiles: (showId, files) => ipcRenderer.invoke('entries:drop', showId, pathsOf(files)),
  moveEntry: (showId, list, entryId, toIndex) =>
    ipcRenderer.invoke('entries:move', showId, list, entryId, toIndex),
  removeEntry: (showId, list, entryId) =>
    ipcRenderer.invoke('entries:remove', showId, list, entryId),
  pickPictures: (showId, itemId) => ipcRenderer.invoke('pictures:pick', showId, itemId),
  addDroppedPictures: (showId, itemId, files) =>
    ipcRenderer.invoke('pictures:drop', showId, itemId, pathsOf(files)),
  savePhoto: (showId, itemId, photo) => ipcRenderer.invoke('entries:photo', showId, itemId, photo),
  saveTrim: (showId, itemId, trim) => ipcRenderer.invoke('entries:trim', showId, itemId, trim),
  canvasAspect: () => ipcRenderer.invoke('canvas:aspect'),
  onScreenChange: (callback) => {
    const listener = (): void => callback()
    ipcRenderer.on('canvas:changed', listener)
    return () => ipcRenderer.off('canvas:changed', listener)
  },
  updateSettings: (showId, settings) => ipcRenderer.invoke('shows:settings', showId, settings),
  readMusic: (trackId) => ipcRenderer.invoke('music:read', trackId),
  saveRhythm: (showId, trackId, rhythm) =>
    ipcRenderer.invoke('music:rhythm', showId, trackId, rhythm),
  playerReady: (name) => ipcRenderer.invoke('player:ready', name),
  toggleFullscreen: (name) => ipcRenderer.invoke('player:fullscreen', name),
  onPlayerClosed: (callback) => {
    const listener = (_: unknown, name: string): void => callback(name)
    ipcRenderer.on('player:closed', listener)
    return () => ipcRenderer.off('player:closed', listener)
  },
  addFromYouTube: (showId: string, list: ListName, url: string) =>
    ipcRenderer.invoke('add-from-youtube', showId, list, url),
  onYouTubeProgress: (cb: (percent: number) => void) => {
    const handler = (_: unknown, p: number): void => cb(p)
    ipcRenderer.on('yt-progress', handler)
    return () => { ipcRenderer.removeListener('yt-progress', handler) }
  },

}

contextBridge.exposeInMainWorld('api', api)
