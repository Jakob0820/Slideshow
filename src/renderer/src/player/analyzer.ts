import type { MusicTrack, Rhythm } from '../../../shared/types'
import { ANALYSIS_RATE, detectRhythm } from './beats'

/** Darüber (lange DJ-Mixe) würde die Analyse zu viel Arbeitsspeicher brauchen. */
const LONGEST_SECONDS = 30 * 60

const running = new Map<string, Promise<Rhythm | null>>()
const finished = new Map<string, Rhythm | null>()
let queue: Promise<unknown> = Promise.resolve()

/** Bereits Erkanntes, auch wenn die Diashow vor dem Ende der Analyse gestartet wurde */
export const knownRhythm = (track: MusicTrack): Rhythm | null =>
  track.rhythm ?? finished.get(track.id) ?? null

/** Erkennt den Takt eines Liedes und speichert ihn. Lieder kommen nacheinander an die Reihe. */
export function analyzeTrack(showId: string, track: MusicTrack): Promise<Rhythm | null> {
  let job = running.get(track.id)
  if (!job) {
    job = queue.then(async () => {
      const rhythm = await analyze(track.id)
      finished.set(track.id, rhythm)
      await window.api.saveRhythm(showId, track.id, rhythm)
      return rhythm
    })
    queue = job.catch(() => {})
    running.set(track.id, job)
  }
  return job
}

async function analyze(id: string): Promise<Rhythm | null> {
  const data = await window.api.readMusic(id)
  const bytes = data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength)
  const seconds = await lengthOf(data)
  if (!(seconds < LONGEST_SECONDS)) return null
  // Dekodiert und rechnet das Lied gleich auf die niedrige Abtastrate um.
  const audio = await new OfflineAudioContext(1, 1, ANALYSIS_RATE).decodeAudioData(bytes)
  const mono = audio.getChannelData(0).slice()
  for (let channel = 1; channel < audio.numberOfChannels; channel++) {
    const samples = audio.getChannelData(channel)
    for (let i = 0; i < mono.length; i++) mono[i] += samples[i]
  }
  return detectRhythm(mono)
}

function lengthOf(data: Uint8Array<ArrayBuffer>): Promise<number> {
  return new Promise((resolve, reject) => {
    const audio = new Audio()
    const url = URL.createObjectURL(new Blob([data]))
    const finish = (): void => URL.revokeObjectURL(url)
    audio.preload = 'metadata'
    audio.onloadedmetadata = () => {
      finish()
      resolve(audio.duration)
    }
    audio.onerror = () => {
      finish()
      reject(new Error('Dieses Musikstück lässt sich nicht lesen.'))
    }
    audio.src = url
  })
}
