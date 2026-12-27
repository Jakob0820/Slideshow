import { fileUrl } from './mediaUrl'

/** Länge in Sekunden, oder null, wenn dieser Rechner das Video nicht abspielen kann. */
export type ProbeResult = number | null

const results = new Map<string, Promise<ProbeResult>>()
let queue: Promise<unknown> = Promise.resolve()

/** Prüft Videos nacheinander, damit viele Dateien die App nicht ausbremsen. */
export function probeVideo(id: string): Promise<ProbeResult> {
  let result = results.get(id)
  if (!result) {
    result = queue.then(() => probe(id))
    queue = result
    results.set(id, result)
  }
  return result
}

function probe(id: string): Promise<ProbeResult> {
  return new Promise((resolve) => {
    const video = document.createElement('video')
    const finish = (result: ProbeResult): void => {
      clearTimeout(timeout)
      video.onloadeddata = video.onerror = null
      video.removeAttribute('src')
      video.load()
      resolve(result)
    }
    const timeout = setTimeout(() => finish(null), 15000)
    video.muted = true
    video.preload = 'auto'
    // Fehlt nur der Bild-Decoder, lädt Chromium trotzdem: dann bleibt die Breite bei 0.
    video.onloadeddata = () => finish(video.videoWidth > 0 ? video.duration : null)
    video.onerror = () => finish(null)
    video.src = fileUrl(id)
  })
}
